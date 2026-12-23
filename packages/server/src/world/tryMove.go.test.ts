import { describe, expect, it, vi } from 'vitest'
import type { RoomNode } from 'shared'
import { THIEF } from '../combat/constants.js'
import { createGoMoveProfile } from './goGates.js'
import { PHIDDN } from './hexFlags.js'
import { XCLIMB, XFEMAL, XNAKED, XREPEL } from './moveGates.js'
import { exitFlags, flagsHex, makeExitTo, makeRoom } from './roomFixtures.testutil.js'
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
 * `go` 이동 프로필과 공격 대기 단계(13b) — 원본 `go`(command6.c:76-356). 등반 낙상(:174-202) 뒤·은신(:212) 앞에서
 * `t < i`(다음 공격 가능 시각 전)이면 `please_wait(i - t)`로 거부한다(:204-210). 문구는 world 계층이 만들지 않고
 * 프로필이 받은 문구 함수가 만든다 — 테스트는 가짜 문구 함수의 인자(남은 초)를 단언한다.
 *
 * 중립 이동자는 dex 10·낙상 저항 0이라 XCLIMB·XREPEL 출구의 fall = 50이다 — 굴림 49는 낙상.
 */

const SOURCE = 100
const TARGET = 200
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
  readonly exitBits?: number[]
  readonly climbRolls?: readonly number[]
  readonly target?: Partial<RoomNode>
  /** true면 도착 방을 그래프에 넣지 않는다(dangling). */
  readonly dangling?: boolean
  readonly actor?: Partial<TryMoveActor>
  /** 굴림 자격이 있는 숨은 이동자의 은신 유지 굴림 값. 기본 1은 유지, 100은 실패다(성공률 상한 85). */
  readonly stealthRoll?: number
}

/** 시나리오로 세계를 만들고 seam 호출을 기록하는 deps를 돌려준다. */
function build({
  exitBits = [],
  climbRolls = [],
  target = {},
  dangling,
  actor = {},
  stealthRoll = 1,
}: Scenario) {
  const source = makeRoom({
    roomId: SOURCE,
    exits: [makeExitTo('문', TARGET, exitFlags(...exitBits))],
    occupants: new Set(['me']),
  })
  const graph = new Map<number, RoomNode>([[SOURCE, source]])
  if (dangling !== true) graph.set(TARGET, makeRoom({ roomId: TARGET, ...target }))
  const climb = createScriptedMrand(climbRolls)
  const deps = {
    resolveRoom: (roomId: number) => graph.get(roomId),
    currentHour: () => 12,
    broadcastLeave: vi.fn<TryMoveDeps['broadcastLeave']>(),
    broadcastJoin: vi.fn<TryMoveDeps['broadcastJoin']>(),
    onRoomEntered: vi.fn<TryMoveDeps['onRoomEntered']>(),
    onRoomLeft: vi.fn<TryMoveDeps['onRoomLeft']>(),
    stealthRng: vi.fn<TryMoveDeps['stealthRng']>(() => stealthRoll),
    releaseStealth: vi.fn<TryMoveDeps['releaseStealth']>(),
    climbRng: climb.rng,
    applyFall: vi.fn<TryMoveDeps['applyFall']>(),
  }
  const exit = findMoveExit(source, '문')!
  const mover: TryMoveActor = { ...NEUTRAL, ...actor }
  return { deps, source, exit, mover }
}

/** 숨은 도둑 — 은신 굴림 자격이 있고, 굴리면 반드시 실패한다. */
const HIDDEN_THIEF_LOSING: Scenario = {
  actor: { class: THIEF, flags: flagsHex(PHIDDN) },
  stealthRoll: 100,
}

/** 대기 문구 가짜 — 인자(남은 초)를 기록하고 식별 가능한 문구를 돌려준다. */
const fakeMessage = () => vi.fn((seconds: number) => `대기 ${seconds}초`)

/** `go` 프로필로 한 번 이동한다. */
function goMove(scenario: Scenario, now: number, nextAttackAt: number) {
  const world = build(scenario)
  const message = fakeMessage()
  const profile = createGoMoveProfile({ now, nextAttackAt, message })
  const result = moveThroughExit(world.deps, world.mover, world.source, world.exit, profile)
  return { ...world, message, result }
}

