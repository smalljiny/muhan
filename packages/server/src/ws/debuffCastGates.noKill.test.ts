import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type CreatureInstance } from 'shared'
import { DEBUFF_CAST_RULES, type DebuffCastRule } from '../magic/debuffSpells.js'
import { makeCreatureTarget, roomWith } from '../magic/offensiveSpell.testutil.js'
import { F_SET, MMALES, MUNKIL } from '../world/hexFlags.js'
import { RNOKIL } from '../world/moveGates.js'
import type { CastTargetDeps, CastTargetSelector } from './castGates.js'
import { resolveDebuffTarget, type DebuffTargetResult } from './debuffCastGates.js'

/**
 * 디버프 대상 해석의 안전지대(RNOKIL) 판정(debuff-safe-zone-gate 스펙 §3.1) — 다른 사람이 대상으로 정해진 직후에만
 * 거부한다. 미해석·3바이트 미만·자기 자신의 문구가 먼저이고 몬스터 대상은 판정하지 않는다.
 * 문구는 표를 읽지 않고 원문을 직접 적는다(표 값 자체를 고정한다).
 */

const CASTER_ID = 'char-me'
const OTHER_ID = 'char-other'
const NO_KILL_MESSAGE = '이 방에선 전투가 금지되있습니다.'
const NOT_WIRED = '아직 쓸 수 없는 주문입니다.'

function ruleOf(spellNo: number): DebuffCastRule {
  const rule = DEBUFF_CAST_RULES.get(spellNo)
  if (rule === undefined) throw new Error(`DEBUFF_CAST_RULES에 ${spellNo}가 없다`)
  return rule
}

/** [이름, 규칙, 없음 문구] — 몬스터 먼저 네 주문은 자기 지목도 없음 문구다. */
const CREATURE_FIRST = [
  ['혼동', ruleOf(SPELL_NO.SBEFUD), '그런 사람이 존재하지 않습니다.'],
  ['실명', ruleOf(SPELL_NO.SBLIND), '그런 사람이 존재하지 않습니다.'],
  ['공포', ruleOf(SPELL_NO.SFEARS), '그런 사람이 존재 하지 않습니다.'],
  ['봉합구', ruleOf(SPELL_NO.SSILNC), '그런 사람이 존재하지 않습니다.'],
] as const
/** [이름, 규칙, 없음 문구, 자기 지목 문구] */
const PLAYER_FIRST = [
  ['이혼대법', ruleOf(SPELL_NO.SCHARM), '그런 사람이 존재하지 않습니다.', NOT_WIRED],
  ['백치술', ruleOf(SPELL_NO.SDREXP), '그런 사람이 존재하지 않습니다 .', NOT_WIRED],
] as const
/** [이름, 규칙, 없음 문구, 자기 지목 문구] */
const ALL = [
  ...CREATURE_FIRST.map(([name, rule, notFound]) => [name, rule, notFound, notFound] as const),
  ...PLAYER_FIRST,
]

interface FakeWorld {
  readonly creature?: CreatureInstance
  readonly player?: string
}

/** 리졸버 4종 fake — 몬스터 리졸버는 `creature`, 사람 리졸버는 `player`를 돌려준다. */
function fakeDeps(world: FakeWorld): CastTargetDeps {
  return {
    resolveRoomCreature: vi.fn(() => world.creature),
    resolveRoomCreatureById: vi.fn(() => world.creature),
    resolveRoomPlayer: vi.fn(() => world.player),
    resolveRoomPlayerById: vi.fn(() => world.player),
  }
}

const noKillRoom = roomWith(RNOKIL)

function resolve(
  world: FakeWorld,
  rule: DebuffCastRule,
  selector: CastTargetSelector,
): DebuffTargetResult {
  return resolveDebuffTarget(fakeDeps(world), noKillRoom, CASTER_ID, '', rule, selector)
}

const byName = (query: string): CastTargetSelector => ({ kind: 'name', query, ordinal: 1 })
const byPlayer = (characterId: string): CastTargetSelector => ({ kind: 'player', characterId })
const BY_CREATURE: CastTargetSelector = { kind: 'creature', instanceId: 'crt-1' }

