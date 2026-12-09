import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type RoomNode } from 'shared'
import {
  ASSASSIN,
  BARBARIAN,
  CARETAKER,
  CLERIC,
  FIGHTER,
  INVINCIBLE,
  MAGE,
  PALADIN,
  RANGER,
  THIEF,
} from '../combat/constants.js'
import type { Caster } from '../magic/caster.js'
import { SUPPORT_SPELLS, type SupportSpell } from '../magic/supportSpells.js'
import { makeCaster, makeCreatureTarget, makeRoom } from '../magic/offensiveSpell.testutil.js'
import {
  createRoomPlayerByIdResolver,
  createRoomPlayerResolver,
  type ResolveCharacterName,
  type RoomPlayerByIdResolver,
  type RoomPlayerResolver,
} from '../world/roomTargetResolvers.js'
import {
  checkSupportGates,
  passesSupportClassGate,
  resolveSupportTarget,
  type CastTargetSelector,
  type SupportTargetDeps,
} from './castGates.js'

/**
 * 지원 주문 게이트 ⑧(`checkSupportGates`)과 대상 해석(`resolveSupportTarget`) — 스펙 §3.3, D3·D17, 계획 P7·P8.
 *
 * 다층 guard 원칙(`.harness/rules/testing.md`): 각 거부 케이스는 `gateOrder`에서 검증 대상 단계보다 **앞선**
 * 단계를 모두 통과하는 시전자로 만든다. 통과 근거는 케이스마다 주석으로 적는다.
 * 문구는 표를 읽지 않고 오라클 원문을 직접 적는다(표 값 자체를 고정한다).
 */

function spellOf(spellNo: number): SupportSpell {
  const spell = SUPPORT_SPELLS.get(spellNo)
  if (spell === undefined) throw new Error(`SUPPORT_SPELLS에 ${spellNo}가 없다`)
  return spell
}

/** 특정 주문만 습득한(또는 아무것도 습득하지 않은) 시전자. */
function caster(over: { mp: number; cls: number; knows: boolean }): Caster {
  return makeCaster({ mpCurrent: over.mp, class: over.cls, knows: () => over.knows })
}

/** 게이트 판정 뒤 MP가 그대로임을 함께 단언한다(순수 — MP 불변). */
function expectGate(c: Caster, spell: SupportSpell, expected: unknown): void {
  const before = c.mpCurrent
  expect(checkSupportGates(c, spell)).toEqual(expected)
  expect(c.mpCurrent).toBe(before)
}

/** 케이스 표의 선택 필드를 꺼낸다 — 비어 있으면 케이스 표 누락이므로 대체값 없이 던진다. */
function required<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`테스트 케이스 표에 ${what}가 없다`)
  return value
}

const OK = { ok: true }
const rejected = (message: string) => ({ ok: false, message, passedWait: false })

// ── passesSupportClassGate (P7) ───────────────────────────────────────────────

const ALL_CLASSES = [
  0,
  ASSASSIN,
  BARBARIAN,
  CLERIC,
  FIGHTER,
  MAGE,
  PALADIN,
  RANGER,
  THIEF,
  INVINCIBLE,
  CARETAKER,
]

describe('passesSupportClassGate', () => {
  it('allowedClasses 미지정이면 모든 클래스가 통과한다(클래스 제한 없음)', () => {
    for (const cls of ALL_CLASSES) expect(passesSupportClassGate(cls, undefined)).toBe(true)
  })

  it('빈 배열이면 INVINCIBLE 이상만 통과한다', () => {
    for (const cls of ALL_CLASSES) {
      expect(passesSupportClassGate(cls, [])).toBe(cls >= INVINCIBLE)
    }
  })

  it('비어 있지 않은 배열이면 나열한 클래스 또는 INVINCIBLE 이상만 통과한다', () => {
    for (const cls of ALL_CLASSES) {
      expect(passesSupportClassGate(cls, [CLERIC])).toBe(cls === CLERIC || cls >= INVINCIBLE)
    }
  })
})

// ── checkSupportGates — 주문별 판정 순서·문구 ──────────────────────────────────

