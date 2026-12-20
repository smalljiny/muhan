import { REALM, OSPELL_GRID, SPELL_NO, type OspellEntry } from 'shared'
import { dice } from '../combat/dice.js'
import { accumulateDamage, registerEnemy } from '../combat/enmity.js'
import { INVINCIBLE, MAGE } from '../combat/constants.js'
import { combatantHp, applyCombatantDamage, type Combatant } from '../combat/combatant.js'
import { fireDeath } from '../combat/resolveAttack.js'
import { hasFlag } from '../world/door.js'
import { F_ISSET, MRMAGI, PRMAGI } from '../world/hexFlags.js'
import type { Caster } from './caster.js'
import type { CastContext } from './castContext.js'
import type { SpellDispatch } from './dispatch.js'
import { mprofic } from './mprofic.js'
import { realmGrowthAmount } from './realmGrowth.js'

/**
 * offensiveSpell — 공격 주문 20종의 데미지 산술·방상성·마법저항·사망 처리 실행 이식(magic1.c:820-1236, offensive_spell).
 *
 * ## 범위 경계 (데미지 전용 — 게이트 분리)
 * 오라클 offensive_spell은 마나 소비(`mpcur -= osp->mp`)·spell_fail 굴림·knowledge 게이트를 함수 안에
 * 인터리브하지만, 이 포트는 마나·knowledge 게이트를 S4 시전 게이트(gate.ts)로 분리했다 —
 * offensiveSpell은 게이트 통과 **이후**의 데미지 산술만 담당한다(마나를 여기서 다시 소비하지 않는다).
 * 예외로 tier-5 도술사 검사는 오라클과 같은 주사위 직후 위치에 이 함수가 직접 둔다(아래 절).
 * 시전 진입 경로(몬스터 crtSpell·플레이어 시전)는 `evaluateGate`(mana·knowledge)를 통과시킨 뒤 공통 코어
 * `castOffensiveAt`(castOffensive.ts)을 거쳐 이 함수를 호출한다.
 *
 * ## 마나 소비·spell_fail 위치
 * 오라클은 offensive_spell 안에서 마나를 소비하고 피해량 주사위 앞에 `spell_fail(ply_ptr)`를 클래스 조건 없이
 * 굴린다(magic1.c:1086-1091). 이 포트는 두 단계를 공통 코어 `castOffensiveAt`에 둔다 — 코어가 마나를
 * 소비한 뒤 `spellFail`을 굴려, 실패하면 이 함수를 호출하지 않는다. 이 함수 안에는 마나 소비·spell_fail이 없다.
 *
 * ## tier-5 도술사 전용 제약 (주사위 직후·gated 한정 검사)
 * 오라클은 tier-5 공격 주문 4종(SICEBL=14·STHUND=38·SEQUAK=39·SFLFIL=40)을 피해 주사위를 굴린 **뒤**
 * `if(class != MAGE && class < INVINCIBLE) return(0)`로 차단한다(magic1.c:1093-1115, "도술사만이 쓸 수 있는 마법").
 * 이 포트도 같은 자리 — `applySpellDamage` 1단계(주사위·max(1)) 직후 — 에서 검사해 `{blocked:'mage-only'}`를
 * 돌려준다. 주사위 난수는 이미 소비됐고, 대상 HP·장부·적대 리스트·사망 seam은 건드리지 않는다.
 * 검사는 `ctx.gated`(CAST — 플레이어·몬스터 시전)일 때만 한다. `gated=false`(아이템 전달 seam, #205)는
 * `CastContext`의 게이트 우회 계약대로 차단하지 않는다 — 오라클 검사는 입력 주문명(`str[1]`) 접두 비교라
 * 아이템 경로에서는 사실상 발동하지 않는다.
 *
 * ## 적대 등록 (오라클 add_enm_crt, magic1.c:1129-1132)
 * creature 대상이면 장부 누적(`accumulateDamage`) 직후·HP 차감과 사망 seam 전에 `registerEnemy`로 시전자를
 * 대상의 적 리스트에 넣는다. 사망 보상은 사망 시점 `enemies`에 있고 장부 피해가 양수인 기여자만 받으므로
 * (deathDistribution) 사망 seam 전에 등록해야 첫 주문 처치도 보상된다. MAGE 차단·사망 가드(hp<1 no-op)에서
 * 멈추면 등록하지 않는다. 마법저항으로 0 피해가 나도 장부 누적 단계에 도달했으므로 등록한다.
 *
 * ## PINVIS 해제는 이 모듈 밖이다
 * 오라클은 시전 시 caster PINVIS(은둔)를 해제한다(magic1.c:846-851, 마나·습득 게이트 뒤·대상 탐색 전). 이 모듈은
 * 해제하지 않는다. 몬스터 시전(#84 S6)은 flags가 immutable hex라 여전히 cosmetic no-op이고, 플레이어 경로는 cast
 * 핸들러(`ws/handlers/cast.ts`)가 ⑦·⑧ 통과 직후·대상 해석 전에 `castUnveil`로 `buffs[SINVIS]`를 지운다(#229).
 *
 * ## in-place carve-out
 * target hp 차감·ledger 누적·death 실행은 순수-함수 원칙의 승인된 combat carve-out이다(resolveAttack 선례).
 * hp는 Combatant 스냅샷(target.hpCurrent)이 아니라 **원본 참조**(instance.hpcur/state.hpCurrent)로 읽고 쓴다 —
 * 스냅샷은 adapt 시점 뷰라 차감이 desync되기 때문이다.
 */

