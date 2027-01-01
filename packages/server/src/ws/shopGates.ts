import type { ItemInstance, ObjectInstance, RoomNode, ShopAction } from 'shared'
import type { ShopRejectReason } from '../economy/shopService.js'
import { resolveUnwornTarget, type DropSelector } from '../items/drop.js'
import { ONOFIX } from '../items/flags.js'
import { ARMOR, MISSILE } from '../items/taxonomy.js'
import { hasFlag } from '../world/door.js'
import { F_ISSET } from '../world/hexFlags.js'
import { RPAWNS, RREPAI, RSHOPP } from '../world/roomFlags.js'
import { resolveRoomItem } from '../world/roomTargetResolvers.js'

/**
 * 방 상점 명령 5종(품목·사·팔아·가치/가격·수리)의 판정 순서 — 오라클 command7.c:139-333(list·buy·
 * sell·value)과 command8.c:202-254(repair)를 명령별 순서 있는 게이트 배열로 옮긴다(스펙 §3.3,
 * `doorGates.ts` 표 패턴).
 *
 * 순서가 곧 계약이다. 첫 거부에서 멈추고 원문 문구를 돌려준다. 각 거부는 앞선 게이트를 모두 통과한
 * 입력에서만 나온다. 원본 순서 그대로라 수리만 대상 인자 검사가 방 검사보다 먼저다(c8:214 → :219).
 *
 * ## 은신 해제 전·후 두 단계(플랜 P4)
 * 명령마다 은신 해제(`F_CLR(ply_ptr, PHIDDN)`) 위치가 달라 표를 두 단계로 나눈다. 핸들러는 `pre`를
 * 통과한 뒤 `deps.releaseStealth(id) ?? live`를 부르고, `post`에 `pre`의 해석 결과를 넘긴다.
 * - 품목: 해제 없음 — 모든 판정이 `pre`다(`post`는 빈 배열).
 * - 사: 모든 판정 뒤(c7:211) — 판정 표 전부가 `pre`다. 금화·무게·개수 판정(:199-207)도 해제 전이지만
 *   `shopService.buy`와 핸들러가 맡는다(아래 범위).
 * - 팔아·가치: 대상 인자 검사 뒤·해석 전(c7:244·:312) — 소지품 해석이 `post`다.
 * - 수리: 해석 뒤·ONOFIX 전(c8:232) — ONOFIX·타입·멀쩡 판정이 `post`다.
 *
 * ## 범위
 * 거부 판정과 창고 물건·소지품 해석까지다. 금화·무게·개수·팔아 거부 cascade(low-value 등)는
 * `shopService`와 핸들러가 맡고, 그 사유는 `shopRejectMessage`로 원문에 옮긴다. 은신 해제·가격 계산·
 * 상태 변경은 부수효과라 핸들러 몫이다.
 *
 * ## 순수성
 * 입력(방 flags·창고 방·소지품)을 읽기만 하고 rng도 없다. 통과 결과의 창고 물건·소지품 물건은 라이브
 * 참조 그대로다(사는 이 참조를 복제해 쓰고 창고 방은 바꾸지 않는다).
 *
 * ## 대상 인자 없음
 * 오라클 `cmnd->num < 2`. 와이어는 `target` 생략만 허용하지만(min 1) 직접 호출 방어로 빈 문자열도 같게 본다 —
 * 빈 접두는 `matchTarget`에서 첫 후보에 일치하므로 해석 게이트보다 먼저 거른다. 품목은 대상을 무시한다.
 * 팔아·가치·수리는 이름 대신 물건 id(`objectId`)로도 대상을 받는다. 와이어가 둘을 함께 보내는 것과 품목·사의
 * `objectId`를 거부하므로 여기서는 다시 보지 않는다.
 *
 * ## 해석
 * 창고 물건은 `resolveRoomItem`(OINVIS 게이트, PDINVI면 통과), 소지품은 `resolveUnwornTarget`(미착용만,
 * 이름은 같은 가시성 게이트)으로 해석한다 — 오라클 `find_obj(ply_ptr, dep_ptr->first_obj, …)`(c7:193)·
 * `find_obj(ply_ptr, ply_ptr->first_obj, …)`(c7:245·:313, c8:224).
 * `objectId`가 있으면 소지품은 그 id로 찾는다(버리기와 같다). 본인 소지품 목록에서 고른 것이고 그
 * 목록은 투명한 물건도 실으므로 투명 여부는 보지 않는다. 창고 물건은 id로 찾지 않는다.
 */

