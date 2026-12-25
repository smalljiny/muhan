import { describe, it, expect } from 'vitest'
import type { CreatureInstance, ExitEdge, RoomNode } from 'shared'
import { setFlag } from './door.js'
import { MDINVI, MPGUAR, PFLYSP, PINVIS, PSILNC } from './hexFlags.js'
import { flagsHex, makeCreature, NO_FLAGS } from './roomFixtures.testutil.js'
import {
  CARETAKER as COMBAT_CARETAKER,
  DM as COMBAT_DM,
  FIGHTER,
  INVINCIBLE as COMBAT_INVINCIBLE,
  SUB_DM as COMBAT_SUB_DM,
} from '../combat/constants.js'
import { MALE as ITEMS_MALE } from '../items/flags.js'
import {
  evaluateDepartureGates,
  evaluateDestinationGates,
  danglingGate,
  lockedGate,
  closedGate,
  timeGate,
  capacityGate,
  combatGate,
  guardGate,
  levelGate,
  silenceGate,
  flightGate,
  genderGate,
  nakedGate,
  isFightingInRoom,
  isTimeBlocked,
  isRoomFull,
  MOVE_GATE_ORDER,
  MOVE_DEPARTURE_GATE_ORDER,
  MOVE_DESTINATION_GATE_ORDER,
  MOVE_GATE_CLASS,
  XPGUAR,
  XNGHTO,
  XDAYON,
  XFLYSP,
  XNAKED,
  XFEMAL,
  XMALES,
  MOVE_GATE_MALE,
  RONEPL,
  RTWOPL,
  RTHREE,
  type MoveGateActor,
  type MoveGateInput,
  type MoveGateResult,
} from './moveGates.js'

// 출발 측 → 목적지 측을 잇는 전체 게이트 평가. tryMove는 두 절반 사이에 은신 단계(14)를 두지만,
// 게이트 거부 판정만 보는 아래 케이스는 두 절반을 이어 평가하면 된다.
function evaluateMoveGates(input: MoveGateInput): MoveGateResult {
  const departure = evaluateDepartureGates(input)
  return departure.ok ? evaluateDestinationGates(input) : departure
}

// ── 테스트 픽스처 팩토리 ──────────────────────────────────────────────────────

// 출구 엣지(4바이트=32비트 flags). 주어진 비트만 세팅한 나머지 중립 출구.
function makeExit(bits: number[]): ExitEdge {
  const flags = [0, 0, 0, 0]
  for (const bit of bits) setFlag(flags, bit)
  return { name: '문', targetRoomId: 100, flags, key: 0, ltime: 0, interval: 60 }
}

// 대상 방(8바이트=64비트 flags). occupantCount 명의 가짜 점유자를 채운다.
function makeRoom(bits: number[], occupantCount: number): RoomNode {
  const flags = [0, 0, 0, 0, 0, 0, 0, 0]
  for (const bit of bits) setFlag(flags, bit)
  const occupants = new Set<string>()
  for (let i = 0; i < occupantCount; i += 1) occupants.add(`c${i}`)
  return {
    roomId: 100,
    name: '방',
    shortDesc: '',
    longDesc: '',
    exits: [],
    items: [],
    flags,
    occupants,
    creatures: [],
    permMon: [],
    random: [],
    traffic: 0,
  }
}

// 중립 이동자 — level 10·FIGHTER·플래그 없음·남성(1)·소지 무게 0·패거리 없음(0). 필드를 바꾸는 케이스는 withActor로 덮어쓴다.
const actor: MoveGateActor = {
  characterId: 'me',
  level: 10,
  class: FIGHTER,
  flags: NO_FLAGS,
  gender: 1,
  carriedWeight: 0,
  familyId: 0,
  houseId: 0,
  isInvitedTo: () => false,
}

// 모든 강제 게이트를 통과하는 중립 입력. 각 리젝트 케이스는 이 위에 한 게이트만 토글한다
// (다층 guard 원칙 — 검증 대상 이전 게이트를 모두 통과시킨다).
function baseInput(over: Partial<MoveGateInput> = {}): MoveGateInput {
  return {
    exit: makeExit([]),
    sourceRoom: makeRoom([], 0),
    targetRoom: makeRoom([], 0),
    actor,
    currentHour: 12,
    ...over,
  }
}

