import type { CreatureInstance, ItemInstance, ObjectProperties, RoomNode } from 'shared'
import type { DamageLedger } from './enmity.js'
import { F_ISSET, MTRADE } from '../world/hexFlags.js'
import { MONEY } from '../items/taxonomy.js'

/**
 * deathDistribution.ts — 몬스터 사망 exp 분배·전리품 드롭 resolver(creature.c:274~341 MONSTER 분기 이식).
 *
 * 순수·반환 기반·무변형. 데미지비례 exp 분배·멤버십 게이트·그룹킬 보너스·전리품/골드 드롭을 계산해
 * `{ awards, drops }`로 **반환만** 한다 — dead·room·ledger·inventory를 변형하지 않는다. exp 적립·라이브
 * 조립과 drops의 room.items 투입은 사망 seam(`ws/assembleDeathSeams.ts`)이 맡고, alignment 실 누적·
 * 클램프는 #99 담당이다(applyPlayerDeath·resolvePlayerDot의 반환/불변 선례).
 *
 * ── 오라클 분배 루프(B 블록, creature.c:287~311) ─────────────────────────────
 * 기여자(적 리스트 멤버 && 데미지>0)마다:
 *   expdiv   = crt->experience * ep->damage / MAX(hpmax, 1)     (정수 버림)
 *   expgroup = 그룹킬 ? expdiv + experience/10 : expdiv         (정수 버림)
 *   expgroup = MIN(expgroup, experience)                        (몬스터 exp 캡)
 *   ply->experience += expgroup
 *   ply->alignment  -= crt->alignment/5                         (★ 루프 내부 — 기여자마다)
 *
 * ## 이식 결정
 *  1. exp/align 폴백: experience/alignment는 CreatureInstance 선택 필드(Story 6) → `?? 0`.
 *  2. 그룹킬 = 기여자 2명+(결정론). 오라클 `cp`는 die_crt 선언(creature.c:267) 후 `if(cp)`(:292)
 *     사용 전 미할당인 **미초기화 포인터 버그**다 — 재현하지 않고 `contributors.length >= 2`로 대체,
 *     각 기여자에 loop-invariant로 동일 적용한다.
 *  3. contributor 정의: `enemies` 멤버 AND `ledger.get(id) > 0`. 이 집합이 awards와 groupkill 카운트를
 *     둘 다 실행한다. 순서는 **enemies 배열 순서**(오라클 first_enm 순회 충실 — ledger Map 순서 아님).
 *  4. ★ 이중 divergence: (a) alignment 페널티를 **기여자마다** 적용한다(오라클 루프 내부). 플랜 T7.2
 *     "살해자"는 오라클과 충돌하므로 오라클(behavioral truth, CLAUDE.md 포팅 원칙)로 이식한다.
 *     (b) **기여자 축 divergence(오라클 대비 축소)**: 오라클 루프 게이트는 `find_who(ep->enemy)`
 *     (플레이어 present/해석 여부, 데미지 무관)라, present인 0-데미지 적(빗나간 오프너가 resolveAttack
 *     전 registerEnemy로 등록한 경우 등)도 exp(버림 후 0)·alignment 페널티·groupkill 카운트를 받는다.
 *     이 포트는 기여자를 `damage > 0`으로 좁혀(#3) 그런 적을 셋 다에서 제외한다 — awards·groupkill·
 *     alignment가 present 축이 아닌 damage 축으로 게이팅된다. 여기서 "exp 0 기여자"는 damage>0이나
 *     버림 후 0인 경우만 가리키며, 진짜 0-데미지 present 적은 제외된다. 라이브 조립(#99)이 기여자 축을
 *     present 기준으로 재검토할지 결정한다(이 resolver는 반환만). alignment 클램프 ±1000도 #99 담당
 *     (delta만 반환, 무클램프).
 *  5. levels 루프 미이식: 오라클 A 블록(creature.c:278~285, `levels`·첫 `expdiv=exp/levels`)은
 *     B 블록이 덮어쓰는 사장 코드 → 이식하지 않는다.
 *  6. MTRADE 게이트는 인벤토리만, 골드는 무게이트: MTRADE면 인벤토리 드롭 없음(creature.c:311). 골드
 *     블록(creature.c:325)은 루프 밖·무게이트라 MTRADE와 무관하게 항상 드롭한다.
 *  7. 골드 ItemInstance: id=`${dead.instanceId}:gold`(결정적 파생 — rng·카운터 없음), name=`${gold}냥`
 *     (오라클 "%d냥"), value=gold, contains=[]. 그 밖의 속성(description·type·13 수치 필드·keys·flags)은
 *     전부 템플릿 0(금화)을 미러한다 — `GOLD_DROP_PROPERTIES`(type=MONEY(10) 포함), keys=`GOLD_DROP_KEYS`
 *     (동전·돈·금), flags=`GOLD_DROP_FLAGS`. 오라클 `load_obj(0)`은 이름·value만 덮어쓰고 나머지 템플릿
 *     속성을 유지하므로 `줍기 돈`처럼 별칭 지목이 동작해야 한다(#196 D3, #222 G2). 템플릿 인덱스 주입
 *     대신 상수로 미러하고, objects.json id 0과의 일치는 교차 테스트가 지킨다.
 *  8. 인벤토리 드롭: dead.inventory의 각 ItemInstance를 기존 instanceId 유지한 채 담는다(MTRADE면 제외).
 *
 * ## ★ ledger 스코핑 전제 (#121 라우팅 · #99 타입 스코핑)
 * 이 resolver는 `ledger.get(playerId)`를 **이 죽은 몬스터(dead)에 가해진** 데미지로 가정하나, 검증하지
 * 않는다. 그러나 현재 `DamageLedger = Map<attackerId, number>`(enmity.ts)는 **attackerId만 키이고
 * defender-agnostic**이다 — resolveAttack이 모든 몬스터 defender에 대해 이 단일 ledger에 누적하므로,
 * 플레이어가 몬스터 B에 준 데미지가 attackerId 단일 키로 합산돼 몬스터 A 사망 보상(exp·alignment·
 * groupkill 카운트)을 부풀린다(multi-monster 전투에서 관측). 따라서 호출자는 반드시
 * **per-creature ledger를 라우팅**해야 한다 — 아니면 한 몬스터 사망이 다른 몬스터에 가한 데미지로
 * 보상을 인플레한다. 이 라우팅은 `combat/creatureLedgers.ts`(#121)가 담당한다 — 몬스터 instanceId별
 * `DamageLedger`를 캐시해 `for(instanceId)`로 내주고 사망 시 `discard`한다. 반면 ledger 타입 자체를
 * defender-scoped로 바꾸는 것은 enmity.ts·resolveAttack·combatTick 파급의 인프라 변경이라 여전히
 * #99 담당이다. 아래 계약 테스트(`ledger 스코핑 계약`)가 이 전제를 실행 가능한 형태로 드러낸다.
 *
 * ## 보류(Non-goal)
 *  - MPERMT 리스폰·MSUMMO 소환은 world/creatureDeath.ts onCreatureDeath 담당(중복 구현 금지).
 *  - alignment 실 누적·±1000 클램프는 #99. exp 적립·drops의 room.items 투입은 사망 seam이 맡는다.
 *  - ledger 타입의 defender 스코핑은 #99 — 위 "ledger 스코핑 전제" 참조. 이 resolver는 주어진
 *    ledger를 이 몬스터 데미지로 신뢰만 하며, 스코핑 라우팅은 `combat/creatureLedgers.ts`가 담당한다.
 */