/**
 * 주문별 기대 문구(오라클 원문). `pass`는 모든 단계를 통과하는 시전자 클래스다.
 * `classFail`은 클래스 단계에서 걸리는 클래스다(허용 목록 밖이면서 INVINCIBLE 미만).
 */
interface GateCase {
  readonly name: string
  readonly spellNo: number
  readonly order: readonly ('mana' | 'class' | 'knowledge')[]
  readonly passClass: number
  readonly classFail?: number
  readonly messages: Partial<Record<'mana' | 'class' | 'knowledge', string>>
}

const GATE_CASES: readonly GateCase[] = [
  {
    name: '회복',
    spellNo: SPELL_NO.SVIGOR,
    order: ['mana', 'class', 'knowledge'],
    passClass: CLERIC,
    classFail: FIGHTER,
    messages: {
      mana: '당신의 도력이 부족합니다.',
      class: '불제자와 무사만 쓸 수 있는 마법입니다.',
      knowledge: '당신은 아직 그 주술을 터득하지 못했습니다.',
    },
  },
  {
    name: '원기회복',
    spellNo: SPELL_NO.SMENDW,
    order: ['mana', 'knowledge'],
    passClass: FIGHTER,
    messages: {
      mana: '당신의 도력이 부족합니다.',
      knowledge: '당신은 아직 그 주술을 터득하지 못했습니다.',
    },
  },
  {
    name: '완치',
    spellNo: SPELL_NO.SFHEAL,
    order: ['mana', 'class', 'knowledge'],
    passClass: PALADIN,
    classFail: MAGE,
    messages: {
      mana: '당신의 도력이 부족합니다.',
      class: '불제자와 무사만이 이 주술을 사용할 수 있습니다.',
      knowledge: '당신은 아직 그런 주술을 터득하지 못했습니다.',
    },
  },
  {
    name: '해독',
    spellNo: SPELL_NO.SCUREP,
    order: ['mana', 'knowledge'],
    passClass: MAGE,
    messages: {
      mana: '당신의 도력이 부족합니다.',
      knowledge: '당신은 아직 그 주술을 터득하지 못했습니다.',
    },
  },
  {
    name: '치료',
    spellNo: SPELL_NO.SRMDIS,
    order: ['mana', 'class', 'knowledge'],
    passClass: CLERIC,
    classFail: PALADIN,
    messages: {
      mana: '당신의 도력이 부족합니다.',
      class: '이 주술은 불제자만이 사용할 수 있습니다.',
      knowledge: '당신은 아직 그런 주문을 터득하지 못했습니다.',
    },
  },
  {
    name: '개안술',
    spellNo: SPELL_NO.SRMBLD,
    order: ['mana', 'class', 'knowledge'],
    passClass: PALADIN,
    classFail: THIEF,
    messages: {
      mana: '당신의 도력이 부족합니다',
      class: '이 기술은 불제자와 무사만이 사용할 수 있습니다.',
      knowledge: '당신은 아직 그런 주문을 터득하지 못했습니다.',
    },
  },
  {
    name: '전회복',
    spellNo: SPELL_NO.SRVIGO,
    order: ['knowledge', 'class', 'mana'],
    passClass: CLERIC,
    classFail: PALADIN,
    messages: {
      knowledge: '당신은 아직 그런 주문을 터득하지 못했습니다.',
      class: '이 주술은 불제자만이 사용할 수 있습니다.',
      mana: '당신의 도력이 부족합니다',
    },
  },
  {
    name: '도력반',
    spellNo: SPELL_NO.SRESTO,
    order: ['class'],
    passClass: INVINCIBLE,
    classFail: THIEF,
    messages: { class: '당신은 그 주술을 사용할 능력이 없습니다.' },
  },
]

