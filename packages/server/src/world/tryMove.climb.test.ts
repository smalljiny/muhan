import { describe, expect, it, vi } from 'vitest'
import type { RoomNode } from 'shared'
import type { FallActor, FallOutcome } from './climb.js'
import { XNOSEE } from './door.js'
import { PHIDDN, PLEVIT } from './hexFlags.js'
import { XCLIMB, XDCLIM, XNAKED, XREPEL } from './moveGates.js'
import { exitFlags, flagsHex, makeExitTo, makeRoom } from './roomFixtures.testutil.js'
import { createScriptedMrand } from './scriptedMrand.testutil.js'
import {
  findMoveExit,
  noopOnRoomEntered,
  noopOnRoomLeft,
  tryMove,
  type TryMoveActor,
  type TryMoveDeps,
} from './tryMove.js'
import type { MoveActor } from './moveTypes.js'

/**
 * tryMove 등반 낙상 단계 — 원본 command2.c:443-465. 출발 측 게이트(1b~12) 뒤·은신 유지 단계(14) 앞에서
 * 낙상을 굴리고, 낙상이면 출발 방 점유 중에 `applyFall`을 1회 부른다. XCLIMB 낙상·사망은 `fell`로 멈추고,
 * XREPEL 낙상은 피해를 남긴 채 이어 간다(스펙 §3.1, D1·D3).
 *
 * 중립 이동자는 dex 10(bonus 0)·낙상 저항 0이라 XCLIMB·XREPEL 출구의 fall = 50이다 — 굴림 49는 낙상, 50은 무사.
 * 낙상 피해 굴림 범위는 `[5, 15 + trunc(50/10)] = [5, 20]`이다.
 */

const SOURCE = 100
const TARGET = 200
/** fall = 50일 때 낙상하는 최대 굴림(`rng < fall`). */
const FALL = 49
/** fall = 50일 때 무사한 최소 굴림. */
const SAFE = 50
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

/** 숨은 도둑 — 은신 단계가 굴림을 1회 소비한다(THIEF L5 dex 17, chance 23). */
const HIDDEN_THIEF: Partial<TryMoveActor> = {
  class: 8,
  level: 5,
  dexterity: 17,
  flags: flagsHex(PHIDDN),
}

const actorWith = (over: Partial<TryMoveActor> = {}): TryMoveActor => ({ ...NEUTRAL, ...over })

type Step = 'climb' | 'stealth' | 'applyFall' | 'release' | 'leave' | 'join'

/**
 * 출발 방(출구 '위' → 도착 방)과 호출 순서 로그를 가진 deps를 만든다. climbRng는 스크립트 큐, stealthRng는 1(유지)이다.
 * 로그 항목의 `occupied`는 그 시점에 이동자가 출발 방 점유자인지다.
 */
function setup(exitBits: number[], climbRolls: readonly number[], target: Partial<RoomNode> = {}) {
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
  const log: Array<{ step: Step; occupied: boolean }> = []
  const mark = (step: Step) => log.push({ step, occupied: source.occupants.has('me') })
  const climb = createScriptedMrand(climbRolls)
  const applyFall = vi.fn((_actor: FallActor, _outcome: FallOutcome) => mark('applyFall'))
  const stealthRng = vi.fn(() => {
    mark('stealth')
    return 1
  })
  const deps: TryMoveDeps = {
    resolveRoom: (roomId) => graph.get(roomId),
    currentHour: () => 12,
    broadcastLeave: vi.fn((_room: RoomNode, _actor: MoveActor) => mark('leave')),
    broadcastJoin: vi.fn((_room: RoomNode, _actor: MoveActor) => mark('join')),
    onRoomEntered: noopOnRoomEntered,
    onRoomLeft: noopOnRoomLeft,
    stealthRng,
    releaseStealth: vi.fn(() => mark('release')),
    climbRng: (min, max) => {
      mark('climb')
      return climb.rng(min, max)
    },
    applyFall,
  }
  return { deps, source, dest, log, climb, applyFall, stealthRng }
}