const rejected = (message: string) => ({ kind: 'rejected', message })

describe('resolveDebuffTarget 안전지대 — 다른 사람', () => {
  it.each(ALL)('%s: 이름으로 지목하면 안전지대 문구로 거부한다', (_, rule) => {
    expect(resolve({ player: OTHER_ID }, rule, byName('피해자'))).toEqual(rejected(NO_KILL_MESSAGE))
  })

  it.each(ALL)('%s: id로 지목하면 안전지대 문구로 거부한다', (_, rule) => {
    expect(resolve({ player: OTHER_ID }, rule, byPlayer(OTHER_ID))).toEqual(
      rejected(NO_KILL_MESSAGE),
    )
  })

  it.each(PLAYER_FIRST)(
    '%s(사람 먼저): 같은 이름의 몬스터가 있어도 사람으로 해석되면 거부한다',
    (_, rule) => {
      const world = { creature: makeCreatureTarget(), player: OTHER_ID }
      expect(resolve(world, rule, byName('고블'))).toEqual(rejected(NO_KILL_MESSAGE))
    },
  )

  it.each(PLAYER_FIRST)('%s(사람 먼저): 3바이트 미만 이름도 거부한다', (_, rule) => {
    expect(resolve({ player: OTHER_ID }, rule, byName('a'))).toEqual(rejected(NO_KILL_MESSAGE))
  })
})

describe('resolveDebuffTarget 안전지대 — 기존 대상 거부 문구가 먼저다', () => {
  it.each(ALL)('%s: 이름·id 모두 미해석이면 없음 문구', (_, rule, notFound) => {
    expect(resolve({}, rule, byName('없는이'))).toEqual(rejected(notFound))
    expect(resolve({}, rule, byPlayer(OTHER_ID))).toEqual(rejected(notFound))
  })

  it.each(ALL)('%s: 이름·id 모두 자기 자신이면 기존 자기 지목 문구', (_, rule, _notFound, self) => {
    const world = { player: CASTER_ID }
    expect(resolve(world, rule, byName('시전자'))).toEqual(rejected(self))
    expect(resolve(world, rule, byPlayer(CASTER_ID))).toEqual(rejected(self))
  })

  it.each(CREATURE_FIRST)('%s(몬스터 먼저): 3바이트 미만 이름은 없음 문구', (_, rule, notFound) => {
    expect(resolve({ player: OTHER_ID }, rule, byName('ab'))).toEqual(rejected(notFound))
  })

  it.each(ALL)('%s: 대상 없음(none)은 미연결 문구', (_, rule) => {
    expect(resolve({ player: OTHER_ID }, rule, { kind: 'none' })).toEqual(rejected(NOT_WIRED))
  })
})

describe('resolveDebuffTarget 안전지대 — 몬스터는 판정하지 않는다', () => {
  it.each(ALL)('%s: 이름·id로 지목한 몬스터는 creature 그대로다', (_, rule) => {
    const creature = makeCreatureTarget()
    expect(resolve({ creature }, rule, byName('고블'))).toEqual({ kind: 'creature', creature })
    expect(resolve({ creature }, rule, BY_CREATURE)).toEqual({ kind: 'creature', creature })
  })

  it.each(CREATURE_FIRST)(
    '%s(몬스터 먼저): 같은 이름의 사람이 있어도 몬스터가 잡히면 creature다',
    (_, rule) => {
      const creature = makeCreatureTarget()
      expect(resolve({ creature, player: OTHER_ID }, rule, byName('고블'))).toEqual({
        kind: 'creature',
        creature,
      })
    },
  )

  it('해칠 수 없는 몬스터(MUNKIL)의 문구도 그대로다', () => {
    const flags = F_SET(F_SET(makeCreatureTarget().flags, MUNKIL), MMALES)
    const creature = makeCreatureTarget({ flags })
    expect(resolve({ creature }, ruleOf(SPELL_NO.SBEFUD), BY_CREATURE)).toEqual(
      rejected('당신은 그를 해칠수 없습니다.'),
    )
  })
})
