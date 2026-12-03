import { bonusOf, ospellOf, type CreatureInstance, type OspellEntry } from 'shared'
import type { CombatRng } from '../combat/dice.js'
import type { ResolveContext } from '../combat/resolveAttack.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import type { SpellCastResult } from '../combat/combatTick.js'
import { toCombatant } from '../combat/combatant.js'
import {
  ASSASSIN,
  BARBARIAN,
  CLERIC,
  FIGHTER,
  INVINCIBLE,
  MAGE,
  PALADIN,
} from '../combat/constants.js'
import { F_ISSET } from '../world/hexFlags.js'
import { toCaster, type Caster } from './caster.js'
import { applyCastGate } from './gate.js'
import { spellFail } from './spellFail.js'
import { SpellDispatch } from './dispatch.js'
import { registerOffensiveSpells, type OffensiveSpellHandler } from './offensiveSpell.js'
import {
  registerInstantEffects,
  type HealOutcome,
  type InstantEffectHandler,
} from './instantEffects.js'
import type { CastContext } from './castContext.js'

/**
 * crtSpell — MMAGIC 몬스터의 시전 seam(update.c:654-701 crt_spell). CastSpellSeam 시그니처
 * `(caster, target, ctx) => 'cast'|'none'`를 **직접** 만족해 createCombatTick의 castSpell 의존에
 * 그대로 주입된다. 반환값의 의미는 오라클 라운드 재현이다:
 *   - 'cast' = 이번 라운드 근접을 주문이 대체한다(combatTick doMelee=false, update.c:348 return 1).
 *   - 'none' = 주문이 발동하지 않아 근접이 진행된다(return 0).
 *
 * ## 게이트가 곧 라운드 분기 (magic1.c:820-841 offensive_spell CAST 게이트)
 * 오라클 offensive_spell은 how==CAST일 때 함수 진입부에서 mana(`mpcur<mp`)·knowledge(`!S_ISSET`)를
 * 검사해 실패 시 return(0)한다. 이 포트는 그 게이트를 S4 applyCastGate(mana→class→knowledge)로 분리
 * 연결한다. 게이트 통과(마나 소비 발생) 뒤 spell_fail을 굴려(magic1.c:1086-1091, 클래스 필터 없음)
 * 실패하면 'none', 성공 시에만 S5 offensiveSpell(데미지 전용)을 호출한다. 게이트 실패·spell_fail 실패는
 * 곧 'none'(근접 진행)이라 어느 단계가 막든 오라클 return(0)과 동일하게 접힌다(spell_fail 실패는 마나
 * 소비 유지).
 *
 * ## 한 pick 규칙 (재추첨 금지, update.c:672-680)
 * 아는 주문에서 **한 번만** 선택한다. 선택된 주문이 비-offensive여도 재추첨하지 않는다 — 오라클은
 * 한 pick → cast 또는 return(0)이다. selectSpell을 순수 헬퍼로 분리해 이 규칙을 단일 지점에 고정한다.
 *
 * ## 비-offensive 분기 (G8 self-cast 치유 + #85 보류 경계)
 * offensive 20종은 S5 본체(게이트→데미지)를 탄다. 비-offensive 중 self-target 치유 3종(SVIGOR/SMENDW/
 * SFHEAL)은 주문별 게이트(passesSelfHealGate)를 통과하면 G7 healing effect(Story 10 instantEffects)를
 * 재사용해 자기 hp를 회복하고 'cast'(근접 대체)로 접는다(update.c:686 cmnd.num==2). 게이트는 오라클 주문별
 * 규칙을 따른다 — SVIGOR·SFHEAL은 CLERIC·PALADIN·class ≥ INVINCIBLE만 시전(magic2.c:40-43·magic5.c:266-270),
 * SMENDW는 class 게이트 없이(magic2.c:481-484 주석 처리) BARBARIAN·FIGHTER·ASSASSIN일 때만 spell_fail을
 * 굴린다. 게이트에 막히면 회복 없이 'none'(근접 진행)이다. 그 외 비-offensive는 게이트 진입 없이
 * 'none'(근접 진행)으로 접는다 — live delivery/버프 소비는 #106 보류. self-target 판정은 isSelfTargetSpell가
 * 단일 지점에 고정한다.
 */

