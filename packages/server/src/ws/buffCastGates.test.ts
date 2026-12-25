import { describe, it, expect, vi } from 'vitest'
import { SPELL_CATALOG, SPELL_NO, ospellOf, type RoomNode } from 'shared'
import type { Caster } from '../magic/caster.js'
import { BUFF_CAST_RULES, type BuffCastRule } from '../magic/buffSpells.js'
import { makeCaster, makeCreatureTarget, makeRoom } from '../magic/offensiveSpell.testutil.js'
import { flagsHex } from '../world/roomFixtures.testutil.js'
import { PDINVI, PINVIS } from '../world/hexFlags.js'
import {
  createRoomPlayerByIdResolver,
  createRoomPlayerResolver,
} from '../world/roomTargetResolvers.js'
import { DEBUFF_CAST_RULES } from '../magic/debuffSpells.js'
import { SUPPORT_SPELLS } from '../magic/supportSpells.js'
import {
  SPELL_NOT_WIRED_MESSAGE,
  checkCastGates,
  checkSpellGates,
  type CastSpellGateInput,
  type CastTargetSelector,
} from './castGates.js'
import { nameOf } from './castFixtures.testutil.js'
import type { PlayerTargetDeps } from './playerTargetGates.js'
import { checkBuffGates, resolveBuffTarget } from './buffCastGates.js'

/**
 * 버프 게이트 ⑧(`checkBuffGates`)과 대상 해석(`resolveBuffTarget`) — 스펙 §3.3·§3.5, D3·D4·D21.
 *
 * 다층 guard 원칙(`.harness/rules/testing.md`): 습득 거부 케이스는 마나 단계를 통과하는 시전자로 만든다.
 * 공통 문구는 표를 읽지 않고 오라클 원문을 직접 적는다(표 값 자체를 고정한다).
 */

function ruleOf(spellNo: number): BuffCastRule {
  const rule = BUFF_CAST_RULES.get(spellNo)
  if (rule === undefined) throw new Error(`BUFF_CAST_RULES에 ${spellNo}가 없다`)
  return rule
}

const ALL_RULES: readonly BuffCastRule[] = [...BUFF_CAST_RULES.values()]
const SELF_OR_PLAYER = ALL_RULES.filter((rule) => rule.targeting === 'selfOrPlayer')
const LIGHT = ruleOf(SPELL_NO.SLIGHT)
const RESIST_COLD = ruleOf(SPELL_NO.SRCOLD)
const BREATHE_WATER = ruleOf(SPELL_NO.SBRWAT)

const MANA_MESSAGE = '당신의 도력이 부족합니다.'
const LIGHT_HP_ZERO = '지금은 주문을 외울 수 없습니다.'

function caster(over: { mp: number; cls?: number; knows: boolean }): Caster {
  return makeCaster({ mpCurrent: over.mp, class: over.cls ?? 5, knows: () => over.knows })
}

/** 게이트 판정 뒤 MP가 그대로임을 함께 단언한다(순수 — MP 불변, G2). */
function expectGate(c: Caster, rule: BuffCastRule, expected: unknown): void {
  const before = c.mpCurrent
  expect(checkBuffGates(c, rule)).toEqual(expected)
  expect(c.mpCurrent).toBe(before)
}

function rejectedGate(message: string) {
  return { ok: false, message, passedWait: false }
}

