import {
  matchTarget,
  withJosa,
  type CreatureInstance,
  type MerchantAction,
  type RoomNode,
} from 'shared'
import { merchantStock } from '../economy/merchantStock.js'
import type { ShopRejectReason } from '../economy/shopService.js'
import type { ObjectTemplate, ObjectTemplateIndex } from '../items/objectTemplate.js'
import { F_ISSET, MPURIT, OINVIS, PDINVI } from '../world/hexFlags.js'
import { resolveRoomCreature } from '../world/roomTargetResolvers.js'

/**
 * 몬스터 상점 명령 2종(선택·구입)의 판정 순서 — 원본 command10.c `selection`(:597-640)·`purchase`(:492-561)를
 * 명령별 순서 있는 게이트 배열로 옮긴다(스펙 §3.2, `shopGates.ts` 표 패턴).
 *
 * 순서가 곧 계약이다. 첫 거부에서 멈추고 원문 문구를 돌려준다. 각 거부는 앞선 게이트를 모두 통과한 입력에서만
 * 나온다. 원본 순서 그대로라 구입은 물건 인자 검사(c10:511)가 몬스터 해석(:516)보다 먼저다.
 *
 * ## 범위
 * 거부 판정과 몬스터·판매 항목·물건 해석까지다. 구입의 개수·무게(c10:564)와 금화(:577)는 핸들러가 이어서
 * 판정한다(플랜 P6) — 두 문구(`cannotCarry`·`noGold`)도 이 모듈의 메시지 표에 둔다. 은신 해제는 없다 — 원본
 * 두 함수 모두 PHIDDN을 건드리지 않는다.
 *
 * ## 순수성
 * 입력(방·관찰자 flags·템플릿 인덱스)을 읽기만 하고 rng도 없다. 통과 결과의 몬스터는 라이브 참조, 템플릿은
 * 인덱스 참조 그대로다(구입은 템플릿으로 새 인스턴스를 만들고 템플릿은 바꾸지 않는다).
 *
 * ## 인자 없음
 * 오라클 `cmnd->num < 2`(몬스터)·`< 3`(물건). 와이어는 생략만 허용하지만(min 1) 직접 호출 방어로 빈 문자열도
 * 같게 본다 — 빈 접두는 `matchTarget`에서 첫 후보에 일치하므로 해석 게이트보다 먼저 거른다(`shopGates` 선례).
 * 선택은 물건 인자를 무시한다.
 *
 * ## 해석
 * 몬스터는 `resolveRoomCreature`(관찰자 flags로 MINVIS 등 게이트) — 원본 `find_crt(first_mon)`. 물건은 판매
 * 항목 중 해석 실패 칸(`null`)을 빼고, 관찰자가 PDINVI가 없으면 OINVIS 템플릿을 매칭 **앞**에서 뺀 뒤
 * `matchTarget`(이름+별칭 접두, 서수)으로 고른다 — 원본 c10:549의 OINVIS 조건이 `match++` 앞에 있다(플랜 P8).
 */

/**
 * 몬스터 상점 거부 문구 — 원본 print 인자 원문(앞뒤 `\n`만 뺀다). 줄 번호는 command10.c다.
 * 원문 대조: `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command10.c`.
 *
 * `%M`·`%m`(몬스터 이름)은 함수 인자로 받는다. 이름 뒤 조사는 받침으로 고른다 — 조사 코드 `"0"`은
 * 은/는, `"1"`은 이/가다(io.c:604 `Josa`). 원문에 조사를 고정으로 쓴 문구(`%M는`·`%M은`)도 같다.
 * 원문 맞춤법(`깎아줄순`)도 그대로 둔다.
 *
 * `buyNoStock`(:542)은 조사 코드가 `"0"`이라 은/는이다 — 스펙 §3.2 표의 이/가 표기는 원문 조사 코드와
 * 다르며, 이 모듈은 원문을 따른다.
 */