const steps = (log: ReadonlyArray<{ step: Step }>) => log.map((entry) => entry.step)

describe('tryMove 등반 단계 순서', () => {
  it('등반은 무소지 뒤다 — 무소지 거부면 굴리지 않고 rejected{fall: none}이다', () => {
    const { deps, climb, applyFall } = setup([XCLIMB, XNAKED], [])
    const result = tryMove(deps, actorWith({ carriedWeight: 3 }), '위', 'directional')
    expect(result).toEqual({
      ok: false,
      kind: 'rejected',
      reason: '뭘 가지고는 들어갈수 없습니다',
      stealth: 'not-hidden',
      fall: { kind: 'none' },
    })
    expect(climb.consumed()).toEqual([])
    expect(applyFall).not.toHaveBeenCalled()
  })

  it('등반은 은신 앞이다 — 무사하면 낙상 굴림 뒤 은신 굴림, 그 뒤 재배치', () => {
    const { deps, log } = setup([XREPEL], [SAFE])
    const result = tryMove(deps, actorWith(HIDDEN_THIEF), '위', 'directional')
    expect(result).toMatchObject({ ok: true, stealth: 'kept', fall: { kind: 'none' } })
    expect(steps(log)).toEqual(['climb', 'stealth', 'leave', 'join'])
  })
})

describe('tryMove 등반 낙상 결과', () => {
  it('XCLIMB 낙상은 fell{hurt, halts}로 멈춘다 — 은신 굴림·해제·재배치가 없다', () => {
    const { deps, source, dest, log, applyFall, stealthRng } = setup([XCLIMB], [FALL, DAMAGE])
    const actor = actorWith(HIDDEN_THIEF)
    const result = tryMove(deps, actor, '위', 'directional')
    expect(result).toEqual({
      ok: false,
      kind: 'fell',
      fall: { kind: 'hurt', damage: DAMAGE, halts: true },
      stealth: 'not-hidden',
    })
    expect(stealthRng).not.toHaveBeenCalled()
    expect(deps.releaseStealth).not.toHaveBeenCalled()
    expect(deps.broadcastLeave).not.toHaveBeenCalled()
    expect(source.occupants.has('me')).toBe(true)
    expect(dest.occupants.has('me')).toBe(false)
    expect(applyFall).toHaveBeenCalledTimes(1)
    expect(applyFall).toHaveBeenCalledWith(
      { characterId: 'me', currentRoomId: SOURCE, flags: actor.flags },
      { kind: 'hurt', damage: DAMAGE, halts: true },
    )
    expect(log).toEqual([
      { step: 'climb', occupied: true },
      { step: 'climb', occupied: true },
      { step: 'applyFall', occupied: true },
    ])
  })

  it('XREPEL 낙상은 피해를 반영한 뒤 이동한다 — applyFall이 leave 방송 前, 출발 방 점유 중이다', () => {
    const { deps, dest, log, applyFall } = setup([XREPEL], [FALL, DAMAGE])
    const result = tryMove(deps, NEUTRAL, '위', 'directional')
    expect(result).toEqual({
      ok: true,
      arrivedRoom: dest,
      stealth: 'not-hidden',
      fall: { kind: 'hurt', damage: DAMAGE, halts: false },
    })
    expect(applyFall).toHaveBeenCalledTimes(1)
    expect(log.filter((entry) => entry.step !== 'climb')).toEqual([
      { step: 'applyFall', occupied: true },
      { step: 'leave', occupied: true },
      { step: 'join', occupied: false },
    ])
  })

  it('XREPEL 낙상 뒤 목적지 측 거부는 rejected{fall: hurt}이고 피해 반영은 남는다', () => {
    const { deps, source, applyFall } = setup([XREPEL], [FALL, DAMAGE], { lolevel: 11 })
    const result = tryMove(deps, NEUTRAL, '위', 'directional')
    expect(result).toEqual({
      ok: false,
      kind: 'rejected',
      reason: '레벨 11 이상이어야 그 곳으로 갈 수 있습니다',
      stealth: 'not-hidden',
      fall: { kind: 'hurt', damage: DAMAGE, halts: false },
    })
    expect(applyFall).toHaveBeenCalledTimes(1)
    expect(source.occupants.has('me')).toBe(true)
  })

  it('굴림에 이기면(none) applyFall을 부르지 않고 이동한다', () => {
    const { deps, applyFall, climb } = setup([XCLIMB], [SAFE])
    expect(tryMove(deps, NEUTRAL, '위', 'directional')).toMatchObject({
      ok: true,
      fall: { kind: 'none' },
    })
    expect(climb.remaining()).toBe(0)
    expect(applyFall).not.toHaveBeenCalled()
  })

  it('피해가 hpCurrent 이상이면 fell{died}로 멈추고 applyFall에 died를 넘긴다', () => {
    const { deps, source, applyFall, stealthRng } = setup([XREPEL], [FALL, DAMAGE])
    const result = tryMove(
      deps,
      actorWith({ ...HIDDEN_THIEF, hpCurrent: DAMAGE }),
      '위',
      'directional',
    )
    expect(result).toEqual({
      ok: false,
      kind: 'fell',
      fall: { kind: 'died' },
      stealth: 'not-hidden',
    })
    expect(applyFall).toHaveBeenCalledWith(expect.objectContaining({ characterId: 'me' }), {
      kind: 'died',
    })
    expect(stealthRng).not.toHaveBeenCalled()
    expect(source.occupants.has('me')).toBe(true)
  })

  it('이동자 fallResistance가 fall을 낮춘다(저항 10 → fall 40, 굴림 40 무사·피해 상한 19)', () => {
    const safe = setup([XCLIMB], [40])
    expect(
      tryMove(safe.deps, actorWith({ fallResistance: () => 10 }), '위', 'directional'),
    ).toMatchObject({
      ok: true,
      fall: { kind: 'none' },
    })
    const hurt = setup([XCLIMB], [39, 19])
    expect(
      tryMove(hurt.deps, actorWith({ fallResistance: () => 10 }), '위', 'directional'),
    ).toMatchObject({
      kind: 'fell',
      fall: { kind: 'hurt', damage: 19 },
    })
    expect(hurt.climb.consumed()).toEqual([
      [1, 100, 39],
      [5, 19, 19],
    ])
  })
})