/**
 * 상점 명령 거부 문구 — 오라클 print 인자 원문(앞뒤 `\n`만 뺀다). 줄 번호는 `c7`=command7.c,
 * `c8`=command8.c다. 원문 대조: `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command7.c`(command8.c 같음).
 *
 * 거부 문구에는 아이템 이름 보간(`%I%j`)이 없다. 조사가 붙는 결과·관찰 문구(c7:218·:274·:327 등)는
 * 클라이언트 `describeShopEvent`가 그린다.
 * 원문 맞춤법(`두루마기`·`수리할수`·`방호구`)은 그대로 둔다.
 */
export const SHOP_MESSAGES = {
  // ── 품목 list(c7:139)·사 buy(c7:169) ──
  notShop: '여기는 상점이 아닙니다.', // c7:162(품목)·:182(사)
  noStock: '살 물건이 없습니다.', // c7:150(품목)·:190(사)
  buyWhat: '무엇을 사시려구요?', // c7:186
  notForSale: '그런 물건은 팔지 않습니다.', // c7:196
  buyNoGold: '돈도 없으면서... 외상사절!', // c7:200 — shopService.buy insufficient-gold
  cannotCarry: '당신은 더이상 가질 수 없습니다.', // c7:205 — 무게 초과·개수 초과(count-limit) 한 조건
  // ── 팔아 sell(c7:227) ──
  notPawnShop: '여기는 전당포가 아닙니다.', // c7:237
  sellWhat: '무엇을 파시려구요?', // c7:241
  notCarried: '당신은 그런 물건을 갖고 있지 않습니다.', // c7:248(팔아)·:316(가치)·c8:228(수리)
  sellJunk: '전당포주인이 "그런 쓰레기는 안사요!"라고 말합니다.', // c7:258 — low-value·low-quality
  sellBound: '전당포주인이 "그런건 안사요!"라고 말합니다.', // c7:262 — bound-item(ONEWEV)
  sellHasContents: '전당포주인이 "그 안에 뭔가가 들어있군요."라고 말합니다.', // c7:266 — non-empty-container
  sellScrollPotion: '전당포주인이 "두루마기나 독약같은것은 안사요!"라고 말합니다.', // c7:270 — unsellable-type
  // ── 가치·가격 value(c7:294) ──
  valueNotHere: '전당포에 가셔서 물건의 가치를 알아보세요.', // c7:305
  valueWhat: '어떤 물건의 가치를 알고 싶으세요?', // c7:309
  // ── 수리 repair(c8:202) ──
  repairWhat: '무엇을 수리하시려구요?', // c8:215
  repairNotHere: '여기서는 수리할 수 없습니다.', // c8:220
  repairNoFix: '그것은 수리할수 없는 물건입니다.', // c8:235
  repairWrongType: '수리점 주인이 "무기나 방호구만 수리할 수 있네."라고 말합니다.', // c8:240
  repairNotWorn: '수리점 주인이 "그건 아직 멀쩡한데..."라고 말합니다.', // c8:245
  repairNoGold: '수리점 주인이 "공짜로는 수리해줄 수 없네. 돈을 더 벌어오게나.."라고 말합니다.', // c8:252 — insufficient-gold
} as const

/** 규칙 함수(`shopService`)를 부르는 명령. 품목·가치는 거부 사유를 내는 규칙 함수가 없다. */
export type ShopRuleAction = 'buy' | 'sell' | 'repair'

/**
 * 규칙 함수 거부 사유 → 원문. 금화 부족은 사(c7:200)와 수리(c8:252)의 문구가 다르다. 무게 초과는 사유가
 * 아니라 핸들러 판정이라 `SHOP_MESSAGES.cannotCarry`를 직접 쓴다(개수 초과와 같은 문구).
 * `invalid-input`과 명령에 해당 없는 사유는 원문이 없다.
 */
const REJECT_MESSAGES: Readonly<
  Record<ShopRuleAction, Partial<Readonly<Record<ShopRejectReason, string>>>>
> = {
  buy: {
    'insufficient-gold': SHOP_MESSAGES.buyNoGold,
    'count-limit': SHOP_MESSAGES.cannotCarry,
  },
  sell: {
    'low-value': SHOP_MESSAGES.sellJunk,
    'low-quality': SHOP_MESSAGES.sellJunk,
    'bound-item': SHOP_MESSAGES.sellBound,
    'non-empty-container': SHOP_MESSAGES.sellHasContents,
    'unsellable-type': SHOP_MESSAGES.sellScrollPotion,
  },
  repair: {
    'insufficient-gold': SHOP_MESSAGES.repairNoGold,
  },
}

/**
 * `ShopRejectError.reason`을 원문 거부 문구로 옮긴다. `undefined`면 원문이 없는 사유다 — 핸들러가
 * 로그를 남기고 `error{internal}`로 다룬다(`invalid-input` 등).
 */
export function shopRejectMessage(
  action: ShopRuleAction,
  reason: ShopRejectReason,
): string | undefined {
  return REJECT_MESSAGES[action][reason]
}

