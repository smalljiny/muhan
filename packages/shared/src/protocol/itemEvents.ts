import { z } from 'zod'
import {
  isWearflagOnlyForSingleWear,
  WEARFLAG_ONLY_FOR_SINGLE_WEAR,
  wearflagSchema,
} from './equipEvents.js'
import { occupantRefShape } from './occupantRef.js'

/**
 * 아이템 버리기·넣기·꺼내기·`모두` 줍기 이벤트와 소지품 제거 델타.
 *
 * events.ts가 800줄 상한에 가까워 magicEvents.ts 선례대로 따로 두고 serverEventSchema가 참조만 한다.
 * 모든 이벤트는 상태 이벤트라 correlationId를 싣지 않는다 — 거부·일부 실패 안내만 error{rule_rejected}가
 * 상관 키를 반향한다. 본인 반환 순서는 명령별로 다음과 같다.
 * - 버리기·`모두` 버리기: inventory:removed → item:dropped → (제물) character:stats → (제물 아님) world:room
 * - `냥` 버리기: item:droppedGold → character:stats → world:room
 * - 넣기·`모두` 넣기: inventory:removed → item:put
 * - 꺼내기·`모두` 꺼내기: item:taken → inventory:added(항목마다) → (금화) character:stats
 * - `모두` 줍기: item:gotAll → inventory:added(항목마다) → (금화) character:stats → world:room
 * 일부 실패 안내는 본인 반환 배열 끝에 붙고, 상태가 하나도 바뀌지 않으면 error 하나만 보낸다.
 */

// 소지품 제거 델타 — 본인 소지품에서 빠진 항목(버림·넣음·OCNDES 소멸·제물·착용 소각·무장/쥐기 튕김)의 id 목록이다. **본인에게만**
// 결과 이벤트보다 먼저 보낸다. 클라는 각 id를 소지품 상태에서 뺀다(inventory:added의 짝).
export const inventoryRemovedEventSchema = z.strictObject({
  type: z.literal('inventory:removed'),
  ids: z.array(z.string().min(1)).min(1),
})

// 버리기 결과 — **본인에게만**. items는 버린 이름 목록(소지품 정렬 순서, 단일 버리기도 1개 목록)이고,
// sacrificed는 제물 방(RDUMPR)에서 물건이 사라졌는지다. all은 `모두` 버리기인지다(단일 false) — 제물 보상이
// 단일은 금화·경험치, `모두`는 금화만이라 클라가 보상 문구를 가른다. 바뀐 소지금·경험치는 뒤이은
// character:stats가 알린다.
export const itemDroppedEventSchema = z.strictObject({
  type: z.literal('item:dropped'),
  items: z.array(z.string()).min(1),
  sacrificed: z.boolean(),
  all: z.boolean(),
})

// 금화 버리기 결과 — **본인에게만**. amount는 버린 금액, gold는 버린 뒤 소지금 스냅샷이다(item:gotGold 선례).
export const itemDroppedGoldEventSchema = z.strictObject({
  type: z.literal('item:droppedGold'),
  amount: z.int().min(1),
  gold: z.int().min(0),
})

// 넣기 결과 — **본인에게만**. items는 컨테이너에 들어간 이름, destroyed는 OCNDES로 사라진 이름이다. 두
// 목록의 합은 1 이상이다(아무것도 바뀌지 않으면 결과 이벤트 없이 error만 보낸다).
export const itemPutEventSchema = z
  .strictObject({
    type: z.literal('item:put'),
    items: z.array(z.string()),
    containerName: z.string(),
    destroyed: z.array(z.string()),
  })
  .refine((e) => e.items.length + e.destroyed.length >= 1, {
    message: 'items·destroyed 중 하나 이상에 이름이 있어야 한다',
  })

// 꺼내기 결과 — **본인에게만**. items는 꺼낸 이름, gold는 금화를 꺼냈으면 새 소지금(아니면 null)이다. `모두`
// 꺼내기는 금화 이름을 items에서 빼고 gold로만 알리므로 items가 비어도 gold가 있으면 유효하다.
export const itemTakenEventSchema = z
  .strictObject({
    type: z.literal('item:taken'),
    items: z.array(z.string()),
    containerName: z.string(),
    gold: z.int().min(0).nullable(),
  })
  .refine((e) => e.items.length >= 1 || e.gold !== null, {
    message: 'items가 비어 있으면 gold가 있어야 한다',
  })