describe('tryMove 등반 단계 미발동', () => {
  it.each([
    ['XDCLIM 단독 출구', [XDCLIM], flagsHex()],
    ['PLEVIT 이동자의 XCLIMB 출구', [XCLIMB], flagsHex(PLEVIT)],
    ['PLEVIT 이동자의 XREPEL 출구', [XREPEL], flagsHex(PLEVIT)],
  ])('%s는 굴리지 않고 이동한다', (_label, bits, flags) => {
    const { deps, climb, applyFall } = setup(bits, [])
    const resistance = vi.fn(() => 0)
    expect(
      tryMove(deps, actorWith({ flags, fallResistance: resistance }), '위', 'directional'),
    ).toMatchObject({
      ok: true,
      fall: { kind: 'none' },
    })
    expect(climb.consumed()).toEqual([])
    expect(applyFall).not.toHaveBeenCalled()
    expect(resistance).not.toHaveBeenCalled()
  })
})

describe('findMoveExit', () => {
  it('이름이 같은 출구를 찾고 XNOSEE 출구는 제외한다(tryMove와 같은 탐색)', () => {
    const climbExit = makeExitTo('위', TARGET, exitFlags(XCLIMB))
    const room = makeRoom({ exits: [climbExit, makeExitTo('비밀', TARGET, exitFlags(XNOSEE))] })
    expect(findMoveExit(room, '위')).toBe(climbExit)
    expect(findMoveExit(room, '비밀')).toBeUndefined()
    expect(findMoveExit(room, '아래')).toBeUndefined()
  })
})
