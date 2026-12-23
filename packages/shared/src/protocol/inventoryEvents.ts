import { z } from 'zod'
import { inventoryItemViewSchema } from './inventoryItemView.js'

/**
 * 줍기 성공·소지품 스냅샷·추가 델타 이벤트. events.ts가 상한에 가까워 doorEvents.ts 선례대로 따로 둔다.
 */

// 금화 줍기 성공 통지 — item:get이 방 바닥의 금화를 주웠을 때 **본인에게만** 1회 발생시킨다(핸들러
// 반환). name은 주운 금화의 표시 이름, amount는 더한 금액, gold는 더한 뒤 소지금 스냅샷이다 —
// progress:trained의 "그 연산이 바꾼 필드를 싣는다" 원칙을 따른다(#196 D10). gold 하한은
// characterSchema.gold(z.int().min(0))를 미러한다.
// correlationId는 싣지 않는다 — 상태 이벤트라 거부만 error로 상관 키를 반향한다(spec §3.4).
export const itemGotGoldEventSchema = z.strictObject({
  type: z.literal('item:gotGold'),
  name: z.string(),
  amount: z.int().min(0),
  gold: z.int().min(0),
})

// 일반 아이템 줍기 성공 통지 — item:get이 방 바닥의 일반 아이템(금화 밖)을 주웠을 때 **본인에게만**
// 1회 발생시킨다. 본인 문구 전용이라 itemName만 싣는다 — 인벤 상태 변화는 뒤이어 오는 inventory:added가,
// 방 바닥 변화는 world:room이 알린다(spec §3.5 G7 순서: item:got → inventory:added → world:room).
// 관찰자는 기존 item:observed를 받는다. correlationId는 싣지 않는다(item:gotGold 선례 — 상태 이벤트).
export const itemGotEventSchema = z.strictObject({
  type: z.literal('item:got'),
  itemName: z.string(),
})

// 소지품 스냅샷 — 착용품을 포함한 본인 인벤 전체(spec §3.5). reason으로 발생 경로를 가른다.
// - entry: 신규 진입·재연결 때 world:room 다음에 1회 보내는 상태 동기화. 이벤트 로그에 쓰지 않는다(D12).
// - list: inventory:list 명령 응답. 클라가 "소지품: …" 문구를 쓴다.
// - equipment: equipment:list 명령 응답. items는 list와 같은 소지품 전체 투영이다(착용품 포함).
// - death(v30): 플레이어 사망 1건마다 사망 통지 지점(라운드 통지기·health-pulse)이 본인에게 보낸다.
//   items는 사망 장비 처리 뒤 다시 읽은 최신 라이브 소지품이다. 클라는 교체 뒤 오라클 사망 문구를 쓴다.
// 델타가 아니라 스냅샷이라 놓친 inventory:added가 있어도 다음 스냅샷에서 수렴한다(world:room 선례).
// correlationId는 싣지 않는다 — 상태 이벤트라 거부만 error로 상관 키를 반향한다.
export const inventorySnapshotEventSchema = z.strictObject({
  type: z.literal('inventory:snapshot'),
  reason: z.enum(['entry', 'list', 'equipment', 'death']),
  items: z.array(inventoryItemViewSchema),
})

// 소지품 추가 델타 — 본인 인벤에 아이템 하나가 들어왔을 때 발생시킨다(줍기·꺼내기). 짝인 제거 델타는
// itemEvents.ts의 inventory:removed다. correlationId는 싣지 않는다(상태 이벤트).
// index는 삽입한 뒤 라이브 인벤 배열에서 그 아이템의 위치다 — inventory:snapshot.items[]와 같은 좌표계라
// 클라가 같은 위치에 끼워 넣으면 서버 배열과 같은 순서가 된다.
export const inventoryAddedEventSchema = z.strictObject({
  type: z.literal('inventory:added'),
  item: inventoryItemViewSchema,
  index: z.int().min(0),
})