describe('checkBuffGates', () => {
  it('표에 14종이 있다', () => {
    expect(ALL_RULES).toHaveLength(14)
    expect(SELF_OR_PLAYER).toHaveLength(13)
  })

  it.each(ALL_RULES.map((rule) => [rule.effect, rule] as const))(
    '%s — 마나 부족이면 공통 마나 문구다',
    (_effect, rule) => {
      expectGate(caster({ mp: rule.manaCost - 1, knows: true }), rule, rejectedGate(MANA_MESSAGE))
    },
  )

  it.each(ALL_RULES.map((rule) => [rule.effect, rule] as const))(
    '%s — 마나 통과·미습득이면 행의 knowledge 문구다',
    (_effect, rule) => {
      expectGate(
        caster({ mp: rule.manaCost, knows: false }),
        rule,
        rejectedGate(rule.messages.knowledge),
      )
    },
  )

  it.each(ALL_RULES.map((rule) => [rule.effect, rule] as const))(
    '%s — 마나 부족과 미습득이 겹치면 마나 문구다',
    (_effect, rule) => {
      expectGate(caster({ mp: 0, knows: false }), rule, rejectedGate(MANA_MESSAGE))
    },
  )

  it.each(ALL_RULES.map((rule) => [rule.effect, rule] as const))(
    '%s — mpCurrent === manaCost·습득이면 통과한다(MP 불변)',
    (_effect, rule) => {
      expectGate(caster({ mp: rule.manaCost, knows: true }), rule, { ok: true })
    },
  )

  it('class 0 시전자도 ⑦ 문구 없이 통과한다(D3 — 클래스 게이트 없음)', () => {
    for (const rule of ALL_RULES) {
      expectGate(caster({ mp: 100, cls: 0, knows: true }), rule, { ok: true })
    }
  })

  it('습득 판정은 행의 spellNo로 묻는다', () => {
    const knows = vi.fn((spellNo: number) => spellNo === SPELL_NO.SBLESS)
    const c = makeCaster({ mpCurrent: 100, knows })
    expect(checkBuffGates(c, ruleOf(SPELL_NO.SBLESS))).toEqual({ ok: true })
    expect(knows).toHaveBeenCalledWith(SPELL_NO.SBLESS)
  })
})

// ── 대상 해석 ──────────────────────────────────────────────────────────────────

const ME = 'char-me'
const OTHER = 'char-other'
/** 시전자 합성 P-flag hex — 감지(PDINVI) 없음. 플레이어 리졸버의 투명 게이트 관찰자 쪽 인자다. */
const CASTER_FLAGS = ''

function room(): RoomNode {
  return makeRoom()
}

interface FakeWorld {
  /** 이름 → characterId (리졸버가 해석하는 사람). 몬스터 이름은 넣지 않는다. */
  readonly names?: Record<string, string>
  /** 방에 있는 characterId. */
  readonly present?: readonly string[]
  readonly live?: readonly string[]
  readonly hpZero?: readonly string[]
}

/** 호출 기록이 남는 fake deps. */
function makeDeps(world: FakeWorld = {}): PlayerTargetDeps {
  const names = world.names ?? { 나: ME, 길동: OTHER }
  const present = world.present ?? [ME, OTHER]
  const live = world.live ?? [ME, OTHER]
  const hpZero = world.hpZero ?? []
  return {
    resolveRoomPlayer: vi.fn((_room: RoomNode, query: string) => names[query]),
    resolveRoomPlayerById: vi.fn((_room: RoomNode, id: string) =>
      present.includes(id) ? id : undefined,
    ),
    resolveCharacterName: vi.fn((id: string) => (id === OTHER ? '길동' : '나')),
    isLive: vi.fn((id: string) => live.includes(id)),
    hasPositiveHp: vi.fn((id: string) => !hpZero.includes(id)),
  }
}

function expectNoResolver(deps: PlayerTargetDeps): void {
  expect(deps.resolveRoomPlayer).not.toHaveBeenCalled()
  expect(deps.resolveRoomPlayerById).not.toHaveBeenCalled()
}

const SELF = { kind: 'self' }
const OTHER_PLAYER = { kind: 'player', characterId: OTHER, name: '길동' }
function notFound(rule: BuffCastRule) {
  return { kind: 'rejected', message: rule.messages.notFound }
}

const NONE: CastTargetSelector = { kind: 'none' }
const BY_SELF_NAME: CastTargetSelector = { kind: 'name', query: '나' }
const BY_OTHER_NAME: CastTargetSelector = { kind: 'name', query: '길동' }
const BY_SELF_ID: CastTargetSelector = { kind: 'player', characterId: ME }
const BY_OTHER_ID: CastTargetSelector = { kind: 'player', characterId: OTHER }
const BY_CREATURE: CastTargetSelector = { kind: 'creature', instanceId: 'mob-1' }

const ROWS_13 = SELF_OR_PLAYER.map((rule) => [rule.effect, rule] as const)