describe('checkSupportGates — 주문별 gateOrder', () => {
  for (const c of GATE_CASES) {
    const spell = spellOf(c.spellNo)

    it(`${c.name}: gateOrder가 ${c.order.join('→')}이다`, () => {
      expect(spell.gateOrder).toEqual(c.order)
    })

    it(`${c.name}: 모든 단계를 통과하면 ok다(MP = manaCost 경계 포함)`, () => {
      // 마나: mp === manaCost(== 은 통과) / 클래스: passClass / 습득: knows=true.
      expectGate(caster({ mp: spell.manaCost, cls: c.passClass, knows: true }), spell, OK)
    })

    // 각 단계 하나만 깨뜨린 시전자 — 나머지 단계(앞선 단계 포함)는 모두 통과하는 값이다.
    //   마나 통과: mp = manaCost / 클래스 통과: passClass / 습득 통과: knows=true.
    for (const step of c.order) {
      it(`${c.name}: ${step} 단계만 실패하면 그 단계 문구로 거부한다`, () => {
        const failing = caster({
          mp: step === 'mana' ? spell.manaCost - 1 : spell.manaCost,
          cls: step === 'class' ? required(c.classFail, `${c.name}.classFail`) : c.passClass,
          knows: step !== 'knowledge',
        })
        expectGate(
          failing,
          spell,
          rejected(required(c.messages[step], `${c.name}.messages.${step}`)),
        )
      })
    }
  }
})

describe('checkSupportGates — 다층 guard 명시 케이스', () => {
  it('회복의 클래스 거부는 MP ≥ 2인 FIGHTER로 검증한다', () => {
    // 앞선 단계: 마나(MP 2 ≥ manaCost 2) 통과. 습득 O(뒤 단계도 통과).
    expectGate(
      caster({ mp: 2, cls: FIGHTER, knows: true }),
      spellOf(SPELL_NO.SVIGOR),
      rejected('불제자와 무사만 쓸 수 있는 마법입니다.'),
    )
  })

  it('전회복의 마나 거부는 습득 O·CLERIC·MP 11로 검증한다', () => {
    // 앞선 단계: 습득(knows=true) 통과 → 클래스(CLERIC ∈ [CLERIC]) 통과. MP 11 < 12에서 마나 거부.
    expectGate(
      caster({ mp: 11, cls: CLERIC, knows: true }),
      spellOf(SPELL_NO.SRVIGO),
      rejected('당신의 도력이 부족합니다'),
    )
  })
})

describe('checkSupportGates — 동시 실패 순서', () => {
  it('회복: MP 부족 + 비허용 클래스 → 마나 문구(마나가 첫 단계)', () => {
    expectGate(
      caster({ mp: 1, cls: FIGHTER, knows: true }),
      spellOf(SPELL_NO.SVIGOR),
      rejected('당신의 도력이 부족합니다.'),
    )
  })

  it('전회복: 미습득 + 비허용 클래스 + MP 부족 → 습득 문구(습득이 첫 단계)', () => {
    expectGate(
      caster({ mp: 0, cls: FIGHTER, knows: false }),
      spellOf(SPELL_NO.SRVIGO),
      rejected('당신은 아직 그런 주문을 터득하지 못했습니다.'),
    )
  })

  it('도력반: class < INVINCIBLE이면 MP 0·미습득과 무관하게 클래스 문구다', () => {
    expectGate(
      caster({ mp: 0, cls: CLERIC, knows: false }),
      spellOf(SPELL_NO.SRESTO),
      rejected('당신은 그 주술을 사용할 능력이 없습니다.'),
    )
  })

  it('도력반: 마나·습득은 보지 않는다 — INVINCIBLE은 MP 0·미습득이어도 통과한다', () => {
    expectGate(caster({ mp: 0, cls: INVINCIBLE, knows: false }), spellOf(SPELL_NO.SRESTO), OK)
  })
})

describe('checkSupportGates — INVINCIBLE↑ 클래스 우회', () => {
  for (const cls of [INVINCIBLE, CARETAKER]) {
    it(`class ${cls}는 회복·치료·전회복의 클래스 단계를 우회한다`, () => {
      // 마나(MP 충분)·습득(knows=true) 통과 — 클래스만 허용 목록 밖이다.
      for (const no of [SPELL_NO.SVIGOR, SPELL_NO.SRMDIS, SPELL_NO.SRVIGO]) {
        const spell = spellOf(no)
        expectGate(caster({ mp: spell.manaCost, cls, knows: true }), spell, OK)
      }
    })
  }
})