// 이동자 필드 일부만 바꾼 actor.
function withActor(over: Partial<MoveGateActor>): MoveGateActor {
  return { ...actor, ...over }
}

// 몬스터 픽스처 — 게이트가 읽는 name·enemies·flags만 의미가 있다.
function makeMonster(
  name: string,
  over: { enemies?: string[]; flags?: string } = {},
): CreatureInstance {
  return makeCreature(`m-${name}`, name, {
    enemies: over.enemies ?? [],
    flags: over.flags ?? NO_FLAGS,
  })
}

// 몬스터를 둔 출발 방.
function sourceWith(...creatures: CreatureInstance[]): RoomNode {
  return { ...makeRoom([], 0), creatures }
}

// lolevel·hilevel을 지정한 도착 방.
function targetWithLevels(lolevel: number, hilevel: number): RoomNode {
  return { ...makeRoom([], 0), lolevel, hilevel }
}

// ── 게이트 검사 전체: 중립 입력 통과 ───────────────────────────────────────────────

describe('evaluateMoveGates — 중립 입력', () => {
  it('강제 게이트에 걸리지 않는 입력은 통과한다', () => {
    expect(evaluateMoveGates(baseInput())).toEqual({ ok: true })
  })
})

// ── 강제 게이트: dangling ─────────────────────────────────────────────────────

describe('dangling 게이트 (1b)', () => {
  it('targetRoom이 undefined면 거부한다', () => {
    const result = evaluateMoveGates(baseInput({ targetRoom: undefined }))
    expect(result).toEqual({ ok: false, reason: '그쪽으로 지도가 없습니다' })
  })

  it('targetRoom이 있으면 통과한다', () => {
    expect(danglingGate(baseInput())).toEqual({ ok: true })
  })
})

// ── 강제 게이트: XLOCKD / XCLOSD ──────────────────────────────────────────────

describe('XLOCKD 게이트 (4)', () => {
  it('잠긴 출구는 거부한다', () => {
    const result = evaluateMoveGates(baseInput({ exit: makeExit([2]) }))
    expect(result).toEqual({ ok: false, reason: '문이 잠겨 있습니다' })
  })

  it('잠기지 않은 출구는 통과한다', () => {
    expect(lockedGate(baseInput())).toEqual({ ok: true })
  })
})

describe('XCLOSD 게이트 (5)', () => {
  it('닫힌 출구는 거부한다', () => {
    const result = evaluateMoveGates(baseInput({ exit: makeExit([3]) }))
    expect(result).toEqual({ ok: false, reason: '문이 닫혀 있습니다' })
  })

  it('닫히지 않은 출구는 통과한다', () => {
    expect(closedGate(baseInput())).toEqual({ ok: true })
  })
})

// ── 강제 게이트: 시간 (XNGHTO / XDAYON) ───────────────────────────────────────

describe('시간 게이트 — XNGHTO 야간전용 (7)', () => {
  const nightExit = () => makeExit([XNGHTO])

  it.each([
    [6, true],
    [7, false],
    [19, false],
    [20, true],
  ])('currentHour=%i → ok=%s', (hour, ok) => {
    const result = timeGate(baseInput({ exit: nightExit(), currentHour: hour }))
    expect(result.ok).toBe(ok)
  })

  it('낮 시간(t=7..19)에 거부 사유를 반환한다', () => {
    const result = evaluateMoveGates(baseInput({ exit: nightExit(), currentHour: 12 }))
    expect(result).toEqual({ ok: false, reason: '그 출구는 밤에만 열려 있습니다' })
  })
})

describe('시간 게이트 — XDAYON 주간전용 (8)', () => {
  const dayExit = () => makeExit([XDAYON])

  it.each([
    [5, false],
    [6, true],
    [20, true],
    [21, false],
  ])('currentHour=%i → ok=%s', (hour, ok) => {
    const result = timeGate(baseInput({ exit: dayExit(), currentHour: hour }))
    expect(result.ok).toBe(ok)
  })

  it('밤 시간(t<=5 또는 t>=21)에 거부 사유를 반환한다', () => {
    const result = evaluateMoveGates(baseInput({ exit: dayExit(), currentHour: 23 }))
    expect(result).toEqual({ ok: false, reason: '그 출구는 밤에는 닫혀 있습니다' })
  })
})