// ── 주문번호 상수(mtype.h:233-289) ──────────────────────────────────────────
/** 회복(healing, self) — 비-offensive. */
const SVIGOR = 0
/** 삭풍(offensive tier1 WIND) — 빈 spells 폴백 기본값(update.c:673). */
const SHURTS = 1
/** 동설주(offensive tier5 WATER) — MAGE 전용. */
const SICEBL = 14
/** 원기회복(healing, self) — 비-offensive. */
const SMENDW = 18
/** 완치(healing, self) — 비-offensive. */
const SFHEAL = 19
/** 파천풍(offensive tier5 WIND) — MAGE 전용. */
const STHUND = 38
/** 지옥패(offensive tier5 EARTH) — MAGE 전용. */
const SEQUAK = 39
/** 태양안(offensive tier5 FIRE) — MAGE 전용. */
const SFLFIL = 40

/** spells 비트셋 폭 — 16바이트 = 128비트(update.c:663 for i<16, j<i*8+8). */
const SPELLS_BIT_WIDTH = 128
/** 아는 주문 후보 상한 — 오라클 known[10](update.c:661). */
const KNOWN_CAP = 10

/**
 * MAGE 전용 tier5 공격주문 4종(SICEBL·STHUND·SEQUAK·SFLFIL). 오라클 offensive_spell은 이 4종을
 * `if(class != MAGE && class < INVINCIBLE) return(0)`로 차단한다(magic1.c:900·1085, "도술사만이 쓸 수
 * 있는 마법"). A6 §3 · 검증: 88개 비-MAGE·비-INVINCIBLE 몬스터(구리 용 class0·황금 용 class2·사악한
 * 여사제 class3 등)가 이 tier5 주문을 오탑재하므로, 게이트로 라우팅해 근접 진행으로 접어야 한다.
 */
const TIER5_MAGE_ONLY: ReadonlySet<number> = new Set([SICEBL, STHUND, SEQUAK, SFLFIL])

/** tier5 게이트에 넘길 requiredClasses — 모듈 상수로 hoist(per-call 배열 할당 회피, cast hot path). */
const MAGE_ONLY: readonly number[] = [MAGE]

/** self 대상 치유 3종(update.c:681-684, cmnd.num==2). 전부 비-offensive라 #84 offensive 경로엔 미도달. */
const SELF_TARGET_SPELLS: ReadonlySet<number> = new Set([SVIGOR, SMENDW, SFHEAL])

/**
 * healer-class 게이트 대상 self-heal 주문 — SVIGOR(magic2.c:40-43)·SFHEAL(magic5.c:266-270)은
 * `class != CLERIC && class != PALADIN && class < INVINCIBLE`이면 return(0)한다.
 */
const HEALER_GATED_SPELLS: ReadonlySet<number> = new Set([SVIGOR, SFHEAL])

/** healer-class 게이트 허용 클래스 — `class >= INVINCIBLE`은 passesSelfHealGate가 별도 비교로 허용한다. */
const HEALER_CLASSES: ReadonlySet<number> = new Set([CLERIC, PALADIN])

/**
 * SMENDW spell_fail 대상 클래스 — magic2.c mend는 class 게이트가 주석 처리돼(481-484) 모든 클래스가
 * 시전하되, BARBARIAN·FIGHTER·ASSASSIN이면 spell_fail을 굴려 실패 시 return(0)한다.
 */
const SMENDW_FAIL_CLASSES: ReadonlySet<number> = new Set([BARBARIAN, FIGHTER, ASSASSIN])

