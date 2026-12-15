// 착용 이벤트(착용·무장·쥐기·벗기·소각·튕김·관찰 통지·장비 조회·착용 델타)의 로그 한 행 문구를 만드는 순수 함수.
// describeEvent.ts가 800줄 상한에 가까워 착용 문구를 이 모듈로 뺐다(스펙 §3.4). describeEvent는 위임만 하고,
// describeItemEvent는 item:observed의 착용 계열 action(v27)을 describeEquipObserved로 넘긴다.
//
// 조사는 기존 관례대로 `을(를)`·`이(가)`·`으로(로)`를 병기한다(받침 판정 유틸이 없다). 이름 목록은 이웃한 같은
// 이름을 `<이름> N개`로 묶어 쉼표로 잇는다(describeItemEvent 선례). 원문 줄 번호는 legacy/muhan/src/command3.c다.
//
// item:equipped:
//   - wear + wearflag: 단일 착용. wearflag별 동사구(225-271). NECK만 본인 "목에 두릅니다", 관찰 "목에 겁니다".
//   - wear + null: `모두` 착용 `당신은 <목록>을(를) 입었습니다.`(470)
//   - wield: `당신은 <이름>으로(로) 전투태세를 취합니다.`(840)
//   - hold: `당신은 <이름>을(를) 쥐었습니다.`(938)
// item:unequipped: `당신은 <목록>을(를) 벗었습니다.`(547·595)
// item:burned: 착용 "푸른 연기와 함께 사라졌습니다."(83·94), 무장 "당신이 무기를 쥐자 푸른 빛을 내며 사라집니다."(804)
// item:bounced: 착용 `<이름>이(가) 당신 몸에서 …`(144), 무장 `… 당신의 몸에서 …`(757), 쥐기 `… 당신의 손에서 … 땅에
//   떨어집니다.`(918)
// item:observed(wear·remove·wield·hold·bounce): `<actor>이(가) <목록>을(를) <동사구>`, 무장 `… <목록>으로(로)
//   무장합니다.`(841), 튕김 `<actor>에게서 <목록>이(가) 튕겨져 나갑니다.`(145). 목록이 비면 null(원시 JSON).
// inventory:snapshot{equipment}: `착용 장비: 머리 X, 몸 Y.` — 오라클 equip_list(637-682) 순서·라벨을 한 줄로 잇는다.
// inventory:updated: 로그 줄을 쓰지 않는다(null) — 소지품 상태 갱신만 한다.
import type { ServerEvent } from 'shared/protocol'
import { formatNameList } from './groupAdjacentNames'
import { formatEquippedEntry, orderEquipped } from './wearSlots'

type ItemObservedEvent = Extract<ServerEvent, { type: 'item:observed' }>
type ItemEquippedEvent = Extract<ServerEvent, { type: 'item:equipped' }>
type InventorySnapshotEvent = Extract<ServerEvent, { type: 'inventory:snapshot' }>

/** 단일 착용 동사구 — self는 본인, room은 관찰 문구다(command3.c 225-271). */
interface WearVerb {
  readonly self: string
  readonly room: string
}

function sameVerb(verb: string): WearVerb {
  return { self: verb, room: verb }
}

// 그 밖의 wearflag(NECK2·개별 손가락 번호 등)와 `모두` 착용의 기본 동사구.
const DEFAULT_WEAR_VERB = sameVerb('입었습니다.')

// wearflag(mtype.h 209-230) → 동사구. 표에 없는 번호는 DEFAULT_WEAR_VERB다.
const WEAR_VERBS: ReadonlyMap<number, WearVerb> = new Map([
  [1, DEFAULT_WEAR_VERB], // BODY
  [8, sameVerb('신었습니다.')], // FEET
  [18, sameVerb('방패로 삼습니다.')], // SHIELD
  [2, sameVerb('팔에 장착합니다.')], // ARMS
  [7, sameVerb('머리에 씁니다.')], // HEAD
  [4, { self: '목에 두릅니다.', room: '목에 겁니다.' }], // NECK
  [6, sameVerb('손에 끼웁니다.')], // HANDS
  [3, sameVerb('입습니다.')], // LEGS
  [19, sameVerb('얼굴에 씁니다.')], // FACE
  [9, sameVerb('손가락에 끼웁니다.')], // FINGER
])

const BURN_TEXT = {
  wear: '푸른 연기와 함께 사라졌습니다.',
  wield: '당신이 무기를 쥐자 푸른 빛을 내며 사라집니다.',
} as const

