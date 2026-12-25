import { describe, it, expect } from 'vitest'
import type { CreatureInstance, ExitEdge, RoomNode } from 'shared'
import { XCLOSD, XINVIS, XLOCKD, XNOSEE, XSECRT } from './door.js'
import { MDINVI, MPGUAR, PDINVI, PFLYSP, PINVIS, PLEVIT } from './hexFlags.js'
import {
  MOVE_GATE_CLASS,
  MOVE_GATE_MALE,
  RONEPL,
  RTHREE,
  RTWOPL,
  XCLIMB,
  XDAYON,
  XDCLIM,
  XFEMAL,
  XFLYSP,
  XMALES,
  XNAKED,
  XNGHTO,
  XPGUAR,
} from './moveGates.js'
import {
  exitFlags,
  flagsHex,
  makeCreature,
  makeExitTo,
  makeRoom,
  NO_FLAGS,
  roomFlags,
} from './roomFixtures.testutil.js'
import {
  checkFleeArrival,
  selectFleeExit,
  type FleeActor,
  type FleeExitInput,
  type FleeRollRng,
} from './flee.js'

/**
 * 도망 순수 계층 — 오라클 command7.c `flee()`의 출구 루프(후보 필터 → 첫 후보에서 비전투 판정 → 출구별
 * 순차 굴림)와 도착 판정(dangling → 레벨 → 정원, class 면제 없음)을 고정한다.
 */

const FIGHTER = 4

// ── 굴림 기록 rng ─────────────────────────────────────────────────────────────

type RecordingRng = { readonly rng: FleeRollRng; readonly calls: Array<[number, number]> }

/** 미리 정한 값을 차례로 반환하고 (min,max) 인자를 기록한다. 시퀀스를 넘기면 throw한다. */
function scriptedRng(values: readonly number[]): RecordingRng {
  const calls: Array<[number, number]> = []
  const rng: FleeRollRng = (min, max) => {
    const v = values[calls.length]
    if (v === undefined) throw new Error(`scriptedRng 시퀀스 소진: ${values.length}개 초과 호출`)
    calls.push([min, max])
    return v
  }
  return { rng, calls }
}

// ── 픽스처 ────────────────────────────────────────────────────────────────────

// dexterity 10 → bonusOf=0 → 임계 65(roll 64 성공·65 실패).
const actor: FleeActor = {
  characterId: 'me',
  class: FIGHTER,
  flags: NO_FLAGS,
  gender: undefined,
  carriedWeight: 0,
  dexterity: 10,
}

function withActor(over: Partial<FleeActor>): FleeActor {
  return { ...actor, ...over }
}

// 이동자를 적대하는 몬스터 — 출발 방에 두면 전투 중이다.
const attacker: CreatureInstance = makeCreature('m-orc', '오크', { enemies: ['me'] })

function guard(name: string, ...bits: number[]): CreatureInstance {
  return makeCreature(`m-${name}`, name, { flags: flagsHex(MPGUAR, ...bits) })
}

function exitWith(name: string, ...bits: number[]): ExitEdge {
  return makeExitTo(name, 200, exitFlags(...bits))
}

/** 전투 중인 출발 방. 출구 목록과 추가 몬스터를 받는다. */
function fightingRoom(exits: ExitEdge[], extra: CreatureInstance[] = []): RoomNode {
  return makeRoom({ exits, creatures: [attacker, ...extra] })
}

function input(sourceRoom: RoomNode, over: Partial<FleeExitInput> = {}): FleeExitInput {
  return { sourceRoom, actor, currentHour: 12, ...over }
}

/** 선택 결과를 출구 이름으로 줄인다. 선택이 아니면 결과 kind다. */
function nameOf(result: ReturnType<typeof selectFleeExit>): string {
  return result.kind === 'chosen' ? result.exit.name : result.kind
}

/** 첫 굴림을 성공(1)시키고 선택된 출구 이름을 반환한다. 후보가 없으면 'failed'다. */
function chosenName(sourceRoom: RoomNode, over: Partial<FleeExitInput> = {}): string {
  return nameOf(selectFleeExit(input(sourceRoom, over), scriptedRng([1, 1, 1, 1]).rng))
}

// ── 후보 필터 (G3a) ───────────────────────────────────────────────────────────

