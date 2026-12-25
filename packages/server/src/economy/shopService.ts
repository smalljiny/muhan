/**
 * 상점 서비스 순수 함수 — A8 §8(RSHOPP 상점)의 매매·수리를 gold-게이트 순수 변환으로 이식한다.
 * MongoDB·Character·ObjectInstance에 의존하지 않고 좁은 구조 입력만 다룬다. 영속화·인벤토리
 * 연결(_id·owner·slot·schemaVersion)·재고 소싱·자격 판정은 상점 명령 핸들러의 책임이다.
 *
 * 입력 self-defense: 각 함수는 진입점에서 숫자 입력(gold·invCount·value·piety·shotscur·shotsmax)을
 * assertNonNegativeInt로 0 이상 정수로 강제한다 — 음수·소수·NaN이면 가격/잔액 산술이 gold 생성·손실
 * 벡터가 되므로(예: 음의 value → 음의 price → gold 증가) invalid-input으로 거부한다. moneyService/
 * bankTransactionService의 assertPositiveIntAmount 가드와 동형이며 유효 입력의 동작은 바꾸지 않는다.
 *
 * D1(스키마 동결): 이 모듈은 shared의 object.ts·character.ts·schemaVersion을 import하지 않는다.
 * ShopItem·BuyerState를 로컬 좁은 타입으로 정의해 cross-package import를 가격 공식(buyPrice)
 * 하나로 최소화, 동시 worktree의 schemaVersion bump와 병합 충돌을 원천 차단한다.
 *
 * 가격 단일 출처: 구매가는 shared의 buyPrice(정가 1:1, 복제·무소진이므로 배수 1)를 소비한다.
 * 공식을 재유도하지 않는다. 재고 소싱 위치(월드 데이터 vs 상점 설정)는 Open Q#2로 보류하며,
 * shopItem을 파라미터로 받아 D5(rom_num+1 인접 규칙) 같은 방 번호 로직을 두지 않는다.
 *
 * 확장 설계: buy는 shopService.ts의 첫 함수다. purchase(G4)·sell(G5)·repair(G6)가 같은 파일에
 * 있으며 ShopRejectError·ShopRejectReason을 재사용한다. 라이브 명령(사·팔아·가치·수리·품목)은 #203에서
 * 상점 명령 핸들러가 이 순수 함수들을 호출하는 방식으로 연결됐다. purchase(몬스터 상점 구입)는 #277에서 몬스터
 * 상점 명령 핸들러(`merchantCommand.ts`)가 호출한다.
 * buy는 RNG가 없어 ctx 파라미터를 두지 않는다 — G5/G6가 `ctx: { rng }`를 자체 시그니처에 도입한다.
 */

import { buyPrice, mobBuyPrice, sellPrice, repairCost, bonusOf } from 'shared'
import type { CombatRng } from '../combat/dice.js'
import { ARMOR, BODY, KEY, MISSILE, POTION, SCROLL, WAND } from '../items/taxonomy.js'

/**
 * 상점 재고/얻는 아이템의 좁은 구조 입력 — 완전한 ObjectInstance가 아니다. 캐릭터 인벤토리
 * 연결(_id·owner·slot·schemaVersion)은 호출자가 담당한다. 템플릿 번호는 싣지 않는다 — 바닥
 * 아이템 인스턴스에 템플릿 번호가 없고 가격 게이트는 value만 쓴다(스펙 D4).
 */
export interface ShopItem {
  readonly type: number
  readonly value: number
  readonly shotscur: number
}

/** buy가 char에서 읽는 좁은 필드 — gold와 현재 인벤토리 개수(장착 포함 count_inv). */
export interface BuyerState {
  readonly gold: number
  readonly invCount: number
}

/**
 * 상점 거래 거부 사유 — buy(G3)는 gold 부족·개수 상한을 낸다. G4/G5/G6가 사유를 더한다
 * (mob-count-limit·low-value·low-quality·bound-item·non-empty-container·unsellable-type ...).
 */
