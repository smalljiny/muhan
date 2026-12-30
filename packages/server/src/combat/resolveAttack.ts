import { proficDivisorOf, type CreatureInstance, type ObjectInstance, type RoomNode } from 'shared'
import type { CombatRng } from './dice.js'
import { combatantHp, applyCombatantDamage, type Combatant } from './combatant.js'
import type { PlayerCombatState } from './playerState.js'
import type { DamageLedger } from './enmity.js'
import type { WeaponIndex } from './weaponProficiency.js'
import { accumulateDamage } from './enmity.js'
import { playerBaseDamage, monsterDamage, hitThreshold, applyPaladinAlignment } from './attackStats.js'
import { resolveSpecialAttack, type SpecialAttackResult } from './specialAttack.js'
import {
  HIT_ROLL_MAX_PLAYER,
  HIT_ROLL_MAX_MONSTER,
  CRIT_MULTIPLIER_MIN,
  CRIT_MULTIPLIER_MAX,
  PALADIN,
  INVINCIBLE,
  DM,
} from './constants.js'
import { realmGrowthAmount } from '../magic/realmGrowth.js'
import { F_ISSET, PUPDMG, OALCRT, OCURSE, MBEFUD } from '../world/hexFlags.js'

/**
 * resolveAttack — 명중→피해→크리/불발→적용을 단일 파이프로 통합하고 HP<1이면 died=true를 반환하는(fire-free)
 * 오라클 충실 이식(플레이어 command5.c:207-345 / 몬스터 update.c:373-447, 플랜 G1/G5).
 *
 * Story 10(T10.1): death seam 실행은 호출자(initiateAttack/combatTick)가 담당한다 — 근접 라운드가
 * target death를 end-of-round로 지연해 "막타치면 target 생존"을 재현하려면 resolveAttack이 즉시
 * 실행하면 안 되기 때문이다. fireDeath·ResolveContext seam은 magic offensiveSpell 공유로 무변경이다.
 *
 * 순수 함수: 전역 상태·Date.now·Math.random 없이 모든 랜덤을 ctx.rng(주입 CombatRng)로만 굴린다.
 * 직접 하는 in-place 변형은 defender HP 차감(worldGraph 승인 carve-out)·ledger 누적뿐이며 AttackOutcome은
 * 매번 새 객체다. 공격자의 무기와 명중 수치는 주입받은 `ctx.dropWeapon`이 바꿀 수 있다.
 *
 * byte-fidelity 함정:
 *   - 모든 `/`는 C 정수 나눗셈 = Math.trunc(다중공격 count의 (level-97)/10, mod_profic 나눗수).
 *   - 플레이어 정상타만 max(1,n)(command5.c:266). 몬스터 경로는 monsterDamage 반환값을 재클램프하지
 *     않는다 — MBEFUD 약한 몬스터의 합법적 0 피해를 1로 되돌리지 않기 위함.
 *   - 크리 굴림 `mrand(1,100)`은 오라클 `||` 좌변이라 항상 소비된다(OALCRT 자동크리에도). 불발 굴림은
 *     크리 미발동 & 무기 착용 시에만 소비한다.
 *   - 의도적 미이식: 크리 시 무기 파괴 굴림 `mrand(1,100)<3`(command5.c:290).
 *     `if(crt->class>=DM)n=0`(command5.c:264)은 사람 대상만 이식, 몬스터
 *     대상은 미이식(PvE 1종 영향). 무기 마모(shotscur)는 플래그로만 드러낸다.
 *   - 불발의 무기 해제와 명중 수치 재계산(command5.c:302-313)은 `ctx.dropWeapon`이 한다.
 *   - 무기 숙련 성장은 양만 계산해 `ctx.growWeaponProficiency`로 알린다. 문서 반영은 연결 계층이 한다.
 */