/** 개별 기여자 exp/alignment 보상(누적 미적용 — delta만). */
export interface DeathAward {
  /** 기여자 식별자(enemies 멤버 = characterId/instanceId seam). */
  readonly playerId: string
  /** 획득 경험치(MIN(expgroup, 몬스터 exp) 캡 적용). */
  readonly exp: number
  /** 성향 변동 delta(-trunc(dead.alignment/5)). 누적·클램프는 #99. */
  readonly alignmentDelta: number
}

/** distributeCreatureDeath 반환 — 기여자 보상·방 바닥 드롭. 어느 것도 변형 아님(반환 기반). */
export interface DeathDistribution {
  /** 기여자별 exp/alignment 보상(enemies 순서). */
  readonly awards: DeathAward[]
  /** 방 바닥에 떨어질 아이템(인벤토리 + 골드). room.items 투입은 사망 seam이 한다(#196). */
  readonly drops: ItemInstance[]
}

/**
 * 사망 분배 의존성. 골드 id는 `dead.instanceId` 파생이라 상태·rng가 불필요하다 — 시그니처 슬롯만
 * 유지하고 내부는 빈 인터페이스다(플랜 명시).
 */
export type DeathDistributionDeps = Record<string, never>

/** 금화 템플릿(objects.json id 0)의 별칭 미러 — 인덱스가 트림·빈 값 제거한 값과 같다(교차 테스트). */
export const GOLD_DROP_KEYS: readonly string[] = Object.freeze(['동전', '돈', '금'])

/** 금화 템플릿(objects.json id 0)의 flags hex 비트필드 미러(교차 테스트). */
export const GOLD_DROP_FLAGS = '0800000000000000'

/**
 * 금화 템플릿(objects.json id 0)의 이름·value·별칭 외 속성 미러(교차 테스트). 이름과 value는 드롭마다
 * 금액으로 덮어쓰고, 별칭은 드롭마다 새 배열로 복사해야 하므로 여기 두지 않는다.
 */