describe('checkSupportGates — allowedClasses 두 경우(P7)', () => {
  for (const no of [SPELL_NO.SMENDW, SPELL_NO.SCUREP]) {
    it(`미지정(${no}): class 0·FIGHTER·BARBARIAN·MAGE가 모두 통과한다(D17)`, () => {
      // 마나(MP = manaCost)·습득(knows=true) 충족 — gateOrder에 'class'가 없다.
      const spell = spellOf(no)
      for (const cls of [0, FIGHTER, BARBARIAN, MAGE]) {
        expectGate(caster({ mp: spell.manaCost, cls, knows: true }), spell, OK)
      }
    })
  }

  it('빈 배열(도력반): class 0~8은 클래스 문구로 거부되고 INVINCIBLE·CARETAKER는 통과한다', () => {
    // 도력반 gateOrder는 ['class']뿐이라 앞선 단계가 없다. MP·습득은 충분히 줘도 결과가 같다.
    const spell = spellOf(SPELL_NO.SRESTO)
    for (const cls of [0, ASSASSIN, BARBARIAN, CLERIC, FIGHTER, MAGE, PALADIN, RANGER, THIEF]) {
      expectGate(
        caster({ mp: 100, cls, knows: true }),
        spell,
        rejected('당신은 그 주술을 사용할 능력이 없습니다.'),
      )
    }
    for (const cls of [INVINCIBLE, CARETAKER]) {
      expectGate(caster({ mp: 100, cls, knows: true }), spell, OK)
    }
  })

  it('클래스 제한 주문(회복)에서 class 0은 클래스 단계에서 거부된다(D17)', () => {
    // 앞선 단계: 마나(MP 2 = manaCost) 통과.
    expectGate(
      caster({ mp: 2, cls: 0, knows: true }),
      spellOf(SPELL_NO.SVIGOR),
      rejected('불제자와 무사만 쓸 수 있는 마법입니다.'),
    )
  })
})

describe('checkSupportGates — 표 조립 오류', () => {
  it('gateOrder 단계의 문구가 없으면 던진다(통과로 흘리지 않는다)', () => {
    const broken: SupportSpell = { ...spellOf(SPELL_NO.SVIGOR), messages: {} }
    expect(() => checkSupportGates(caster({ mp: 0, cls: CLERIC, knows: true }), broken)).toThrow(
      /messages\.mana가 없다/,
    )
  })
})

// ── resolveSupportTarget ─────────────────────────────────────────────────────

const targetRejected = (message: string) => ({ kind: 'rejected', message })

const ME = 'char-me'
const OTHER = 'char-other'
const THIRD = 'char-third'
const NAMES: ReadonlyMap<string, string> = new Map([
  [ME, '나그네'],
  [OTHER, '길동'],
  [THIRD, '춘향'],
])

const NONE: CastTargetSelector = { kind: 'none' }

/** 이름 selector — 서수가 없으면 키를 두지 않는다(와이어 변환과 같은 형태). */
function byName(query: string, ordinal?: number): CastTargetSelector {
  return ordinal === undefined ? { kind: 'name', query } : { kind: 'name', query, ordinal }
}

function roomWith(occupants: readonly string[]): RoomNode {
  const room = makeRoom()
  for (const id of occupants) room.occupants.add(id)
  return room
}

function makeDeps(over: Partial<SupportTargetDeps> = {}): SupportTargetDeps {
  const resolveCharacterName: ResolveCharacterName = (id) => NAMES.get(id)
  return {
    resolveRoomPlayer: vi.fn<RoomPlayerResolver>(createRoomPlayerResolver(resolveCharacterName)),
    resolveRoomPlayerById: vi.fn<RoomPlayerByIdResolver>(
      createRoomPlayerByIdResolver(resolveCharacterName),
    ),
    resolveCharacterName,
    isLive: () => true,
    // HP 0 분기(#234)는 supportGates.hpZero.test.ts가 본다 — 여기서는 전원 HP 양수로 기존 결과를 고정한다.
    hasPositiveHp: () => true,
    ...over,
  }
}