export const MERCHANT_MESSAGES = {
  // ── 선택 selection(c10:597) ──
  listWho: '누구의 물건을 봅니까?', // :611
  listNoSuchPerson: '그런 사람은 없습니다.', // :620
  listNotMerchant: (name: string) => `${withJosa(name, '은/는')} 아무것도 없습니다.`, // :625 "%M는"
  listNoStock: (name: string) => `${withJosa(name, '은/는')} 팔 물건이 없습니다.`, // :643 "%M은"
  // ── 구입 purchase(c10:492) ──
  buyWhat: '무엇을 구입하시려구요?', // :507
  buyUsage: '사용법: <괴물이름> <물건> 구입', // :512
  buyNotHere: '그것은 여기 없습니다.', // :520
  buyNotMerchant: (name: string) => `당신은 ${name}에게서 물건을 구입할 수 없습니다.`, // :525 "%m"
  buyNoStock: (name: string) => `${withJosa(name, '은/는')} 팔 물건을 갖고 있지 않습니다.`, // :542 "%M%j", "0"
  buyNotCarried: (name: string) =>
    `${withJosa(name, '이/가')} "미안합니다. 그런 물건은 갖고 있지 않습니다."라고 말합니다.`, // :560 "%M%j", "1"
  cannotCarry: '당신은 더이상 가질 수 없습니다.', // :568 — 무게 초과·개수 초과 한 조건
  noGold: (name: string, amount: number) =>
    `${withJosa(name, '이/가')} "${amount}냥입니다. 깎아줄순 없습니다."라고 말합니다.`, // :576 "%M%j", "1"
} as const

/**
 * `shopService.purchase()`의 `ShopRejectError.reason`을 원문으로 옮긴다. `undefined`면 원문이 없는 사유다 —
 * 핸들러가 로그를 남기고 `error{internal}`로 다룬다(`invalid-input` 등).
 */
export function merchantRejectMessage(
  reason: ShopRejectReason,
  merchantName: string,
  amount: number,
): string | undefined {
  switch (reason) {
    case 'insufficient-gold':
      return MERCHANT_MESSAGES.noGold(merchantName, amount)
    case 'count-limit':
      return MERCHANT_MESSAGES.cannotCarry
    default:
      return undefined
  }
}

// ── 입력·결과 타입 ────────────────────────────────────────────────────────────

/** 판정 입력. 관찰자 flags는 호출부가 `composeCharacterFlags(character, now)`로 합성해 넘긴다. */
export interface MerchantGateInput {
  readonly action: MerchantAction
  /** 행위자 현재 방 — 몬스터 후보(`creatures`)를 읽는다. */
  readonly room: RoomNode
  /** 몬스터 이름 접두. `undefined`·빈 문자열은 인자 없음이다. */
  readonly merchant?: string | undefined
  /** 몬스터 서수(1-base). 생략하면 1. */
  readonly merchantOrdinal?: number | undefined
  /** 물건 이름 접두(구입만). `undefined`·빈 문자열은 인자 없음이다. 선택은 무시한다. */
  readonly target?: string | undefined
  /** 물건 서수(1-base). 생략하면 1. */
  readonly ordinal?: number | undefined
  /** 관찰자(행위자) P-flag 16자 hex — 몬스터(MINVIS)·물건(OINVIS) 가시성(PDINVI)이 읽는다. */
  readonly actorFlags: string
  /** 아이템 템플릿 인덱스 — 판매 항목(`carry`) 해석. */
  readonly templates: ObjectTemplateIndex
}

/** 해석 결과. 선택은 `creature`·`stock`, 구입은 여기에 `template`을 더 싣는다. */
export interface MerchantResolution {
  readonly creature?: CreatureInstance
  /** 슬롯 순서 판매 항목 — `null`은 해석 실패(매진) 칸이다. */
  readonly stock?: readonly (ObjectTemplate | null)[]
  readonly template?: ObjectTemplate
}

/** 판정 결과. 통과면 지금까지의 해석 결과. */
export type MerchantGateResult =
  | { readonly ok: true; readonly resolution: MerchantResolution }
  | { readonly ok: false; readonly message: string }

type MerchantGate = (input: MerchantGateInput, state: MerchantResolution) => MerchantGateResult

// ── 게이트 팩토리 ────────────────────────────────────────────────────────────

function pass(resolution: MerchantResolution): MerchantGateResult {
  return { ok: true, resolution }
}

function reject(message: string): MerchantGateResult {
  return { ok: false, message }
}

/** 몬스터 해석 게이트 뒤에서만 부른다. 표 순서가 틀렸을 때만 던진다. */
function resolvedCreature(state: MerchantResolution): CreatureInstance {
  if (state.creature === undefined)
    throw new Error('몬스터 상점 판정 표 순서 오류: 몬스터 해석 전에 몬스터를 읽었다')
  return state.creature
}