// ── 강제 게이트: 정원 (RONEPL / RTWOPL / RTHREE) ──────────────────────────────

describe('정원 게이트 (17)', () => {
  const OVER = { ok: false, reason: '그 방에 있는 사용자가 너무 많습니다' }

  it('RONEPL: 점유자 0명 통과, 1명 이상 거부', () => {
    expect(evaluateMoveGates(baseInput({ targetRoom: makeRoom([RONEPL], 0) }))).toEqual({
      ok: true,
    })
    expect(evaluateMoveGates(baseInput({ targetRoom: makeRoom([RONEPL], 1) }))).toEqual(OVER)
  })

  it('RTWOPL: 점유자 1명 이하 통과, 2명 이상 거부', () => {
    expect(evaluateMoveGates(baseInput({ targetRoom: makeRoom([RTWOPL], 1) }))).toEqual({
      ok: true,
    })
    expect(evaluateMoveGates(baseInput({ targetRoom: makeRoom([RTWOPL], 2) }))).toEqual(OVER)
  })

  it('RTHREE: 점유자 2명 이하 통과, 3명 이상 거부', () => {
    expect(evaluateMoveGates(baseInput({ targetRoom: makeRoom([RTHREE], 2) }))).toEqual({
      ok: true,
    })
    expect(evaluateMoveGates(baseInput({ targetRoom: makeRoom([RTHREE], 3) }))).toEqual(OVER)
  })

  it('정원 플래그 없는 방은 점유자가 많아도 통과한다', () => {
    expect(capacityGate(baseInput({ targetRoom: makeRoom([], 9) }))).toEqual({ ok: true })
  })

  it('targetRoom이 undefined면 방어적으로 통과한다(dangling이 선행 거부하므로 도달 불가 경로)', () => {
    expect(capacityGate(baseInput({ targetRoom: undefined }))).toEqual({ ok: true })
  })
})

// ── 강제 게이트: 전투 (3) ─────────────────────────────────────────────────────

describe('전투 게이트 (3)', () => {
  const FIGHTING = { ok: false, reason: '싸우는 중에는 이동할 수 없습니다' }

  it('출발 방 몬스터의 enemies에 이동자가 있으면 거부한다', () => {
    const sourceRoom = sourceWith(makeMonster('오크', { enemies: ['me'] }))
    expect(evaluateMoveGates(baseInput({ sourceRoom }))).toEqual(FIGHTING)
  })

  it('다른 id만 적대하면 통과한다', () => {
    const sourceRoom = sourceWith(makeMonster('오크', { enemies: ['other'] }))
    expect(evaluateMoveGates(baseInput({ sourceRoom }))).toEqual({ ok: true })
  })

  it('enemies가 비면 통과한다', () => {
    expect(combatGate(baseInput({ sourceRoom: sourceWith(makeMonster('오크')) }))).toEqual({
      ok: true,
    })
  })

  it('둘째 몬스터만 적대여도 거부한다', () => {
    const sourceRoom = sourceWith(
      makeMonster('쥐'),
      makeMonster('오크', { enemies: ['other', 'me'] }),
    )
    expect(combatGate(baseInput({ sourceRoom }))).toEqual(FIGHTING)
  })

  it('isFightingInRoom은 방 몬스터 중 하나라도 적대하면 true다', () => {
    expect(isFightingInRoom(sourceWith(), 'me')).toBe(false)
    expect(isFightingInRoom(sourceWith(makeMonster('쥐', { enemies: ['x'] })), 'me')).toBe(false)
    expect(
      isFightingInRoom(
        sourceWith(makeMonster('쥐'), makeMonster('오크', { enemies: ['me'] })),
        'me',
      ),
    ).toBe(true)
  })
})

// ── 강제 게이트: 경비 (9) ─────────────────────────────────────────────────────

