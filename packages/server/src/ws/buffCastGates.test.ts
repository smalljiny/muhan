import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type RoomNode } from 'shared'
import type { Caster } from '../magic/caster.js'
import { BUFF_CAST_RULES, type BuffCastRule } from '../magic/buffSpells.js'
import { makeCaster, makeRoom } from '../magic/offensiveSpell.testutil.js'
import type { CastTargetSelector } from './castGates.js'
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
    expect(resolveBuffTarget(deps, room(), ME, rule, NONE)).toEqual(SELF)
    expectNoResolver(deps)
  })

  it.each(ROWS_13)('%s — 자기 이름은 self, 다른 라이브 사람 이름은 player다', (_e, rule) => {
    expect(resolveBuffTarget(makeDeps(), room(), ME, rule, BY_SELF_NAME)).toEqual(SELF)
    const deps = makeDeps()
    expect(resolveBuffTarget(deps, room(), ME, rule, { ...BY_OTHER_NAME, ordinal: 2 })).toEqual(
      OTHER_PLAYER,
    )
    expect(deps.resolveRoomPlayer).toHaveBeenCalledWith(expect.anything(), '길동', 2)
  })

  it.each(ROWS_13)('%s — 미해석·몬스터 이름은 주문별 notFound다', (_e, rule) => {
    expect(
      resolveBuffTarget(makeDeps(), room(), ME, rule, { kind: 'name', query: '없는사람' }),
    ).toEqual(notFound(rule))
    // 몬스터 이름 — 사람 리졸버는 몬스터를 찾지 않으므로 미해석과 같다.
    expect(
      resolveBuffTarget(makeDeps(), room(), ME, rule, { kind: 'name', query: '오크' }),
    ).toEqual(notFound(rule))
  })

  it.each(ROWS_13)('%s — 비라이브·HP 0 타인은 notFound다', (_e, rule) => {
    expect(resolveBuffTarget(makeDeps({ live: [ME] }), room(), ME, rule, BY_OTHER_NAME)).toEqual(
      notFound(rule),
    )
    expect(
      resolveBuffTarget(makeDeps({ hpZero: [OTHER] }), room(), ME, rule, BY_OTHER_NAME),
    ).toEqual(notFound(rule))
    expect(resolveBuffTarget(makeDeps({ hpZero: [OTHER] }), room(), ME, rule, BY_OTHER_ID)).toEqual(
      notFound(rule),
    )
  })

  it.each(ROWS_13)(
    '%s — player id: 자기는 self, 타인은 player, 미해석은 notFound다',
    (_e, rule) => {
      expect(resolveBuffTarget(makeDeps(), room(), ME, rule, BY_SELF_ID)).toEqual(SELF)
      expect(resolveBuffTarget(makeDeps(), room(), ME, rule, BY_OTHER_ID)).toEqual(OTHER_PLAYER)
      expect(
        resolveBuffTarget(makeDeps(), room(), ME, rule, { kind: 'player', characterId: 'gone' }),
      ).toEqual(notFound(rule))
    },
  )

  it.each(ROWS_13)('%s — creature 지목은 notFound이고 리졸버를 부르지 않는다', (_e, rule) => {
    const deps = makeDeps()
    expect(resolveBuffTarget(deps, room(), ME, rule, BY_CREATURE)).toEqual(notFound(rule))
    expectNoResolver(deps)
  })

  it('방한진·수생술의 notFound는 공백 원문이다', () => {
    const sel: CastTargetSelector = { kind: 'name', query: '없는사람' }
    const spaced = { kind: 'rejected', message: '그런 사람이 존재하지 않습니다 .' }
    expect(resolveBuffTarget(makeDeps(), room(), ME, RESIST_COLD, sel)).toEqual(spaced)
    expect(resolveBuffTarget(makeDeps(), room(), ME, BREATHE_WATER, sel)).toEqual(spaced)
  })

  it.each(ROWS_13)(
    '%s — HP 0 시전자의 self 분기(none·자기 이름·자기 id)는 notFound다(D21)',
    (_e, rule) => {
      const world: FakeWorld = { hpZero: [ME] }
      for (const sel of [NONE, BY_SELF_NAME, BY_SELF_ID]) {
        expect(resolveBuffTarget(makeDeps(world), room(), ME, rule, sel)).toEqual(notFound(rule))
      }
      // 타인 지목은 시전자 HP를 보지 않는다.
      expect(resolveBuffTarget(makeDeps(world), room(), ME, rule, BY_OTHER_NAME)).toEqual(
        OTHER_PLAYER,
      )
    },
  )
})

describe('resolveBuffTarget — selfOnly(발광)', () => {
  const ALL_SELECTORS = [NONE, BY_OTHER_NAME, BY_OTHER_ID, BY_CREATURE] as const

  it('네 selector 모두 self이고 리졸버를 부르지 않는다', () => {
    expect(LIGHT.targeting).toBe('selfOnly')
    for (const sel of ALL_SELECTORS) {
      const deps = makeDeps()
      expect(resolveBuffTarget(deps, room(), ME, LIGHT, sel)).toEqual(SELF)
      expectNoResolver(deps)
    }
  })

  it('HP 0 시전자는 모든 selector에서 포트 문구로 거부한다(D21)', () => {
    for (const sel of ALL_SELECTORS) {
      const deps = makeDeps({ hpZero: [ME] })
      expect(resolveBuffTarget(deps, room(), ME, LIGHT, sel)).toEqual({
        kind: 'rejected',
        message: LIGHT_HP_ZERO,
      })
      expectNoResolver(deps)
    }
  })
})