// 튕김 본인 문구에서 이름 뒤에 붙는 부분.
const BOUNCE_TAIL = {
  wear: '당신 몸에서 튕겨져 나가 바닥에 떨어집니다.',
  wield: '당신의 몸에서 튕겨져 나가 바닥에 떨어집니다.',
  hold: '당신의 손에서 튕겨져 나가 땅에 떨어집니다.',
} as const

type BounceAction = Extract<ServerEvent, { type: 'item:bounced' }>['action']

/** item:bounced action이 착용 계열(wear·wield·hold)인지 — 참이면 BOUNCE_TAIL 키로 좁혀진다. */
function isEquipBounce(action: BounceAction): action is keyof typeof BOUNCE_TAIL {
  return Object.hasOwn(BOUNCE_TAIL, action)
}

/**
 * 착용 이벤트 한 행의 표시 문자열. null이면 로그 줄을 쓰지 않고, undefined면 착용 이벤트가 아니다
 * (호출자가 다른 규칙으로 그린다).
 */
export function describeEquipEvent(event: ServerEvent): string | null | undefined {
  switch (event.type) {
    case 'item:equipped':
      return describeEquipped(event)
    case 'item:unequipped':
      return `당신은 ${formatNameList(event.items)}을(를) 벗었습니다.`
    case 'item:burned':
      return BURN_TEXT[event.action]
    case 'item:bounced':
      // 아이템 사용 튕김(drink·read·zap, v28)은 문구가 아직 없어 착용 모듈이 그리지 않는다 — 원시 JSON 기본 표시.
      return isEquipBounce(event.action)
        ? `${event.itemName}이(가) ${BOUNCE_TAIL[event.action]}`
        : undefined
    case 'inventory:snapshot':
      return event.reason === 'equipment' ? describeEquipment(event) : undefined
    case 'inventory:updated':
      return null
    default:
      return undefined
  }
}

type EquipAction = 'wear' | 'remove' | 'wield' | 'hold' | 'bounce'
/** action이 착용 계열로 좁혀진 item:observed. */
type EquipObservedEvent = ItemObservedEvent & { readonly action: EquipAction }

const EQUIP_ACTIONS: ReadonlySet<ItemObservedEvent['action']> = new Set<EquipAction>([
  'wear',
  'remove',
  'wield',
  'hold',
  'bounce',
])

/** item:observed action이 착용 계열(v27)인지 — describeItemEvent가 위임 여부를 가른다. */
export function isEquipAction(action: ItemObservedEvent['action']): action is EquipAction {
  return EQUIP_ACTIONS.has(action)
}

/** item:observed 이벤트가 착용 계열인지 — 참이면 event.action이 EquipAction으로 좁혀진다. */
export function isEquipObserved(event: ItemObservedEvent): event is EquipObservedEvent {
  return isEquipAction(event.action)
}

/**
 * 착용 계열 관찰 한 문장. 목록이 비어 그릴 수 없으면 null이다(호출자가 원시 JSON으로 둔다).
 */
export function describeEquipObserved(event: EquipObservedEvent): string | null {
  if (event.itemNames.length === 0) return null
  const actor = event.actor.name
  const names = formatNameList(event.itemNames)
  switch (event.action) {
    case 'wear':
      return `${actor}이(가) ${names}을(를) ${wearVerb(event.wearflag).room}`
    case 'remove':
      return `${actor}이(가) ${names}을(를) 벗었습니다.`
    case 'wield':
      return `${actor}이(가) ${names}으로(로) 무장합니다.`
    case 'hold':
      return `${actor}이(가) ${names}을(를) 쥐었습니다.`
    case 'bounce':
      return `${actor}에게서 ${names}이(가) 튕겨져 나갑니다.`
  }
}

function describeEquipped(event: ItemEquippedEvent): string {
  const names = formatNameList(event.items)
  switch (event.action) {
    case 'wear':
      return `당신은 ${names}을(를) ${wearVerb(event.wearflag).self}`
    case 'wield':
      return `당신은 ${names}으로(로) 전투태세를 취합니다.`
    case 'hold':
      return `당신은 ${names}을(를) 쥐었습니다.`
  }
}

function describeEquipment(event: InventorySnapshotEvent): string {
  const entries = orderEquipped(event.items)
  if (entries.length === 0) return '착용 장비: 없음.'
  return `착용 장비: ${entries.map(formatEquippedEntry).join(', ')}.`
}

// wearflag가 null(`모두` 착용)이거나 표에 없으면 기본 동사구다.
function wearVerb(wearflag: number | null): WearVerb {
  return (wearflag === null ? undefined : WEAR_VERBS.get(wearflag)) ?? DEFAULT_WEAR_VERB
}