describe('resolveSupportTarget — single', () => {
  const spell = spellOf(SPELL_NO.SVIGOR)
  const noTarget = targetRejected('그런 사람은 존재하지 않습니다.')

  it('대상이 없으면 self다(리졸버를 부르지 않는다)', () => {
    const deps = makeDeps()
    expect(resolveSupportTarget(deps, roomWith([ME, OTHER]), ME, CLERIC, spell, NONE)).toEqual({
      kind: 'self',
    })
    expect(deps.resolveRoomPlayer).not.toHaveBeenCalled()
  })

  it('자기 이름이면 self다(D3)', () => {
    expect(
      resolveSupportTarget(makeDeps(), roomWith([ME, OTHER]), ME, CLERIC, spell, byName('나그네')),
    ).toEqual({ kind: 'self' })
  })

  it('다른 플레이어면 player{characterId, name}이다', () => {
    expect(
      resolveSupportTarget(makeDeps(), roomWith([ME, OTHER]), ME, CLERIC, spell, byName('길동')),
    ).toEqual({ kind: 'player', characterId: OTHER, name: '길동' })
  })

  it('서수를 플레이어 리졸버에 그대로 넘긴다', () => {
    const deps = makeDeps()
    const room = roomWith([ME, OTHER])
    resolveSupportTarget(deps, room, ME, CLERIC, spell, byName('길동', 2))
    expect(deps.resolveRoomPlayer).toHaveBeenCalledWith(room, '길동', 2)
  })

  it('해석되지 않으면(몬스터 이름 포함) 주문별 noTarget 문구다', () => {
    const room = roomWith([ME])
    room.creatures.push(makeCreatureTarget({ instanceId: 'crt-g', name: '고블린' }))
    expect(resolveSupportTarget(makeDeps(), room, ME, CLERIC, spell, byName('고블린'))).toEqual(
      noTarget,
    )
  })

  it('주문마다 다른 noTarget 문구를 쓴다(원기회복)', () => {
    expect(
      resolveSupportTarget(
        makeDeps(),
        roomWith([ME]),
        ME,
        CLERIC,
        spellOf(SPELL_NO.SMENDW),
        byName('없음'),
      ),
    ).toEqual(targetRejected('그러한 사람은 존재하지 않습니다.'))
  })

  it('리졸버가 찾은 id의 이름이 해석되지 않으면 noTarget이다', () => {
    const deps = makeDeps({
      resolveRoomPlayer: () => OTHER,
      resolveCharacterName: (id) => (id === OTHER ? undefined : NAMES.get(id)),
    })
    expect(
      resolveSupportTarget(deps, roomWith([ME, OTHER]), ME, CLERIC, spell, byName('길동')),
    ).toEqual(noTarget)
  })

  it('지목한 다른 플레이어가 라이브 미등록이면 noTarget이다(반영 없는 마나 소모 방지)', () => {
    const deps = makeDeps({ isLive: (id) => id !== OTHER })
    expect(
      resolveSupportTarget(deps, roomWith([ME, OTHER]), ME, CLERIC, spell, byName('길동')),
    ).toEqual(noTarget)
  })
})

describe('resolveSupportTarget — room', () => {
  const spell = spellOf(SPELL_NO.SRVIGO)

  it('대상 인자를 무시하고 라이브 점유자 전원(시전자 포함, 도착 순서)을 담는다', () => {
    const deps = makeDeps({ isLive: (id) => id !== THIRD })
    const room = roomWith([OTHER, ME, THIRD])
    expect(resolveSupportTarget(deps, room, ME, CLERIC, spell, byName('길동', 1))).toEqual({
      kind: 'room',
      characterIds: [OTHER, ME],
    })
    expect(deps.resolveRoomPlayer).not.toHaveBeenCalled()
  })

  it('대상이 없어도 같은 규칙이다', () => {
    expect(
      resolveSupportTarget(makeDeps(), roomWith([ME, THIRD]), ME, CLERIC, spell, NONE),
    ).toEqual({
      kind: 'room',
      characterIds: [ME, THIRD],
    })
  })
})

