import { z } from 'zod'
import { shopActionSchema } from './commands.js'
import { occupantRefShape } from './occupantRef.js'

/**
 * 상점 명령(품목·사·팔아·가치·수리) 품목·결과·관찰 이벤트(shop-commands 스펙 §3.2 D2, v32). events.ts가
 * 상한에 가까워 doorEvents.ts 선례대로 따로 둔다. action 목록은 commands.ts의 shopActionSchema가 단일
 * 출처이고, 결과·관찰 이벤트는 그중 list를 뺀 네 가지만 쓴다(품목은 shop:list가 따로 맡는다).
 *
 * - 품목 → `shop:list` — **행위자 본인에게만** 1건. 창고 바닥 물건을 방 순서대로 이름, 사는 값,
 *   종류로 싣는다. 종류는 산 물건을 감정했을 때와 같고, 알려 줄 종류가 없으면 null이다.
 * - 본인 결과 → `shop:result` — **행위자 본인에게만** 핸들러 반환으로 1건. amount는 buy=가격, sell=받은
 *   금액(lucky면 두 배), value=판매가 또는 수리비, repair=건넨 수리비다. 판정 거부는 이 이벤트가 아니라
 *   error{rule_rejected, 원문}이다. 수리 파손은 거부가 아니라 금화·소지품이 바뀌는 결과라 broken:true로 싣는다.
 *   value는 값을 물은 소지품의 objectId도 싣는다. 이름이 같은 물건의 값을 섞지 않게 하며, 이름으로 물었어도 싣는다.
 *   선택 플래그(lucky·broken·downgraded)는 해당 일이 일어났을 때만 true로 싣는다.
 * - 관찰자 통지 → `shop:observed` — 같은 방의 **본인을 뺀** 점유자 전원에게 1건씩(world:doorObserved 선례).
 *   행위자가 투명(PINVIS)이고 관찰자가 그를 보지 못하면 그 관찰자에게는 보내지 않으므로 actor는 항상
 *   occupantRef이다. 수리는 건네는 장면(handover)과 파손(broken) 문구가 달라 repair에서만 phase가 필수다.
 *
 * `downgraded`(계획 P2): 스펙 §3.6의 수리 문구 범위 command8.c:256-296 안에 인챈트 하향 때의 수리점 주인 대사
 * (:278)가 있는데 스펙 §3.2 필드로는 표현할 수 없다. 그래서 repair 전용 선택 필드로 더한다. 하향 굴림은
 * 파손 판정 뒤에만 일어나므로 broken과 동시에 true일 수 없다.
 *
 * 상태 이벤트라 correlationId를 싣지 않는다 — 거부만 error가 상관 키를 반향한다.
 */

// 결과·관찰 이벤트가 쓰는 action — 품목(list)은 결과·관찰 통지가 없다.
const shopOutcomeActionSchema = shopActionSchema.exclude(['list'])

// 품목 — price는 buyPrice(value)라 0 이상 정수다. kind는 감정 결과(appraiseEvents.ts)의 weaponClass와 category에서
// weapon, misc, none을 뺀 값이다. 감정이 `모르겠음`으로 적거나 아무것도 적지 않는 물건은 null이다.
export const shopListEventSchema = z.strictObject({
  type: z.literal('shop:list'),
  items: z.array(
    z.strictObject({
      name: z.string().min(1),
      price: z.int().min(0),
      kind: z
        .enum([
          'sharp',
          'thrust',
          'blunt',
          'pole',
          'missile',
          'armor',
          'potion',
          'scroll',
          'wand',
          'container',
          'key',
          'light',
        ])
        .nullable(),
    }),
  ),
})

// 본인 결과 — item은 해석된 물건 이름이고 objectId는 가치를 물은 물건의 id다.
export const shopResultEventSchema = z
  .strictObject({
    type: z.literal('shop:result'),
    action: shopOutcomeActionSchema,
    item: z.string().min(1),
    amount: z.int().min(0),
    lucky: z.boolean().optional(),
    broken: z.boolean().optional(),
    downgraded: z.boolean().optional(),
    valueKind: z.enum(['pawn', 'repair']).optional(),
    objectId: z.string().min(1).optional(),
  })
  .refine((event) => event.lucky === undefined || event.action === 'sell', {
    message: 'lucky는 sell에서만 허용한다',
  })
  .refine(
    (event) =>
      (event.broken === undefined && event.downgraded === undefined) || event.action === 'repair',
    { message: 'broken·downgraded는 repair에서만 허용한다' },
  )
  .refine((event) => (event.action === 'value') === (event.valueKind !== undefined), {
    message: 'valueKind는 value에서 필수이고 그 밖의 action에서는 허용하지 않는다',
  })
  .refine((event) => (event.action === 'value') === (event.objectId !== undefined), {
    message: 'objectId는 value에서 필수이고 그 밖의 action에서는 허용하지 않는다',
  })
  .refine((event) => !(event.broken === true && event.downgraded === true), {
    message: 'broken과 downgraded는 동시에 true일 수 없다',
  })

// 관찰자 통지 — phase는 repair에서만 필수이고 그 밖의 action에서는 불허한다.
export const shopObservedEventSchema = z
  .strictObject({
    type: z.literal('shop:observed'),
    action: shopOutcomeActionSchema,
    actor: z.strictObject(occupantRefShape),
    item: z.string().min(1),
    phase: z.enum(['handover', 'broken']).optional(),
  })
  .refine((event) => (event.action === 'repair') === (event.phase !== undefined), {
    message: 'phase는 repair에서만 필수이고 그 밖의 action에서는 허용하지 않는다',
  })