/** 판매 항목 게이트 뒤에서만 부른다. 표 순서가 틀렸을 때만 던진다. */
function resolvedStock(state: MerchantResolution): readonly (ObjectTemplate | null)[] {
  if (state.stock === undefined)
    throw new Error('몬스터 상점 판정 표 순서 오류: 판매 항목 확인 전에 항목을 읽었다')
  return state.stock
}

function hasArg(value: string | undefined): value is string {
  return value !== undefined && value !== ''
}

/** 몬스터 인자 없음 — 오라클 `cmnd->num < 2`. */
function requireMerchantArg(message: string): MerchantGate {
  return (input, state) => (hasArg(input.merchant) ? pass(state) : reject(message))
}

/** 물건 인자 없음 — 오라클 `cmnd->num < 3`(구입만). */
function requireTargetArg(message: string): MerchantGate {
  return (input, state) => (hasArg(input.target) ? pass(state) : reject(message))
}

/** 몬스터 해석 — `find_crt(ply_ptr, rom_ptr->first_mon, …)`(c10:516·:616). */
function resolveMerchant(message: string): MerchantGate {
  return (input, state) => {
    const creature = resolveRoomCreature(
      input.room,
      input.merchant ?? '',
      input.actorFlags,
      input.merchantOrdinal ?? 1,
    )
    return creature === undefined ? reject(message) : pass({ ...state, creature })
  }
}

/** MPURIT 아님 — `!F_ISSET(crt_ptr, MPURIT)`(c10:524·:625). */
function requirePurit(message: (name: string) => string): MerchantGate {
  return (_input, state) => {
    const creature = resolvedCreature(state)
    return F_ISSET(creature.flags, MPURIT) ? pass(state) : reject(message(creature.name))
  }
}

/** 판매 항목 없음 — dedupe 뒤 `!maxitem`(c10:541·:643). 해석 실패 칸도 항목으로 센다(원본 `maxitem`과 같다). */
function requireStock(message: (name: string) => string): MerchantGate {
  return (input, state) => {
    const creature = resolvedCreature(state)
    const stock = merchantStock(creature.carry ?? [], input.templates)
    return stock.length === 0 ? reject(message(creature.name)) : pass({ ...state, stock })
  }
}

/** 물건 해석 — 매진 칸을 빼고 OINVIS 게이트(PDINVI면 통과)를 매칭 앞에 둔 뒤 `EQUAL`·서수(c10:546-556, OINVIS :550). */
function resolveStockTemplate(message: (name: string) => string): MerchantGate {
  return (input, state) => {
    const detects = F_ISSET(input.actorFlags, PDINVI)
    const candidates = resolvedStock(state).filter(
      (template): template is ObjectTemplate =>
        template !== null && (detects || !F_ISSET(template.flags, OINVIS)),
    )
    const template = matchTarget(candidates, input.target ?? '', input.ordinal ?? 1)
    return template === undefined
      ? reject(message(resolvedCreature(state).name))
      : pass({ ...state, template })
  }
}

// ── 명령별 판정 표 ───────────────────────────────────────────────────────────

const M = MERCHANT_MESSAGES

/** 명령별 순서 있는 게이트 배열. `Record<MerchantAction, …>`라 action이 늘면 타입 검사가 누락을 잡는다. */
const MERCHANT_GATES: Readonly<Record<MerchantAction, readonly MerchantGate[]>> = {
  // selection c10:610-645 — 성공 시 판매 항목을 슬롯 순서로 보여 준다.
  list: [
    requireMerchantArg(M.listWho),
    resolveMerchant(M.listNoSuchPerson),
    requirePurit(M.listNotMerchant),
    requireStock(M.listNoStock),
  ],
  // purchase c10:506-561 — 개수·무게(:564)·금화(:577)는 핸들러가 이어서 판정한다.
  buy: [
    requireMerchantArg(M.buyWhat),
    requireTargetArg(M.buyUsage),
    resolveMerchant(M.buyNotHere),
    requirePurit(M.buyNotMerchant),
    requireStock(M.buyNoStock),
    resolveStockTemplate(M.buyNotCarried),
  ],
}

/**
 * 몬스터 상점 명령 판정 — 게이트를 순서대로 평가해 첫 거부 문구 또는 해석 결과를 돌려준다.
 * 부수효과·rng가 없다(입력 불변).
 */
export function checkMerchantGates(input: MerchantGateInput): MerchantGateResult {
  let state: MerchantResolution = {}
  for (const gate of MERCHANT_GATES[input.action]) {
    const step = gate(input, state)
    if (!step.ok) return step
    state = step.resolution
  }
  return pass(state)
}