/** 사망 seam은 (dead, room, now)를 인자로 받는다(사전 바인딩 금지). Story 9가 deps만 바인딩한다. */
export interface ResolveContext {
  readonly rng: CombatRng
  readonly room: RoomNode
  readonly now: number
  readonly fireCreatureDeath: (dead: CreatureInstance, room: RoomNode, now: number) => void
  readonly firePlayerDeath: (dead: PlayerCombatState, room: RoomNode, now: number) => void
  readonly ledger: DamageLedger
  /** 몬스터를 무기로 맞힌 타격마다 성장량(1 이상)을 알린다. 사망 seam보다 먼저 부른다(command5.c:329-338). */
  readonly growWeaponProficiency?: (characterId: string, index: WeaponIndex, amount: number) => void
  /**
   * 무기를 떨어뜨린 타격마다 공격자의 전투 상태로 부른다. 무기를 비우고 명중 수치를 바꾸면 남은 타격이
   * 그 값을 쓴다. 떨어뜨린 무기 문서를 돌려주고, 처리하지 못하면 `undefined`를 돌려준다. 던지지 않는다.
   */
  readonly dropWeapon?: (state: PlayerCombatState) => ObjectInstance | undefined
}

/**
 * 단일 타격 결과(메시지 렌더링 입력). 무기 마모·낙하는 플래그만 싣는다.
 * specialAttack은 몬스터 명중 타격일 때만 non-null이다(플레이어·미명중은 null).
 */
export interface AttackDescriptor {
  readonly hit: boolean
  readonly damage: number
  readonly critical: boolean
  readonly fumble: boolean
  readonly durabilityHit: boolean
  readonly weaponDropped: boolean
  /**
   * 몬스터 특수공격(update.c:387~480) 결과 마커 — 브레스·에너지드레인·독·질병·실명·장비용해 서술.
   * 여기선 마커만 드러낸다. 상태 부여는 라운드 통지기가, 경험치 차감은 combatTick의 `drainExperience` seam이 하고,
   * 장비용해는 아직 적용하지 않는다. 플레이어·미명중은 null.
   */
  readonly specialAttack: SpecialAttackResult | null
}

/** 라운드 전체 결과. 필드는 다중공격 타격들의 집계(하나라도 명중/크리/불발)다. */
export interface AttackOutcome {
  readonly hit: boolean
  readonly damage: number
  readonly critical: boolean
  readonly fumble: boolean
  readonly died: boolean
  /** 몬스터 특수공격 마커 — 명중 타격 중 첫 non-null(몬스터 근접은 단타라 사실상 유일). 없으면 null. */
  readonly specialAttack: SpecialAttackResult | null
  /** `dropWeapon`이 돌려준 무기 문서. 떨어뜨리지 않았거나 처리하지 못했으면 null. */
  readonly droppedWeapon: ObjectInstance | null
  readonly messageInputs: {
    readonly attacks: ReadonlyArray<AttackDescriptor>
  }
}

/** 미명중 타격 서술자 — 피해·후속 굴림 없이 hit 굴림만 소비한 결과. */
const MISS: AttackDescriptor = {
  hit: false,
  damage: 0,
  critical: false,
  fumble: false,
  durabilityHit: false,
  weaponDropped: false,
  specialAttack: null,
}

/** 타격 하나의 기록과 그 타격에서 떨어뜨린 무기 문서. */
interface StrikeRecord {
  readonly descriptor: AttackDescriptor
  readonly droppedWeapon: ObjectInstance | null
}

/** 크리/불발·몬스터 단타 공통 피해 코어 — resolveCritFumble이 반환하는 형태(특수공격 마커 제외). */
interface StrikeCore {
  readonly damage: number
  readonly critical: boolean
  readonly fumble: boolean
  readonly weaponDropped: boolean
}

/** 단일 타격의 피해 산출 결과 — 코어 + 몬스터 특수공격 마커(플레이어 경로는 null). */
interface StrikeDamage extends StrikeCore {
  readonly specialAttack: SpecialAttackResult | null
}

/**
 * 다중공격 count — PUPDMG 활성인 무적(level>100)·초인 이상, 플레이어 attacker 한정(command5.c:207-215).
 * PUPDMG 미보유·몬스터는 1.
 * count 굴림(rng(0,3)·rng(1,4))은 타격 루프 이전에 소비된다(오라클 순서).
 */
