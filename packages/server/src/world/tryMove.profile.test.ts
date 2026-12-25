import { describe, expect, it } from 'vitest'
import type { RoomNode } from 'shared'
import { flagsHex, exitFlags, makeExitTo, makeRoom } from './roomFixtures.testutil.js'
import { createScriptedMrand } from './scriptedMrand.testutil.js'
import { XCLIMB, XNAKED, XREPEL } from './moveGates.js'
import {
  MOVE_PROFILE_GATES,
  findMoveExit,
  moveThroughExit,
  tryMove,
  type TryMoveActor,
  type TryMoveDeps,
  type TryMoveResult,
} from './tryMove.js'

/**
 * `moveThroughExit(기본 프로필)` ↔ `tryMove` 위임 동치 — 출구가 정해진 같은 입력에서 두 경로가 같은 결과와 같은
 * seam 호출 순서를 낸다(D8). 경로마다 새 세계를 만들어 서로의 부수효과(점유자 이동)가 섞이지 않게 한다.
 */

const SOURCE = 100
const TARGET = 200
/** 중립 이동자(dex 10·낙상 저항 0)의 XCLIMB·XREPEL fall = 50 — 굴림 49는 낙상. */
const FALL = 49
const DAMAGE = 7

const NEUTRAL: TryMoveActor = {
  characterId: 'me',
  currentRoomId: SOURCE,
  level: 10,
  class: 4,
  flags: flagsHex(),
  dexterity: 10,
  gender: 1,
  carriedWeight: 0,
  familyId: 0,
  houseId: 0,
  isInvitedTo: () => false,
  hpCurrent: 50,
  fallResistance: () => 0,
}

interface Scenario {
  readonly exitBits: number[]
  readonly rolls: readonly number[]
  readonly target?: Partial<RoomNode>
  readonly actor?: Partial<TryMoveActor>
}

/** 시나리오로 새 세계를 만들고 seam 호출 순서 로그를 모으는 deps를 돌려준다. */
function build({ exitBits, rolls, target = {} }: Scenario) {
  const source = makeRoom({
    roomId: SOURCE,
    exits: [makeExitTo('위', TARGET, exitFlags(...exitBits))],
    occupants: new Set(['me']),
  })
  const dest = makeRoom({ roomId: TARGET, ...target })
  const graph = new Map([
    [SOURCE, source],
    [TARGET, dest],
  ])
  const calls: string[] = []
  const climb = createScriptedMrand(rolls)
  const deps: TryMoveDeps = {
    resolveRoom: (roomId) => graph.get(roomId),
    currentHour: () => 12,
    broadcastLeave: () => calls.push('broadcastLeave'),
    broadcastJoin: () => calls.push('broadcastJoin'),
    onRoomEntered: () => calls.push('onRoomEntered'),
    onRoomLeft: () => calls.push('onRoomLeft'),
    stealthRng: () => 1,
    releaseStealth: () => calls.push('releaseStealth'),
    climbRng: climb.rng,
    applyFall: () => calls.push('applyFall'),
  }
  return { deps, source, dest, calls }
}

/** 한 경로를 실행해 결과(도착 방은 id로 정규화)·호출 순서·점유 위치를 돌려준다. */
function run(scenario: Scenario, via: 'tryMove' | 'moveThroughExit') {
  const { deps, source, dest, calls } = build(scenario)
  const actor: TryMoveActor = { ...NEUTRAL, ...scenario.actor }
  const result: TryMoveResult =
    via === 'tryMove'
      ? tryMove(deps, actor, '위', 'directional')
      : moveThroughExit(deps, actor, source, findMoveExit(source, '위')!, {
          ...MOVE_PROFILE_GATES,
          mode: 'directional',
        })
  const normalized = result.ok ? { ...result, arrivedRoom: result.arrivedRoom.roomId } : result
  return {
    result: normalized,
    calls,
    inSource: source.occupants.has('me'),
    inDest: dest.occupants.has('me'),
  }
}

describe('moveThroughExit 기본 프로필 ↔ tryMove 위임 동치', () => {
  const cases: ReadonlyArray<readonly [string, Scenario, readonly string[]]> = [
    [
      '통과',
      { exitBits: [], rolls: [] },
      ['broadcastLeave', 'onRoomLeft', 'broadcastJoin', 'onRoomEntered'],
    ],
    [
      '출발 측 거부(무소지)',
      { exitBits: [XCLIMB, XNAKED], rolls: [], actor: { carriedWeight: 3 } },
      [],
    ],
    ['XCLIMB 낙상', { exitBits: [XCLIMB], rolls: [FALL, DAMAGE] }, ['applyFall']],
    [
      'XREPEL 부상 + 목적지 거부',
      { exitBits: [XREPEL], rolls: [FALL, DAMAGE], target: { lolevel: 11 } },
      ['applyFall'],
    ],
  ]

  it.each(cases)('%s — 같은 결과·같은 seam 순서', (_name, scenario, expectedCalls) => {
    const viaTryMove = run(scenario, 'tryMove')
    const viaProfile = run(scenario, 'moveThroughExit')
    expect(viaProfile).toEqual(viaTryMove)
    expect(viaTryMove.calls).toEqual(expectedCalls)
  })

  it('프로필 mode는 재배치 presence 문맥에 실린다', () => {
    const { deps, source } = build({ exitBits: [], rolls: [] })
    const modes: string[] = []
    const spied: TryMoveDeps = {
      ...deps,
      broadcastLeave: (_room, _actor, ctx) => {
        if (ctx.change === 'moved-out') modes.push(ctx.mode)
      },
    }
    moveThroughExit(spied, NEUTRAL, source, findMoveExit(source, '위')!, {
      ...MOVE_PROFILE_GATES,
      mode: 'named',
    })
    expect(modes).toEqual(['named'])
  })
})