describe('경비 게이트 (9)', () => {
  const guardExit = () => makeExit([XPGUAR])
  const guard = (name: string, ...extra: number[]) =>
    makeMonster(name, { flags: flagsHex(MPGUAR, ...extra) })
  const blocked = (subject: string) => ({ ok: false, reason: `${subject} 당신의 길을 막습니다` })
  const invisible = flagsHex(PINVIS)

  it('XPGUAR 출구 + MPGUAR 몬스터 + PINVIS 없음 + class < SUB_DM이면 거부한다', () => {
    const input = baseInput({ exit: guardExit(), sourceRoom: sourceWith(guard('문지기')) })
    expect(evaluateMoveGates(input)).toEqual(blocked('문지기가'))
  })

  it('PINVIS 있음 + MDINVI 없는 몬스터면 통과한다', () => {
    const input = baseInput({
      exit: guardExit(),
      sourceRoom: sourceWith(guard('문지기')),
      actor: withActor({ flags: invisible }),
    })
    expect(guardGate(input)).toEqual({ ok: true })
  })

  it('PINVIS 있음 + MDINVI 몬스터면 거부한다', () => {
    const input = baseInput({
      exit: guardExit(),
      sourceRoom: sourceWith(guard('문지기', MDINVI)),
      actor: withActor({ flags: invisible }),
    })
    expect(guardGate(input)).toEqual(blocked('문지기가'))
  })

  it('PINVIS 없음 + MDINVI 몬스터면 거부한다', () => {
    const input = baseInput({ exit: guardExit(), sourceRoom: sourceWith(guard('문지기', MDINVI)) })
    expect(guardGate(input)).toEqual(blocked('문지기가'))
  })

  it('class = SUB_DM이면 PINVIS 없음·MDINVI 있음 모두 통과하고, SUB_DM-1은 거부한다', () => {
    const sourceRoom = sourceWith(guard('문지기', MDINVI))
    const at = (cls: number) =>
      guardGate(baseInput({ exit: guardExit(), sourceRoom, actor: withActor({ class: cls }) }))
    expect(at(COMBAT_SUB_DM)).toEqual({ ok: true })
    expect(at(COMBAT_SUB_DM - 1)).toEqual(blocked('문지기가'))
    const plain = guardGate(
      baseInput({
        exit: guardExit(),
        sourceRoom: sourceWith(guard('문지기')),
        actor: withActor({ class: COMBAT_SUB_DM }),
      }),
    )
    expect(plain).toEqual({ ok: true })
  })

  it('XPGUAR 없는 출구는 MPGUAR 몬스터가 있어도 통과한다', () => {
    expect(guardGate(baseInput({ sourceRoom: sourceWith(guard('문지기')) }))).toEqual({ ok: true })
  })

  it('MPGUAR 없는 몬스터는 XPGUAR 출구에서도 막지 않는다', () => {
    const input = baseInput({ exit: guardExit(), sourceRoom: sourceWith(makeMonster('쥐')) })
    expect(guardGate(input)).toEqual({ ok: true })
  })

  it('경비 몬스터가 둘이고 PINVIS 없음이면 첫 MPGUAR 몬스터 이름이 나온다', () => {
    const sourceRoom = sourceWith(makeMonster('쥐'), guard('갑'), guard('을', MDINVI))
    expect(guardGate(baseInput({ exit: guardExit(), sourceRoom }))).toEqual(blocked('갑이'))
  })

  it('경비 몬스터가 둘이고 PINVIS 있음이면 MDINVI가 있는 첫 MPGUAR 몬스터 이름이 나온다', () => {
    const sourceRoom = sourceWith(guard('갑'), guard('을', MDINVI), guard('병', MDINVI))
    const input = baseInput({
      exit: guardExit(),
      sourceRoom,
      actor: withActor({ flags: invisible }),
    })
    expect(guardGate(input)).toEqual(blocked('을이'))
  })
})

// ── 강제 게이트: 레벨 (15·16) ─────────────────────────────────────────────────