/**
 * 공격주문 디스패치 — OSPELL_GRID 20종을 모듈 로드 시 1회 등록한다(정적 격자, per-round hot path는
 * O(1) 조회). spellNo → offensiveSpell 핸들러 해석으로 dispatch seam(S3)을 실사용 검증한다.
 */
const offensiveDispatch = new SpellDispatch<OffensiveSpellHandler>()
registerOffensiveSpells(offensiveDispatch)

/**
 * 즉발 effect 디스패치 — G7 report 핸들러(Story 10 instantEffects)를 모듈 로드 시 1회 등록한다. G8
 * 몬스터 self-cast는 이 인스턴스에서 치유(SVIGOR/SMENDW/SFHEAL) 핸들러를 해석해 회복 공식을 재구현하지
 * 않고 그대로 재사용한다(offensive/buff/debuff dispatch 재사용 금지 — 핸들러 타입 이질성, Story 6 패턴).
 */
const instantDispatch = new SpellDispatch<InstantEffectHandler>()
registerInstantEffects(instantDispatch)

/**
 * HealOutcome을 시전자 creature에 in-place 적용한다(worldGraph 승인 가변 carve-out — hpcur/mpcur는
 * 라이브 전투 필드, applyCombatantDamage 선례). toFull=완치(hpcur=hpmax), 스칼라=hpcur+healed를 hpmax로
 * clamp. self-target 3종(SVIGOR/SMENDW/SFHEAL)은 restoredMana를 내지 않으므로(SRESTO는 self-target 아님)
 * 마나 회복 분기는 이 경로에서 도달하지 않는다 — hp만 적용한다.
 */
function applySelfHeal(creature: CreatureInstance, outcome: HealOutcome): void {
  if (outcome.toFull) {
    creature.hpcur = creature.hpmax
  } else {
    creature.hpcur = Math.min(creature.hpmax, creature.hpcur + outcome.healed)
  }
}

/**
 * tier5 MAGE 전용 여부를 requiredClasses로 매핑한다. tier5 4종이면 [MAGE](비-MAGE·비-INVINCIBLE 차단),
 * 아니면 undefined(클래스 무제한). 게이트는 이 값으로 오라클 per-spell 클래스 제약을 재현한다.
 */
function mageOnly(spellNo: number): readonly number[] | undefined {
  return TIER5_MAGE_ONLY.has(spellNo) ? MAGE_ONLY : undefined
}

/**
 * 아는 주문을 비트 순서로 최대 10개 수집해 한 번만 선택한다(update.c:663-680). 순수 함수 —
 * 부수효과·게이트 없이 spellNo만 반환한다.
 *   - 빈 경우(아는 주문 없음): SHURTS(1) 폴백. rng를 호출하지 않는다(재추첨·랜덤 pick 없음).
 *   - 있는 경우: rng(1, knowctr)로 랜덤 인덱스 → known[i-1].
 */
export function selectSpell(spells: string, rng: CombatRng): number {
  const known: number[] = []
  for (let bit = 0; bit < SPELLS_BIT_WIDTH && known.length < KNOWN_CAP; bit += 1) {
    if (F_ISSET(spells, bit)) known.push(bit)
  }
  // 빈 경우 SHURTS 폴백 — 오라클: knowctr==0 → spl=1. 단 몬스터가 SHURTS를 아는 게 아니라 상수라
  // knowledge 게이트가 이후 막는다(빈 spells는 항상 'none'로 접힌다).
  if (known.length === 0) return SHURTS
  return known[rng(1, known.length) - 1]!
}

/**
 * self 대상 치유 주문 여부(update.c:681-687 cmnd.num). 이 3종은 전부 비-offensive라 #84 offensive
 * 시전 경로엔 도달하지 못한다 — self-target 실제 시전은 #85 비-offensive 본체가 채운다(forward-compat).
 */
export function isSelfTargetSpell(spellNo: number): boolean {
  return SELF_TARGET_SPELLS.has(spellNo)
}

