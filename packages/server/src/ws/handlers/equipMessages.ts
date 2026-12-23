import { withJosa } from 'shared'
import type {
  HoldRejectCode,
  ReadyRejectCode,
  RemoveRejectCode,
  WearRejectCode,
} from '../../items/equip.js'
// 타입 전용 import라 런타임 순환이 생기지 않는다(equipment.ts가 이 표를 값으로 가져간다).
import type { EquipmentRejectCode } from './equipment.js'

/**
 * 착용 계열 명령(입어·벗어·무장·쥐어·장비)의 거부 코드 → 오라클 원문 문구 표(스펙 D7·§3.3).
 *
 * 순수 판정은 거부 코드를 돌려주고, 핸들러는 이 표로 원문을 만들어 `error{rule_rejected}`로 보낸다 — 핸들러 안에는
 * 거부 문구 리터럴을 두지 않는다. 표는 명령마다 `satisfies Record<<Cmd>RejectCode, …>`라 코드 하나라도 빠지면
 * 타입 검사가 실패한다(문맥을 쓰지 않는 문구도 `(_ctx) =>`로 써서 값 타입이 `RejectMessage`로 남게 한다).
 * 이름이 들어가는 문구의 조사는 이름의 받침으로 고른다.
 *
 * 소각·튕김은 거부가 아니라 결과 이벤트라(D5) 여기에 두지 않는다 — 그 문구는 클라이언트가 그린다.
 */

/** 문구 보간 재료 — 대상 아이템 이름, 점유물 이름, 사용자가 친 인자(`%S`). 코드마다 필요한 것만 쓴다. */
export interface RejectMessageContext {
  readonly itemName?: string
  readonly occupantName?: string
  readonly input?: string
}

type RejectMessage = (ctx: RejectMessageContext) => string

/** 보간 값 — 호출부가 코드에 맞는 문맥을 넘긴다. 빠졌으면 빈 이름으로 둔다(던지지 않는다). */
function text(value: string | undefined): string {
  return value ?? ''
}

/** 입어 거부 문구 — 오라클 command3.c wear(50-191)·wear_all(475). 이름 지목 실패만 입력을 보간한다(D17). */
export const WEAR_REJECT_MESSAGES = {
  // command3.c:50-53 — `%S`는 사용자가 친 인자다.
  'not-found-name': (ctx) => `당신은 ${withJosa(text(ctx.input), '을/를')} 가지고 있지 않습니다.`,
  // 포트 전용(D17) — id 지목은 입력 문자열이 없다.
  'not-found-id': () => '당신은 그것을 가지고 있지 않습니다.',
  // 55-59
  'not-wearable': (ctx) => `${withJosa(text(ctx.itemName), '은/는')} 입는 물건이 아닙니다.`,
  // 61-65
  'mage-armor': () => '도술사, 불제자들은 사용할수 없습니다.',
  // 67-71
  'male-only': (ctx) => `${withJosa(text(ctx.itemName), '은/는')} 남자들만 입을 수 있습니다.`,
  // 73-77
  'female-only': (ctx) => `${withJosa(text(ctx.itemName), '은/는')} 여자들만 입을 수 있습니다.`,
  // 98-102
  level: () => '당신의 능력으로는 사용할 수 없는 물건입니다.',
  // 105-109
  'married-only': (ctx) =>
    `${withJosa(text(ctx.itemName), '은/는')} 결혼한 사람들만 입을 수 있습니다.`,
  // 111-115
  'neck-full': () => '더이상 목에 걸 수 없습니다.',
  // 117-124
  'finger-full': () => '더이상 손가락에 낄 수 없습니다.',
  // 126-136 — `<점유물>`은 그 슬롯에 이미 있는 아이템이다.
  'occupied-head': (ctx) =>
    `당신은 이미 ${withJosa(text(ctx.occupantName), '을/를')} 머리에 쓰고 있습니다.`,
  occupied: (ctx) => `당신은 이미 ${withJosa(text(ctx.occupantName), '을/를')} 입고 있습니다.`,
  // 138-141
  broken: (ctx) => `${withJosa(text(ctx.itemName), '은/는')} 부서져서 입을 수 없게 되었습니다.`,
  // 162-166
  class: (ctx) => `${withJosa(text(ctx.itemName), '은/는')} 당신의 직업에 맞지 않습니다.`,
  // 168-191
  size: (ctx) => `${withJosa(text(ctx.itemName), '이/가')} 당신 몸에 맞지 않습니다.`,
  // 475 — `모두` 착용에서 입을 것이 없을 때(건너뛰기 규칙에 전부 걸린 경우 포함).
  'nothing-to-wear': (_ctx) => '당신은 입을 물건을 가지고 있지 않습니다.',
} satisfies Record<WearRejectCode, RejectMessage>