// ── 입력·결과 타입 ────────────────────────────────────────────────────────────

/** 판정 단계 — 은신 해제 전(`pre`)·후(`post`). */
export type ShopGatePhase = 'pre' | 'post'

/** 판정 입력. 플래그는 호출부가 `composeCharacterFlags(character, now)`로 합성해 넘긴다. */
export interface ShopGateInput {
  readonly action: ShopAction
  /** 행위자 현재 방 flags — 상점 방 종류(RSHOPP·RPAWNS·RREPAI)만 읽는다. */
  readonly roomFlags: RoomNode['flags']
  /** 대상 이름 접두. `undefined`·빈 문자열은 인자 없음이다. 품목은 무시한다. */
  readonly target?: string | undefined
  /** 대상 서수(1-base). 생략하면 1. */
  readonly ordinal?: number | undefined
  /** 팔아·가치·수리가 고른 소지품의 `_id`. 있으면 이름·서수 대신 이것으로 찾는다. */
  readonly objectId?: string | undefined
  /** 창고 방(`roomId + 1`). 없으면 `undefined`(오라클 `load_rom` 실패). */
  readonly stockRoom: RoomNode | undefined
  /** 관찰자(행위자) P-flag 16자 hex — 창고 물건·소지품 가시성(PDINVI)이 읽는다. */
  readonly actorFlags: string
  /** 행위자 소지품 전부(착용·미착용 혼재). 미착용만 대상 후보다. */
  readonly inventory: readonly ObjectInstance[]
}

/** 해석 결과. 품목은 `stockRoom`, 사는 `stockRoom`·`stockItem`, 팔아·가치·수리는 `object`를 싣는다. */
export interface ShopResolution {
  readonly stockRoom?: RoomNode
  readonly stockItem?: ItemInstance
  readonly object?: ObjectInstance
}

/** 판정 결과. 통과면 지금까지의 해석 결과(앞 단계 결과 포함). */
export type ShopGateResult =
  | { readonly ok: true; readonly resolution: ShopResolution }
  | { readonly ok: false; readonly message: string }

type ShopGate = (input: ShopGateInput, state: ShopResolution) => ShopGateResult

// ── 게이트 팩토리 ────────────────────────────────────────────────────────────

function pass(resolution: ShopResolution): ShopGateResult {
  return { ok: true, resolution }
}

function reject(message: string): ShopGateResult {
  return { ok: false, message }
}

/** 소지품 해석 게이트 뒤에서만 부른다. 표 순서(또는 단계 사이 전달)가 틀렸을 때만 던진다. */
function resolvedObject(state: ShopResolution): ObjectInstance {
  if (state.object === undefined)
    throw new Error('상점 판정 표 순서 오류: 소지품 해석 전에 물건을 읽었다')
  return state.object
}

/** 창고 방 게이트 뒤에서만 부른다. 표 순서가 틀렸을 때만 던진다. */
function resolvedStockRoom(state: ShopResolution): RoomNode {
  if (state.stockRoom === undefined)
    throw new Error('상점 판정 표 순서 오류: 창고 확인 전에 창고 방을 읽었다')
  return state.stockRoom
}

function hasTarget(input: ShopGateInput): boolean {
  if (input.objectId !== undefined) return true
  return input.target !== undefined && input.target !== ''
}

/** 방 flags에 `bits` 중 하나라도 있어야 통과한다 — 가치는 RPAWNS·RREPAI 중 하나(c7:304). */
function requireRoomFlag(bits: readonly number[], message: string): ShopGate {
  return (input, state) =>
    bits.some((bit) => hasFlag(input.roomFlags, bit)) ? pass(state) : reject(message)
}

/** 대상 인자 없음 — 오라클 `cmnd->num < 2`. */
function requireTarget(message: string): ShopGate {
  return (input, state) => (hasTarget(input) ? pass(state) : reject(message))
}

/** 창고 방 — 오라클 `load_rom(rom_num+1, &dep_ptr) < 0`(c7:149·:189). */
function requireStockRoom(message: string): ShopGate {
  return (input, state) =>
    input.stockRoom === undefined ? reject(message) : pass({ ...state, stockRoom: input.stockRoom })
}

/** 창고 물건 해석 — `find_obj(ply_ptr, dep_ptr->first_obj, …)`(c7:193). */
function resolveStockItem(message: string): ShopGate {
  return (input, state) => {
    const stockItem = resolveRoomItem(
      resolvedStockRoom(state),
      input.target ?? '',
      input.actorFlags,
      input.ordinal ?? 1,
    )
    return stockItem === undefined ? reject(message) : pass({ ...state, stockItem })
  }
}