// ── 방 상성 플래그 비트(room.flags number[], hasFlag) — world/roomFlags.ts 기준 ─
// 중복 정의 제거: realm 4종은 world/roomFlags.ts가 담당한다. 여기서는 import 후 배럴 호환을
// 위해 그대로 재노출한다(magic/index.ts가 이 심볼들을 re-export).
export { REARTH, RWINDR, RFIRER, RWATER } from '../world/roomFlags.js'
import { REARTH, RWINDR, RFIRER, RWATER } from '../world/roomFlags.js'

/** bonusType → mprofic 나눗수 K(magic1.c:853-865). 1→10, 2→6, 3→4. */
const BNS_DIVISOR: Record<number, number> = { 1: 10, 2: 6, 3: 4 }

/**
 * 데미지 적용 결과 — 적용 피해(저항 後)·사망 여부·realm 성장량. no-op(이미 사망)은 전부 0/false.
 *
 * `realmGrowth`는 이번 피해로 시전자 `realm[osp.realm-1]`이 자라는 양이다(magic1.c:1128, PvE 한정 —
 * PLAYER 대상은 0). deathDistribution의 exp delta 반환 선례처럼 **성장량만 보고**하고 실 realm write는
 * 호출부가 한다 — 플레이어 시전자는 #122 시전 핸들러(`applyRealmGrowth`, D13), 몬스터 시전자는 담당 이슈 미등록.
 * offensiveSpell은 caster.realm을 변형하지 않는다.
 */
export interface SpellDamageOutcome {
  readonly dmg: number
  readonly died: boolean
  readonly realmGrowth: number
}

/**
 * tier5 도술사 전용 차단 결과 — gated 시전에서 비-MAGE(class < INVINCIBLE)가 tier5를 쓰면 돌려준다.
 * 주사위 난수는 소비됐고 대상 상태는 그대로다(magic1.c:1093-1115 `return(0)`).
 */
export interface SpellBlocked {
  readonly blocked: 'mage-only'
}

/**
 * MAGE 전용 tier5 공격 주문 4종(SICEBL 14·STHUND 38·SEQUAK 39·SFLFIL 40, magic1.c:1096-1115).
 * 몬스터 88종(비-MAGE·비-INVINCIBLE)도 이 주문을 알고 있어 라이브에서 도달한다.
 */