export type ShopRejectReason =
  | 'insufficient-gold'
  | 'count-limit'
  | 'low-value'
  | 'low-quality'
  | 'bound-item'
  | 'non-empty-container'
  | 'unsellable-type'
  | 'invalid-input'

/** 상점 거래가 규칙 게이트에 걸려 거부될 때 던진다. reason으로 사유를 구분한다. */
export class ShopRejectError extends Error {
  constructor(
    readonly reason: ShopRejectReason,
    message: string,
  ) {
    super(message)
    this.name = 'ShopRejectError'
  }
}

/**
 * 값이 음의 정수가 아닌지(즉 0 이상 정수) 검증한다. object.value·gold·shotscur 등 경제 입력이
 * 음수·소수·NaN이면 가격/잔액 산술이 gold 생성·손실 벡터가 되므로 진입점에서 거부한다
 * (moneyService.assertPositiveIntAmount와 동형의 self-defense).
 */
function assertNonNegativeInt(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new ShopRejectError('invalid-input', `${label}는 0 이상의 정수여야 합니다: ${value}`)
  }
}

/**
 * 값이 정수인지 검증한다 — 부호는 묻지 않는다. 수리 하향이 읽는 adjustment는 음수가 정상값이고,
 * armor·pdice·type·wearflag도 소유 문서 스키마가 정수만 보장하므로 NaN·소수가 하향 산술로 번지지
 * 않게 막는 데만 쓴다.
 */
function assertInt(value: number, label: string): void {
  if (!Number.isInteger(value)) {
    throw new ShopRejectError('invalid-input', `${label}는 정수여야 합니다: ${value}`)
  }
}

/**
 * count_inv(장착 포함) 상한 — A8 §8/§13. 오라클(command7.c buy)은 구매 *전* 개수(cnt)를
 * strict `>`로 검사한다 — 정확히 200 보유자는 구매에 성공하고 201에서 종료한다. plan G7
 * canCarry의 `buy > 200` 기준과 동일 경계다.
 */
const BUY_COUNT_LIMIT = 200

/**
 * get/give/purchase 개수 상한 — A8 §8/§13. 몬스터 상점 얻기(purchase)는 buy(200)와 다른 150 상한을
 * 쓴다. buy와 동일하게 얻기 *전* invCount를 strict `>`로 검사한다 — 정확히 150 보유자는 얻기에
 * 성공하고 151에서 종료한다. plan G7 canCarry의 `get/give/purchase > 150` 기준과 동일 경계다.
 */
const PURCHASE_COUNT_LIMIT = 150

/**
 * ShopItem 클론 — 좁은 필드를 명시적으로 선택해 새 객체를 만든다(spread 아님). 호출자가 넓은
 * 인스턴스를 넘겨도 _id·owner 같은 여분 필드가 새 나가지 않고 항상 소유자 없는 디스크립터가
 * 보장된다. buy·purchase가 공유한다(복제·무소진 규칙의 단일 구현).
 */
function cloneShopItem(item: ShopItem): ShopItem {
  return {
    type: item.type,
    value: item.value,
    shotscur: item.shotscur,
  }
}

/**
 * 상점 아이템을 구매한다(buy, A8 §8 RSHOPP). 상점은 복제·무소진이므로 재고 원본을 변이하지 않고
 * 소유자 없는 클론 디스크립터를 반환한다(_id·owner 연결은 호출자의 몫). 오라클이 클론 직후 수행하는
 * 영구 플래그 해제(OPERM2/OPERMT/OTEMPP)는 ShopItem이 플래그를 담지 않으므로 완전 인스턴스
 * 연결 시점에 호출자(상점 명령 핸들러)가 수행한다.
 *
 * 게이트: gold < buyPrice(value)면 insufficient-gold로 거부. 개수는 구매 *전* invCount가 200을
 * 넘으면(invCount > 200) count-limit으로 거부한다 — 오라클 pre-purchase strict `>` 경계이며,
 * 정확히 200 보유자는 성공한다(부분 결과 없음). 성공 시 goldAfter = gold − value(오라클: gold -= value).
 *
 * 클론은 좁은 필드를 명시적으로 선택해 구성한다(spread 아님) — 호출자가 넓은 인스턴스를 넘겨도
 * _id·owner 같은 여분 필드가 새 나가지 않고 항상 소유자 없는 디스크립터가 보장된다.
 */
