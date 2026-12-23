import { canCarry, withJosa, type ContainedObject, type ObjectInstance } from 'shared'
import { DM } from '../combat/constants.js'
import { isAddableAmount } from '../economy/moneyService.js'
import { F_ISSET } from '../world/hexFlags.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { carryState, toWeightNode } from './carryState.js'
import { ONEWEV } from './flags.js'

/**
 * 줘 판정 게이트 — 오라클 `give`(command8.c:86-117)·`give_money`(command8.c:155-163)를 순수 함수로 옮긴다
 * (스펙 §1.1.1·§1.1.2·§3.3). 상태를 바꾸지 않고 판정 결과만 돌려준다 — 대상 해석·은신 해제·owner 교체·금화
 * 이동·마킹·전송은 핸들러(`ws/handlers/give.ts`·`giveGold.ts`)가 결과를 보고 한다.
 *
 * 물건 게이트 순서(오라클 그대로, 앞 게이트가 이긴다):
 * 1. `quest` — `questnum && class < DM`(:86-89).
 * 2. `event` — `ONEWEV && class < DM`(:90-95). 최상위 물건의 `keys[2]`가 `이벤트`면 통과한다(이벤트 열쇠 예외).
 * 3. 내용물 한 단계(`first_obj` 순회, :97-108) — 항목마다 임무를 먼저, ONEWEV를 다음에 보고 처음 걸린 항목에서
 *    끝난다. 내용물에는 이벤트 열쇠 예외가 없다. 손자 항목은 보지 않는다. 1~3은 class < DM일 때만이다.
 * 4. `too-heavy` — 받는 사람 `weight_ply + weight_obj > max_weight || count_inv(-1) > 150`(:110-117).
 *    `carryState`(받는 사람 flags) + `canCarry(…, toWeightNode(object), 'give')` 그대로다(D9). DM도 막힌다.
 * 5. `give{object}` — 통과. `object`는 입력 참조 그대로다.
 *
 * 금화 게이트 순서:
 * 1. `negative` — `amt < 1`(:156). 와이어는 스키마가 막지만 순수 게이트로도 고정한다.
 * 2. `insufficient` — `amt > gold`(:160). 같으면 통과한다.
 * 3. `overflow` — 포트 전용(D9). 받는 쪽 가산이 `isAddableAmount` 밖이면 거부한다. 받는 쪽 해석(:165-177)은
 *    2와 3 사이에 핸들러가 하므로, 받는 쪽이 정해지기 전에는 `recipientGold`를 생략해 1~2만 본다.
 *
 * 순수 함수 — 입력을 변형하지 않는다.
 */

/** 이벤트 열쇠 예외 표지 — 최상위 물건의 세 번째 별칭(command8.c:91 `key[2]`). */
const EVENT_KEY = '이벤트'

/** 원문 문구 표(§1.1.1 1·3·5·6·8·9·10·11행, §1.1.2 1·2·3행). 끝 문장부호를 보존한다(D4). */
export const GIVE_TEXT = {
  /** command8.c:43 */
  noRecipient: '누구에게 주시려구요?',
  /** command8.c:57 */
  notCarried: '당신은 그런것을 갖고 있지 않습니다.',
  /** command8.c:72·82·174 — 물건 5·7행과 금화 3행이 같은 문구다. */
  noSuchPerson: '그런 사람은 여기 없어요!',
  /** command8.c:78 */
  self: '자신에게는 물건을 줄 수 없습니다.',
  /** command8.c:87 */
  quest: '임무에 관련되는 물건은 타인에게 줄 수 없습니다.',
  /** command8.c:92 */
  event: '이벤트 아이템은 타인에게 줄 수 없습니다.',
  /** command8.c:100 */
  contentsQuest: '임무에 관련되는 물건이 들어있으면 타인에게 줄 수 없습니다.',
  /** command8.c:104 */
  contentsEvent: '이벤트 아이템이 들어있으면 타인에게 줄 수 없습니다.',
  /** command8.c:115 — `%S%j`(`"0"` 은/는)는 이름의 받침으로 고른다. 금화 가산 범위 거부(D9)도 이 문구다. */
  cannotCarry: (name: string): string => `${withJosa(name, '은/는')} 더이상 가질 수 없습니다.`,
  /** command8.c:157 */
  negativeAmount: '돈의 단위는 음수가 될수 없습니다.',
  /** command8.c:161 */
  insufficientGold: '당신은 그만큼의 돈을 가지고 있지 않습니다.',
} as const

