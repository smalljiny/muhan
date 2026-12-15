/**
 * castOffensive — 몬스터·플레이어가 함께 쓰는 공격 주문 시전 공통 코어(magic1.c:1086-1132, offensive_spell
 * 실행부 — how 전 경로, 마나 차감은 CAST 한정). 오라클 순서를 한 곳에 고정한다:
 *   1. 마나 소비 `caster.mpCurrent -= osp.mp`(write-through) — 마나 차감은 `spendCastMana`(castContext.ts)가 CAST 경로에서만 한다.
 *   2. spell_fail 굴림(클래스 필터 없음, magic1.c:1089-1091) — 실패면 `{kind:'failed'}`(마나 소비 유지)
 *   3. offensiveSpell — 피해 주사위 → tier5 도술사 검사(gated 한정) → 저항·장부·적대 등록·HP·사망
 *
 * tier5 도술사 판정은 offensiveSpell 한 곳(주사위 직후)에서만 한다. 그래서 비-MAGE의 tier5 시전도(CAST 경로)
 * 마나를 소비하고 spell_fail·주사위 난수를 소비한 뒤 `{kind:'mage-only'}`로 끝난다(#221).
 *
 * 플레이어 자기대상 경로 `castOffensiveSelf`(magic1.c:894-1015)도 이 모듈에 둔다 — 같은 bns·도술사 판정을
 * 쓰지만 spell_fail·저항·장부·성장·사망이 없고 마나를 피해 뒤에 소비한다.
 */

import type { OspellEntry } from 'shared'
import type { Combatant } from '../combat/combatant.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import type { Caster } from './caster.js'
import type { ResolveContext } from '../combat/resolveAttack.js'
import { spendCastMana, type CastContext, type DeliveryFields } from './castContext.js'
import { SpellDispatch } from './dispatch.js'
import {
  registerOffensiveSpells,
  rollSpellDamage,
  type OffensiveSpellHandler,
  type SpellDamageOutcome,
} from './offensiveSpell.js'
import { spellFail } from './spellFail.js'

/** tier5 도술사 차단 결과 — 대상·자기대상 시전 결과가 함께 쓴다. */
export interface CastMageOnly {
  readonly kind: 'mage-only'
}

/** 공격 주문 시전 결과 — spell_fail 실패·도술사 차단·명중. */
export type CastOffensiveResult =
  | { readonly kind: 'failed' }
  | CastMageOnly
  | { readonly kind: 'hit'; readonly outcome: SpellDamageOutcome }

/**
 * 자기대상 시전 컨텍스트 — bns 계산용 room·gated, 마나 차감 분기용 delivery와 주사위 rng만 쓴다(사망 seam·장부
 * 없음). 생성은 `castContextOf`로 한다.
 */
export type SelfCastContext = Pick<ResolveContext, 'rng' | 'room'> & DeliveryFields

/**
 * 자기대상 공격 주문 결과 — 피해 적용 또는 도술사 차단.
 * `dmg`는 굴린 피해 전체(HP 1 클램프 前)이고, `clampedToOne`은 HP가 1 미만이 되어 1로 멈췄는지다.
 */
export type CastOffensiveSelfResult =
  { readonly kind: 'self'; readonly dmg: number; readonly clampedToOne: boolean } | CastMageOnly

/** 결과 상수 — 불변 객체라 호출마다 새로 만들 필요가 없다. */
const FAILED: CastOffensiveResult = Object.freeze({ kind: 'failed' })
const MAGE_ONLY: CastMageOnly = Object.freeze({ kind: 'mage-only' })

/**
 * 공격주문 디스패치 — OSPELL_GRID 20종을 모듈 로드 시 1회 등록한다(정적 격자, per-round hot path는
 * O(1) 조회). spellNo → offensiveSpell 핸들러 해석으로 dispatch seam(S3)을 실사용한다.
 */
const offensiveDispatch = new SpellDispatch<OffensiveSpellHandler>()
registerOffensiveSpells(offensiveDispatch)

/**
 * castOffensiveAt — 공격 주문을 대상에게 시전한다.
 *
 * ## delivery로 분기
 * 마나 차감은 `spendCastMana`(castContext.ts)가 CAST 경로에서만 한다. spell_fail·피해 순서는 경로와 무관하게 같고, tier5 도술사
 * 검사·bns는 offensiveSpell이 `ctx.gated`(delivery 파생)로 가른다(D2).
 *
 * ## 호출자 책임
 * 마나·습득 검사는 호출자가 `evaluateGate`(requiredClasses 없이 — mana·knowledge만)로 먼저 끝낸다. 이 함수는
 * 게이트를 다시 검사하지 않고 곧바로 마나를 소비한다. 클래스(tier5 도술사) 판정은 게이트가 아니라
 * offensiveSpell이 주사위 직후에 한다(D4).
 *
 * @param caster 시전자 — mpCurrent는 라이브 소스에 write-through 된다(toCaster).
 * @param casterId 장부·적대 리스트 키 — 몬스터면 instanceId, 플레이어면 characterId.
 * @param spellNo 주문번호 — 공격 주문 핸들러 해석 키. `osp.spellNo`와 같아야 한다.
 * @throws `osp.spellNo !== spellNo`이거나 spellNo에 공격 주문 핸들러가 없으면(호출자 불변식 위반) 마나·난수를
 *   건드리기 전에 throw한다.
 */