describe('resolveBuffTarget — selfOrPlayer 13종', () => {
  it.each(ROWS_13)('%s — none은 self이고 리졸버를 부르지 않는다', (_e, rule) => {
    const deps = makeDeps()
    expect(resolveBuffTarget(deps, room(), ME, CASTER_FLAGS, rule, NONE)).toEqual(SELF)
    expectNoResolver(deps)
  })

  it.each(ROWS_13)('%s — 자기 이름은 self, 다른 라이브 사람 이름은 player다', (_e, rule) => {
    expect(resolveBuffTarget(makeDeps(), room(), ME, CASTER_FLAGS, rule, BY_SELF_NAME)).toEqual(
      SELF,
    )
    const deps = makeDeps()
    expect(
      resolveBuffTarget(deps, room(), ME, CASTER_FLAGS, rule, { ...BY_OTHER_NAME, ordinal: 2 }),
    ).toEqual(OTHER_PLAYER)
    expect(deps.resolveRoomPlayer).toHaveBeenCalledWith(
      expect.anything(),
      '길동',
      { characterId: ME, flags: CASTER_FLAGS },
      2,
    )
  })

  it.each(ROWS_13)('%s — 미해석·몬스터 이름은 주문별 notFound다', (_e, rule) => {
    expect(
      resolveBuffTarget(makeDeps(), room(), ME, CASTER_FLAGS, rule, {
        kind: 'name',
        query: '없는사람',
      }),
    ).toEqual(notFound(rule))
    // 몬스터 이름 — 사람 리졸버는 몬스터를 찾지 않으므로 미해석과 같다.
    expect(
      resolveBuffTarget(makeDeps(), room(), ME, CASTER_FLAGS, rule, {
        kind: 'name',
        query: '오크',
      }),
    ).toEqual(notFound(rule))
  })

  it.each(ROWS_13)('%s — 비라이브·HP 0 타인은 notFound다', (_e, rule) => {
    expect(
      resolveBuffTarget(makeDeps({ live: [ME] }), room(), ME, CASTER_FLAGS, rule, BY_OTHER_NAME),
    ).toEqual(notFound(rule))
    expect(
      resolveBuffTarget(
        makeDeps({ hpZero: [OTHER] }),
        room(),
        ME,
        CASTER_FLAGS,
        rule,
        BY_OTHER_NAME,
      ),
    ).toEqual(notFound(rule))
    expect(
      resolveBuffTarget(makeDeps({ hpZero: [OTHER] }), room(), ME, CASTER_FLAGS, rule, BY_OTHER_ID),
    ).toEqual(notFound(rule))
  })

  it.each(ROWS_13)(
    '%s — player id: 자기는 self, 타인은 player, 미해석은 notFound다',
    (_e, rule) => {
      expect(resolveBuffTarget(makeDeps(), room(), ME, CASTER_FLAGS, rule, BY_SELF_ID)).toEqual(
        SELF,
      )
      expect(resolveBuffTarget(makeDeps(), room(), ME, CASTER_FLAGS, rule, BY_OTHER_ID)).toEqual(
        OTHER_PLAYER,
      )
      expect(
        resolveBuffTarget(makeDeps(), room(), ME, CASTER_FLAGS, rule, {
          kind: 'player',
          characterId: 'gone',
        }),
      ).toEqual(notFound(rule))
    },
  )

  it.each(ROWS_13)('%s — creature 지목은 notFound이고 리졸버를 부르지 않는다', (_e, rule) => {
    const deps = makeDeps()
    expect(resolveBuffTarget(deps, room(), ME, CASTER_FLAGS, rule, BY_CREATURE)).toEqual(
      notFound(rule),
    )
    expectNoResolver(deps)
  })

  it('방한진·수생술의 notFound는 공백 원문이다', () => {
    const sel: CastTargetSelector = { kind: 'name', query: '없는사람' }
    const spaced = { kind: 'rejected', message: '그런 사람이 존재하지 않습니다 .' }
    expect(resolveBuffTarget(makeDeps(), room(), ME, CASTER_FLAGS, RESIST_COLD, sel)).toEqual(
      spaced,
    )
    expect(resolveBuffTarget(makeDeps(), room(), ME, CASTER_FLAGS, BREATHE_WATER, sel)).toEqual(
      spaced,
    )
  })

  it.each(ROWS_13)(
    '%s — HP 0 시전자의 self 분기(none·자기 이름·자기 id)는 notFound다(D21)',
    (_e, rule) => {
      const world: FakeWorld = { hpZero: [ME] }
      for (const sel of [NONE, BY_SELF_NAME, BY_SELF_ID]) {
        expect(resolveBuffTarget(makeDeps(world), room(), ME, CASTER_FLAGS, rule, sel)).toEqual(
          notFound(rule),
        )
      }
      // 타인 지목은 시전자 HP를 보지 않는다.
      expect(
        resolveBuffTarget(makeDeps(world), room(), ME, CASTER_FLAGS, rule, BY_OTHER_NAME),
      ).toEqual(OTHER_PLAYER)
    },
  )
})