describe('공격 대기 단계(13b)', () => {
  it('대기 중이면 남은 초 문구로 거부하고 은신·재배치 seam을 부르지 않는다', () => {
    // command6.c:207-208 — t < i이면 please_wait(i - t)
    const { result, message, deps, source } = goMove({}, 1000, 1003)
    expect(message).toHaveBeenCalledTimes(1)
    expect(message).toHaveBeenCalledWith(3)
    expect(result).toEqual({
      ok: false,
      kind: 'rejected',
      reason: '대기 3초',
      stealth: 'not-hidden',
      fall: { kind: 'none' },
    })
    expect(deps.stealthRng).not.toHaveBeenCalled()
    expect(deps.releaseStealth).not.toHaveBeenCalled()
    expect(deps.broadcastLeave).not.toHaveBeenCalled()
    expect(deps.broadcastJoin).not.toHaveBeenCalled()
    expect(deps.onRoomLeft).not.toHaveBeenCalled()
    expect(deps.onRoomEntered).not.toHaveBeenCalled()
    expect(source.occupants.has('me')).toBe(true)
  })

  it('숨은 도둑도 대기로 거부되면 은신을 굴리지도 풀지도 않는다', () => {
    // command6.c:207-210 — 대기 거부가 은신 굴림(:212-236)보다 앞이다
    const { result, deps } = goMove(HIDDEN_THIEF_LOSING, 1000, 1003)
    expect(result).toEqual({
      ok: false,
      kind: 'rejected',
      reason: '대기 3초',
      stealth: 'not-hidden',
      fall: { kind: 'none' },
    })
    expect(deps.stealthRng).not.toHaveBeenCalled()
    expect(deps.releaseStealth).not.toHaveBeenCalled()
  })

  it('대조: 같은 숨은 도둑이 대기 없이 가면 한 번 굴리고, 실패하면 은신이 풀린다', () => {
    // command6.c:220-223 — mrand(1,100) > chance이면 PHIDDN을 끈다
    const { result, deps } = goMove(HIDDEN_THIEF_LOSING, 1000, 0)
    expect(result).toMatchObject({ ok: true, stealth: 'lost-roll' })
    expect(deps.stealthRng).toHaveBeenCalledTimes(1)
    expect(deps.releaseStealth).toHaveBeenCalledTimes(1)
  })

  it('남은 시간의 소수 차이 0.4초는 1초로 올린다', () => {
    // command6.c:208 — 남은 초는 정수로 보인다(올림)
    const { result, message } = goMove({}, 1000.6, 1001)
    expect(message).toHaveBeenCalledWith(1)
    expect(result).toMatchObject({ ok: false, kind: 'rejected', reason: '대기 1초' })
  })

  it('경계 now === nextAttackAt은 통과한다', () => {
    // command6.c:207 — t < i만 거부
    const { result, message } = goMove({}, 1000, 1000)
    expect(result.ok).toBe(true)
    expect(message).not.toHaveBeenCalled()
  })

  it('전투상태가 없으면(nextAttackAt 0) 통과한다', () => {
    // command6.c:204 — LT_ATTCK 미설정(0)이면 t < i가 거짓
    const { result, message } = goMove({}, 1000, 0)
    expect(result.ok).toBe(true)
    expect(message).not.toHaveBeenCalled()
  })

  it('XREPEL 부상 뒤 대기 거부 — 부상이 결과에 남고 applyFall 1회, 은신은 굴리지 않는다', () => {
    // command6.c:189-202 → :207 — XREPEL 낙상은 return하지 않고 대기 검사로 이어진다
    const { result, message, deps } = goMove(
      { exitBits: [XREPEL], climbRolls: [FALL, DAMAGE] },
      1000,
      1002,
    )
    expect(message).toHaveBeenCalledWith(2)
    expect(result).toMatchObject({
      ok: false,
      kind: 'rejected',
      reason: '대기 2초',
      stealth: 'not-hidden',
      fall: { kind: 'hurt', halts: false },
    })
    expect(deps.applyFall).toHaveBeenCalledTimes(1)
    expect(deps.stealthRng).not.toHaveBeenCalled()
    expect(deps.releaseStealth).not.toHaveBeenCalled()
  })

  it('XCLIMB 부상은 fell로 멈추고 대기 문구 함수를 부르지 않는다', () => {
    // command6.c:199-200 — XCLIMB 낙상은 대기 검사 앞에서 return
    const { result, message } = goMove(
      { exitBits: [XCLIMB], climbRolls: [FALL, DAMAGE] },
      1000,
      1005,
    )
    expect(result).toMatchObject({ ok: false, kind: 'fell', fall: { kind: 'hurt', halts: true } })
    expect(message).not.toHaveBeenCalled()
  })

  it('XCLIMB 낙상 사망도 fell로 멈추고 대기 문구 함수를 부르지 않는다', () => {
    // command6.c:181-186 — 사망은 대기 검사 앞에서 return
    const { result, message } = goMove(
      { exitBits: [XCLIMB], climbRolls: [FALL, DAMAGE], actor: { hpCurrent: DAMAGE } },
      1000,
      1005,
    )
    expect(result).toMatchObject({ ok: false, kind: 'fell', fall: { kind: 'died' } })
    expect(message).not.toHaveBeenCalled()
  })

  it('attackWait가 없는 프로필(기본 이동)은 nextAttackAt과 무관하게 진행한다', () => {
    const { deps, source, exit, mover } = build({})
    const profile: MoveProfile = { ...MOVE_PROFILE_GATES, mode: 'directional' }
    const result = moveThroughExit(deps, mover, source, exit, profile)
    expect(result.ok).toBe(true)
  })
})