describe('selectFleeExit — 후보 필터 (G3a)', () => {
  it.each([
    ['XCLOSD', XCLOSD],
    ['XINVIS', XINVIS],
    ['XSECRT', XSECRT],
    ['XNOSEE', XNOSEE],
  ])('%s 출구는 건너뛰고 다음 출구를 고른다', (_label, bit) => {
    const room = fightingRoom([exitWith('막힘', bit), exitWith('남')])
    expect(chosenName(room)).toBe('남')
  })

  it('XINVIS 출구는 이동자에게 PDINVI가 있으면 후보다', () => {
    const room = fightingRoom([exitWith('숨은문', XINVIS), exitWith('남')])
    expect(chosenName(room, { actor: withActor({ flags: flagsHex(PDINVI) }) })).toBe('숨은문')
  })

  it('XNGHTO 출구는 t=7·19에서 건너뛰고 t=6·20에서 후보다', () => {
    const room = fightingRoom([exitWith('밤길', XNGHTO), exitWith('남')])
    expect(chosenName(room, { currentHour: 7 })).toBe('남')
    expect(chosenName(room, { currentHour: 19 })).toBe('남')
    expect(chosenName(room, { currentHour: 6 })).toBe('밤길')
    expect(chosenName(room, { currentHour: 20 })).toBe('밤길')
  })

  it('XDAYON 출구는 t=5·21에서 건너뛰고 t=6·20에서 후보다', () => {
    const room = fightingRoom([exitWith('낮길', XDAYON), exitWith('남')])
    expect(chosenName(room, { currentHour: 5 })).toBe('남')
    expect(chosenName(room, { currentHour: 21 })).toBe('남')
    expect(chosenName(room, { currentHour: 6 })).toBe('낮길')
    expect(chosenName(room, { currentHour: 20 })).toBe('낮길')
  })

  it('경비 출구(XPGUAR)는 출발 방 MPGUAR 몬스터가 있고 PINVIS 없고 class < CARETAKER면 건너뛴다', () => {
    const room = fightingRoom([exitWith('관문', XPGUAR), exitWith('남')], [guard('문지기')])
    expect(chosenName(room)).toBe('남')
  })

  it('경비 출구는 이동자에게 PINVIS가 있으면 MDINVI 몬스터라도 후보다(오라클 flee에 MDINVI 분기 없음)', () => {
    const room = fightingRoom([exitWith('관문', XPGUAR), exitWith('남')], [guard('문지기', MDINVI)])
    expect(chosenName(room, { actor: withActor({ flags: flagsHex(PINVIS) }) })).toBe('관문')
  })

  it('경비 출구는 class = CARETAKER면 후보다', () => {
    const room = fightingRoom([exitWith('관문', XPGUAR), exitWith('남')], [guard('문지기')])
    expect(chosenName(room, { actor: withActor({ class: MOVE_GATE_CLASS.CARETAKER }) })).toBe(
      '관문',
    )
  })

  it('XPGUAR 출구라도 MPGUAR 몬스터가 없으면 후보다', () => {
    const room = fightingRoom([exitWith('관문', XPGUAR), exitWith('남')])
    expect(chosenName(room)).toBe('관문')
  })

  it('MPGUAR 몬스터가 있어도 XPGUAR 없는 출구는 후보다', () => {
    const room = fightingRoom([exitWith('북'), exitWith('남')], [guard('문지기')])
    expect(chosenName(room)).toBe('북')
  })

  it('XLOCKD만 켜지고 XCLOSD가 꺼진 출구는 오라클 필터 목록에 없으므로 후보다', () => {
    const room = fightingRoom([exitWith('잠긴문', XLOCKD), exitWith('남')])
    expect(chosenName(room)).toBe('잠긴문')
  })

  it('대상 방이 없는(dangling) 출구도 후보에서 빼지 않는다(D16, 해석은 호출자)', () => {
    const dangling = makeExitTo('허공', 999_999)
    const room = fightingRoom([dangling, exitWith('남')])
    const result = selectFleeExit(input(room), scriptedRng([1]).rng)
    expect(result).toEqual({ kind: 'chosen', exit: dangling })
  })
})