function multiAttackCount(state: PlayerCombatState, rng: CombatRng): number {
  let count = 1
  if (!F_ISSET(state.flags, PUPDMG)) return count
  if ((state.class === INVINCIBLE && state.level > 100) || state.class > INVINCIBLE) {
    if (Math.trunc((state.level - 97) / 10) + rng(0, 3) > 2) count += 1
  }
  if (state.class > INVINCIBLE && rng(1, 4) === 1) count += 1
  return count
}

/** mod_profic 파생값 — trunc(숙련% / 나눗수(class)). 맨손이면 봉 숙련을 쓴다(player.c:1057-1061). */
function modProfic(state: PlayerCombatState): number {
  const percent =
    state.weapon === null ? (state.bareHandProficiency ?? 0) : state.weapon.proficiency
  return Math.trunc(percent / proficDivisorOf(state.class))
}

/**
 * 크리티컬·불발 판정(command5.c:279-306, 플레이어 한정).
 *
 * 크리 굴림 `rng(1,100)`은 항상 소비된다(오라클 `mrand(1,100)<=p || OALCRT`의 `||` 좌변). 크리면
 * `n *= rng(3,6)`. 미크리 & 무기 착용이면 불발 굴림 `rng(1,100)`을 소비하고 `<=(5-p) & !OCURSE`이면
 * n=0·무기 낙하. OCURSE 무기·미착용은 불발하지 않는다. 판정만 하고 상태는 바꾸지 않는다.
 */
function resolveCritFumble(state: PlayerCombatState, n: number, rng: CombatRng): StrikeCore {
  const p = modProfic(state)
  const weapon = state.weapon
  const critRoll = rng(1, 100) // || 좌변 — 항상 소비(OALCRT 자동크리에도).
  const autoCrit = weapon !== null && F_ISSET(weapon.flags ?? '', OALCRT)

  if (critRoll <= p || autoCrit) {
    const mult = rng(CRIT_MULTIPLIER_MIN, CRIT_MULTIPLIER_MAX)
    // 크리 시 무기 파괴 굴림 mrand(1,100)<3(command5.c:290)은 이식 생략 — 무기 아이템 모델 범위 밖.
    return { damage: n * mult, critical: true, fumble: false, weaponDropped: false }
  }

  if (weapon !== null) {
    const fumbleRoll = rng(1, 100)
    if (fumbleRoll <= 5 - p && !F_ISSET(weapon.flags ?? '', OCURSE)) {
      return { damage: 0, critical: false, fumble: true, weaponDropped: true }
    }
  }

  return { damage: n, critical: false, fumble: false, weaponDropped: false }
}

/**
 * 단일 타격의 피해 산출. 플레이어는 base→max(1,n)→PALADIN 보정→크리/불발, 몬스터는 특수공격 게이트
 * → breath-replace ?? monsterDamage 순으로 산출한다(재클램프 없음).
 *
 * ## 몬스터 특수공격 연결 (update.c:387~480, Story 9)
 * 명중 직후 특수공격 6종(브레스·에너지드레인·독·질병·실명·장비용해) 게이트를 monsterDamage **전에**
 * 굴린다 — MBRETH 게이트가 먼저 굴려져야 breath-replace가 성립하기 때문이다. 그 뒤:
 *   - **breath-replace(`??` lazy)**: 브레스 발동 시 breath 데미지가 normal melee를 **대체**한다. `??`의
 *     지연 우변이라 monsterDamage는 breath 미발동 시에만 굴려진다. `||` 대신 `??`를 쓰는 이유는 breath
 *     0 데미지가 monsterDamage로 fall through되면 안 되기 때문이다(double-roll·오데미지 방지).
 *     T9.1 "명중 직후 additive"처럼 읽히나 오라클은 replace다 — 의식적 divergence(Story 7 "살해자" 선례).
 *   - **★ MBEFUD fork**: 오라클 `if(MBEFUD) n=n/3`은 breath/else 분기 **밖**이라 breath 데미지에도
 *     적용된다. monsterDamage는 MBEFUD를 melee path 내부에 이미 적용하므로, breath 발동 시(breathDamage
 *     !== null)에만 여기서 추가 보정해 breath가 MBEFUD를 우회하지 않게 한다(melee path 이중 적용 없음).
 *   - **rng 순서 divergence(inert)**: 특수공격 굴림 순서(MBRETH→breath|drain→MPOISS→MDISEA→MBLNDR
 *     →MDISIT)는 오라클 순서를 정확히 보존하나, monsterDamage(melee)는 오라클(중간)과 달리 `??` 지연으로
 *     post-status 게이트 **뒤**에 굴려진다. status 게이트가 melee 값과 독립이라 behaviorally inert다.
 *
 * ## 특수공격 효과의 적용 위치
 * PlayerCombatState에는 경험치가 없어 흡수 상한으로 MAX_SAFE_INTEGER를 넘긴다. 가진 경험치로 자르고 빼는
 * 일은 라이브 문서를 읽는 combatTick의 `drainExperience` seam이 한다. 상태 부여는 라운드 통지기가 하고,
 * 장비용해는 아직 적용하지 않는다. 여기서는 SpecialAttackResult 마커만 드러낸다(AttackOutcome은 새 객체,
 * HP·ledger만 in-place).
 */