describe('레벨 게이트 (15·16)', () => {
  const LOW = { ok: false, reason: '레벨 11 이상이어야 그 곳으로 갈 수 있습니다' }
  const HIGH = { ok: false, reason: '그곳으로 갈려면 레벨 20이하여야만 합니다' }
  const at = (targetRoom: RoomNode, over: Partial<MoveGateActor>) =>
    evaluateMoveGates(baseInput({ targetRoom, actor: withActor(over) }))

  it('lolevel 11·level 10이면 거부하고 level 11은 통과한다(경계)', () => {
    expect(at(targetWithLevels(11, 0), { level: 10 })).toEqual(LOW)
    expect(at(targetWithLevels(11, 0), { level: 11 })).toEqual({ ok: true })
  })

  it('class = INVINCIBLE이면 lolevel을 면제하고 INVINCIBLE-1은 거부한다', () => {
    expect(at(targetWithLevels(11, 0), { level: 10, class: COMBAT_INVINCIBLE })).toEqual({
      ok: true,
    })
    expect(at(targetWithLevels(11, 0), { level: 10, class: COMBAT_INVINCIBLE - 1 })).toEqual(LOW)
  })

  it('hilevel 20·level 21이면 거부하고 level 20은 통과한다(경계)', () => {
    expect(at(targetWithLevels(0, 20), { level: 21 })).toEqual(HIGH)
    expect(at(targetWithLevels(0, 20), { level: 20 })).toEqual({ ok: true })
  })

  it('class = CARETAKER이면 hilevel을 면제하고 CARETAKER-1은 거부한다', () => {
    expect(at(targetWithLevels(0, 20), { level: 21, class: COMBAT_CARETAKER })).toEqual({
      ok: true,
    })
    expect(at(targetWithLevels(0, 20), { level: 21, class: COMBAT_CARETAKER - 1 })).toEqual(HIGH)
  })

  it('hilevel 0이면 level과 무관하게 통과한다', () => {
    expect(at(targetWithLevels(0, 0), { level: 999 })).toEqual({ ok: true })
  })

  it('lolevel·hilevel 미지정 방은 제한 없음으로 통과한다', () => {
    expect(levelGate(baseInput({ actor: withActor({ level: 0 }) }))).toEqual({ ok: true })
    expect(levelGate(baseInput({ actor: withActor({ level: 999 }) }))).toEqual({ ok: true })
  })

  it('targetRoom이 undefined면 방어적으로 통과한다(dangling이 선행 거부)', () => {
    expect(levelGate(baseInput({ targetRoom: undefined }))).toEqual({ ok: true })
  })
})

// ── class 상수 일치 (P2) ──────────────────────────────────────────────────────

describe('이동 게이트 class 상수', () => {
  it('world 로컬 상수가 combat/constants.ts 값과 같다', () => {
    expect(MOVE_GATE_CLASS).toEqual({
      INVINCIBLE: COMBAT_INVINCIBLE,
      CARETAKER: COMBAT_CARETAKER,
      SUB_DM: COMBAT_SUB_DM,
      DM: COMBAT_DM,
    })
  })
})

describe('침묵 게이트 (2)', () => {
  it('이동자에 PSILNC가 있으면 거부한다(command2.c:362)', () => {
    expect(silenceGate(baseInput({ actor: withActor({ flags: flagsHex(PSILNC) }) }))).toEqual({
      ok: false,
      reason: '당신은 움직일수 없습니다',
    })
  })

  it('PSILNC가 없으면 통과한다', () => {
    expect(silenceGate(baseInput())).toEqual({ ok: true })
  })
})

describe('비행 게이트 (6)', () => {
  it('XFLYSP는 출구 비트 11이다(mtype.h:540)', () => {
    expect(XFLYSP).toBe(11)
  })

  it('XFLYSP 출구에서 PFLYSP가 없으면 거부한다(command2.c:395)', () => {
    expect(flightGate(baseInput({ exit: makeExit([XFLYSP]) }))).toEqual({
      ok: false,
      reason: '그 쪽으로는 날아서 가야 될것 같군요',
    })
  })

  it('XFLYSP 출구라도 PFLYSP가 있으면 통과한다', () => {
    expect(
      flightGate(
        baseInput({ exit: makeExit([XFLYSP]), actor: withActor({ flags: flagsHex(PFLYSP) }) }),
      ),
    ).toEqual({ ok: true })
  })

  it('XFLYSP 없는 출구는 PFLYSP가 없어도 통과한다', () => {
    expect(flightGate(baseInput())).toEqual({ ok: true })
  })
})