describe('go 프로필 게이트·문구·presence 문맥', () => {
  it('XNAKED + XFEMAL 출구에서 남성 소지자는 무소지 문구로 거부된다', () => {
    // command6.c:159-162 — 무소지가 성별(:164)보다 앞
    const { result } = goMove({ exitBits: [XNAKED, XFEMAL], actor: { carriedWeight: 3 } }, 1000, 0)
    expect(result).toMatchObject({
      ok: false,
      kind: 'rejected',
      reason: '뭘 가지고는 들어갈 수 없습니다.',
    })
  })

  it('목적지 레벨 상한은 hilevel + 1을 표시한다', () => {
    // command6.c:258-263 — 원문 결함대로 hilevel + 1
    const { result } = goMove({ target: { hilevel: 9 } }, 1000, 0)
    expect(result).toMatchObject({
      ok: false,
      kind: 'rejected',
      reason: '그곳으로 갈려면 레벨 10이하여야만 합니다.',
    })
  })

  it('도착 방이 없으면(dangling) 지도 없음 문구로 거부된다', () => {
    // command6.c:245-249
    const { result } = goMove({ dangling: true }, 1000, 0)
    expect(result).toMatchObject({
      ok: false,
      kind: 'rejected',
      reason: '그 방향의 지도가 없습니다.',
    })
  })

  it('통과하면 named 문맥으로 leave·join을 방송한다', () => {
    // command6.c:298-308 — 출발 방 방송 → 점유 이동
    const { result, deps, exit, source } = goMove({}, 1000, 0)
    expect(result.ok).toBe(true)
    expect(deps.broadcastLeave).toHaveBeenCalledTimes(1)
    expect(deps.broadcastLeave.mock.calls[0]![2]).toEqual({
      change: 'moved-out',
      mode: 'named',
      exit,
    })
    expect(deps.broadcastJoin).toHaveBeenCalledTimes(1)
    expect(deps.broadcastJoin.mock.calls[0]![2]).toMatchObject({
      change: 'moved-in',
      mode: 'named',
    })
    expect(source.occupants.has('me')).toBe(false)
  })

  it('go 프로필의 출구 없음 문구와 mode', () => {
    // command6.c:103
    const profile = createGoMoveProfile({ now: 0, nextAttackAt: 0, message: fakeMessage() })
    expect(profile.noExitReason).toBe('그런 출구는 없습니다.')
    expect(profile.mode).toBe('named')
  })
})