export const TIER5_MAGE_ONLY: ReadonlySet<number> = new Set([
  SPELL_NO.SICEBL,
  SPELL_NO.STHUND,
  SPELL_NO.SEQUAK,
  SPELL_NO.SFLFIL,
])

/** 차단 결과 단일 인스턴스 — 불변 객체라 호출마다 새로 만들 필요가 없다. */
const MAGE_ONLY_BLOCKED: SpellBlocked = Object.freeze({ blocked: 'mage-only' })

/** offensiveSpell 요청 — caster(bns 입력)·casterId(ledger 키)·target(Combatant)·ctx. */
export interface OffensiveSpellRequest {
  readonly caster: Caster
  readonly casterId: string
  readonly target: Combatant
  readonly ctx: CastContext
}

/** 디스패치 핸들러 형태 — 등록 시 osp를 캡처하고 요청만 받는다. */
export type OffensiveSpellHandler = (
  req: OffensiveSpellRequest,
) => SpellDamageOutcome | SpellBlocked

/**
 * 방 상성 보정 — osp.realm과 방 realm 플래그를 대조해 bns를 강화(×2)·약화(min(-bns,-5))한다.
 * else-if 체인(한 방에 한 realm 플래그, magic1.c:867-895). 상극: 물↔불, 바람↔땅.
 */
function applyRoomAffinity(bns: number, realm: number, roomFlags: number[]): number {
  if (hasFlag(roomFlags, RWATER)) {
    if (realm === REALM.WATER) return bns * 2
    if (realm === REALM.FIRE) return Math.min(-bns, -5)
  } else if (hasFlag(roomFlags, RFIRER)) {
    if (realm === REALM.FIRE) return bns * 2
    if (realm === REALM.WATER) return Math.min(-bns, -5)
  } else if (hasFlag(roomFlags, RWINDR)) {
    if (realm === REALM.WIND) return bns * 2
    if (realm === REALM.EARTH) return Math.min(-bns, -5)
  } else if (hasFlag(roomFlags, REARTH)) {
    if (realm === REALM.EARTH) return bns * 2
    if (realm === REALM.WIND) return Math.min(-bns, -5)
  }
  return bns
}

/**
 * bns 계산 — `intBonus + trunc(mprofic(class, realm, osp.realm) / K)` 뒤 방 상성 보정(T5.2·T5.3).
 *
 * ## 아이템 경로 (D9)
 * 원본은 지능·숙련 산술만 `if(how == CAST)`로 더하고(magic1.c:853-866), 방 상성 블록(:868-891)은 how와
 * 무관하다. 그래서 아이템 경로(gated=false)는 bns=0에서 상성만 적용한다 — 같은 realm 방은 `0*2=0`, 상극
 * realm 방은 `MIN(-0,-5) = -5`다. 자기대상(`castOffensiveSelf`)도 이 함수를 쓰므로 함께 적용된다.
 *
 * ctx는 `room`·`gated`만 읽는다.
 */
export function computeBns(
  caster: Caster,
  osp: OspellEntry,
  ctx: Pick<CastContext, 'room' | 'gated'>,
): number {
  // 지능·숙련은 CAST만 더한다(아이템 경로 0). 방 상성은 경로와 무관하게 적용한다.
  const bns = ctx.gated ? castBns(caster, osp) : 0
  return applyRoomAffinity(bns, osp.realm, ctx.room.flags)
}

/** CAST bns 산술 — `intBonus + trunc(mprofic / K)`(magic1.c:853-866). */
function castBns(caster: Caster, osp: OspellEntry): number {
  const k = BNS_DIVISOR[osp.bonusType] ?? 1
  return caster.intBonus + Math.trunc(mprofic(caster.class, caster.realm, osp.realm) / k)
}

/** tier5 주문을 비-MAGE·INVINCIBLE 미만 클래스가 시전하는지(magic1.c:1097 `class != MAGE && class < INVINCIBLE`). */
function isMageOnlyBlocked(casterClass: number, spellNo: number): boolean {
  return TIER5_MAGE_ONLY.has(spellNo) && casterClass !== MAGE && casterClass < INVINCIBLE
}

