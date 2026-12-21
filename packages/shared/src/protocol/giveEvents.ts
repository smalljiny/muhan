import { z } from 'zod'

/**
 * 줘 이벤트(`item:given`·`item:received`·`item:giveObserved`, item-give-command 스펙 §3.2, v56). events.ts가
 * 상한에 가까워 bankEvents.ts 선례대로 따로 둔다.
 *
 * 응답 순서(성공 시)
 * - 물건 — 주는 사람에게 `inventory:removed{ids}` → `item:given`, 받는 사람에게 `inventory:added{item, index}` →
 *   `item:received`, 같은 방 관찰자(두 사람 제외)에게 `item:giveObserved` 1건씩.
 * - 금화 — 결과 이벤트가 `character:stats`보다 먼저다(item:dropGold 선례). 주는 사람에게 `item:given` →
 *   `character:stats`, 받는 사람(사람)에게 `item:received` → `character:stats`, 관찰자에게 `item:giveObserved`.
 *   몬스터에게 준 금화는 `item:received`가 없다.
 * - 투명 당사자를 못 보는 관찰자는 건너뛴다. 받는 사람이 투명한 주는 사람을 못 보면 `giverName: null`이다.
 *
 * 형태
 * - 물건·금화 공용이다 — `itemName`(물건 이름)과 `amount`(금액) 중 정확히 하나만 null이 아니다.
 * - `recipientKind` 'creature'는 금화에만 있다 — 물건은 사람에게만 준다.
 * - `recipientName`은 서버가 정한 표시 이름(사람은 캐릭터 이름, 몬스터는 name)이다. `님`·조사는 클라이언트가 붙인다.
 *
 * 상태 이벤트라 correlationId를 싣지 않는다 — 판정 거부는 error{rule_rejected, 원문}이 상관 키를 반향한다.
 */

const EXACTLY_ONE_GIFT_MESSAGE = 'itemName과 amount 중 정확히 하나만 있어야 한다'
const ITEM_TO_PLAYER_MESSAGE = '물건은 사람(player)에게만 줄 수 있다'

const giftShape = {
  itemName: z.string().min(1).nullable(),
  amount: z.int().min(1).nullable(),
}
const recipientKindSchema = z.enum(['player', 'creature'])
const nameSchema = z.string().min(1)

type GiftFields = { itemName: string | null; amount: number | null }
type RecipientFields = GiftFields & { recipientKind: 'player' | 'creature' }

const hasExactlyOneGift = (event: GiftFields): boolean =>
  (event.itemName === null) !== (event.amount === null)

const isItemOnlyToPlayer = (event: RecipientFields): boolean =>
  event.itemName === null || event.recipientKind === 'player'

export const itemGivenEventSchema = z
  .strictObject({
    type: z.literal('item:given'),
    recipientName: nameSchema,
    recipientKind: recipientKindSchema,
    ...giftShape,
  })
  .refine(hasExactlyOneGift, { message: EXACTLY_ONE_GIFT_MESSAGE })
  .refine(isItemOnlyToPlayer, { path: ['recipientKind'], message: ITEM_TO_PLAYER_MESSAGE })

export const itemReceivedEventSchema = z
  .strictObject({
    type: z.literal('item:received'),
    giverName: nameSchema.nullable(),
    ...giftShape,
  })
  .refine(hasExactlyOneGift, { message: EXACTLY_ONE_GIFT_MESSAGE })

export const itemGiveObservedEventSchema = z
  .strictObject({
    type: z.literal('item:giveObserved'),
    giverName: nameSchema,
    recipientName: nameSchema,
    recipientKind: recipientKindSchema,
    ...giftShape,
  })
  .refine(hasExactlyOneGift, { message: EXACTLY_ONE_GIFT_MESSAGE })
  .refine(isItemOnlyToPlayer, { path: ['recipientKind'], message: ITEM_TO_PLAYER_MESSAGE })

export type ItemGivenEvent = z.infer<typeof itemGivenEventSchema>
export type ItemReceivedEvent = z.infer<typeof itemReceivedEventSchema>
export type ItemGiveObservedEvent = z.infer<typeof itemGiveObservedEventSchema>