/**
 * self-heal 주문별 오라클 게이트. 통과하면 true, 막히면 false(회복 없이 근접 진행).
 *   - SVIGOR·SFHEAL: CLERIC·PALADIN·class ≥ INVINCIBLE만 통과(magic2.c:40-43·magic5.c:266-270). 굴림 없음.
 *     SVIGOR의 BARBARIAN/FIGHTER spell_fail은 class 게이트가 먼저 걸러 CAST에선 도달 불가라 굴리지 않는다.
 *   - SMENDW: BARBARIAN·FIGHTER·ASSASSIN이면 spell_fail을 굴려 실패 시 false(magic2.c mend). 그 외 클래스는
 *     굴림 없이 통과(class 게이트는 481-484에서 주석 처리).
 */
function passesSelfHealGate(spellNo: number, caster: Caster, rng: CombatRng): boolean {
  if (HEALER_GATED_SPELLS.has(spellNo)) {
    return HEALER_CLASSES.has(caster.class) || caster.class >= INVINCIBLE
  }
  if (spellNo === SMENDW && SMENDW_FAIL_CLASSES.has(caster.class)) {
    return !spellFail(caster.class, caster.level, caster.intBonus, rng)
  }
  return true
}

/**
 * castSelfHeal — G8 몬스터 self-target 치유(update.c:686 cmnd.num==2). 주문별 게이트(passesSelfHealGate)를
 * 통과하면 G7 healing effect(Story 10 instantEffects)를 재사용해 회복량을 산출하고 시전자 자기 hp에 적용한
 * 뒤 'cast'(근접 대체)를 반환한다. 게이트에 막히면 회복 없이 'none'(근접 진행)이다.
 *
 *   - caster: toCaster(creature) — 회복 공식의 level/class/intBonus 입력.
 *   - pietyBonus: bonusOf(creature.piety) — Caster 6필드 계약이 piety를 노출하지 않아 사전 계산해 전달한다
 *     (instantEffects InstantEffectRequest.pietyBonus 계약, offensiveSpell.casterId 별도 필드 선례).
 *   - target: toCombatant(creature) — self 대상 참조. healing 핸들러는 target hp를 읽지 않으므로(회복량은
 *     caster 파생) 실 회복은 applySelfHeal이 creature에 직접 적용한다.
 *   - gated: false — 마나 게이트(applyCastGate)는 태우지 않는다. 주문별 class·spell_fail 게이트는
 *     passesSelfHealGate가 핸들러 호출 전에 판정한다(healing effect 핸들러는 gated를 읽지 않음).
 */
function castSelfHeal(
  creature: CreatureInstance,
  spellNo: number,
  ctx: ResolveContext,
): SpellCastResult {
  const handler = instantDispatch.resolve(spellNo)
  // self-target 3종(SVIGOR/SMENDW/SFHEAL)은 전부 REPORT_HANDLERS에 등록(방어적 가드).
  if (typeof handler !== 'function') return 'none'
  const selfCaster = toCaster(creature)
  if (!passesSelfHealGate(spellNo, selfCaster, ctx.rng)) return 'none'
  const castContext: CastContext = { ...ctx, gated: false }
  const outcome = handler({
    caster: selfCaster,
    pietyBonus: bonusOf(creature.piety),
    target: toCombatant(creature),
    ctx: castContext,
  })
  // self-target 3종은 전부 kind:'heal'(seam 즉발이 아님) — 방어적으로 heal만 적용한다.
  if (outcome.kind === 'heal') applySelfHeal(creature, outcome.heal)
  return 'cast'
}

/**
 * crtSpell — MMAGIC 몬스터의 시전 seam. CastSpellSeam(`(caster, target, ctx) => 'cast'|'none'`)을
 * 직접 만족한다. 한 pick → offensive면 게이트 → spell_fail 후 시전('cast'), 비-offensive·게이트
 * 실패·spell_fail 실패면 'none'.
 */