// ── 후보 필터: 등반·무소지·성별·비행 (command7.c:41-47) ─────────────────────────
// 다층 guard: 출구는 검증 대상 비트 하나만 켜고(XCLOSD 없음), 전투 중인 방·currentHour 12·경비 몬스터 없음으로
// 앞선 필터를 모두 통과시킨다. 거르면 '남', 통과하면 '특수'가 선택된다.

describe('selectFleeExit — 등반·무소지·성별·비행 필터', () => {
  /** `[특수(bit), 남]` 전투 방에서 actor override로 고른 출구 이름. */
  function pick(bit: number, over: Partial<FleeActor> = {}): string {
    const room = fightingRoom([exitWith('특수', bit), exitWith('남')])
    return chosenName(room, { actor: withActor(over) })
  }

  it.each([
    ['XCLIMB', XCLIMB],
    ['XDCLIM', XDCLIM],
  ])('%s 출구는 PLEVIT 없으면 건너뛰고, PLEVIT 있으면 후보다', (_label, bit) => {
    expect(pick(bit)).toBe('남')
    expect(pick(bit, { flags: flagsHex(PLEVIT) })).toBe('특수')
  })

  it('XNAKED 출구는 소지 무게가 있으면 건너뛰고, 0이면 후보다', () => {
    expect(pick(XNAKED, { carriedWeight: 1 })).toBe('남')
    expect(pick(XNAKED, { carriedWeight: 0 })).toBe('특수')
  })

  it('XFEMAL 출구는 남성이면 건너뛰고, 여성·미설정이면 후보다', () => {
    expect(pick(XFEMAL, { gender: MOVE_GATE_MALE })).toBe('남')
    expect(pick(XFEMAL, { gender: 2 })).toBe('특수')
    expect(pick(XFEMAL, { gender: undefined })).toBe('특수')
  })

  it('XMALES 출구는 남성이 아니면(여성·미설정) 건너뛰고, 남성이면 후보다', () => {
    expect(pick(XMALES, { gender: 2 })).toBe('남')
    expect(pick(XMALES, { gender: undefined })).toBe('남')
    expect(pick(XMALES, { gender: MOVE_GATE_MALE })).toBe('특수')
  })

  it('XFLYSP 출구는 PFLYSP 없으면 건너뛰고, PFLYSP 있으면 후보다', () => {
    expect(pick(XFLYSP)).toBe('남')
    expect(pick(XFLYSP, { flags: flagsHex(PFLYSP) })).toBe('특수')
  })

  it('유일한 출구가 걸러지면 전투 중이어도 failed이고 굴림이 0회다', () => {
    const room = fightingRoom([exitWith('하늘길', XFLYSP)])
    const { rng, calls } = scriptedRng([])
    expect(selectFleeExit(input(room), rng)).toEqual({ kind: 'failed' })
    expect(calls).toHaveLength(0)
  })

  it('걸러진 출구는 굴리지 않는다 — [XFLYSP, 남]에서 굴림 1회로 남을 고른다', () => {
    const room = fightingRoom([exitWith('하늘길', XFLYSP), exitWith('남')])
    const { rng, calls } = scriptedRng([1, 100])
    // 호출 수는 필터 유무와 무관하게 1회다 — 필터 회귀는 이름 단언('하늘길'이 아님)이 잡는다.
    expect(nameOf(selectFleeExit(input(room), rng))).toBe('남')
    expect(calls).toHaveLength(1)
  })
})

// ── 비전투 판정 (D4) ──────────────────────────────────────────────────────────