export function castOffensiveAt(
  caster: Caster,
  casterId: string,
  target: Combatant,
  spellNo: number,
  osp: OspellEntry,
  ctx: CastContext,
): CastOffensiveResult {
  // 0. 불변식 검사·핸들러 해석을 부수효과 전에 끝낸다 — 위반이면 마나·난수를 건드리지 않고 throw한다.
  if (osp.spellNo !== spellNo) {
    throw new Error(`osp.spellNo(${osp.spellNo})와 spellNo(${spellNo}) 불일치`)
  }
  const handler = offensiveDispatch.resolve(spellNo)
  if (handler === undefined) throw new Error(`공격 주문 핸들러 없음: spellNo ${spellNo}`)

  // 1. 마나 소비(magic1.c:1086-1087) — CAST 경로만.
  spendCastMana(caster, osp.mp, ctx.delivery)

  // 2. spell_fail — 실패해도 마나 소비는 유지한다(magic1.c:1089-1091). chance 행 없는 클래스는 굴림 없음.
  if (spellFail(caster.class, caster.level, caster.intBonus, ctx.rng)) return FAILED

  // 3. 피해 주사위 → 도술사 검사 → 피해 적용(offensiveSpell).
  const outcome = handler({ caster, casterId, target, ctx })
  if ('blocked' in outcome) return MAGE_ONLY
  return { kind: 'hit', outcome }
}

/**
 * castOffensiveSelf — 공격 주문을 시전자 자신에게 건다(플레이어 전용, magic1.c:894-1015 `cmnd->num == 2`).
 *
 * 오라클 순서를 그대로 따른다:
 *   1. dmg = max(1, dice(ndice, sdice, pdice + bns))   — bns는 대상 경로와 같은 computeBns(방 상성 포함)
 *   2. gated && tier5 && 비-MAGE(class < INVINCIBLE)면 `{kind:'mage-only'}` — 주사위만 소비, HP·MP 불변
 *   3. `selfState.hpCurrent -= dmg`
 *   4. `caster.mpCurrent -= osp.mp`(write-through) — 오라클은 피해 **뒤**에 마나를 소비한다
 *   5. HP가 1 미만이면 1로 클램프(`clampedToOne`) — 사망 없음(magic1.c:1009-1013)
 *
 * spell_fail·마법저항·장부·적대 등록·영역 성장·사망 seam이 없다. 마나·습득 검사는 호출자 책임(evaluateGate)이다.
 *
 * ## delivery로 분기
 * 4단계 마나 차감은 `spendCastMana`(castContext.ts)가 CAST 경로에서만 한다. 아이템 경로는 피해만 적용한다(magic1.c:922-923).
 *
 * ## in-place carve-out
 * HP·MP는 라이브 PlayerCombatState에 직접 쓴다(castOffensiveAt·applySpellDamage와 같은 combat carve-out).
 *
 * @param caster 시전자 — `toCaster(selfState)`여야 한다(mpCurrent write-through).
 * @param selfState 시전자 본인의 라이브 전투상태 — HP를 여기서 깎는다.
 * @throws `osp.spellNo !== spellNo`이면(호출자 불변식 위반) 난수·상태를 건드리기 전에 throw한다.
 */
export function castOffensiveSelf(
  caster: Caster,
  spellNo: number,
  osp: OspellEntry,
  selfState: PlayerCombatState,
  ctx: SelfCastContext,
): CastOffensiveSelfResult {
  if (osp.spellNo !== spellNo) {
    throw new Error(`osp.spellNo(${osp.spellNo})와 spellNo(${spellNo}) 불일치`)
  }

  // 1·2. 피해 주사위(max 1) → 도술사 검사(magic1.c:896-918). 마나 소비 前이라 거부 시 마나가 그대로다.
  const dmg = rollSpellDamage(caster, osp, ctx)
  if (typeof dmg !== 'number') return MAGE_ONLY

  // 3·4. HP 감소 → 마나 소비(magic1.c:920-923).
  selfState.hpCurrent -= dmg
  spendCastMana(caster, osp.mp, ctx.delivery)

  // 5. HP 1 클램프 — 자기대상은 사망하지 않는다(magic1.c:1009-1013).
  const clampedToOne = selfState.hpCurrent < 1
  if (clampedToOne) selfState.hpCurrent = 1

  return { kind: 'self', dmg, clampedToOne }
}