function computeStrike(attacker: Combatant, defender: Combatant, rng: CombatRng): StrikeDamage {
  if (attacker.kind === 'creature') {
    // defender flags(PRCOLD/PRFIRE 저항 읽기)는 Combatant 통합 flags 필드로 kind 비대칭을 흡수한다.
    const special = resolveSpecialAttack(
      attacker.instance,
      { flags: defender.flags, experience: Number.MAX_SAFE_INTEGER },
      { rng },
    )
    // breath-replace: breath 미발동 시에만 monsterDamage를 굴린다(?? lazy RHS). 재클램프 금지(MBEFUD 0 보존).
    let damage = special.breathDamage ?? monsterDamage(attacker, defender, rng)
    // ★ MBEFUD fork — breath 발동 시에만 추가 /3(melee path는 monsterDamage가 이미 적용).
    if (special.breathDamage !== null && F_ISSET(attacker.instance.flags, MBEFUD)) {
      damage = Math.trunc(damage / 3)
    }
    return { damage, critical: false, fumble: false, weaponDropped: false, specialAttack: special }
  }

  // 플레이어 경로 — 특수공격 미호출(몬스터 한정, criterion 2). specialAttack=null.
  const { state } = attacker
  let n = playerBaseDamage(attacker, rng)
  // command5.c:264 `if(crt->class>=DM)n=0` — 사람 대상만 이식(굴림은 소비, 뒤의 max(1,n)로 1이 된다).
  if (defender.kind === 'player' && defender.state.class >= DM) n = 0
  n = Math.max(1, n) // command5.c:266 클램프(플레이어 정상타 min-1).
  if (state.class === PALADIN) n = applyPaladinAlignment(n, state.alignment, rng)
  return { ...resolveCritFumble(state, n, rng), specialAttack: null }
}

/** attacker 식별자 — 플레이어=characterId, 몬스터=instanceId(ledger 키). */
function attackerId(attacker: Combatant): string {
  return attacker.kind === 'player' ? attacker.state.characterId : attacker.instance.instanceId
}

/** 명중 굴림 상한 — 플레이어 d30, 몬스터 d20(command5.c:236 / update.c:383). */
function hitRollMax(attacker: Combatant): number {
  return attacker.kind === 'player' ? HIT_ROLL_MAX_PLAYER : HIT_ROLL_MAX_MONSTER
}

/**
 * 명중 판정 — 굴림 rng(1, 상한) 1개를 소비해 hitThreshold 이상이면 명중(command5.c:236 / update.c:383).
 * 피해·원장·사망 seam·defender HP 가드와 무관하다(굴림 1개 소비 외에 상태를 바꾸지 않는다). performStrike의 첫 단계이며, combatTick이
 * 사망 취소 상태 표적(HP<1 — resolveAttack은 DEAD_DEFENDER_NOOP로 막는다)에게 피해 없이 명중 판정만
 * 굴릴 때 재사용한다(D8).
 */
export function rollHit(attacker: Combatant, defender: Combatant, rng: CombatRng): boolean {
  const threshold = hitThreshold(attacker, defender)
  return rng(1, hitRollMax(attacker)) >= threshold
}