export function buy(char: BuyerState, shopItem: ShopItem): { goldAfter: number; item: ShopItem } {
  assertNonNegativeInt(char.gold, 'gold')
  assertNonNegativeInt(char.invCount, 'invCount')
  assertNonNegativeInt(shopItem.value, 'value')
  const price = buyPrice(shopItem.value)
  if (char.gold < price) {
    throw new ShopRejectError(
      'insufficient-gold',
      `gold가 부족합니다: 필요 ${price}, 보유 ${char.gold}`,
    )
  }
  if (char.invCount > BUY_COUNT_LIMIT) {
    throw new ShopRejectError(
      'count-limit',
      `인벤토리 개수 상한(${BUY_COUNT_LIMIT})을 초과합니다: 현재 ${char.invCount}`,
    )
  }
  return { goldAfter: char.gold - price, item: cloneShopItem(shopItem) }
}

/**
 * 몬스터 상점에서 아이템을 얻는다(purchase, A8 §8 MPURIT). 몬스터는 템플릿을 무한 복제하므로 재고 원본을
 * 변이하지 않고 소유자 없는 클론 디스크립터를 반환한다(_id·owner 연결은 호출자의 몫). 어느 템플릿을
 * 클론할지 — 몬스터의 carry[]에서 itemRef→템플릿 해석 — 는 호출자(몬스터 상점 명령 핸들러)의 책임이다. purchase는 이미
 * 해석된 템플릿 아이템을 파라미터로 받는다(몬스터 AI·carry[] 인덱싱 없음). 라이브 호출자는 몬스터 상점 구입
 * 핸들러(`ws/handlers/merchantCommand.ts`)다 — 판매 항목 해석은 `merchantStock`이 맡는다.
 *
 * 게이트 순서는 원본(command10.c:564-577)대로 개수 → 금화다(스펙 D4). 개수는 얻기 *전* invCount가
 * 150을 넘으면(invCount > 150) count-limit으로 거부한다 — buy와 동일한 pre-purchase strict `>` 경계이며,
 * 정확히 150 보유자는 성공한다(부분 결과 없음). 그다음 gold < mobBuyPrice(value)(= max(10, value))면
 * insufficient-gold로 거부한다 — 저가 아이템도 최소 10냥을 요구한다(A8 §8: MAX(10, value*1)).
 * 무게는 이 함수가 보지 않는다 — 핸들러가 개수와 함께 `canCarry(…, 'purchase')`로 먼저 판정한다.
 * 성공 시 goldAfter = gold − price.
 *
 * 클론은 buy와 동일하게 좁은 필드를 명시적으로 선택해 구성한다(spread 아님) — 넓은 인스턴스를 넘겨도
 * _id·owner 같은 여분 필드가 새 나가지 않고 항상 소유자 없는 디스크립터가 보장된다.
 */
export function purchase(char: BuyerState, item: ShopItem): { goldAfter: number; item: ShopItem } {
  assertNonNegativeInt(char.gold, 'gold')
  assertNonNegativeInt(char.invCount, 'invCount')
  assertNonNegativeInt(item.value, 'value')
  // 원본 순서(c10:564 개수·무게 → :577 금화, 스펙 D4) — buy(금화 → 개수)와 반대다.
  if (char.invCount > PURCHASE_COUNT_LIMIT) {
    throw new ShopRejectError(
      'count-limit',
      `인벤토리 개수 상한(${PURCHASE_COUNT_LIMIT})을 초과합니다: 현재 ${char.invCount}`,
    )
  }
  const price = mobBuyPrice(item.value)
  if (char.gold < price) {
    throw new ShopRejectError(
      'insufficient-gold',
      `gold가 부족합니다: 필요 ${price}, 보유 ${char.gold}`,
    )
  }
  return { goldAfter: char.gold - price, item: cloneShopItem(item) }
}