// `모두` 줍기 결과 — **본인에게만**. items는 주운 이름(금화 이름 포함), gold는 금화를 주웠으면 새 소지금이다.
export const itemGotAllEventSchema = z.strictObject({
  type: z.literal('item:gotAll'),
  items: z.array(z.string()).min(1),
  gold: z.int().min(0).nullable(),
})

// 착용 계열 action(wear·remove·wield·hold·bounce)은 이름이 하나 이상이고 컨테이너·금액이 없다(`냥` 버리기·넣기·꺼내기
// 전용 필드).
const EQUIP_OBSERVED_ACTIONS: ReadonlySet<string> = new Set([
  'wear',
  'remove',
  'wield',
  'hold',
  'bounce',
])
function isEquipObservedShape(e: {
  action: string
  itemNames: readonly string[]
  containerName: string | null
  amount: number | null
}): boolean {
  if (!EQUIP_OBSERVED_ACTIONS.has(e.action)) return true
  return e.itemNames.length >= 1 && e.containerName === null && e.amount === null
}
const EQUIP_OBSERVED_SHAPE = {
  message: '착용 계열 action은 itemNames가 하나 이상이고 containerName·amount가 null이어야 한다',
}

// 아이템 사용 관찰 action(drink, v28)은 물약 하나를 먹은 통지라 이름이 정확히 하나이고 컨테이너·금액이 없다
// (원본 "%M이 %1i을 먹었습니다.", magic1.c:590·652). wearflag는 단일 착용 규칙(isWearflagOnlyForSingleWear)이 막는다.
function isDrinkObservedShape(e: {
  action: string
  itemNames: readonly string[]
  containerName: string | null
  amount: number | null
}): boolean {
  if (e.action !== 'drink') return true
  return e.itemNames.length === 1 && e.containerName === null && e.amount === null
}
const DRINK_OBSERVED_SHAPE = {
  message: 'drink action은 itemNames가 정확히 하나이고 containerName·amount가 null이어야 한다',
}

// 아이템 관찰자 통지 — 같은 방의 **본인을 뺀** 점유자 전원에게 1건씩(sendToRoom 본인 제외). action은 행동
// (줍기·버리기·넣기·꺼내기·착용 계열), itemNames는 대상 이름 목록, containerName은 넣기·꺼내기의 컨테이너 이름(그 밖은
// null), amount는 `냥` 버리기 금액(그 밖은 null)이다. `냥` 버리기는 itemNames가 비고 amount를 싣는다 —
// 그래서 itemNames가 비어 있으면 amount가 null이 아니어야 한다. 방 목록 변화는 함께 오는 world:room이 알린다.
// 행위자 이름이 해석되지 않으면 서버가 이 통지를 생략한다.
// v27에서 착용 계열 action(wear·remove·wield·hold·bounce)과 필수 필드 wearflag를 더했다. wearflag는 단일
// 착용(wear, 이름 하나)일 때만 그 아이템의 wearflag(문구 선택용)이고, `모두` 착용과 그 밖의 action은 null이다.
// 착용 계열 action은 이름이 하나 이상이고 containerName·amount가 null이다.
// v28에서 아이템 사용 관찰 action drink(물약을 먹음, #205)를 더했다 — 이름 하나, containerName·amount·wearflag null.
export const itemObservedEventSchema = z
  .strictObject({
    type: z.literal('item:observed'),
    actor: z.strictObject(occupantRefShape),
    action: z.enum([
      'get',
      'drop',
      'put',
      'take',
      'wear',
      'remove',
      'wield',
      'hold',
      'bounce',
      'drink',
    ]),
    itemNames: z.array(z.string()),
    containerName: z.string().nullable(),
    amount: z.int().min(1).nullable(),
    wearflag: wearflagSchema,
  })
  .refine((e) => e.itemNames.length >= 1 || e.amount !== null, {
    message: 'itemNames가 비어 있으면 amount가 있어야 한다',
  })
  .refine(isEquipObservedShape, EQUIP_OBSERVED_SHAPE)
  .refine(isDrinkObservedShape, DRINK_OBSERVED_SHAPE)
  .refine((e) => isWearflagOnlyForSingleWear(e, e.itemNames), WEARFLAG_ONLY_FOR_SINGLE_WEAR)