/** 벗어 거부 문구 — 오라클 command3.c remove_obj·remove_all. 원문이 이름·입력을 쓰지 않는다(D17). */
export const REMOVE_REJECT_MESSAGES = {
  // 532-535 — 이름·id 지목 실패가 같은 문구다.
  'not-worn': (_ctx) => '당신은 그것을 입고 있지 않습니다.',
  // 537-540
  cursed: (_ctx) => '이쿠! 그것이 몸에서 떨어지지 않습니다! 저주받은 물건 같군요.',
  // 585-588 — `모두` 벗기에서 벗을 것이 없을 때(저주품만 착용 포함).
  'nothing-worn': (_ctx) => '당신은 걸치고 있는게 아무것도 없습니다.',
} satisfies Record<RemoveRejectCode, RejectMessage>

/**
 * 무장 거부 문구 — 오라클 command3.c ready(710-835). 지목 실패는 이름·id가 같은 문구다(D17). `class`는 입어와 문구가
 * 같지만 `size`("몸 크기와")가 달라 표를 공유하지 않는다.
 */
export const READY_REJECT_MESSAGES = {
  // 714-717
  'not-found': (_ctx) => '당신은 그런 물건을 가지고 있지 않습니다.',
  // 719-722
  'not-wieldable': (_ctx) => '당신은 그것을 무장할 수 없습니다.',
  // 724-730
  'mage-weapon': (_ctx) => '도술사, 불제자는 사용할수 없습니다.',
  // 732-736
  'male-only': (ctx) => `${withJosa(text(ctx.itemName), '은/는')} 남자들만 무장할 수 있습니다.`,
  // 737-742
  'female-only': (ctx) => `${withJosa(text(ctx.itemName), '은/는')} 여자들만 무장할 수 있습니다.`,
  // 744-747 — `<점유물>`은 WIELD 칸에 이미 든 무기다.
  occupied: (ctx) => `당신은 이미 ${withJosa(text(ctx.occupantName), '을/를')} 무장하고 있습니다.`,
  // 750-754
  class: (ctx) => `${withJosa(text(ctx.itemName), '은/는')} 당신의 직업에 맞지 않습니다.`,
  // 774-798
  size: (ctx) => `${withJosa(text(ctx.itemName), '은/는')} 당신의 몸 크기와 맞지 않습니다.`,
  // 820-830
  level: (_ctx) => '당신의 능력으로는 사용할 수 없는 무기입니다.',
  // 831-834
  'bound-other': (_ctx) => '다른 사람의 물건은 사용할 수 없습니다.',
} satisfies Record<ReadyRejectCode, RejectMessage>

/**
 * 쥐어 거부 문구 — 오라클 command3.c hold(880-915). 지목 실패는 이름·id가 같은 문구다(D17). `not-holdable`은 HELD·WIELD
 * 아님·OEVENT·questnum>0·ONEWEV·주사위 합>100이 같은 문구다.
 */
export const HOLD_REJECT_MESSAGES = {
  // 882-885
  'not-found': (_ctx) => '당신은 그런 것을 가지고 있지 않습니다.',
  // 887-898·904-907
  'not-holdable': (_ctx) => '당신은 그것을 쥘 수 없습니다.',
  // 900-903 — 점유물 이름을 쓰지 않는다.
  'held-occupied': (_ctx) => '당신은 이미 다른것을 쥐고 있습니다.',
  // 911-915
  class: (ctx) => `${withJosa(text(ctx.itemName), '은/는')} 당신의 직업에 맞지 않습니다.`,
} satisfies Record<HoldRejectCode, RejectMessage>

/** 장비 조회 거부 문구 — 오라클 command3.c equipment(606-631). 원문이 이름·입력을 쓰지 않는다. */
export const EQUIPMENT_REJECT_MESSAGES = {
  // 617-620 — 실명보다 먼저 판정한다.
  'nothing-worn': (_ctx) => '당신은 걸치고 있는게 아무것도 없습니다.',
  // 621-626
  blind: (_ctx) => '당신은 아무것도 볼수가 없습니다. 당신은 눈이 멀어 있습니다.',
} satisfies Record<EquipmentRejectCode, RejectMessage>
