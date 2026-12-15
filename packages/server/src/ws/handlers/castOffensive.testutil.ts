import { SPELL_NO, emptySpellStore, setKnown, type Character, type ServerEvent } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { MAGE } from '../../combat/constants.js'
import { spellCooldownSeconds } from '../../magic/castCooldown.js'
import { ospOrThrow } from '../../magic/offensiveSpell.testutil.js'
import { makeToughCreature, type SetupOptions } from './attack.testutil.js'
import { nameOf } from '../castFixtures.testutil.js'
import { castSetupFor } from './cast.testutil.js'

// ── 픽스처 ────────────────────────────────────────────────────────────────────

/** 기준 공격 주문 — 삭풍(SHURTS, tier2 바람). */
const SPELL = SPELL_NO.SHURTS
export const OSP = ospOrThrow(SPELL)
/** tier5 도술사 전용 주문 — 비-MAGE가 쓰면 mage-only로 끝난다. */
const TIER5 = SPELL_NO.SICEBL
export const TIER5_OSP = ospOrThrow(TIER5)

export const SPELL_NAME = nameOf(SPELL)
export const TIER5_NAME = nameOf(TIER5)

/** MAGE 재시전 간격(3초) — 테스트가 상수를 직접 적지 않는다. */
export const MAGE_COOLDOWN = spellCooldownSeconds(MAGE)

/** 시전자 — MAGE·마나 충분·기준 주문과 tier5 주문 습득. */
export function caster(overrides: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: 'char-1',
    name: '시전자',
    class: MAGE,
    mpCurrent: 50,
    spells: setKnown(setKnown(emptySpellStore(), SPELL), TIER5),
    ...overrides,
  })
}

/**
 * 성장량이 생기는 몬스터 — hpmax 50·exp 100이라 한 번의 명중(최소 굴림)으로 죽지 않으면서
 * 성장량 trunc(피해 × 100 / 50)이 0보다 크다.
 */
export const GROWTH_HP = 50
export const makeGrowthCreature = () => makeToughCreature({ hpmax: GROWTH_HP, hpcur: GROWTH_HP })

/** 같은 방 다른 점유자 — 관찰자. */
export const observer = (): Character =>
  makeCharacter({ _id: 'char-2', name: '조력자', accountId: 'acc-2', experience: 7 })

/**
 * 시전 하네스 — 공용 `castSetupFor`에 이 파일의 시전자를 넘긴다. 기본 rng는 최소 굴림
 * (MAGE spell_fail 통과 → 명중, 피해 최소).
 */
export function castSetup(options: SetupOptions = {}) {
  return castSetupFor(caster, options)
}

type MagicCast = Extract<ServerEvent, { type: 'magic:cast' }>

export function magicCastOf(events: readonly ServerEvent[]): MagicCast {
  const first = events[0]
  if (first?.type !== 'magic:cast')
    throw new Error(`첫 이벤트가 magic:cast가 아니다: ${first?.type}`)
  return first
}

export function statsOf(
  events: readonly ServerEvent[],
): Extract<ServerEvent, { type: 'character:stats' }> {
  const stats = events.find((e) => e.type === 'character:stats')
  if (stats?.type !== 'character:stats') throw new Error('character:stats 없음')
  return stats
}

// ── 연결 격리 ────────────────────────────────────────────────────────────────