/**
 * 든 무기의 숙련 성장을 알린다(command5.c:329-338). 사람 대상·맨손·떨어뜨린 타격은 오르지 않는다.
 * 식은 마법 영역 성장과 같다. `m`은 남은 체력으로 자른 피해다.
 */
function notifyWeaponGrowth(
  attacker: Combatant,
  defender: Combatant,
  m: number,
  weaponDropped: boolean,
  ctx: ResolveContext,
): void {
  if (attacker.kind !== 'player' || defender.kind !== 'creature' || weaponDropped) return
  const index = attacker.state.weapon?.proficiencyIndex
  if (index === undefined) return
  const { experience, hpmax } = defender.instance
  const amount = realmGrowthAmount(m, experience ?? 0, hpmax)
  if (amount > 0) ctx.growWeaponProficiency?.(attacker.state.characterId, index, amount)
}

/**
 * 단일 타격 처리 — 명중 판정 → 피해 산출 → 무기 떨굼 → 내구도 → in-place 차감 → ledger 누적
 * → 숙련 성장 통지. 사망은 상위 루프가 HP 읽기로 감지한다(내구도 굴림은 사망 판정보다 먼저, command5.c:308<341).
 */
function performStrike(attacker: Combatant, defender: Combatant, ctx: ResolveContext): StrikeRecord {
  const { rng } = ctx
  if (!rollHit(attacker, defender, rng)) return { descriptor: MISS, droppedWeapon: null }

  const strike = computeStrike(attacker, defender, rng)
  const n = strike.damage
  const droppedWeapon =
    strike.weaponDropped && attacker.kind === 'player' ? (ctx.dropWeapon?.(attacker.state) ?? null) : null

  // 내구도 — 플레이어 & 무기 착용 & 불발 아님(떨굼 처리에 실패해 무기가 남아도 굴리지 않는다, command5.c:308).
  let durabilityHit = false
  if (attacker.kind === 'player' && attacker.state.weapon !== null && !strike.weaponDropped) {
    durabilityHit = rng(0, 3) === 0
  }

  const hpBefore = combatantHp(defender)
  const m = Math.max(0, Math.min(hpBefore, n)) // 오버킬 캡(ledger용, command5.c:320) + 음수 하한 방어.
  applyCombatantDamage(defender, n)

  // ledger 누적 — defender가 몬스터(비플레이어)일 때만(command5.c:322).
  if (defender.kind === 'creature') accumulateDamage(ctx.ledger, attackerId(attacker), m)
  notifyWeaponGrowth(attacker, defender, m, strike.weaponDropped, ctx)

  return {
    descriptor: {
      hit: true,
      damage: n,
      critical: strike.critical,
      fumble: strike.fumble,
      durabilityHit,
      weaponDropped: strike.weaponDropped,
      specialAttack: strike.specialAttack,
    },
    droppedWeapon,
  }
}

/**
 * defender 사망 seam을 kind별로 실행한다(command5.c:341). resolveAttack은 fire-free이므로(Story 10)
 * 이 함수를 호출자가 소비한다 — 근접은 initiateAttack(오프너 킬)·combatTick(end-of-round·counter 킬),
 * 주문은 offensiveSpell이 직접 실행한다. CastContext가 ResolveContext를 확장하므로 주문 경로도 동일
 * 시그니처로 공유한다. seam·시그니처 무변경(magic 공유).
 */
export function fireDeath(defender: Combatant, ctx: ResolveContext): void {
  if (defender.kind === 'creature') {
    ctx.fireCreatureDeath(defender.instance, ctx.room, ctx.now)
  } else {
    ctx.firePlayerDeath(defender.state, ctx.room, ctx.now)
  }
}

/** 이미 사망한 defender에 대한 no-op 결과 — 굴림·피해·death seam·ledger 누적 없이 즉시 반환. */
const DEAD_DEFENDER_NOOP: AttackOutcome = {
  hit: false,
  damage: 0,
  critical: false,
  fumble: false,
  died: false,
  specialAttack: null,
  droppedWeapon: null,
  messageInputs: { attacks: [] },
}