/** 받는 사람 소지 상태 입력 — 라이브 엔트리와 받는 사람의 P-flag hex 스냅샷(`composeCharacterFlags`). */
export interface GiveRecipientCarrier {
  readonly live: LiveCharacter
  readonly flags: string
}

/** `judgeGiveObject` 입력 — 대상 물건은 핸들러가 `resolveUnwornTarget`으로 이미 찾았다. */
export interface GiveObjectInput {
  readonly object: ObjectInstance
  /** 주는 사람 class — DM(12) 이상이면 임무·이벤트·내용물 게이트를 통과한다. */
  readonly giverClass: number
  readonly recipientCarrier: GiveRecipientCarrier
}

/** 물건 주기 판정 결과 — 거부 5종과 성공 1종의 판별 유니온. */
export type GiveObjectOutcome =
  | { readonly kind: 'quest' }
  | { readonly kind: 'event' }
  | { readonly kind: 'contents-quest' }
  | { readonly kind: 'contents-event' }
  | { readonly kind: 'too-heavy' }
  | { readonly kind: 'give'; readonly object: ObjectInstance }

/** 10행 — 내용물 한 단계를 앞에서부터 보고 처음 걸린 항목의 거부를 돌려준다(:97-108). */
function checkContents(contains: readonly ContainedObject[]): GiveObjectOutcome | undefined {
  for (const child of contains) {
    if (child.questnum > 0) return { kind: 'contents-quest' }
    if (F_ISSET(child.flags, ONEWEV)) return { kind: 'contents-event' }
  }
  return undefined
}

/** 물건 하나 주기를 판정한다(§1.1.1 8~11행). */
export function judgeGiveObject(input: GiveObjectInput): GiveObjectOutcome {
  const { object } = input

  // 8~10행은 모두 class < DM일 때만 막는다 — DM(12)은 통과, SUB_DM(11)은 막힌다.
  if (input.giverClass < DM) {
    if (object.questnum > 0) return { kind: 'quest' }
    if (F_ISSET(object.flags, ONEWEV) && object.keys[2] !== EVENT_KEY) return { kind: 'event' }
    const locked = checkContents(object.contains)
    if (locked !== undefined) return locked
  }

  const { live, flags } = input.recipientCarrier
  if (!canCarry(carryState(live, flags), toWeightNode(object), 'give')) {
    return { kind: 'too-heavy' }
  }
  return { kind: 'give', object }
}

/** `judgeGiveGold` 입력 — 받는 쪽이 정해지기 전에는 `recipientGold`를 생략한다. */
export interface GiveGoldInput {
  readonly gold: number
  readonly amount: number
  /** 받는 쪽(사람·몬스터) 현재 금화. 생략하면 가산 범위를 보지 않는다. */
  readonly recipientGold?: number
}

/** 금화 주기 판정 결과 — 거부 3종과 성공 1종의 판별 유니온. */
export type GiveGoldOutcome =
  | { readonly kind: 'negative' }
  | { readonly kind: 'insufficient' }
  | { readonly kind: 'overflow' }
  | { readonly kind: 'give'; readonly amount: number }

/** 금화 주기를 판정한다(§1.1.2 1·2행 + 받는 쪽 가산 범위). */
export function judgeGiveGold(input: GiveGoldInput): GiveGoldOutcome {
  if (input.amount < 1) return { kind: 'negative' }
  if (input.amount > input.gold) return { kind: 'insufficient' }
  if (input.recipientGold !== undefined && !isAddableAmount(input.recipientGold, input.amount)) {
    return { kind: 'overflow' }
  }
  return { kind: 'give', amount: input.amount }
}