describe('selectFleeExit — 비전투 판정 (D4)', () => {
  it('첫 후보가 있고 전투 중이 아니면 not-fighting이고 굴림이 0회다', () => {
    const room = makeRoom({ exits: [exitWith('북')] })
    const { rng, calls } = scriptedRng([])
    expect(selectFleeExit(input(room), rng)).toEqual({ kind: 'not-fighting' })
    expect(calls).toHaveLength(0)
  })

  it('다른 캐릭터만 적대하는 몬스터는 전투로 보지 않는다', () => {
    const other = makeCreature('m-wolf', '늑대', { enemies: ['other'] })
    const room = makeRoom({ exits: [exitWith('북')], creatures: [other] })
    expect(selectFleeExit(input(room), scriptedRng([]).rng)).toEqual({ kind: 'not-fighting' })
  })

  it('후보가 하나도 없으면 비전투여도 failed이고 굴림이 0회다', () => {
    const room = makeRoom({ exits: [exitWith('닫힌문', XCLOSD)] })
    const { rng, calls } = scriptedRng([])
    expect(selectFleeExit(input(room), rng)).toEqual({ kind: 'failed' })
    expect(calls).toHaveLength(0)
  })

  it('후보가 하나도 없으면 전투 중이어도 failed이고 굴림이 0회다', () => {
    const room = fightingRoom([exitWith('닫힌문', XCLOSD), exitWith('비밀', XSECRT)])
    const { rng, calls } = scriptedRng([])
    expect(selectFleeExit(input(room), rng)).toEqual({ kind: 'failed' })
    expect(calls).toHaveLength(0)
  })

  it('출구가 없는 방은 failed다', () => {
    expect(selectFleeExit(input(fightingRoom([])), scriptedRng([]).rng)).toEqual({
      kind: 'failed',
    })
  })
})

// ── 순차 굴림 (D3) ────────────────────────────────────────────────────────────

describe('selectFleeExit — 출구별 순차 굴림 (D3)', () => {
  it('후보마다 rng(1,100)을 1회 굴리고, 첫 후보 실패·둘째 성공이면 둘째 출구다(굴림 2회)', () => {
    const north = exitWith('북')
    const south = exitWith('남')
    const room = fightingRoom([north, south, exitWith('동')])
    const { rng, calls } = scriptedRng([65, 64])
    expect(selectFleeExit(input(room), rng)).toEqual({ kind: 'chosen', exit: south })
    expect(calls).toEqual([
      [1, 100],
      [1, 100],
    ])
  })

  it('필터에 걸린 출구는 굴리지 않는다(굴림 수 = 지나간 후보 수)', () => {
    const room = fightingRoom([exitWith('닫힘', XCLOSD), exitWith('북'), exitWith('남')])
    const { rng, calls } = scriptedRng([100, 100])
    expect(selectFleeExit(input(room), rng)).toEqual({ kind: 'failed' })
    expect(calls).toHaveLength(2)
  })

  it('모든 굴림이 실패하면 failed이고 굴림 수는 후보 수다', () => {
    const room = fightingRoom([exitWith('북'), exitWith('남'), exitWith('동')])
    const { rng, calls } = scriptedRng([65, 99, 100])
    expect(selectFleeExit(input(room), rng)).toEqual({ kind: 'failed' })
    expect(calls).toHaveLength(3)
  })

  it('dex 경계(bonusOf=0, dex 10): roll 64는 성공, 65는 실패다', () => {
    const room = fightingRoom([exitWith('북')])
    expect(selectFleeExit(input(room), scriptedRng([64]).rng).kind).toBe('chosen')
    expect(selectFleeExit(input(room), scriptedRng([65]).rng).kind).toBe('failed')
  })

  it('dex 경계(bonusOf=3, dex 20): roll 79는 성공, 80은 실패다', () => {
    const room = fightingRoom([exitWith('북')])
    const nimble = { actor: withActor({ dexterity: 20 }) }
    expect(selectFleeExit(input(room, nimble), scriptedRng([79]).rng).kind).toBe('chosen')
    expect(selectFleeExit(input(room, nimble), scriptedRng([80]).rng).kind).toBe('failed')
  })

  it('dex 경계(bonusOf=-4, dex 0): roll 44는 성공, 45는 실패다', () => {
    const room = fightingRoom([exitWith('북')])
    const clumsy = { actor: withActor({ dexterity: 0 }) }
    expect(selectFleeExit(input(room, clumsy), scriptedRng([44]).rng).kind).toBe('chosen')
    expect(selectFleeExit(input(room, clumsy), scriptedRng([45]).rng).kind).toBe('failed')
  })
})

// ── 순수성 ────────────────────────────────────────────────────────────────────

describe('selectFleeExit — 입력 불변', () => {
  it('호출 전후 출발 방 exits·몬스터 enemies가 같다', () => {
    const exits = [exitWith('닫힘', XCLOSD), exitWith('관문', XPGUAR), exitWith('남')]
    const room = fightingRoom(exits, [guard('문지기')])
    const exitsBefore = structuredClone(room.exits)
    const enemiesBefore = room.creatures.map((creature) => [...creature.enemies])

    selectFleeExit(input(room), scriptedRng([1]).rng)

    expect(room.exits).toEqual(exitsBefore)
    expect(room.creatures.map((creature) => creature.enemies)).toEqual(enemiesBefore)
  })
})