/** 저품질 판정 하한 — 충전물(WAND/KEY)이 이 미만이면 방전으로 본다(shotscur < 1). */
const CHARGE_MIN = 1

/** 1/250 이중 지급 굴림의 당첨 값 — 오라클 `((time(0)+mrand(1,100))%250)==9`의 `==9` 상수. */
const LUCKY_ROLL = 9

/**
 * 전당포 판매 게이트가 읽는 좁은 구조 입력 — 완전한 ObjectInstance가 아니다(D1: object.ts는
 * 동결이며 shotsmax·flags를 담지 않는다). 판매 규칙에 필요한 필드만 좁게 선언한다.
 */
export interface PawnItem {
  readonly value: number
  readonly type: number
  readonly shotscur: number
  readonly shotsmax: number
  /** ONEWEV 플래그 — 개인 귀속 아이템(판매 불가). */
  readonly onewev: boolean
  /** first_obj 존재 — 비빈 컨테이너면 true(내용물 있는 채로 판매 불가). */
  readonly hasContents: boolean
}

/**
 * 아이템을 전당포에 판매한다(sell, A8 §8, command7.c sell). 판매가는 shared의 sellPrice
 * (min(trunc(value/2), 100000))를 소비한다 — 공식을 재유도하지 않는다.
 *
 * 거부 매트릭스(오라클 cascade 순서 그대로):
 *   1. payout < 20                             → low-value
 *        (오라클 `gold < 20`과 동치다: gold=trunc(value/2)라 value<40이면 payout<20이고, 상한
 *         100000은 절대 20 미만이 아니므로 clamp가 이 경계를 바꾸지 않는다.)
 *   2. poorquality                             → low-quality
 *        (type <= MISSILE || type == ARMOR) && shotscur <= trunc(shotsmax/8)  // 마모 장비·투척
 *        (type == WAND || type == KEY) && shotscur < CHARGE_MIN               // 방전 충전물
 *   3. onewev(개인 귀속)                          → bound-item
 *   4. hasContents(비빈 컨테이너)                  → non-empty-container
 *   5. type == SCROLL || type == POTION         → unsellable-type
 *
 * 이중 지급: 다섯 게이트를 모두 통과한 뒤에만 `ctx.rng(1, 250)`를 1회 굴린다 — 거부 케이스는 rng를
 * 소비하지 않는다(오라클도 lucky를 cascade 최후에 판정). 굴림이 LUCKY_ROLL(9)이면 오라클 pay-twice
 * (`gold += sellPrice` 두 번)를 그대로 재현해 payout에 sellPrice를 한 번 더 더한다 → lucky payout은
 * 2*sellPrice다. A8 §10-e에 따라 오라클의 time(0) 벽시계 의존은 버리고 확률 1/250(콘텐츠)만 보존한다.
 *
 * 순수 함수: char·item을 변이하지 않고 새 결과 객체를 반환한다. 영속화·인벤토리 제거는 호출자(상점 명령 핸들러)의 몫.
 */
export function sell(
  char: { gold: number },
  item: PawnItem,
  ctx: { rng: CombatRng },
): { goldAfter: number; payout: number; lucky: boolean } {
  assertNonNegativeInt(char.gold, 'gold')
  assertNonNegativeInt(item.value, 'value')
  assertNonNegativeInt(item.shotscur, 'shotscur')
  assertNonNegativeInt(item.shotsmax, 'shotsmax')
  const payout = sellPrice(item.value)

  if (payout < 20) {
    throw new ShopRejectError('low-value', `판매가가 너무 낮습니다: ${payout} < 20`)
  }

  const worn =
    (item.type <= MISSILE || item.type === ARMOR) && item.shotscur <= Math.trunc(item.shotsmax / 8)
  const discharged = (item.type === WAND || item.type === KEY) && item.shotscur < CHARGE_MIN
  if (worn || discharged) {
    throw new ShopRejectError('low-quality', '품질이 낮아 매입할 수 없습니다')
  }

  if (item.onewev) {
    throw new ShopRejectError('bound-item', '개인 귀속 아이템은 판매할 수 없습니다')
  }

  if (item.hasContents) {
    throw new ShopRejectError('non-empty-container', '내용물이 있는 컨테이너는 판매할 수 없습니다')
  }

  if (item.type === SCROLL || item.type === POTION) {
    throw new ShopRejectError('unsellable-type', '두루마리·물약은 매입 대상이 아닙니다')
  }

  const lucky = ctx.rng(1, 250) === LUCKY_ROLL
  let finalPayout = payout
  if (lucky) finalPayout += payout
  return { goldAfter: char.gold + finalPayout, payout: finalPayout, lucky }
}