describe('resolveBuffTarget — selfOnly(발광)', () => {
  const ALL_SELECTORS = [NONE, BY_OTHER_NAME, BY_OTHER_ID, BY_CREATURE] as const

  it('네 selector 모두 self이고 리졸버를 부르지 않는다', () => {
    expect(LIGHT.targeting).toBe('selfOnly')
    for (const sel of ALL_SELECTORS) {
      const deps = makeDeps()
      expect(resolveBuffTarget(deps, room(), ME, CASTER_FLAGS, LIGHT, sel)).toEqual(SELF)
      expectNoResolver(deps)
    }
  })

  it('HP 0 시전자는 모든 selector에서 포트 문구로 거부한다(D21)', () => {
    for (const sel of ALL_SELECTORS) {
      const deps = makeDeps({ hpZero: [ME] })
      expect(resolveBuffTarget(deps, room(), ME, CASTER_FLAGS, LIGHT, sel)).toEqual({
        kind: 'rejected',
        message: LIGHT_HP_ZERO,
      })
      expectNoResolver(deps)
    }
  })
})

/**
 * 투명 대상(스펙 §3.9 행 4, D12) — 실제 방 플레이어 리졸버로 조립한다. 시전자 A가 은둔감지(PDINVI)가 없으면
 * 투명(PINVIS)한 B는 이름·id 모두 리졸버 단계에서 빠져 주문별 notFound이고, PDINVI A는 B를 player로 지목한다.
 * 몬스터 점유자 이름도 사람 리졸버가 찾지 않으므로 notFound다(가짜 리졸버가 아닌 실제 리졸버로 고정).
 */
describe('resolveBuffTarget — 투명 대상(실제 플레이어 리졸버)', () => {
  const B = 'char-b'
  const NAMES: Record<string, string> = { [ME]: '나', [B]: '길동' }
  const FLAGS: Record<string, string> = { [B]: flagsHex(PINVIS) }
  const BY_B_NAME: CastTargetSelector = { kind: 'name', query: '길동' }
  const BY_B_ID: CastTargetSelector = { kind: 'player', characterId: B }

  function realDeps(): PlayerTargetDeps {
    const resolveCharacterName = (id: string): string | undefined => NAMES[id]
    const resolveActorFlags = (id: string): string => FLAGS[id] ?? ''
    return {
      resolveRoomPlayer: createRoomPlayerResolver(resolveCharacterName, resolveActorFlags),
      resolveRoomPlayerById: createRoomPlayerByIdResolver(resolveCharacterName, resolveActorFlags),
      resolveCharacterName,
      isLive: () => true,
      hasPositiveHp: () => true,
    }
  }

  function roomWithB(): RoomNode {
    const r = makeRoom()
    r.occupants.add(ME)
    r.occupants.add(B)
    r.creatures.push(makeCreatureTarget({ instanceId: 'mob-orc', name: '오크' }))
    return r
  }

  it.each(ROWS_13)(
    '%s — 감지 없는 시전자가 투명한 B를 이름·id로 지목하면 주문별 notFound',
    (_e, rule) => {
      const deps = realDeps()
      expect(resolveBuffTarget(deps, roomWithB(), ME, CASTER_FLAGS, rule, BY_B_NAME)).toEqual(
        notFound(rule),
      )
      expect(resolveBuffTarget(deps, roomWithB(), ME, CASTER_FLAGS, rule, BY_B_ID)).toEqual(
        notFound(rule),
      )
    },
  )

  it.each(ROWS_13)(
    '%s — 은둔감지(PDINVI) 시전자는 투명한 B를 이름·id로 player 지목한다',
    (_e, rule) => {
      const deps = realDeps()
      const seer = flagsHex(PDINVI)
      const expected = { kind: 'player', characterId: B, name: '길동' }
      expect(resolveBuffTarget(deps, roomWithB(), ME, seer, rule, BY_B_NAME)).toEqual(expected)
      expect(resolveBuffTarget(deps, roomWithB(), ME, seer, rule, BY_B_ID)).toEqual(expected)
    },
  )

  it.each(ROWS_13)('%s — 방 몬스터 이름을 지목하면 주문별 notFound', (_e, rule) => {
    const r = roomWithB()
    expect(r.creatures.map((c) => c.name)).toEqual(['오크'])
    expect(
      resolveBuffTarget(realDeps(), r, ME, flagsHex(PDINVI), rule, { kind: 'name', query: '오크' }),
    ).toEqual(notFound(rule))
  })
})