/**
 * rollSpellDamage — 피해 주사위를 굴리고 tier5 도술사 검사를 한다(magic1.c:1093-1115).
 *   1. dmg = max(1, dice(ndice, sdice, pdice + computeBns))  — 방 상성 포함 bns, max(1)
 *   2. gated && tier5 && 비-MAGE(class < INVINCIBLE)면 `{blocked:'mage-only'}` — 주사위 난수만 소비
 * 상태를 바꾸지 않는다. 피해를 어디에 어떻게 적용할지는 호출자가 정한다.
 */
export function rollSpellDamage(
  caster: Caster,
  osp: OspellEntry,
  ctx: Pick<CastContext, 'rng' | 'room' | 'gated'>,
): number | SpellBlocked {
  const bns = computeBns(caster, osp, ctx)
  const dmg = Math.max(1, dice(osp.ndice, osp.sdice, osp.pdice + bns, ctx.rng))
  if (ctx.gated && isMageOnlyBlocked(caster.class, osp.spellNo)) return MAGE_ONLY_BLOCKED
  return dmg
}

/**
 * 마법저항 감산 입력 `piety + intelligence` — 저항 비트가 없으면 undefined(magic1.c:1117-1119).
 * 몬스터는 MRMAGI와 인스턴스 piety·intelligence, 사람은 PRMAGI와 전투상태 piety·effectiveIntelligence다.
 */
function magicResistance(target: OffensiveSpellRequest['target']): number | undefined {
  if (target.kind === 'creature') {
    const inst = target.instance
    return F_ISSET(inst.flags, MRMAGI) ? inst.piety + inst.intelligence : undefined
  }
  const { state } = target
  return F_ISSET(target.flags, PRMAGI) ? state.piety + state.effectiveIntelligence : undefined
}

/**
 * applySpellDamage — 데미지 순서를 정확히 이 순서로 적용한다(T5.5, magic1.c:1096-1170):
 *   1. dmg = max(1, dice(ndice, sdice, pdice+bns))         — max(1)은 저항 前
 *   1a. gated && tier5 && 비-MAGE(class < INVINCIBLE)면 {blocked:'mage-only'} — 주사위만 소비, 상태 불변
 *   2. 저항 감산(몬스터 MRMAGI·사람 PRMAGI) — dmg 0까지, 재-clamp 금지(0 데미지 보존)
 *   3. hpBefore 읽기; hp<1이면 no-op(재진입 death 재실행 방지, resolveAttack DEAD_DEFENDER_NOOP 선례)
 *   4. m = min(hpBefore, dmg)                              — 오버킬 캡(저항 後·차감 前)
 *   5. ledger 누적 accumulateDamage(casterId, m) → 적대 등록 registerEnemy(casterId) → realm 성장량.
 *      creature 대상만 탄다(magic1.c:1122-1132, 오라클 crt->type != PLAYER 단일 가드). hp 차감 前.
 *      성장량만 보고한다(caster.realm write 없음 — 플레이어는 #122 시전 핸들러 applyRealmGrowth(D13),
 *      몬스터 시전자는 담당 이슈 미등록). 기존 데미지·ledger·death 순서 불변.
 *   6. hp -= dmg (원본 ref in-place)
 *   7. hp<1이면 death seam 정확히 1회(auto-hit — 다중공격·hit 굴림 없음, #82 seam 재사용)
 */