export const GOLD_DROP_PROPERTIES: Readonly<Omit<ObjectProperties, 'name' | 'value' | 'keys'>> =
  Object.freeze({
    description: '보고있으면 마냥 행복합니다',
    type: MONEY,
    weight: 1,
    adjustment: 0,
    shotsmax: 1,
    shotscur: 1,
    ndice: 0,
    sdice: 0,
    pdice: 0,
    armor: 0,
    wearflag: 0,
    magicpower: 0,
    magicrealm: 0,
    special: 0,
    questnum: 0,
    flags: GOLD_DROP_FLAGS,
  })

/**
 * 골드 전리품 ItemInstance를 만든다(결정적 — id는 dead.instanceId 파생, rng·카운터 없음).
 *
 * 오라클 `load_obj(0)`처럼 템플릿 0(금화)의 속성(설명·type·수치 필드·별칭·flags)을 그대로 두고
 * 이름·value만 금액으로 채운다(creature.c:325~327, #196 D3, #222 G2). 별칭은 드롭마다 새 배열로 복사해 상수가 인스턴스 사이에
 * 공유되지 않게 한다.
 */
function makeGoldDrop(dead: CreatureInstance): ItemInstance {
  return {
    ...GOLD_DROP_PROPERTIES,
    instanceId: `${dead.instanceId}:gold`,
    name: `${dead.gold}냥`, // 오라클 "%d냥"(creature.c:326).
    value: dead.gold,
    keys: [...GOLD_DROP_KEYS],
    contains: [],
  }
}

/**
 * 몬스터 사망 시 exp 분배·전리품 드롭을 계산해 반환한다(무변형). ledger는 명시 파라미터로 수령하며
 * fireCreatureDeath 시그니처는 무변경이다(Q2 — 라이브 조립 #99 보류).
 *
 * ★ 전제: 전달된 ledger는 **이 죽은 몬스터에 스코핑된** 데미지여야 한다(위 "ledger 스코핑 전제" 참조).
 * 현재 DamageLedger는 attackerId-only라 defender-agnostic이므로, 호출자가 `createCreatureLedgers`로
 * per-creature ledger를 라우팅하지 않으면 multi-monster 전투에서 보상이 인플레된다. resolver는 검증
 * 없이 신뢰만 한다.
 *
 * room은 파라미터로 유지하되 읽지도 변형하지도 않는다(#99 조립·MPERMT 컨텍스트용 시그니처 슬롯).
 * deps도 현재 미사용(골드 id가 결정적 파생이라 상태 불필요) — 플랜 명시 슬롯이다.
 */
export function distributeCreatureDeath(
  dead: CreatureInstance,
  _room: RoomNode,
  ledger: DamageLedger,
  _deps: DeathDistributionDeps,
): DeathDistribution {
  const exp = dead.experience ?? 0 // Story 6 선택 필드 폴백.
  const alignment = dead.alignment ?? 0
  const hpmax = Math.max(dead.hpmax, 1) // 오라클 MAX(hpmax, 1) 0분모 가드.
  // ★ 기여자마다(오라클 루프 내부). 무클램프(#99). `0 - x`로 음수 0(-0) 산출을 피한다(toEqual가 -0≠0 구분).
  const alignmentDelta = 0 - Math.trunc(alignment / 5)

  // 기여자 집합: enemies 멤버 AND ledger 데미지>0. enemies 배열 순서 유지(오라클 first_enm 충실).
  const contributors = dead.enemies.filter((id) => (ledger.get(id) ?? 0) > 0)
  const groupKill = contributors.length >= 2 // cp 미초기화 버그 비재현 — 결정적 게이트.

  const awards: DeathAward[] = contributors.map((playerId) => {
    const dmg = ledger.get(playerId) ?? 0 // 위 filter가 >0 보장.
    const expdiv = Math.trunc((exp * dmg) / hpmax)
    const rawGroup = groupKill ? expdiv + Math.trunc(exp / 10) : expdiv
    const expgroup = Math.min(rawGroup, exp) // 몬스터 exp 캡.
    return { playerId, exp: expgroup, alignmentDelta }
  })

  // 드롭은 기여자와 독립(오라클 드롭 루프는 enmity 루프 밖). 인벤토리는 MTRADE 게이트, 골드는 무게이트.
  const drops: ItemInstance[] = []
  if (!F_ISSET(dead.flags, MTRADE)) {
    for (const item of dead.inventory) drops.push(item) // instanceId 유지, 참조 보존.
  }
  if (dead.gold > 0) drops.push(makeGoldDrop(dead)) // 골드는 MTRADE 무관 항상 드롭.

  return { awards, drops }
}