export function crtSpell(
  caster: CreatureInstance,
  target: PlayerCombatState,
  ctx: ResolveContext,
): SpellCastResult {
  // 1. 한 번만 선택(재추첨 없음).
  const spellNo = selectSpell(caster.spells, ctx.rng)

  // 2. offensive 판정 — ospellOf가 곧 offensive 게이트다. 카탈로그 offensive 집합 === OSPELL_GRID 집합이
  //    테스트로 고정돼(catalog.test.ts) ospellOf===undefined는 !offensive와 동치다.
  const osp = ospellOf(spellNo)
  if (osp === undefined) {
    // 2a. 비-offensive 중 self-target 치유(update.c:686 cmnd.num==2)는 주문별 게이트(passesSelfHealGate)를
    //     통과하면 G7 healing effect를 재사용해 자기 hp를 회복하고 'cast'(근접 대체)로 접는다. 게이트에
    //     막히거나 그 외 비-offensive면 'none'(근접 진행).
    //     ⚠️ 오라클 self-heal의 남은 차이는 이식하지 않는다:
    //       - 마나 검사·소비(mpcur<2/4/20 return 0, mpcur-=2/4/20, SMENDW spell_fail 실패 시 mpcur-=4):
    //         카탈로그에 치유 주문 mana 기준 값이 없다(offensive tier grid만 mp 보유). 날조 없이 이식 불가 →
    //         라이브 시전 배선이 채우는 #106 보류(D7).
    //       - SFHEAL 일일 제한(dec_daily(DL_FHEAL), class < CARETAKER만): daily 저장소가 없어 #106 보류(D8).
    if (isSelfTargetSpell(spellNo)) return castSelfHeal(caster, spellNo, ctx)
    return 'none'
  }

  return castOffensive(caster, target, spellNo, osp, ctx)
}

/**
 * castOffensive — offensive 시전 본체(게이트 → spell_fail → 데미지 핸들러). 게이트·spell_fail 어느 쪽이
 * 막아도 'none'(근접 진행), 핸들러까지 도달하면 'cast'(근접 대체)를 반환한다.
 */
function castOffensive(
  caster: CreatureInstance,
  target: PlayerCombatState,
  spellNo: number,
  osp: OspellEntry,
  ctx: ResolveContext,
): SpellCastResult {
  // 3. 시전 게이트 — mana → class(tier5 MAGE 전용) → knowledge. 통과 시에만 마나 소비.
  //    실패는 곧 근접 진행('none') — 오라클 offensive_spell CAST 게이트 return(0)과 동치.
  const spellCaster = toCaster(caster)
  const gate = applyCastGate(
    spellCaster,
    { manaCost: osp.mp, requiredClasses: mageOnly(spellNo), spellNo },
    true,
  )
  if (!gate.passed) return 'none'

  // 3a. magic1.c:1086-1091 — 마나 소비 뒤 spell_fail, 실패 시 return 0 → 'none'(마나 소비 유지, D1·D2).
  //     클래스 필터 없이 굴린다(D3). chance 행 없는 클래스는 굴림 미소비(D6).
  if (spellFail(spellCaster.class, spellCaster.level, spellCaster.intBonus, ctx.rng)) return 'none'

  // 4. offensive 시전 — dispatch로 spellNo→핸들러 해석(dispatch seam 검증). CAST 경로는 gated=true.
  const handler = offensiveDispatch.resolve(spellNo)
  if (typeof handler !== 'function') return 'none' // offensive 20종은 전부 등록(방어적 가드).

  const castContext: CastContext = { ...ctx, gated: true }
  handler({
    caster: spellCaster,
    casterId: caster.instanceId,
    target: toCombatant(target),
    ctx: castContext,
  })
  // 시전 성공 → 이번 라운드 근접을 대체한다(update.c:348 return 1).
  return 'cast'
}