function applySpellDamage(
  req: OffensiveSpellRequest,
  osp: OspellEntry,
): SpellDamageOutcome | SpellBlocked {
  const { caster, casterId, target, ctx } = req
  // 1·1a. dmg 굴림 + max(1) 저항 前 clamp → tier5 도술사 검사(gated 한정). 차단이면 대상 상태 불변.
  const rolled = rollSpellDamage(caster, osp, ctx)
  if (typeof rolled !== 'number') return rolled
  let dmg = rolled

  // 2. 마법저항 — 몬스터 MRMAGI·사람 PRMAGI(magic1.c:1117-1121). 사람은 전투상태 piety·유효 지능을 쓴다
  //    (pvp-spell-debuff-opening D4 — 예전 "piety store 없음" 보류는 PlayerCombatState.piety가 생겨 근거가 사라졌다).
  //    dmg -= trunc(dmg*2*min(50, piety+int)/100). piety+int>=50이면 완전 무효(dmg 0). 재-clamp 금지.
  const resistance = magicResistance(target)
  if (resistance !== undefined) {
    dmg -= Math.trunc((dmg * 2 * Math.min(50, resistance)) / 100)
  }

  // 3. no-op 가드 — 이미 사망(hp<1)한 대상엔 차감·death·ledger·성장 없이 반환.
  const hpBefore = combatantHp(target)
  if (hpBefore < 1) return { dmg: 0, died: false, realmGrowth: 0 }

  // 4. 오버킬 캡(저항 後, 차감 前).
  const m = Math.min(hpBefore, dmg)

  // 5. ledger 누적 + realm 성장량 — creature 대상만(오라클 crt->type != PLAYER 단일 가드). ledger→growth
  // 순서 유지. PLAYER 대상(PvP·자기대상)은 이 블록을 건너뛰어 성장 0. experience는 선택 필드 → ?? 0
  // (deathDistribution 선례). 성장량만 보고 — caster.realm 실 write는 플레이어면 #122 시전 핸들러
  // (applyRealmGrowth, D13), 몬스터 시전자면 담당 이슈 미등록.
  let realmGrowth = 0
  if (target.kind === 'creature') {
    accumulateDamage(ctx.ledger, casterId, m)
    // 적대 등록 — 장부 누적 직후, HP 차감·사망 seam 전(오라클 add_enm_crt, magic1.c:1129-1132).
    registerEnemy(target.instance, casterId)
    realmGrowth = realmGrowthAmount(m, target.instance.experience ?? 0, target.instance.hpmax)
  }

  // 6. hp 차감(원본 ref).
  applyCombatantDamage(target, dmg)

  // 7. 사망 처리 실행 — 정확히 1회(auto-hit, 근접과 공유하는 #82 death seam). CastContext는 ResolveContext 확장.
  const died = hpBefore - dmg < 1
  if (died) fireDeath(target, ctx)

  return { dmg, died, realmGrowth }
}

/**
 * offensiveSpell — bns 계산 → 데미지 적용. 공격 주문 20종 공통 effect(osp가 tier·realm·주사위를 담는다).
 * gated 시전에서 비-MAGE의 tier5는 주사위 뒤 `{blocked:'mage-only'}`로 끝난다(상태 불변).
 * casterId는 caster가 creature면 instanceId, player면 characterId(ledger 키). realm 성장(addrealm)은
 * outcome.realmGrowth로 보고한다(PvE 한정, magic1.c:1128) — 실 realm write는 플레이어면 #122 시전
 * 핸들러(applyRealmGrowth, D13), 몬스터 시전자면 담당 이슈 미등록.
 */
export function offensiveSpell(
  req: OffensiveSpellRequest,
  osp: OspellEntry,
): SpellDamageOutcome | SpellBlocked {
  return applySpellDamage(req, osp)
}

/**
 * S3 디스패치에 공격 주문 20종을 등록한다. OSPELL_GRID(20 엔트리 단일 출처)를 순회해 각 spellNo에
 * 해당 osp를 캡처한 offensiveSpell 핸들러를 연결한다. dispatch.register는 family-agnostic이지만
 * 이 함수는 OSPELL_GRID(offensive 20종)만 순회하므로 이 인스턴스에는 공격 주문만 안착한다
 * (비-offensive effect는 S7~S10이 자체 SpellDispatch 인스턴스에 등록).
 */
export function registerOffensiveSpells(dispatch: SpellDispatch<OffensiveSpellHandler>): void {
  for (const osp of OSPELL_GRID) {
    dispatch.register(osp.spellNo, (req) => offensiveSpell(req, osp))
  }
}