describe('resolveSupportTarget — restore', () => {
  const spell = spellOf(SPELL_NO.SRESTO)
  const noTarget = targetRejected('그런 사람은 존재하지 않습니다.')

  it('대상 없음 + CARETAKER면 self다', () => {
    expect(resolveSupportTarget(makeDeps(), roomWith([ME]), ME, CARETAKER, spell, NONE)).toEqual({
      kind: 'self',
    })
  })

  it('대상 없음 + INVINCIBLE이면 selfForbidden 원문으로 거부한다', () => {
    expect(resolveSupportTarget(makeDeps(), roomWith([ME]), ME, INVINCIBLE, spell, NONE)).toEqual(
      targetRejected('자신에게 외울수 없습니다.'),
    )
  })

  it('자기 이름이면 noTarget이다(D3 — 도력반만 자기 지목 거부)', () => {
    expect(
      resolveSupportTarget(
        makeDeps(),
        roomWith([ME, OTHER]),
        ME,
        CARETAKER,
        spell,
        byName('나그네'),
      ),
    ).toEqual(noTarget)
  })

  it('부재면 noTarget이다', () => {
    expect(
      resolveSupportTarget(makeDeps(), roomWith([ME]), ME, CARETAKER, spell, byName('길동')),
    ).toEqual(noTarget)
  })

  it('다른 플레이어면 player다', () => {
    expect(
      resolveSupportTarget(
        makeDeps(),
        roomWith([ME, OTHER]),
        ME,
        INVINCIBLE,
        spell,
        byName('길동'),
      ),
    ).toEqual({ kind: 'player', characterId: OTHER, name: '길동' })
  })

  it('지목한 다른 플레이어가 라이브 미등록이면 noTarget이다', () => {
    const deps = makeDeps({ isLive: (id) => id !== OTHER })
    expect(
      resolveSupportTarget(deps, roomWith([ME, OTHER]), ME, INVINCIBLE, spell, byName('길동')),
    ).toEqual(noTarget)
  })
})

describe('resolveSupportTarget — 표 조립 오류', () => {
  it('single 주문에 noTarget 문구가 없으면 던진다', () => {
    const broken: SupportSpell = { ...spellOf(SPELL_NO.SVIGOR), messages: {} }
    expect(() =>
      resolveSupportTarget(makeDeps(), roomWith([ME]), ME, CLERIC, broken, byName('없음')),
    ).toThrow(/messages\.noTarget가 없다/)
  })
})