/**
 * 아이템 수리 게이트가 읽는 좁은 구조 입력 — 완전한 ObjectInstance가 아니다(D1: object.ts는
 * 동결). 수리 역학과 인챈트 하향(스펙 §3.4, D7)에 필요한 필드만 좁게 선언한다.
 */
export interface RepairItem {
  readonly value: number
  readonly shotscur: number
  readonly shotsmax: number
  /** object 타입(taxonomy) — 하향 대상(방어구·무기) 분기에 쓴다. */
  readonly type: number
  /** 착용 위치(wearflag) — 몸통(BODY) 방어구는 하향폭이 두 배다. */
  readonly wearflag: number
  readonly armor: number
  readonly pdice: number
  /** 인챈트 보정치 — 0이 아니면 OENCHA가 없어도 하향 굴림을 한다. 음수면 하향이 값을 올린다. */
  readonly adjustment: number
  /** OENCHA 플래그 여부. 비트 해제의 문서 반영은 핸들러가 한다. */
  readonly enchanted: boolean
}

/**
 * 인챈트 하향(command8.c repair의 OENCHA 분기)을 적용한 새 RepairItem을 만든다. 입력은 바꾸지 않는다.
 * 호출자가 pickRepairItem으로 좁힌 값을 넘긴다.
 *   - 몸통(BODY) 방어구: armor = max(armor − adj×2, 0)
 *   - 그 밖의 방어구:    armor = max(armor − adj, 0)
 *   - 무기(type ≤ MISSILE): shotsmax = max(shotsmax − adj×10, 0), pdice = max(pdice − adj, 0)
 *   이어서 adjustment = 0, enchanted = false.
 *
 * divergence(계획 P1): 오라클은 무기 shotsmax에 하한을 두지 않아 음수가 될 수 있다. 음수 shotsmax는
 * sell·repair 진입 가드(assertNonNegativeInt)에 걸려 그 물건을 영구히 팔거나 고칠 수 없게 만들므로
 * 0을 하한으로 둔다. shotsmax ≥ adj×10이면 오라클과 결과가 같다.
 */
function downgradeEnchant(item: RepairItem): RepairItem {
  const adj = item.adjustment
  let { armor, shotsmax, pdice } = item
  if (item.type === ARMOR && item.wearflag === BODY) {
    armor = Math.max(armor - adj * 2, 0)
  } else if (item.type === ARMOR) {
    armor = Math.max(armor - adj, 0)
  } else if (item.type <= MISSILE) {
    // 오라클의 `type <= MISSILE` 비교를 그대로 따른다(isWeapon은 SHARP 하한도 묻는다).
    shotsmax = Math.max(shotsmax - adj * 10, 0)
    pdice = Math.max(pdice - adj, 0)
  }
  return { ...item, armor, shotsmax, pdice, adjustment: 0, enchanted: false }
}

/** 수리 하향이 읽는 정수 필드 — 부호를 묻지 않는 진입 가드(assertInt) 대상. */
const REPAIR_INT_KEYS = ['type', 'wearflag', 'armor', 'pdice', 'adjustment'] as const

/** RepairItem의 좁은 필드만 골라 새 객체를 만든다(넓은 입력의 여분 필드가 새 나가지 않게 한다). */
function pickRepairItem(item: RepairItem): RepairItem {
  return {
    value: item.value,
    shotscur: item.shotscur,
    shotsmax: item.shotsmax,
    type: item.type,
    wearflag: item.wearflag,
    armor: item.armor,
    pdice: item.pdice,
    adjustment: item.adjustment,
    enchanted: item.enchanted,
  }
}