/** 소지품 해석 — `find_obj(ply_ptr, ply_ptr->first_obj, …)`, 미착용만. `objectId`가 있으면 이름·서수 대신 쓴다. */
function resolveCarried(message: string): ShopGate {
  return (input, state) => {
    const { inventory, objectId, target = '', ordinal, actorFlags } = input
    const selector: DropSelector =
      objectId === undefined
        ? { kind: 'name', query: target, ordinal }
        : { kind: 'object', objectId }
    const object = resolveUnwornTarget(inventory, selector, actorFlags)
    return object === undefined ? reject(message) : pass({ ...state, object })
  }
}

/** 수리 불가 — `F_ISSET(obj_ptr, ONOFIX)`(c8:234). */
function rejectNoFix(message: string): ShopGate {
  return (_input, state) =>
    F_ISSET(resolvedObject(state).flags, ONOFIX) ? reject(message) : pass(state)
}

/** 무기·방어구만 — `type > MISSILE && type != ARMOR`면 거부(c8:239). */
function requireRepairableType(message: string): ShopGate {
  return (_input, state) => {
    const { type } = resolvedObject(state)
    return type > MISSILE && type !== ARMOR ? reject(message) : pass(state)
  }
}

/** 아직 멀쩡 — `shotscur > MAX(3, shotsmax/10)`면 거부(c8:244). C 정수 나눗셈이라 0 쪽 절삭이다. */
function requireWorn(message: string): ShopGate {
  return (_input, state) => {
    const { shotscur, shotsmax } = resolvedObject(state)
    return shotscur > Math.max(3, Math.trunc(shotsmax / 10)) ? reject(message) : pass(state)
  }
}

// ── 명령별 판정 표 ───────────────────────────────────────────────────────────

const M = SHOP_MESSAGES

/**
 * 명령·단계별 순서 있는 게이트 배열. `Record<ShopAction, …>`라 action이 늘면 타입 검사가 누락을 잡는다.
 * 두 단계를 이어 붙인 순서가 원본 판정 순서다.
 */
const SHOP_GATES: Readonly<
  Record<ShopAction, Readonly<Record<ShopGatePhase, readonly ShopGate[]>>>
> = {
  // list c7:148-162 — 해제 없음. 성공 시 창고 바닥 물건을 방 순서대로 보여 준다.
  list: {
    pre: [requireRoomFlag([RSHOPP], M.notShop), requireStockRoom(M.noStock)],
    post: [],
  },
  // buy c7:181-198 — 금화(:199)·무게·개수(:203)는 핸들러·shopService가 이어서, 해제(:211)는 그 뒤다.
  buy: {
    pre: [
      requireRoomFlag([RSHOPP], M.notShop),
      requireTarget(M.buyWhat),
      requireStockRoom(M.noStock),
      resolveStockItem(M.notForSale),
    ],
    post: [],
  },
  // sell c7:236-250 — 해제(:244)는 대상 인자 검사 뒤·해석 전이다. 이후 cascade(:251-272)는 shopService.sell.
  sell: {
    pre: [requireRoomFlag([RPAWNS], M.notPawnShop), requireTarget(M.sellWhat)],
    post: [resolveCarried(M.notCarried)],
  },
  // value c7:304-318 — 해제(:312)는 대상 인자 검사 뒤·해석 전이다.
  value: {
    pre: [requireRoomFlag([RPAWNS, RREPAI], M.valueNotHere), requireTarget(M.valueWhat)],
    post: [resolveCarried(M.notCarried)],
  },
  // repair c8:214-247 — 대상 검사가 방 검사보다 먼저다. 해제(:232)는 해석 뒤·ONOFIX 전이다.
  // 금화(:251)는 shopService.repair가 판정한다.
  repair: {
    pre: [
      requireTarget(M.repairWhat),
      requireRoomFlag([RREPAI], M.repairNotHere),
      resolveCarried(M.notCarried),
    ],
    post: [
      rejectNoFix(M.repairNoFix),
      requireRepairableType(M.repairWrongType),
      requireWorn(M.repairNotWorn),
    ],
  },
}

/**
 * 상점 명령 판정 — 한 단계의 게이트를 순서대로 평가해 첫 거부 문구 또는 해석 결과를 돌려준다.
 * `post`에는 `pre` 통과 결과의 `resolution`을 넘긴다(수리 후 단계는 전 단계에서 해석한 물건을 판정한다).
 * 부수효과·rng가 없다(입력 불변).
 */
export function checkShopGates(
  phase: ShopGatePhase,
  input: ShopGateInput,
  prior: ShopResolution = {},
): ShopGateResult {
  let state = prior
  for (const gate of SHOP_GATES[input.action][phase]) {
    const step = gate(input, state)
    if (!step.ok) return step
    state = step.resolution
  }
  return pass(state)
}