// ── 도착 판정 (D13·D16) ───────────────────────────────────────────────────────

describe('checkFleeArrival — dangling → 레벨 → 정원', () => {
  const BOUNCE_LEVEL = '어떤 힘에 의해 다시 되돌아 왔습니다.'
  const BOUNCE_FULL = '도망갈려는 방의 정원이 가득 찼습니다!'

  function target(over: Partial<RoomNode> = {}): RoomNode {
    return makeRoom({ roomId: 200, ...over })
  }

  it('대상 방이 undefined면 "그쪽으로 지도가 없습니다"다(D16)', () => {
    expect(checkFleeArrival(undefined, 10)).toEqual({
      ok: false,
      reason: '그쪽으로 지도가 없습니다',
    })
  })

  it('lolevel > level이면 되돌아온다(마침표 포함 원문). level = lolevel이면 통과한다', () => {
    expect(checkFleeArrival(target({ lolevel: 11 }), 10)).toEqual({
      ok: false,
      reason: BOUNCE_LEVEL,
    })
    expect(checkFleeArrival(target({ lolevel: 11 }), 11).ok).toBe(true)
  })

  it('hilevel > 0 && level > hilevel이면 되돌아온다. level = hilevel이면 통과한다', () => {
    expect(checkFleeArrival(target({ hilevel: 20 }), 21)).toEqual({
      ok: false,
      reason: BOUNCE_LEVEL,
    })
    expect(checkFleeArrival(target({ hilevel: 20 }), 20).ok).toBe(true)
  })

  it('hilevel 0(또는 미지정)이면 level과 무관하게 통과한다', () => {
    expect(checkFleeArrival(target({ hilevel: 0 }), 999).ok).toBe(true)
    expect(checkFleeArrival(target(), 999).ok).toBe(true)
  })

  it('class 면제가 없다 — 판정 입력이 (방, level) 둘뿐이라 CARETAKER·SUB_DM도 거부된다(D13)', () => {
    // 이동 레벨 게이트는 class ≥ INVINCIBLE·CARETAKER를 면제하지만 오라클 flee는 class를 보지 않는다.
    // checkFleeArrival 시그니처에 class가 없음을 고정해, 면제 분기가 끼어들 자리가 없음을 단언한다.
    expect(checkFleeArrival.length).toBe(2)
    expect(checkFleeArrival(target({ lolevel: 50 }), 10)).toEqual({
      ok: false,
      reason: BOUNCE_LEVEL,
    })
    expect(checkFleeArrival(target({ hilevel: 20 }), 21)).toEqual({
      ok: false,
      reason: BOUNCE_LEVEL,
    })
  })

  it.each([
    ['RONEPL', RONEPL, 1],
    ['RTWOPL', RTWOPL, 2],
    ['RTHREE', RTHREE, 3],
  ])('%s 방이 %i명 이상이면 정원 문구로 되돌아온다', (_label, bit, count) => {
    const occupants = new Set(Array.from({ length: count }, (_, i) => `p${i}`))
    expect(checkFleeArrival(target({ flags: roomFlags(bit), occupants }), 10)).toEqual({
      ok: false,
      reason: BOUNCE_FULL,
    })
    const fewer = new Set(Array.from({ length: count - 1 }, (_, i) => `p${i}`))
    expect(checkFleeArrival(target({ flags: roomFlags(bit), occupants: fewer }), 10).ok).toBe(true)
  })

  it('레벨과 정원에 함께 걸리면 레벨 문구가 나온다', () => {
    const room = target({ lolevel: 50, flags: roomFlags(RONEPL), occupants: new Set(['p0']) })
    expect(checkFleeArrival(room, 10)).toEqual({ ok: false, reason: BOUNCE_LEVEL })
  })

  it('걸리지 않으면 {ok:true, room}이다', () => {
    const room = target({ lolevel: 5, hilevel: 30 })
    expect(checkFleeArrival(room, 10)).toEqual({ ok: true, room })
  })
})