describe('성별 게이트 (10·11)', () => {
  const femaleOnly = '여성만 들어갈수 있습니다. 여탕인가~~'
  const maleOnly = '남성만 들어갈수 있습니다'
  const at = (bit: number, gender: number | undefined) =>
    genderGate(baseInput({ exit: makeExit([bit]), actor: withActor({ gender }) }))

  it('XFEMAL은 출구 비트 12, XMALES는 13이다(mtype.h)', () => {
    expect(XFEMAL).toBe(12)
    expect(XMALES).toBe(13)
  })

  it('남성 로컬 상수가 items/flags.ts의 MALE과 같다', () => {
    expect(MOVE_GATE_MALE).toBe(ITEMS_MALE)
  })

  it('XFEMAL 출구에서 남성이면 거부한다(command2.c:428, 문구 그대로)', () => {
    expect(at(XFEMAL, 1)).toEqual({ ok: false, reason: femaleOnly })
  })

  it('XFEMAL 출구에서 여성·성별 미설정이면 통과한다', () => {
    expect(at(XFEMAL, 2)).toEqual({ ok: true })
    expect(at(XFEMAL, undefined)).toEqual({ ok: true })
  })

  it('XMALES 출구에서 여성·성별 미설정이면 거부한다(command2.c:433)', () => {
    expect(at(XMALES, 2)).toEqual({ ok: false, reason: maleOnly })
    expect(at(XMALES, undefined)).toEqual({ ok: false, reason: maleOnly })
  })

  it('XMALES 출구에서 남성이면 통과한다', () => {
    expect(at(XMALES, 1)).toEqual({ ok: true })
  })

  it('성별 출구가 아니면 성별과 무관하게 통과한다', () => {
    expect(genderGate(baseInput({ actor: withActor({ gender: 2 }) }))).toEqual({ ok: true })
    expect(genderGate(baseInput({ actor: withActor({ gender: undefined }) }))).toEqual({ ok: true })
  })
})

describe('무소지 게이트 (12)', () => {
  it('XNAKED는 출구 비트 7이다(mtype.h)', () => {
    expect(XNAKED).toBe(7)
  })

  it('XNAKED 출구에서 소지 무게가 0보다 크면 거부한다(command2.c:438)', () => {
    expect(
      nakedGate(baseInput({ exit: makeExit([XNAKED]), actor: withActor({ carriedWeight: 1 }) })),
    ).toEqual({ ok: false, reason: '뭘 가지고는 들어갈수 없습니다' })
  })

  it('XNAKED 출구라도 소지 무게가 0이면 통과한다', () => {
    expect(
      nakedGate(baseInput({ exit: makeExit([XNAKED]), actor: withActor({ carriedWeight: 0 }) })),
    ).toEqual({ ok: true })
  })

  it('XNAKED 없는 출구는 소지 무게가 있어도 통과한다', () => {
    expect(nakedGate(baseInput({ actor: withActor({ carriedWeight: 50 }) }))).toEqual({ ok: true })
  })
})

// ── §3.3 순서 검증 ────────────────────────────────────────────────────────────

