import { expect } from 'vitest'
import { SPELL_NO, type Character, type ServerEvent } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { CLERIC } from '../../combat/constants.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { spellCooldownSeconds } from '../../magic/castCooldown.js'
import { NOW, actor, callsOfType, type SetupOptions } from './attack.testutil.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import { expectWireValid, knownSpells } from '../castFixtures.testutil.js'
import { castSetupFor, type CastHarness } from './cast.testutil.js'

export const CASTER_ID = actor.characterId
export const ALLY_ID = 'char-2'
export const THIRD_ID = 'char-3'

/** 지원 주문 8종을 모두 아는 주문 저장소. */
const ALL_SUPPORT = knownSpells(
  SPELL_NO.SVIGOR,
  SPELL_NO.SMENDW,
  SPELL_NO.SFHEAL,
  SPELL_NO.SCUREP,
  SPELL_NO.SRMDIS,
  SPELL_NO.SRMBLD,
  SPELL_NO.SRVIGO,
  SPELL_NO.SRESTO,
)

/**
 * 능력치 — 지능·신앙 10이라 bonus가 0이다. 회복식의 `MAX(bonus[int], bonus[piety])` 항이 0이 되어
 * 기대 회복량을 레벨·굴림만으로 적을 수 있다.
 */
const NEUTRAL_STATS: Character['stats'] = [16, 18, 12, 10, 10]

/** 시전자 — CLERIC·레벨 7(L4=2)·HP는 상한보다 충분히 낮게, MP 충분. */
export function caster(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: CASTER_ID,
    name: '시전자',
    class: CLERIC,
    level: 7,
    stats: NEUTRAL_STATS,
    hpCurrent: 10,
    mpCurrent: 50,
    spells: ALL_SUPPORT,
    ...overrides,
  })
}

export function ally(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: ALLY_ID,
    name: '조력자',
    accountId: 'acc-2',
    hpCurrent: 5,
    mpCurrent: 3,
    ...overrides,
  })
}

export function third(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: THIRD_ID,
    name: '구경꾼',
    accountId: 'acc-3',
    hpCurrent: 6,
    mpCurrent: 4,
    ...overrides,
  })
}

/** 기본 rng는 최소 굴림 — spell_fail은 n=1이라 통과, 회복량은 주사위 최소. */
export function castSetup(options: SetupOptions = {}): CastHarness {
  return castSetupFor(caster, options)
}

/** 라이브 엔트리 — 없으면 시드 조립 오류이므로 던진다. */
function liveOf(h: CastHarness, characterId: string): LiveCharacter {
  const live = h.liveRegistry.get(characterId)
  if (live === undefined) throw new Error(`라이브 엔트리 없음: ${characterId}`)
  return live
}

/** 다른 플레이어의 전투상태를 등록한다(전투 중 대상 — D14). */
export function registerCombat(h: CastHarness, characterId: string, hpCurrent: number): void {
  const live = liveOf(h, characterId)
  h.combatRegistry.register(
    assemblePlayerCombatState(live, composeCharacterFlags(live.character, NOW), {
      hpCurrent,
      mpCurrent: live.character.mpCurrent,
      nextAttackAt: 0,
      nextCastAt: 0,
      charmList: [],
      charmedPlayers: [],
      charmedUntil: 0,
    }),
  )
}

export function docOf(h: CastHarness, characterId: string): Character {
  return liveOf(h, characterId).character
}

type MagicCast = Extract<ServerEvent, { type: 'magic:cast' }>
type Stats = Extract<ServerEvent, { type: 'character:stats' }>

/** 응답이 정확히 `[magic:cast, character:stats]`인지 확인하고 둘을 돌려준다. */
export function castAndStats(events: readonly ServerEvent[]): { cast: MagicCast; stats: Stats } {
  expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
  expectWireValid(events)
  const [cast, stats] = events
  if (cast?.type !== 'magic:cast' || stats?.type !== 'character:stats') {
    throw new Error('응답 형태 불일치')
  }
  return { cast, stats }
}

export function healAmount(cast: MagicCast): number {
  if (cast.outcome !== 'restored' || cast.effect.kind !== 'heal') {
    throw new Error(`heal 효과가 아니다: ${JSON.stringify(cast)}`)
  }
  return cast.effect.amount
}

export const CLERIC_COOLDOWN = spellCooldownSeconds(CLERIC)
export const markCountFor = (h: CastHarness, id: string): number =>
  h.markCharacterDirty.mock.calls.filter(([characterId]) => characterId === id).length

/** 한 하네스에서 한 이벤트 종류의 `sendToCharacter` 호출만. */
export const sentOf = (h: CastHarness, type: ServerEvent['type']): Array<[string, ServerEvent]> =>
  callsOfType(h.sendToCharacter, type)

// ── 거부 ──────────────────────────────────────────────────────────────────────

/** 이름 리졸버를 레지스트리와 떼어 `liveRegistry.get` 호출 수에 이름 조회가 섞이지 않게 한다. */
export const NAMES = new Map([
  [CASTER_ID, '시전자'],
  [ALLY_ID, '조력자'],
  [THIRD_ID, '구경꾼'],
])
export const resolveCharacterName = (id: string): string | undefined => NAMES.get(id)