/**
 * 아이템을 수리한다(repair, A8 §8 RREPAI, command8.c repair). 수리비를 선차감한 뒤 piety 보정
 * 실패 굴림을 던진다 — 실패하면 수리비를 환불(net 0)하고 아이템을 파괴하며, 성공하면 인챈트 하향을
 * 판정한 뒤 내구도를 복원(shotsmax의 50~90%)한다.
 *
 * 역학(오라클 그대로, 스펙 §3.4):
 *   1. cost = repairCost(value)(= trunc(value/4)). char.gold < cost면 insufficient-gold로 거부.
 *   2. gold -= cost(선차감) 후 broke = rng(1,100) + bonusOf(piety).
 *   3. 실패 = (broke ≤ 15 && shotscur < 1) || (broke ≤ 5 && shotscur > 0)
 *        → gold += cost(환불, net 0) + 아이템 파괴(item=null). 이후 굴림은 없다.
 *   4. 인챈트 하향: (enchanted || adjustment ≠ 0)일 때만 rng(1,50)을 굴려 piety보다 크면
 *        downgradeEnchant를 적용한다(downgraded=true).
 *   5. shotscur' = trunc(shotsmax * rng(5,9) / 10) — 하향된 shotsmax를 쓴다. 곱한 뒤 버린다
 *        (`shotsmax * trunc(rng/10)`이 아니다). goldAfter = gold − cost.
 *
 * RNG 순서: broke(1,100) → (조건부) 하향(1,50) → durability(5,9). 파손은 1회, 비인챈트 성공은
 * 2회, 인챈트 성공은 3회 굴린다. 순수 함수: char·item을 변이하지 않고 새 결과 객체를 반환한다.
 *
 * 자격 게이트(ONOFIX 수리 불가, "무기·방어구만", "아직 멀쩡")는 아이템 플래그와 수리점 문구가
 * 필요하므로 호출자(상점 명령 핸들러)가 repair 호출 전에 검사한다.
 */
export function repair(
  char: { gold: number; piety: number },
  item: RepairItem,
  ctx: { rng: CombatRng },
): {
  goldAfter: number
  broke: number
  broken: boolean
  downgraded: boolean
  item: RepairItem | null
} {
  assertNonNegativeInt(char.gold, 'gold')
  assertNonNegativeInt(char.piety, 'piety')
  assertNonNegativeInt(item.value, 'value')
  assertNonNegativeInt(item.shotscur, 'shotscur')
  assertNonNegativeInt(item.shotsmax, 'shotsmax')
  for (const key of REPAIR_INT_KEYS) {
    assertInt(item[key], key)
  }
  const cost = repairCost(item.value)
  if (char.gold < cost) {
    throw new ShopRejectError(
      'insufficient-gold',
      `gold가 부족합니다: 필요 ${cost}, 보유 ${char.gold}`,
    )
  }

  const broke = ctx.rng(1, 100) + bonusOf(char.piety)
  const broken = (broke <= 15 && item.shotscur < 1) || (broke <= 5 && item.shotscur > 0)
  if (broken) {
    // 실패: 선차감한 cost를 환불(net 0)하고 아이템을 파괴한다. 하향·내구도는 굴리지 않는다.
    return { goldAfter: char.gold, broke, broken: true, downgraded: false, item: null }
  }

  // 인챈트 하향: 비인챈트는 short-circuit되어 굴림을 소비하지 않는다(오라클 `&&` 순서).
  const downgraded = (item.enchanted || item.adjustment !== 0) && ctx.rng(1, 50) > char.piety
  const picked = pickRepairItem(item)
  const repaired = downgraded ? downgradeEnchant(picked) : picked

  // 성공: shotsmax * rng(5,9)를 먼저 곱한 뒤 10으로 나눠 버린다(곱한 뒤 버림).
  const durability = Math.trunc((repaired.shotsmax * ctx.rng(5, 9)) / 10)
  return {
    goldAfter: char.gold - cost,
    broke,
    broken: false,
    downgraded,
    item: { ...repaired, shotscur: durability },
  }
}