describe('resolveSupportTarget — id 지목(스펙 §3.2 지원 주문 표)', () => {
  const GONE = 'char-gone'
  const NAMELESS = 'char-nameless'
  const creatureSel: CastTargetSelector = { kind: 'creature', instanceId: 'crt-g' }
  const playerSel = (characterId: string): CastTargetSelector => ({ kind: 'player', characterId })

  describe('room(전회복) — 대상 인자를 무시한다', () => {
    const spell = spellOf(SPELL_NO.SRVIGO)
    const selectors: ReadonlyArray<readonly [string, CastTargetSelector]> = [
      ['creature', creatureSel],
      ['player(다른 사람)', playerSel(OTHER)],
      ['player(떠난 사람)', playerSel(GONE)],
      ['none', NONE],
    ]

    for (const [label, selector] of selectors) {
      it(`${label}여도 라이브 점유자 전원이다`, () => {
        const deps = makeDeps()
        expect(
          resolveSupportTarget(deps, roomWith([ME, OTHER]), ME, CLERIC, spell, selector),
        ).toEqual({ kind: 'room', characterIds: [ME, OTHER] })
        expect(deps.resolveRoomPlayerById).not.toHaveBeenCalled()
      })
    }
  })

  describe('single', () => {
    const spell = spellOf(SPELL_NO.SVIGOR)
    const noTarget = targetRejected('그런 사람은 존재하지 않습니다.')

    it('creature면 self로 바뀌지 않고 noTarget이다', () => {
      const room = roomWith([ME])
      room.creatures.push(makeCreatureTarget({ instanceId: 'crt-g', name: '고블린' }))
      expect(resolveSupportTarget(makeDeps(), room, ME, CLERIC, spell, creatureSel)).toEqual(
        noTarget,
      )
    })

    it('player 본인이면 self다', () => {
      expect(
        resolveSupportTarget(makeDeps(), roomWith([ME, OTHER]), ME, CLERIC, spell, playerSel(ME)),
      ).toEqual({ kind: 'self' })
    })

    it('다른 라이브 사람이면 player{characterId, name}이고 이름 리졸버는 부르지 않는다', () => {
      const deps = makeDeps()
      const room = roomWith([ME, OTHER])
      expect(resolveSupportTarget(deps, room, ME, CLERIC, spell, playerSel(OTHER))).toEqual({
        kind: 'player',
        characterId: OTHER,
        name: '길동',
      })
      expect(deps.resolveRoomPlayerById).toHaveBeenCalledWith(room, OTHER)
      expect(deps.resolveRoomPlayer).not.toHaveBeenCalled()
    })

    it('방에 없는 사람(떠난 사람)이면 noTarget이다', () => {
      expect(
        resolveSupportTarget(makeDeps(), roomWith([ME]), ME, CLERIC, spell, playerSel(OTHER)),
      ).toEqual(noTarget)
    })

    it('표시 이름이 해석되지 않는 점유자면 noTarget이다', () => {
      expect(
        resolveSupportTarget(
          makeDeps(),
          roomWith([ME, NAMELESS]),
          ME,
          CLERIC,
          spell,
          playerSel(NAMELESS),
        ),
      ).toEqual(noTarget)
    })

    it('라이브 미등록이면 noTarget이다', () => {
      const deps = makeDeps({ isLive: (id) => id !== OTHER })
      expect(
        resolveSupportTarget(deps, roomWith([ME, OTHER]), ME, CLERIC, spell, playerSel(OTHER)),
      ).toEqual(noTarget)
    })

    it('가람별이 먼저, 가람이 나중에 입장한 방에서 characterId=가람이면 가람이다(이름 가람은 가람별)', () => {
      const GARAMBYEOL = 'char-garambyeol'
      const GARAM = 'char-garam'
      const names = new Map([
        [ME, '나그네'],
        [GARAMBYEOL, '가람별'],
        [GARAM, '가람'],
      ])
      const resolveCharacterName: ResolveCharacterName = (id) => names.get(id)
      const deps = makeDeps({
        resolveRoomPlayer: createRoomPlayerResolver(resolveCharacterName),
        resolveRoomPlayerById: createRoomPlayerByIdResolver(resolveCharacterName),
        resolveCharacterName,
      })
      const room = roomWith([ME, GARAMBYEOL, GARAM])

      expect(resolveSupportTarget(deps, room, ME, CLERIC, spell, playerSel(GARAM))).toEqual({
        kind: 'player',
        characterId: GARAM,
        name: '가람',
      })
      expect(resolveSupportTarget(deps, room, ME, CLERIC, spell, byName('가람'))).toEqual({
        kind: 'player',
        characterId: GARAMBYEOL,
        name: '가람별',
      })
    })
  })

  describe('restore(도력반)', () => {
    const spell = spellOf(SPELL_NO.SRESTO)
    const noTarget = targetRejected('그런 사람은 존재하지 않습니다.')

    it('creature면 noTarget이다(CARETAKER여도 self로 바뀌지 않는다)', () => {
      expect(
        resolveSupportTarget(makeDeps(), roomWith([ME]), ME, CARETAKER, spell, creatureSel),
      ).toEqual(noTarget)
    })

    it('player 본인이면 noTarget이다', () => {
      expect(
        resolveSupportTarget(makeDeps(), roomWith([ME]), ME, CARETAKER, spell, playerSel(ME)),
      ).toEqual(noTarget)
    })

    it('다른 라이브 사람이면 player다', () => {
      expect(
        resolveSupportTarget(
          makeDeps(),
          roomWith([ME, OTHER]),
          ME,
          INVINCIBLE,
          spell,
          playerSel(OTHER),
        ),
      ).toEqual({ kind: 'player', characterId: OTHER, name: '길동' })
    })

    it('떠난 사람·이름 미해석·라이브 미등록이면 noTarget이다', () => {
      expect(
        resolveSupportTarget(makeDeps(), roomWith([ME]), ME, INVINCIBLE, spell, playerSel(OTHER)),
      ).toEqual(noTarget)
      expect(
        resolveSupportTarget(
          makeDeps(),
          roomWith([ME, NAMELESS]),
          ME,
          INVINCIBLE,
          spell,
          playerSel(NAMELESS),
        ),
      ).toEqual(noTarget)
      expect(
        resolveSupportTarget(
          makeDeps({ isLive: (id) => id !== OTHER }),
          roomWith([ME, OTHER]),
          ME,
          INVINCIBLE,
          spell,
          playerSel(OTHER),
        ),
      ).toEqual(noTarget)
    })
  })
})