/** 피해 없는 명중 결과 — {@link noDamageOutcome} 참고. */
const NO_DAMAGE_HIT: AttackOutcome = { ...DEAD_DEFENDER_NOOP, hit: true }

/**
 * 피해 없는 판정 결과 — 사망 취소 상태 표적(D8)처럼 명중 여부만 굴리고 피해·원장·사망을 건드리지 않을 때
 * 쓴다. 빗맞음은 DEAD_DEFENDER_NOOP과 같은 값이다. 명중이어도 `messageInputs.attacks`는 비어 있다 —
 * 타격 기술자를 만들지 않았으므로 이 결과의 소비자는 `hit`·`damage` 등 집계 필드만 읽는다(공유 상수).
 */
export function noDamageOutcome(hit: boolean): AttackOutcome {
  return hit ? NO_DAMAGE_HIT : DEAD_DEFENDER_NOOP
}

/**
 * 공격 해석 진입점 — 다중공격 count만큼 타격을 반복하되, defender HP<1이면 died=true를 세우고 break한다
 * (fire-free — death seam은 호출자가 실행, 오라클 die() 지연 재현). 집계 AttackOutcome을 새 객체로 반환한다.
 *
 * 진입 가드: 이미 사망한(HP<1) defender에 대한 stale/재진입 공격은 no-op한다. 오라클은 die()가 대상을
 * 즉시 free/제거해 재공격이 구조적으로 불가능하나, 이 포트는 사망 제거를 커넥션 계층으로 보류하므로
 * (D2 레지스트리 remove·방 occupants 제거가 별도) 사망 후에도 combatTick 근접 target·stale 참조로
 * resolveAttack이 재호출될 여지가 있다. 가드 없이 진입하면 오버킬로 음수가 된 HP에서 death seam이
 * 재실행(#83 소환·분배 중복)되고 음수 ledger가 누적된다 — 진입 시 HP<1이면 굴림 전에 차단한다.
 */
export function resolveAttack(attacker: Combatant, defender: Combatant, ctx: ResolveContext): AttackOutcome {
  if (combatantHp(defender) < 1) return DEAD_DEFENDER_NOOP

  const count = attacker.kind === 'player' ? multiAttackCount(attacker.state, ctx.rng) : 1
  const attacks: AttackDescriptor[] = []
  let droppedWeapon: ObjectInstance | null = null
  let died = false

  for (let j = 0; j < count; j += 1) {
    const strike = performStrike(attacker, defender, ctx)
    const { descriptor } = strike
    attacks.push(descriptor)
    droppedWeapon = strike.droppedWeapon ?? droppedWeapon

    // 사망 판정은 오라클처럼 명중 타격 내부에서만 수행한다(빗나감은 HP 불변이라 진입 불가·불발은
    // hit=true라 포함). command5.c:341이 명중 블록 안에 위치.
    //
    // ★ Story 10(T10.1): resolveAttack는 fire-free다. HP<1을 감지하면 died=true·break만 하고 death
    // seam을 실행하지 않는다 — 실행 책임은 호출자(initiateAttack/combatTick)로 이양한다. 근거:
    // 오라클 update.c:501~530 근접 라운드는 target death를 end-of-round로 지연해야 counter가 target을
    // 구할 수 있다("막타치면 target 생존"). resolveAttack이 근접 중 즉시 실행하면 이 지연이 불가능하다.
    // fireDeath·ResolveContext seam은 magic offensiveSpell 공유로 무변경이며, 여기선 호출만 제거한다.
    if (descriptor.hit && combatantHp(defender) < 1) {
      died = true
      break
    }
  }

  return {
    hit: attacks.some((a) => a.hit),
    damage: attacks.reduce((sum, a) => sum + a.damage, 0),
    critical: attacks.some((a) => a.critical),
    fumble: attacks.some((a) => a.fumble),
    died,
    // 명중 타격 중 첫 non-null 특수공격 마커(몬스터 근접은 count=1이라 사실상 유일, 플레이어는 전부 null).
    specialAttack: attacks.find((a) => a.specialAttack !== null)?.specialAttack ?? null,
    droppedWeapon,
    messageInputs: { attacks },
  }
}
