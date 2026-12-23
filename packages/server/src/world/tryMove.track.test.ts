import { describe, expect, it, vi } from 'vitest'
import type { RoomNode } from 'shared'
import { XLOCKD } from './door.js'
import { createGoMoveProfile } from './goGates.js'
import { XCLIMB } from './moveGates.js'
import { exitFlags, flagsHex, makeExitTo, makeRoom, roomFlags } from './roomFixtures.testutil.js'
import { RPTRAK } from './roomFlags.js'
import { createScriptedMrand } from './scriptedMrand.testutil.js'
import {
  MOVE_PROFILE_GATES,
  findMoveExit,
  moveThroughExit,
  type MoveProfile,
  type TryMoveActor,
  type TryMoveDeps,
} from './tryMove.js'

/**
 * 이동 흔적 기록 — 원본 `move`(command2.c:495-496)·`go`(command6.c:239-240)는 은신 유지 단계 뒤·목적지 측
 * 게이트(레벨·정원 등) 앞에서 출발 방이 RPTRAK가 아니면 `rom_ptr->track`에 나간 출구 이름을 쓴다.
 * 그래서 목적지에서 거부돼도 흔적은 남고, 그 앞에서 멈춘 경로(출발 측 거부·낙상·공격 대기)는 남기지 않는다.
 *
 * 중립 이동자는 dex 10·낙상 저항 0이라 XCLIMB 출구의 fall = 50이다 — 굴림 49는 낙상.
 */

const SOURCE = 100
const TARGET = 200
const FALL = 49
const DAMAGE = 7
/** 출구 이름 — 기록되면 출발 방 `track`이 이 값이 된다. */
const EXIT = '문'
/** 미리 깔린 흔적 — 기록이 없으면 그대로 남는다. */
const PRIOR = '서'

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
  readonly exitBits?: number[]
  readonly sourceFlags?: number[]
  readonly climbRolls?: readonly number[]
  readonly target?: Partial<RoomNode>
}

/** 흔적 `PRIOR`가 깔린 출발 방과 도착 방을 만들고 seam을 가짜로 채운다. */
function build({ exitBits = [], sourceFlags, climbRolls = [], target = {} }: Scenario) {
  const source = makeRoom({
    roomId: SOURCE,
    exits: [makeExitTo(EXIT, TARGET, exitFlags(...exitBits))],
    occupants: new Set(['me']),
    track: PRIOR,
    ...(sourceFlags === undefined ? {} : { flags: sourceFlags }),
  })
  const targetRoom = makeRoom({ roomId: TARGET, track: PRIOR, ...target })
  const graph = new Map<number, RoomNode>([
    [SOURCE, source],
    [TARGET, targetRoom],
  ])
  const deps: TryMoveDeps = {
    resolveRoom: (roomId: number) => graph.get(roomId),
    currentHour: () => 12,
    broadcastLeave: vi.fn(),
    broadcastJoin: vi.fn(),
    onRoomEntered: vi.fn(),
    onRoomLeft: vi.fn(),
    stealthRng: vi.fn(() => 1),
    releaseStealth: vi.fn(),
    climbRng: createScriptedMrand(climbRolls).rng,
    applyFall: vi.fn(),
  }
  const exit = findMoveExit(source, EXIT)!
  return { deps, source, targetRoom, exit }
}

const MOVE_PROFILE: MoveProfile = { ...MOVE_PROFILE_GATES, mode: 'directional' }

function move(scenario: Scenario, profile: MoveProfile = MOVE_PROFILE) {
  const world = build(scenario)
  const result = moveThroughExit(world.deps, NEUTRAL, world.source, world.exit, profile)
  return { ...world, result }
}

describe('moveThroughExit 흔적 기록(command2.c:495-496)', () => {
  it('통과하면 출발 방 track이 나간 출구 이름이 되고 도착 방은 그대로다', () => {
    const { result, source, targetRoom } = move({})
    expect(result.ok).toBe(true)
    expect(source.track).toBe(EXIT)
    expect(targetRoom.track).toBe(PRIOR)
  })

  it('목적지 레벨 게이트에 거부돼도 출발 방에 흔적이 남는다', () => {
    // command2.c:495-496 기록 → :509 레벨 거부
    const { result, source } = move({ target: { lolevel: 50 } })
    expect(result).toMatchObject({ ok: false, kind: 'rejected' })
    expect(source.track).toBe(EXIT)
  })

  it('출발 측 게이트(잠김)에 거부되면 기록하지 않는다', () => {
    const { result, source } = move({ exitBits: [XLOCKD] })
    expect(result).toMatchObject({ ok: false, kind: 'rejected' })
    expect(source.track).toBe(PRIOR)
  })

  it('등반 낙상으로 멈추면 기록하지 않는다', () => {
    const { result, source } = move({ exitBits: [XCLIMB], climbRolls: [FALL, DAMAGE] })
    expect(result).toMatchObject({ ok: false, kind: 'fell' })
    expect(source.track).toBe(PRIOR)
  })

  it('RPTRAK 출발 방은 통과해도 흔적이 바뀌지 않는다', () => {
    const { result, source } = move({ sourceFlags: roomFlags(RPTRAK) })
    expect(result.ok).toBe(true)
    expect(source.track).toBe(PRIOR)
  })
})

describe('go 프로필 흔적 기록(command6.c:239-240)', () => {
  const message = (seconds: number) => `대기 ${seconds}초`

  it('통과하면 출발 방 track이 나간 출구 이름이 된다', () => {
    const { result, source } = move(
      {},
      createGoMoveProfile({ now: 1000, nextAttackAt: 0, message }),
    )
    expect(result.ok).toBe(true)
    expect(source.track).toBe(EXIT)
  })

  it('공격 대기로 거부되면 기록하지 않는다', () => {
    const { result, source } = move(
      {},
      createGoMoveProfile({ now: 1000, nextAttackAt: 1003, message }),
    )
    expect(result).toMatchObject({ ok: false, kind: 'rejected', reason: '대기 3초' })
    expect(source.track).toBe(PRIOR)
  })
})