describe('게이트 검사 순서 (§3.3)', () => {
  it('게이트 순서가 §3.3 표와 일치한다', () => {
    expect(MOVE_GATE_ORDER).toEqual([
      'dangling',
      '침묵',
      '전투',
      'XLOCKD',
      'XCLOSD',
      '비행',
      '시간',
      '경비',
      '성별',
      '무소지',
      '등반',
      '은신',
      '레벨',
      '정원',
      '패거리',
      '패거리전용',
      '결혼',
    ])
  })

  it('dangling과 XLOCKD가 동시 성립하면 dangling이 먼저 거부한다', () => {
    const result = evaluateMoveGates(baseInput({ targetRoom: undefined, exit: makeExit([2]) }))
    expect(result).toEqual({ ok: false, reason: '그쪽으로 지도가 없습니다' })
  })

  it('전투와 XLOCKD가 동시 성립하면 전투(3)가 잠김(4)보다 먼저 거부한다', () => {
    const sourceRoom = sourceWith(makeMonster('오크', { enemies: ['me'] }))
    const result = evaluateMoveGates(baseInput({ sourceRoom, exit: makeExit([2]) }))
    expect(result).toEqual({ ok: false, reason: '싸우는 중에는 이동할 수 없습니다' })
  })

  it('침묵과 전투가 동시 성립하면 침묵(2)이 전투(3)보다 먼저 거부한다', () => {
    const sourceRoom = sourceWith(makeMonster('오크', { enemies: ['me'] }))
    const result = evaluateMoveGates(
      baseInput({ sourceRoom, actor: withActor({ flags: flagsHex(PSILNC) }) }),
    )
    expect(result).toEqual({ ok: false, reason: '당신은 움직일수 없습니다' })
  })

  it('비행과 시간이 동시 성립하면 비행(6)이 시간(7)보다 먼저 거부한다', () => {
    const result = evaluateMoveGates(
      baseInput({ exit: makeExit([XFLYSP, XNGHTO]), currentHour: 12 }),
    )
    expect(result).toEqual({ ok: false, reason: '그 쪽으로는 날아서 가야 될것 같군요' })
  })

  it('경비와 성별이 동시 성립하면 경비(9)가 성별(10·11)보다 먼저 거부한다', () => {
    const sourceRoom = sourceWith(makeMonster('문지기', { flags: flagsHex(MPGUAR) }))
    const result = evaluateMoveGates(
      baseInput({ sourceRoom, exit: makeExit([XPGUAR, XMALES]), actor: withActor({ gender: 2 }) }),
    )
    expect(result).toEqual({ ok: false, reason: '문지기가 당신의 길을 막습니다' })
  })

  it('성별과 무소지가 동시 성립하면 성별(10·11)이 무소지(12)보다 먼저 거부한다', () => {
    const result = evaluateMoveGates(
      baseInput({
        exit: makeExit([XMALES, XNAKED]),
        actor: withActor({ gender: 2, carriedWeight: 5 }),
      }),
    )
    expect(result).toEqual({ ok: false, reason: '남성만 들어갈수 있습니다' })
  })

  it('경비와 레벨이 동시 성립하면 경비(9)가 레벨(15)보다 먼저 거부한다', () => {
    const sourceRoom = sourceWith(makeMonster('문지기', { flags: flagsHex(MPGUAR) }))
    const result = evaluateMoveGates(
      baseInput({ sourceRoom, exit: makeExit([XPGUAR]), targetRoom: targetWithLevels(99, 0) }),
    )
    expect(result).toEqual({ ok: false, reason: '문지기가 당신의 길을 막습니다' })
  })
})

// ── 출발 측·목적지 측 분할 (D9 — 은신 단계 14가 둘 사이에 온다) ───────────────

describe('게이트 분할 (D9)', () => {
  it('출발 측은 dangling~무소지, 목적지 측은 레벨~결혼이다', () => {
    expect(MOVE_DEPARTURE_GATE_ORDER).toEqual([
      'dangling',
      '침묵',
      '전투',
      'XLOCKD',
      'XCLOSD',
      '비행',
      '시간',
      '경비',
      '성별',
      '무소지',
    ])
    expect(MOVE_DESTINATION_GATE_ORDER).toEqual(['레벨', '정원', '패거리', '패거리전용', '결혼'])
  })

  it('전체 순서는 출발 측 뒤 등반·은신 단계, 그 뒤 목적지 측이다', () => {
    expect(MOVE_GATE_ORDER).toEqual([
      ...MOVE_DEPARTURE_GATE_ORDER,
      '등반',
      '은신',
      ...MOVE_DESTINATION_GATE_ORDER,
    ])
  })

  it('출발 측 평가는 목적지 측 거부(레벨·정원)를 보지 않는다', () => {
    expect(evaluateDepartureGates(baseInput({ targetRoom: targetWithLevels(99, 0) }))).toEqual({
      ok: true,
    })
    expect(evaluateDepartureGates(baseInput({ targetRoom: makeRoom([RONEPL], 1) }))).toEqual({
      ok: true,
    })
  })

  it('출발 측 평가는 dangling·잠김을 거부한다', () => {
    expect(evaluateDepartureGates(baseInput({ targetRoom: undefined }))).toEqual({
      ok: false,
      reason: '그쪽으로 지도가 없습니다',
    })
    expect(evaluateDepartureGates(baseInput({ exit: makeExit([2]) }))).toEqual({
      ok: false,
      reason: '문이 잠겨 있습니다',
    })
  })

  it('목적지 측 평가는 출발 측 거부(잠김·전투)를 보지 않는다', () => {
    const sourceRoom = sourceWith(makeMonster('오크', { enemies: ['me'] }))
    expect(evaluateDestinationGates(baseInput({ sourceRoom, exit: makeExit([2]) }))).toEqual({
      ok: true,
    })
  })

  it('목적지 측 평가는 레벨을 거부한다', () => {
    expect(
      evaluateDestinationGates(
        baseInput({ targetRoom: targetWithLevels(11, 0), actor: withActor({ level: 10 }) }),
      ),
    ).toEqual({ ok: false, reason: '레벨 11 이상이어야 그 곳으로 갈 수 있습니다' })
  })
})