// ── 게이트 ⑥ 버프 통과(Story 12, D2) ─────────────────────────────────────────

describe('checkSpellGates ⑥ — 버프 통과', () => {
  /** ①~⑤를 모두 통과하는 입력 — 플래그 없음·일반 방·대기 없음. */
  function spellGateInput(spellNo: number): CastSpellGateInput {
    return { flags: '0'.repeat(16), spellQuery: nameOf(spellNo), room: makeRoom(), now: 100, nextCastAt: 0 }
  }

  /** 네 표(공격·지원·디버프·버프) 중 하나에 들어 있는지. */
  function isWired(spellNo: number): boolean {
    return (
      ospellOf(spellNo) !== undefined ||
      SUPPORT_SPELLS.has(spellNo) ||
      DEBUFF_CAST_RULES.has(spellNo) ||
      BUFF_CAST_RULES.has(spellNo)
    )
  }

  it.each(ALL_RULES.map((rule) => [rule.effect, rule] as const))(
    '%s — kind buff와 표 행을 싣고 통과한다',
    (_e, rule) => {
      expect(checkSpellGates(spellGateInput(rule.spellNo))).toEqual({
        ok: true,
        kind: 'buff',
        spellNo: rule.spellNo,
        rule,
      })
    },
  )

  it('checkCastGates는 버프면 ①~⑥ 통과 결과를 그대로 돌려준다(⑧은 checkBuffGates 몫)', () => {
    // 마나 0·미습득 시전자여도 합성 함수는 버프 ⑧을 평가하지 않는다.
    const input = { ...spellGateInput(SPELL_NO.SPROTE), caster: caster({ mp: 0, knows: false }) }
    expect(checkCastGates(input)).toEqual({
      ok: true,
      kind: 'buff',
      spellNo: SPELL_NO.SPROTE,
      rule: ruleOf(SPELL_NO.SPROTE),
    })
  })

  it('네 표 밖 주문(카탈로그 순회의 첫 주문)은 미연결 문구로 거부하고 ⑤ 통과를 알린다', () => {
    const unwired = SPELL_CATALOG.find((entry) => !isWired(entry.spellNo))
    if (unwired === undefined) throw new Error('네 표 밖 주문이 카탈로그에 없다')
    expect(checkSpellGates(spellGateInput(unwired.spellNo))).toEqual({
      ok: false,
      message: SPELL_NOT_WIRED_MESSAGE,
      passedWait: true,
    })
  })

  it('네 표는 서로 겹치지 않는다', () => {
    const keys = [
      ...SPELL_CATALOG.filter((entry) => ospellOf(entry.spellNo) !== undefined).map(
        (entry) => entry.spellNo,
      ),
      ...SUPPORT_SPELLS.keys(),
      ...DEBUFF_CAST_RULES.keys(),
      ...BUFF_CAST_RULES.keys(),
    ]
    expect(new Set(keys).size).toBe(keys.length)
  })
})