// ── 등반 출구: 게이트가 거부하지 않는다 ───────────────────────────────────────

describe('등반 출구와 게이트', () => {
  it('등반 플래그 출구는 게이트가 거부하지 않는다(등반은 tryMove의 부수효과 단계, D1)', () => {
    // 등반(XCLIMB=8) 플래그를 세팅해도 거부하지 않는다. XPGUAR(18)는 출발 방에 MPGUAR
    // 몬스터가 없으면 경비 게이트도 통과한다.
    const result = evaluateMoveGates(baseInput({ exit: makeExit([8, 18]) }))
    expect(result).toEqual({ ok: true })
  })
})

// ── 순수성: 입력 비변형 ───────────────────────────────────────────────────────

describe('게이트 순수성', () => {
  it('전투·경비 판정은 출발 방 몬스터를 변형하지 않는다', () => {
    const monster = makeMonster('문지기', { enemies: ['other'], flags: flagsHex(MPGUAR) })
    const sourceRoom = sourceWith(monster)
    evaluateMoveGates(baseInput({ sourceRoom, exit: makeExit([XPGUAR]) }))
    expect(monster.enemies).toEqual(['other'])
    expect(sourceRoom.creatures).toEqual([monster])
  })

  it('출발 측·목적지 측 평가는 입력을 변형하지 않는다', () => {
    const room = makeRoom([RTWOPL], 1)
    const exit = makeExit([XNGHTO])
    const input = baseInput({ exit, targetRoom: room, currentHour: 3 })
    const sizeBefore = room.occupants.size
    const exitFlagsBefore = [...exit.flags]
    const roomFlagsBefore = [...room.flags]

    evaluateMoveGates(input)

    expect(room.occupants.size).toBe(sizeBefore)
    expect(exit.flags).toEqual(exitFlagsBefore)
    expect(room.flags).toEqual(roomFlagsBefore)
  })
})

// ── 공용 술어: 시간·정원 (도망 후보 필터·도착 판정이 공유) ─────────────────────

describe('isTimeBlocked', () => {
  it('XNGHTO 출구는 t=7..19에서 night-only, t=6·20에서 undefined다', () => {
    const exit = makeExit([XNGHTO])
    expect(isTimeBlocked(exit, 6)).toBeUndefined()
    expect(isTimeBlocked(exit, 7)).toBe('night-only')
    expect(isTimeBlocked(exit, 19)).toBe('night-only')
    expect(isTimeBlocked(exit, 20)).toBeUndefined()
  })

  it('XDAYON 출구는 t<=5·t>=21에서 day-only, t=6·20에서 undefined다', () => {
    const exit = makeExit([XDAYON])
    expect(isTimeBlocked(exit, 5)).toBe('day-only')
    expect(isTimeBlocked(exit, 6)).toBeUndefined()
    expect(isTimeBlocked(exit, 20)).toBeUndefined()
    expect(isTimeBlocked(exit, 21)).toBe('day-only')
  })

  it('시간 플래그가 없는 출구는 어느 시각에도 undefined다', () => {
    expect(isTimeBlocked(makeExit([]), 0)).toBeUndefined()
    expect(isTimeBlocked(makeExit([]), 12)).toBeUndefined()
  })
})

describe('isRoomFull', () => {
  it('RONEPL은 1명, RTWOPL은 2명, RTHREE는 3명부터 만원이다', () => {
    expect(isRoomFull(makeRoom([RONEPL], 0))).toBe(false)
    expect(isRoomFull(makeRoom([RONEPL], 1))).toBe(true)
    expect(isRoomFull(makeRoom([RTWOPL], 1))).toBe(false)
    expect(isRoomFull(makeRoom([RTWOPL], 2))).toBe(true)
    expect(isRoomFull(makeRoom([RTHREE], 2))).toBe(false)
    expect(isRoomFull(makeRoom([RTHREE], 3))).toBe(true)
  })

  it('정원 플래그가 없으면 점유자 수와 무관하게 false다', () => {
    expect(isRoomFull(makeRoom([], 10))).toBe(false)
  })
})
