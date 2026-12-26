import { z } from 'zod'
import {
  commandIdSchema,
  correlationIdFieldSchema,
  targetOrdinalPayloadSchema,
  CHARACTER_NAME_MAX,
  CHAT_TEXT_MAX,
  COMMAND_TARGET_MAX,
} from './payloads.js'
import { clearOptionCommandSchema, setOptionCommandSchema } from './accountCommands.js'
import { quitCommandSchema, saveCommandSchema } from './accountCommands.js'
import { chatActionCommandSchema, chatMessageCommandSchema } from './chatCommands.js'
import { chatGlobalCommandSchema, chatIgnoreCommandSchema } from './chatCommands.js'
import { chatReplyCommandSchema, chatTellCommandSchema } from './chatCommands.js'
import { meleeSkillCommandSchema, selfBuffCommandSchema } from './skillCommands.js'
import { turnCooldownSkillCommandSchema } from './skillCommands.js'
import { itemGiveCommandSchema, itemGiveGoldCommandSchema } from './giveCommands.js'
import * as aliasCommands from './aliasCommands.js'
import { worldPeekCommandSchema, worldStealCommandSchema } from './peekStealCommands.js'
import { worldHideItemCommandSchema } from './hideItemCommands.js'
import * as mailCommands from './mailCommands.js'
import * as groupCommands from './groupCommands.js'
import * as familyCommands from './familyCommands.js'
import * as marriageCommands from './marriageCommands.js'
import * as houseCommands from './houseCommands.js'
import * as boardCommands from './boardCommands.js'
import * as classChangeCommands from './classChangeCommands.js'
import * as titleDescriptionCommands from './titleDescriptionCommands.js'
import { itemIncinerateCommandSchema } from './incinerateCommands.js'
import { itemTradeCommandSchema } from './tradeCommands.js'
import { talkAskCommandSchema } from './talkCommands.js'
import { bankCommandSchema } from './bankCommands.js'
import { prepareCommandSchema, pushCommandSchema, recallCommandSchema } from './movementCommands.js'
import { goCommandSchema } from './movementCommands.js'
import { worldSearchCommandSchema, worldTrackCommandSchema } from './searchTrackCommands.js'
import { forgeMakeCommandSchema, forgeOpenCommandSchema } from './forgeCommands.js'
import { itemRememberCommandSchema, itemRenameCommandSchema } from './renameRememberCommands.js'
import { memoWriteCommandSchema } from './memoCommands.js'
import { statUpgradeCommandSchema } from './statUpgradeCommands.js'
import { fingerLookupCommandSchema } from './fingerCommands.js'
import * as sessionCommands from './sessionCommands.js'
import { voteCastCommandSchema, voteOpenCommandSchema } from './voteCommands.js'

// 설정 키 스키마는 accountCommands.ts로 옮겼다 — 기존 import 경로를 지키려고 재노출한다.
export { optionKeySchema } from './accountCommands.js'

/**
 * 문 명령 종류 — 열어(open)·닫아(close)·잠궈(lock)·풀어(unlock)·따(pick)(오라클 command6.c:365-713).
 * world:door 명령과 world:doorResult·world:doorObserved 이벤트가 공유한다(doorEvents.ts가 가져다 써
 * action 목록의 단일 출처를 지킨다, optionKeySchema 선례).
 */
export const doorActionSchema = z.enum(['open', 'close', 'lock', 'unlock', 'pick'])

/**
 * 상점 명령 종류 — 품목(list)·사(buy)·팔아(sell)·가치/가격(value)·수리(repair)(오라클 command7.c:139-330,
 * command8.c:202). item:shop 명령과 shop:result·shop:observed 이벤트가 공유한다(shopEvents.ts가 가져다 써
 * action 목록의 단일 출처를 지킨다, doorActionSchema 선례).
 */
export const shopActionSchema = z.enum(['list', 'buy', 'sell', 'value', 'repair'])

/**
 * 몬스터 상점 명령 종류 — 선택(list)·구입(buy)(원본 command10.c:597-653·:492-588). 방 상점 item:shop과
 * 별도 명령 item:merchant가 쓴다(monster-shop-purchase 스펙 D3).
 */
export const merchantActionSchema = z.enum(['list', 'buy'])

/** 정보 명령 compare·status·look 공통 필드 — 빈 target 허용(서버가 원문으로 거부), 서수 1..99, 상관 키(P7). */
const infoTargetShape = {
  type: z.literal('info:query'),
  target: z.string().max(COMMAND_TARGET_MAX),
  ordinal: targetOrdinalPayloadSchema.shape.ordinal,
  id: correlationIdFieldSchema,
}

/** 열쇠 인자를 받는 문 명령 — 풀어·잠궈만 열쇠를 지목한다(오라클 :472·:553의 `cmnd->str[2]`). */
type DoorActionValue = z.infer<typeof doorActionSchema>

const KEYED_DOOR_ACTIONS: ReadonlySet<DoorActionValue> = new Set<DoorActionValue>([
  'lock',
  'unlock',
])

// 빈 지목어(`exit: ''`·`key: ''`)에 서수가 붙어도 받는다 — 빈 인자는 서버 판정 표가 "무엇을 …" 원문으로
// 거부하므로 와이어에서 따로 막지 않는다.
type DoorKeyFields = { action: DoorActionValue; key?: string; keyOrdinal?: number }

function hasKeyOrdinalOnlyWithKey(command: DoorKeyFields): boolean {
  return command.keyOrdinal === undefined || command.key !== undefined
}

function hasKeyOnlyForKeyedAction(command: DoorKeyFields): boolean {
  const hasKeyField = command.key !== undefined || command.keyOrdinal !== undefined
  return !hasKeyField || KEYED_DOOR_ACTIONS.has(command.action)
}

/**
 * 방 대상 지목 규칙 — 이름(`target`, 선택 `ordinal`)과 개체 id(`instanceId`) 중 **정확히 하나**를 싣는다.
 * ordinal은 같은 이름 대상의 서수라 target이 있을 때만 뜻이 있다. combat:attack이 쓰고, 같은 지목 형태를
 * 가진 명령이 공유하도록 모듈 로컬 술어로 둔다(복제 금지).
 */
type RoomTargetFields = { target?: string; ordinal?: number; instanceId?: string }

function hasExactlyOneRoomTarget(command: RoomTargetFields): boolean {
  return (command.target === undefined) !== (command.instanceId === undefined)
}

function hasOrdinalOnlyWithTarget(command: RoomTargetFields): boolean {
  return command.ordinal === undefined || command.target !== undefined
}

/** 몬스터 서수는 몬스터 이름이 있을 때만 의미가 있다 — item:merchant 전용 술어. */
function hasMerchantOrdinalOnlyWithMerchant(command: {
  merchant?: string | undefined
  merchantOrdinal?: number | undefined
}): boolean {
  return command.merchantOrdinal === undefined || command.merchant !== undefined
}

/** 지목 필드 중 값이 실린 것이 **최대 하나**인지 — 시전 대상·아이템 사용 지목 술어가 공유한다. */
function atMostOne(...fields: readonly unknown[]): boolean {
  return fields.filter((field) => field !== undefined).length <= 1
}

/**
 * 아이템 물건 지목 규칙 — id(`idField`)·이름(`target`, 선택 `ordinal`)·`all`(선택 `target` 이름 필터) 중
 * **정확히 하나의 형태**를 싣는다. `all`과 함께 온 target은 `모든X`의 X(이름 필터)라 이름 지목으로 세지 않고,
 * ordinal은 이름 지목일 때만 뜻이 있다(`all`이면 불허). item:get·item:drop·item:put(물건)이 공유한다.
 * item:take(물건)는 id 형태가 없어 idField 없이 호출해 "이름·`all` 중 정확히 하나"로 쓴다.
 */
type ItemFormFields = { target?: string; ordinal?: number; all?: true }

function hasExactlyOneItemForm<K extends string = never>(idField?: K) {
  return (command: ItemFormFields & Partial<Record<K, string>>): boolean => {
    const hasId = idField !== undefined && command[idField] !== undefined
    const hasAll = command.all === true
    const hasName = !hasAll && command.target !== undefined
    const formCount = [hasId, hasName, hasAll].filter(Boolean).length
    return formCount === 1 && (command.ordinal === undefined || hasName)
  }
}

/**
 * 컨테이너 지목 규칙 — 소지품 id(`containerObjectId`)·바닥 id(`containerInstanceId`)·이름(`containerTarget`)
 * 중 **정확히 하나**. `containerOrdinal`은 이름 지목일 때만 허용한다. item:put·item:take가 공유한다.
 */
type ContainerFields = {
  containerObjectId?: string
  containerInstanceId?: string
  containerTarget?: string
  containerOrdinal?: number
}

function hasExactlyOneContainer(command: ContainerFields): boolean {
  const present = [
    command.containerObjectId,
    command.containerInstanceId,
    command.containerTarget,
  ].filter((field) => field !== undefined)
  return (
    present.length === 1 &&
    (command.containerOrdinal === undefined || command.containerTarget !== undefined)
  )
}

/**
 * 주문명 필드 — 정확 일치 또는 유일 접두로 해석할 주문 이름(해석은 서버 담당). progress:cast와
 * progress:teach가 같은 형태·상한을 공유하는 단일 출처다. 상한은 기존 지목 필드(COMMAND_TARGET_MAX)와
 * 같고 새 상한 상수를 두지 않는다.
 */
const spellNameFieldSchema = z.string().min(1).max(COMMAND_TARGET_MAX)

/** 컨테이너 지목 필드 — 형태·상한은 기존 지목 필드(targetOrdinalPayloadSchema·commandIdSchema)를 그대로 쓴다. */
const containerShape = {
  containerObjectId: commandIdSchema.optional(),
  containerInstanceId: commandIdSchema.optional(),
  containerTarget: targetOrdinalPayloadSchema.shape.target.optional(),
  containerOrdinal: targetOrdinalPayloadSchema.shape.ordinal,
}

/** 물건 이름·서수 필드 — `all` 형태가 없는 item:wield·item:hold가 쓴다. */
const itemNameShape = {
  target: targetOrdinalPayloadSchema.shape.target.optional(),
  ordinal: targetOrdinalPayloadSchema.shape.ordinal,
}

/** 물건 이름·서수·`all` 필드 — item:get·item:drop·item:put·item:take·item:wear·item:remove가 공유한다. */
const itemNameAllShape = {
  ...itemNameShape,
  all: z.literal(true).optional(),
}

/**
 * `all`이면 이름 필터(target)를 싣지 않는다 — 착용·벗기에는 `모든X` 필터가 없다(D10). hasExactlyOneItemForm은
 * `all`+target을 이름 필터로 허용하므로 item:wear·item:remove는 이 술어를 덧붙인다.
 */
function hasNoTargetWithAll(command: ItemFormFields): boolean {
  return command.all !== true || command.target === undefined
}

const ITEM_FORM_MESSAGE =
  'id·target·all 중 정확히 하나가 필요하고, ordinal은 이름 지목일 때만 허용한다'
const ALL_TARGET_MESSAGE = 'all은 target과 함께 올 수 없다'
const ITEM_NAME_FORM_MESSAGE =
  'id·target 중 정확히 하나가 필요하고, ordinal은 이름 지목일 때만 허용한다'
const CONTAINER_MESSAGE =
  'containerObjectId·containerInstanceId·containerTarget 중 정확히 하나가 필요하고, containerOrdinal은 containerTarget이 있을 때만 허용한다'

/**
 * 시전 대상 지목 규칙 — 이름(`target`)·몬스터 id(`instanceId`)·사람 id(`characterId`) 중 **최대 하나**.
 * 셋 다 없으면 "대상 생략"이고 의미는 주문별 대상 생략 규칙이다(서버 castGates 담당). progress:cast 전용이다.
 */
type CastTargetFields = RoomTargetFields & { characterId?: string }

function hasAtMostOneCastTarget(command: CastTargetFields): boolean {
  return atMostOne(command.target, command.instanceId, command.characterId)
}

/**
 * 아이템 사용 명령(item:drink·item:read·item:zap·item:use, #205 스펙 §3.2·§3.3)의 지목 필드와 규칙.
 *
 * ## 아이템 지목
 * 소지품 id(`objectId`) 또는 이름(`target`, 선택 `ordinal`) 중 **최대 하나**다. 생략도 받는다 — 서버가 원본 1단계
 * "인자 없음" 문구(예: "무엇을 먹습니까?")로 거부해야 하므로 스키마가 먼저 막지 않는다. ordinal은 target이 있을
 * 때만 허용한다.
 *
 * ## 주문 대상(R8)
 * 아이템 지목이 `target`·`ordinal`을 쓰므로 주문 대상 이름은 `castTarget`·`castOrdinal`로 접두를 단다.
 * progress:cast의 `target`·`ordinal`과 이름이 다르지만 뜻(같은 방 대상 이름·같은 이름 대상의 서수)과 상한은 같다.
 * 몬스터 id(`instanceId`)·사람 id(`characterId`)는 아이템 지목과 겹치지 않아 progress:cast 이름을 그대로 쓴다.
 * 셋 중 **최대 하나**이고 셋 다 없으면 계열별 대상 생략 규칙(스펙 §3.3, 서버 담당)이다. castOrdinal은 castTarget이
 * 있을 때만 허용한다. 물약(item:drink)은 대상을 받지 않아 이 필드가 없다(strict가 거부).
 *
 * ## 사용 모두
 * item:use의 `all: true`(사용 모두)는 아이템 지목·주문 대상과 함께 올 수 없다.
 */
type UsedItemFields = Pick<RoomTargetFields, 'target' | 'ordinal'> & { objectId?: string }
/** 주문 대상 필드 — CastTargetFields의 target·ordinal에 접두(castTarget·castOrdinal)를 단 형태다(R8). */
type ItemCastTargetFields = Pick<CastTargetFields, 'instanceId' | 'characterId'> & {
  castTarget?: CastTargetFields['target']
  castOrdinal?: CastTargetFields['ordinal']
}
type ItemUseFields = UsedItemFields & ItemCastTargetFields & Pick<ItemFormFields, 'all'>

function hasAtMostOneUsedItem(command: UsedItemFields): boolean {
  return atMostOne(command.objectId, command.target) && hasOrdinalOnlyWithTarget(command)
}

function hasAtMostOneItemCastTarget(command: ItemCastTargetFields): boolean {
  // castTarget·castOrdinal은 progress:cast의 target·ordinal에 대응한다 — 같은 술어에 이름만 옮겨 넘긴다.
  const { castTarget: target, castOrdinal: ordinal } = command
  return (
    atMostOne(target, command.instanceId, command.characterId) &&
    hasOrdinalOnlyWithTarget({ target, ordinal })
  )
}

/** 아이템 지목 필드 — 형태·상한은 기존 지목 필드(targetOrdinalPayloadSchema·commandIdSchema)를 그대로 쓴다. */
const usedItemShape = {
  objectId: commandIdSchema.optional(),
  ...itemNameShape,
}

/** 주문 대상 필드(R8 접두) — 형태·상한은 progress:cast의 대상 필드와 같다. */
const itemCastTargetShape = {
  castTarget: targetOrdinalPayloadSchema.shape.target.optional(),
  castOrdinal: targetOrdinalPayloadSchema.shape.ordinal,
  instanceId: commandIdSchema.optional(),
  characterId: commandIdSchema.optional(),
}

/** `사용 모두`와 함께 올 수 없는 지목 필드 키 — 두 shape에서 파생한다. */
const ITEM_USE_TARGETING_KEYS = z
  .strictObject({ ...usedItemShape, ...itemCastTargetShape })
  .keyof().options

function hasNothingElseWithAll(command: ItemUseFields): boolean {
  return command.all !== true || ITEM_USE_TARGETING_KEYS.every((key) => command[key] === undefined)
}

const USED_ITEM_MESSAGE =
  'objectId·target 중 최대 하나만 허용하고, ordinal은 target이 있을 때만 허용한다'
const ITEM_CAST_TARGET_MESSAGE =
  'castTarget·instanceId·characterId 중 최대 하나만 허용하고, castOrdinal은 castTarget이 있을 때만 허용한다'
const USE_ALL_MESSAGE = 'all은 아이템 지목·주문 대상과 함께 올 수 없다'

/** 주문 대상을 받는 아이템 사용 명령(item:read·item:zap·item:use)의 바탕 — refine 전 strictObject다. */
function targetedItemUseBase<T extends 'item:read' | 'item:zap' | 'item:use'>(type: T) {
  return z.strictObject({
    type: z.literal(type),
    ...usedItemShape,
    ...itemCastTargetShape,
    id: correlationIdFieldSchema,
  })
}

/** 주문 대상을 받는 아이템 사용 명령의 공통 refine — 아이템 지목·주문 대상 각각 최대 하나. */
function withTargetedItemUseRules<S extends z.ZodType<UsedItemFields & ItemCastTargetFields>>(
  schema: S,
): S {
  return schema
    .refine(hasAtMostOneUsedItem, { message: USED_ITEM_MESSAGE })
    .refine(hasAtMostOneItemCastTarget, { message: ITEM_CAST_TARGET_MESSAGE })
}

/**
 * client→server 명령 봉투 — 판별 유니온의 단일 출처.
 *
 * top-level `type` 리터럴로 명령을 판별한다(objectOwnerSchema 관용구와 동일). 각 variant는
 * 리터럴 discriminator를 둔 strictObject다. 공용 payload를 재사용할 때는 shape를 새 strictObject에
 * spread해 리터럴 discriminator·strict를 확실히 보존한다.
 */
export const clientCommandSchema = z.discriminatedUnion('type', [
  // 핸드셰이크 개시 — client가 자신이 아는 프로토콜 버전을 실어 보낸다.
  z.strictObject({
    type: z.literal('system:ready'),
    protocolVersion: z.int(),
  }),
  // 진단용 echo 요청 — text를 그대로 되돌려 받는다. 이벤트와 함께 쓰는 freeTextPayloadSchema는 좁힐 수 없어
  // 상한은 여기에만 둔다. id는 client가 응답을 짝짓는 상관 키.
  z.strictObject({
    type: z.literal('debug:echo'),
    text: z.string().min(1).max(CHAT_TEXT_MAX),
    id: correlationIdFieldSchema,
  }),
  // 세션 prompt 응답 — promptId가 지목한 질문에 value로 답한다. id는 응답을 짝짓는 상관 키.
  // value는 자유 사용자 입력(이름·선택값)이라 거친 외곽 상한(256)을 둔다 — 도메인별 세부 상한은
  // 각 prompt 핸들러(예: 캐릭터 이름 max 40)가 추가로 강제한다(다층 방어).
  z.strictObject({
    type: z.literal('session:reply'),
    promptId: commandIdSchema,
    value: z.string().min(1).max(256),
    id: correlationIdFieldSchema,
  }),
  // 캐릭터 선택 — characterId로 입장할 캐릭터를 지목한다. id는 응답을 짝짓는 상관 키.
  z.strictObject({
    type: z.literal('session:selectCharacter'),
    characterId: commandIdSchema,
    id: correlationIdFieldSchema,
  }),
  sessionCommands.createCharacterCommandSchema,
  sessionCommands.deleteCharacterCommandSchema,
  // 채팅·감정표현·전역·개인 채팅 명령 — 규칙은 chatCommands.ts 머리말이 담당한다.
  chatMessageCommandSchema,
  chatActionCommandSchema,
  chatGlobalCommandSchema,
  chatTellCommandSchema,
  chatReplyCommandSchema,
  chatIgnoreCommandSchema,
  // 이동 명령 — direction은 방 그래프 출구 이름과 정확 일치할 문자열이다(방 데이터의 출구 이름을 그대로 지목).
  // 상한 32는 입력 위생(방 그래프 어떤 출구 이름도 이 안에 든다 — 초과 입력은 형식 위반으로 조기 차단).
  // mode(단축키·방향 별칭) 해석은 클라 책임이다 — 서버는 해석된 최종 direction 문자열만 받는다(D-B). id는 상관 키.
  z.strictObject({
    type: z.literal('world:move'),
    direction: z.string().min(1).max(32),
    id: correlationIdFieldSchema,
  }),
  // 숨어 명령 — 인자가 없는 자기 은신이다(원본의 물건 갈래는 아래 world:hideItem). 대기 간격·성공률·실명 상한
  // 판정은 전부 서버(world/stealth)가 담당한다. id는 상관 키(선택) — 결과는 상관 키 없는 상태 이벤트
  // world:hid로 오고, 거부(대기 중 등) 시에만 error 이벤트가 이 id를 correlationId로 반향한다.
  z.strictObject({
    type: z.literal('world:hide'),
    id: correlationIdFieldSchema,
  }),
  // 물건 숨기기 명령(#206) — 지목 규칙·응답 경계는 hideItemCommands.ts 머리말이 담당한다.
  worldHideItemCommandSchema,
  // 검색·추적 명령(#344) — 인자 없음·응답 규칙은 searchTrackCommands.ts 머리말이 담당한다.
  worldSearchCommandSchema,
  worldTrackCommandSchema,
  // 엿봐·훔쳐 명령(#344) — 지목 규칙·응답 경계는 peekStealCommands.ts 머리말이 담당한다.
  worldPeekCommandSchema,
  worldStealCommandSchema,
  // 문 명령(v31, #272 D4) — 다섯 명령이 출구 지목 형태를 공유하므로 variant 하나에 action으로 가른다. exit는
  // 출구 이름 **접두**(오라클 find_ext 접두 일치 — world:move의 정확 일치와 다르다), key는 소지품 열쇠 이름이다.
  // exit·key는 **빈 문자열을 허용**한다 — 오라클은 인자가 모자라면(`cmnd->num < 2`·`< 3`) "무엇을 열고
  // 싶으세요?"·"뭘 가지고 열려구요?" 같은 명령별 문구로 거부하므로, 그 판정과 문구를 서버 규칙 표가 맡도록
  // 형식 검증에서 막지 않는다. 상한은 기존 지목 필드(COMMAND_TARGET_MAX)와 같다. 서수는 기존 ordinal 스키마
  // (1..99)를 그대로 쓴다. 두 refine이 "keyOrdinal은 key가 있을 때만"·"key·keyOrdinal은 lock·unlock에서만"을
  // 강제한다. 결과는 상관 키 없는 상태 이벤트(world:doorResult)이고 거부만 error가 이 id를 반향한다.
  z
    .strictObject({
      type: z.literal('world:door'),
      action: doorActionSchema,
      exit: z.string().max(COMMAND_TARGET_MAX),
      exitOrdinal: targetOrdinalPayloadSchema.shape.ordinal,
      key: z.string().max(COMMAND_TARGET_MAX).optional(),
      keyOrdinal: targetOrdinalPayloadSchema.shape.ordinal,
      id: correlationIdFieldSchema,
    })
    .refine(hasKeyOrdinalOnlyWithKey, { message: 'keyOrdinal은 key가 있을 때만 허용한다' })
    .refine(hasKeyOnlyForKeyedAction, { message: 'key·keyOrdinal은 lock·unlock에서만 허용한다' }),
  // 상점 명령(v32, shop-commands D2) — 다섯 명령이 물건 지목 형태를 공유하므로 variant 하나에 action으로 가른다.
  // target은 선택이다 — 대상이 비면 서버 판정 표가 "무엇을 사시려구요?" 같은 원문으로 거부한다. 형태·상한·서수
  // (1..99)는 기존 지목 필드(itemNameShape)를 그대로 쓰고, ordinal은 target이 있을 때만 받는다. list는 target을 받되 서버가 무시한다.
  // 결과는 상관 키 없는 상태 이벤트(shop:list·shop:result)이고 거부만 error가 이 id를 반향한다.
  z
    .strictObject({
      type: z.literal('item:shop'),
      action: shopActionSchema,
      ...itemNameShape,
      id: correlationIdFieldSchema,
    })
    .refine(hasOrdinalOnlyWithTarget, {
      path: ['ordinal'],
      message: 'ordinal은 target이 있을 때만 허용한다',
    }),
  // 몬스터 상점 명령(v34, monster-shop-purchase D3) — 몬스터 지목·매진 칸·문구가 방 상점과 달라 item:shop을
  // 넓히지 않고 별도 명령으로 둔다. merchant(몬스터)·target(물건)은 선택이다 — 비면 서버가 원문으로 거부한다.
  // 형태·상한·서수(1..99)는 기존 지목 필드를 그대로 쓰고, 서수는 대응 이름이 있을 때만 받는다. list는
  // target·ordinal을 받되 서버가 무시한다(item:shop의 list 선례). 결과는 상관 키 없는 상태 이벤트
  // (merchant:list·merchant:result)이고 거부만 error가 이 id를 반향한다.
  z
    .strictObject({
      type: z.literal('item:merchant'),
      action: merchantActionSchema,
      merchant: targetOrdinalPayloadSchema.shape.target.optional(),
      merchantOrdinal: targetOrdinalPayloadSchema.shape.ordinal,
      ...itemNameShape,
      id: correlationIdFieldSchema,
    })
    .refine(hasOrdinalOnlyWithTarget, {
      path: ['ordinal'],
      message: 'ordinal은 target이 있을 때만 허용한다',
    })
    .refine(hasMerchantOrdinalOnlyWithMerchant, {
      path: ['merchantOrdinal'],
      message: 'merchantOrdinal은 merchant가 있을 때만 허용한다',
    }),
  // 정보 명령(info-compare-status-time 스펙 §3.3, D3) — 비교(compare)·상태(status)·시간(time)을 action 판별
  // 유니온 하나로 싣는다(magic:cast 이벤트와 같은 중첩 유니온). 이후 정보 하위 토픽은 action만 늘린다.
  // compare·status의 target은 **빈 문자열을 허용**한다 — 인자 생략은 서버가 원문("무엇을 비교하시려고요?" 등)으로
  // 거부한다(world:door의 exit 선례). 상한·서수(1..99)는 기존 지목 필드를 그대로 쓴다. time은 strict라
  // target·ordinal이 오면 스키마가 거부한다. 결과는 상관 키 없는 상태 이벤트(info:result)이고 거부만 error가
  // 이 id를 반향한다(P7).
  // 누구(who)·사용자검색(whois, info-who-list 스펙 §3.3) — who는 long(인자가 정확히 `l` 하나인지)만, whois는
  // target(빈 문자열 허용 — 서버가 "누구를 검색하시려구요?"로 거부, 상한은 캐릭터 이름 상한)만 싣는다.
  z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('compare'), ...infoTargetShape }),
    // 감정(item-burn-appraise 스펙 §3.2) — 빈 target 허용(서버가 원문으로 거부).
    z.strictObject({ action: z.literal('appraise'), ...infoTargetShape }),
    z.strictObject({ action: z.literal('status'), ...infoTargetShape }),
    // 봐(info-look-target 스펙 §3.3) — 빈 target은 인자 없는 봐(현재 방)다.
    z.strictObject({ action: z.literal('look'), ...infoTargetShape }),
    z.strictObject({
      type: z.literal('info:query'),
      action: z.literal('time'),
      id: correlationIdFieldSchema,
    }),
    z.strictObject({
      type: z.literal('info:query'),
      action: z.literal('who'),
      long: z.boolean(),
      id: correlationIdFieldSchema,
    }),
    z.strictObject({
      type: z.literal('info:query'),
      action: z.literal('whois'),
      target: z.string().max(CHARACTER_NAME_MAX),
      id: correlationIdFieldSchema,
    }),
    // 건강·점수(원본 health, command4.c:30)·정보(원본 info, command4.c:234) — 원본이 인자를 읽지 않아
    // 상관 키 id만 둔다. strict라 target·ordinal 같은 키가 오면 스키마가 거부한다.
    z.strictObject({
      type: z.literal('info:query'),
      action: z.literal('health'),
      id: correlationIdFieldSchema,
    }),
    z.strictObject({
      type: z.literal('info:query'),
      action: z.literal('info'),
      id: correlationIdFieldSchema,
    }),
    // 도움말(원본 help, command4.c:118)·환영(welcome, command4.c:212) — help는 첫 인자(topic, 빈 문자열 = 인자 없음)와
    // 클라이언트 동사 표가 topic으로 고른 handler 이름(없으면 null)을 싣는다. 문서 선택은 서버가 한다(helpDocs.ts).
    z.strictObject({
      type: z.literal('info:query'),
      action: z.literal('help'),
      topic: z.string().max(COMMAND_TARGET_MAX),
      handler: z.string().min(1).max(COMMAND_TARGET_MAX).nullable(),
      id: correlationIdFieldSchema,
    }),
    z.strictObject({
      type: z.literal('info:query'),
      action: z.literal('welcome'),
      id: correlationIdFieldSchema,
    }),
  ]),
  // 연마 명령 — 인자가 없다. 훈련방 여부·클래스 일치·exp·gold 게이트는 전부 서버(progression/train)가
  // 담당하므로 클라는 의도만 보낸다(대상·수량 같은 인자 인터페이스를 두지 않아 입력 위생 부담이 0이다).
  // id는 상관 키(선택) — 성공 통지 progress:trained는 상태 이벤트라 상관 키를 싣지 않고, 거부 시
  // error 이벤트가 이 id를 correlationId로 반향한다.
  z.strictObject({
    type: z.literal('progress:train'),
    id: correlationIdFieldSchema,
  }),
  // 연마(주문 학습) 명령 — 소지품에서 비법서를 지목해 주문을 익힌다. progress:train과 달리 인자가 있다
  // (오라클 `study`는 대상 아이템을 요구한다). 클래스·레벨·중복 습득 게이트는 서버가 담당하고, 클라는
  // 대상 지목만 보낸다. id는 상관 키(선택) — progress:studied는 상태 이벤트라 상관 키를 싣지 않고,
  // 거부 시 error 이벤트가 이 id를 correlationId로 반향한다.
  //
  // target·ordinal 형태와 그 상한 근거는 payloads.ts의 targetOrdinalPayloadSchema가 담당한다.
  // 그 블록을 spread해 리터럴 상한이 명령마다 흩어지는 것을 막는다(리터럴 discriminator와 strict는 새
  // strictObject가 그대로 보존한다).
  z.strictObject({
    type: z.literal('progress:study'),
    ...targetOrdinalPayloadSchema.shape,
    id: correlationIdFieldSchema,
  }),
  // 전수(주문 가르치기) 명령 — 같은 방 사람(target·ordinal)에게 자기가 아는 주문(spell)을 전수한다
  // (오라클 `가르쳐`, magic1.c:125-249). 시전(progress:cast)과 달리 마나·대기시간이 없는 지식 이전이라
  // 학습 계열(progress:train·progress:study)과 같은 progress 네임스페이스에 둔다(teach-command D1).
  // 대상·주문명은 둘 다 필수다 — 원본의 인자 부족 거부(cmnd->num < 3)는 클라가 로컬로 하고, 서버는 형태
  // 오류를 스키마 거부로 받는다. 클래스·지식·전수등급 게이트는 서버가 담당하고 클라는 지목만 보낸다.
  // id는 상관 키(선택) — 결과 progress:taught·progress:learned·progress:teachObserved는 상태 이벤트라
  // 상관 키를 싣지 않고, 거부 시 error 이벤트가 이 id를 correlationId로 반향한다(progress:study 선례).
  //
  // target·ordinal은 targetOrdinalPayloadSchema를 spread해 형태·상한의 단일 출처를 지키고(대상 필수라
  // progress:study와 같다), spell은 progress:cast와 같은 spellNameFieldSchema를 쓴다.
  z.strictObject({
    type: z.literal('progress:teach'),
    ...targetOrdinalPayloadSchema.shape,
    spell: spellNameFieldSchema,
    id: correlationIdFieldSchema,
  }),
  // 공격 명령 — 방 안의 대상을 지목해 전투를 개시한다. 대상 해석은 방 대상 리졸버가 담당하고,
  // 명중·피해·사망 판정은 전부 서버(combat)가 담당한다. 클라는 지목만 보낸다.
  // id는 상관 키(선택) — 성공 통지 combat:attacked는 상태 이벤트라 상관 키를 싣지 않고, 거부 시
  // error 이벤트가 이 id를 correlationId로 반향한다(progress:study 선례).
  //
  // 지목은 이름(target·ordinal)과 개체 id(instanceId) 중 정확히 하나다 — 버튼은 instanceId로 방 개체를
  // 정확히 지목하고, 이름 지목은 기존 접두·서수 해석을 그대로 탄다. targetOrdinalPayloadSchema를 통째로
  // spread하지 않고(그 블록의 target은 필수다) progress:cast처럼 필드 단위로 가져와 형태·상한의 단일 출처를
  // 지킨다. 두 refine이 "정확히 하나"와 "ordinal은 target이 있을 때만"을 강제한다.
  z
    .strictObject({
      type: z.literal('combat:attack'),
      target: targetOrdinalPayloadSchema.shape.target.optional(),
      ordinal: targetOrdinalPayloadSchema.shape.ordinal,
      instanceId: commandIdSchema.optional(),
      id: correlationIdFieldSchema,
    })
    .refine(hasExactlyOneRoomTarget, {
      message: 'target·instanceId 중 정확히 하나가 필요하다',
    })
    .refine(hasOrdinalOnlyWithTarget, {
      path: ['ordinal'],
      message: 'ordinal은 target이 있을 때만 허용한다',
    }),
  // 줍기 명령 — 방 바닥 아이템을 지목해 줍는다. 접근·가시성·소지 가능 여부와 금액 판정은 전부
  // 서버(resolveGet)가 담당하고, 클라는 지목만 보낸다. 이번 범위는 금화(MONEY)만 수령한다(#196 D1).
  // id는 상관 키(선택) — 성공 통지 item:gotGold는 상태 이벤트라 상관 키를 싣지 않고, 거부 시
  // error 이벤트가 이 id를 correlationId로 반향한다(combat:attack 선례).
  //
  // 지목은 개체 id(instanceId)·이름(target·ordinal)·`all`(선택 target 이름 필터) 중 정확히 하나다. 필드 단위로
  // 가져와 형태·상한의 단일 출처를 지키고, refine 술어는 item:drop·item:put과 공유한다(복제 금지).
  z
    .strictObject({
      type: z.literal('item:get'),
      ...itemNameAllShape,
      instanceId: commandIdSchema.optional(),
      id: correlationIdFieldSchema,
    })
    .refine(hasExactlyOneItemForm('instanceId'), { message: ITEM_FORM_MESSAGE }),
  // 버리기 명령 — 소지품(미착용)의 물건을 방 바닥에 버린다. objectId는 소지품 항목 id다. 지목은 item:get과
  // 같은 3형태(id·이름·`all`)다. 게이트·제물 방 판정은 전부 서버가 담당한다. id는 상관 키(선택) — 결과
  // item:dropped는 상태 이벤트라 상관 키를 싣지 않고, 거부 시 error 이벤트가 이 id를 correlationId로 반향한다.
  z
    .strictObject({
      type: z.literal('item:drop'),
      ...itemNameAllShape,
      objectId: commandIdSchema.optional(),
      id: correlationIdFieldSchema,
    })
    .refine(hasExactlyOneItemForm('objectId'), { message: ITEM_FORM_MESSAGE }),
  // 금화 버리기 명령 — amount냥을 방 바닥에 버린다. `냥` 문자열 해석은 클라 명령 입력란 파서
  // (`packages/client/src/commandLine/`, #264) 몫이고 서버는 금액만 받는다. 소지금 게이트는 서버가
  // 담당한다. id는 상관 키(선택, 거부 error의 correlationId로 반향).
  z.strictObject({
    type: z.literal('item:dropGold'),
    amount: z.int().min(1).max(Number.MAX_SAFE_INTEGER),
    id: correlationIdFieldSchema,
  }),
  // 태워·소각 명령(item-burn-appraise §3.2) — 지목 규칙은 incinerateCommands.ts 머리말.
  itemIncinerateCommandSchema,
  // 교환 명령(item-trade-command §3.3) — 지목 규칙은 tradeCommands.ts 머리말.
  itemTradeCommandSchema,
  // 대화 명령(monster-keyword-talk §3.6) — 지목 규칙은 talkCommands.ts 머리말.
  talkAskCommandSchema,
  // 대장간 대화 시작·확정(smithy-forge-commands §3.2) — 대화·확정 규칙은 forgeCommands.ts 머리말.
  forgeOpenCommandSchema,
  forgeMakeCommandSchema,
  // 명명·기억(item-rename-stone-memory §3.2) — 응답 경계는 renameRememberCommands.ts 머리말.
  itemRenameCommandSchema,
  itemRememberCommandSchema,
  // 메모 남기기(offline-memo-notes §3.2) — 판정 분담은 memoCommands.ts 머리말.
  memoWriteCommandSchema,
  // 향상(stat-upgrade-purchase §3.3) — 판정 분담은 statUpgradeCommands.ts 머리말.
  statUpgradeCommandSchema,
  // 사용자정보(user-finger-lookup §3.6) — 판정 분담은 fingerCommands.ts 머리말.
  fingerLookupCommandSchema,
  // 투표(vote-booth-ballot §3.6) — 판정 분담은 voteCommands.ts 머리말.
  voteOpenCommandSchema,
  voteCastCommandSchema,
  // 넣기 명령 — 소지품의 물건을 컨테이너에 넣는다. 물건은 item:drop과 같은 3형태, 컨테이너는 소지품 id·바닥
  // id·이름(+서수) 중 정확히 하나다. id는 상관 키(선택, 거부 error의 correlationId로 반향).
  z
    .strictObject({
      type: z.literal('item:put'),
      ...itemNameAllShape,
      objectId: commandIdSchema.optional(),
      ...containerShape,
      id: correlationIdFieldSchema,
    })
    .refine(hasExactlyOneItemForm('objectId'), { message: ITEM_FORM_MESSAGE })
    .refine(hasExactlyOneContainer, { message: CONTAINER_MESSAGE }),
  // 꺼내기 명령 — 컨테이너에서 물건을 꺼낸다. 내용물은 클라가 볼 수 없어 물건 id 지목을 두지 않고 이름(+서수)
  // 또는 `all`(선택 target 이름 필터) 중 하나만 받는다. 컨테이너 지목은 item:put과 같다. id는 상관 키(선택).
  z
    .strictObject({
      type: z.literal('item:take'),
      ...itemNameAllShape,
      ...containerShape,
      id: correlationIdFieldSchema,
    })
    .refine(hasExactlyOneItemForm(), { message: ITEM_FORM_MESSAGE })
    .refine(hasExactlyOneContainer, { message: CONTAINER_MESSAGE }),
  // 소지품 조회 명령 — 인자가 없다(progress:train 선례). 실명(PBLIND) 거부와 투영은 전부 서버가 담당하고,
  // 응답은 inventory:snapshot{reason:'list'} 상태 이벤트다. id는 상관 키(선택) — 거부 시 error 이벤트가
  // 이 id를 correlationId로 반향한다.
  z.strictObject({
    type: z.literal('inventory:list'),
    id: correlationIdFieldSchema,
  }),
  // 착용·벗기 명령 — 소지품의 물건을 입거나(item:wear, 미착용 지목) 벗는다(item:remove, 착용품 지목). 지목은
  // id·이름·`all` 중 정확히 하나이고 item:drop과 같은 술어를 쓴다. `모든X` 필터가 없어 `all`은 target과 함께
  // 올 수 없다(D10). 게이트·저주 판정은 전부 서버가 담당한다. id는 상관 키(선택) — 결과 이벤트는 상태
  // 이벤트라 상관 키를 싣지 않고, 거부 시 error 이벤트가 이 id를 correlationId로 반향한다.
  z
    .strictObject({
      type: z.literal('item:wear'),
      ...itemNameAllShape,
      objectId: commandIdSchema.optional(),
      id: correlationIdFieldSchema,
    })
    .refine(hasExactlyOneItemForm('objectId'), { message: ITEM_FORM_MESSAGE })
    .refine(hasNoTargetWithAll, { message: ALL_TARGET_MESSAGE }),
  z
    .strictObject({
      type: z.literal('item:remove'),
      ...itemNameAllShape,
      objectId: commandIdSchema.optional(),
      id: correlationIdFieldSchema,
    })
    .refine(hasExactlyOneItemForm('objectId'), { message: ITEM_FORM_MESSAGE })
    .refine(hasNoTargetWithAll, { message: ALL_TARGET_MESSAGE }),
  // 무장·쥐기 명령 — `all` 형태가 없어 키 자체를 두지 않는다(strict가 거부). 같은 술어가 `all` 미정의로
  // id·이름 중 정확히 하나를 강제한다. id는 상관 키(선택, 거부 error의 correlationId로 반향).
  z
    .strictObject({
      type: z.literal('item:wield'),
      ...itemNameShape,
      objectId: commandIdSchema.optional(),
      id: correlationIdFieldSchema,
    })
    .refine(hasExactlyOneItemForm('objectId'), { message: ITEM_NAME_FORM_MESSAGE }),
  z
    .strictObject({
      type: z.literal('item:hold'),
      ...itemNameShape,
      objectId: commandIdSchema.optional(),
      id: correlationIdFieldSchema,
    })
    .refine(hasExactlyOneItemForm('objectId'), { message: ITEM_NAME_FORM_MESSAGE }),
  // 장비 조회 명령 — 인자가 없다(inventory:list 선례). 실명 거부와 투영은 서버가 담당하고, 응답은
  // inventory:snapshot{reason:'equipment'} 상태 이벤트다. id는 상관 키(선택, 거부 error로 반향).
  z.strictObject({
    type: z.literal('equipment:list'),
    id: correlationIdFieldSchema,
  }),
  // 도망 명령 — 인자가 없다(inventory:list 선례). 출구 선택(후보 필터·순차 굴림)·비전투 판정·경험치 손실·
  // 도착 판정은 전부 서버가 담당하고, 클라는 명령만 보낸다.
  // id는 상관 키(선택) — 거부(비전투 등)만 error 이벤트가 이 id를 correlationId로 반향하고, 실행 결과
  // (fled·failed·bounced)는 상관 키 없는 상태 이벤트 combat:flee로 온다(combat:attack 선례).
  z.strictObject({
    type: z.literal('combat:flee'),
    id: correlationIdFieldSchema,
  }),
  // 잠력격발 명령(오라클 up_dmg) — 인자가 없다(combat:flee 선례). 클래스(무적·초인) 자격·사용 중·대기·성공률
  // 판정은 전부 서버가 담당하고, 클라는 명령만 보낸다. 효과가 전투 능력(PUPDMG·맨손 주사위)을 바꾸는 전투
  // 기술이라 combat 네임스페이스에 둔다(스펙 §3.7).
  // id는 상관 키(선택) — 거부(자격·사용 중·대기)만 error{rule_rejected} 이벤트가 이 id를 correlationId로
  // 반향하고, 결과는 상관 키 없는 상태 이벤트 combat:upDmgResult로 온다.
  z.strictObject({
    type: z.literal('combat:upDmg'),
    id: correlationIdFieldSchema,
  }),
  // 주문 시전 명령 — spell은 주문명(정확 일치 또는 유일 접두 — 해석은 서버 담당). 대상은 이름(target·ordinal)·
  // 몬스터 id(instanceId)·사람 id(characterId) 중 최대 하나이고, 대상 필드가 모두 없으면 주문별 대상 생략 규칙
  // (공격 주문·single은 자기대상, 전회복은 방 전체, 도력반은 클래스에 따라 자기대상 또는 거부)을 따른다.
  // 주문 해석·게이트·피해 판정은 전부 서버가 담당하고 클라는 지목만 보낸다.
  // id는 상관 키(선택) — 성공 통지 magic:cast는 상태 이벤트라 상관 키를 싣지 않고, 거부 시 error 이벤트가
  // 이 id를 correlationId로 반향한다(combat:attack 선례).
  //
  // targetOrdinalPayloadSchema를 통째로 spread하지 않는다 — 그 블록의 target은 필수라 "대상 생략" 의도와
  // 충돌한다. 대신 필드 단위로 가져와(target만 optional로) 형태·상한의 단일 출처를 지킨다. id 필드는
  // combat:attack과 같은 commandIdSchema다. 두 refine이 "대상 필드는 최대 하나"와 "ordinal은 target이 있을
  // 때만"(같은 이름 대상의 서수)을 강제한다.
  // Zod 4의 refine은 ZodObject를 그대로 돌려줘 discriminatedUnion 멤버로 둘 수 있다(commands.test.ts가 확인).
  z
    .strictObject({
      type: z.literal('progress:cast'),
      spell: spellNameFieldSchema,
      target: targetOrdinalPayloadSchema.shape.target.optional(),
      ordinal: targetOrdinalPayloadSchema.shape.ordinal,
      instanceId: commandIdSchema.optional(),
      characterId: commandIdSchema.optional(),
      id: correlationIdFieldSchema,
    })
    .refine(hasAtMostOneCastTarget, {
      message: 'target·instanceId·characterId 중 최대 하나만 허용한다',
    })
    .refine(hasOrdinalOnlyWithTarget, {
      path: ['ordinal'],
      message: 'ordinal은 target이 있을 때만 허용한다',
    }),
  // 아이템 사용 명령(v28, #205) — 지목·대상 규칙은 위 ItemUseFields 머리말이 담당한다. 게이트 순서·대상 해석·
  // 효과 실행은 전부 서버가 맡고 클라는 지목만 보낸다. id는 상관 키(선택) — 결과는 상관 키 없는 상태 이벤트
  // (magic:cast·item:consumed 등)이고 거부만 error가 이 id를 correlationId로 반향한다(progress:cast 선례).
  // 마셔·먹어 — 물약은 주문 대상이 없다.
  z
    .strictObject({
      type: z.literal('item:drink'),
      ...usedItemShape,
      id: correlationIdFieldSchema,
    })
    .refine(hasAtMostOneUsedItem, { message: USED_ITEM_MESSAGE }),
  // 읽어(두루마리)·zap(막대) — 주문 대상을 받는다.
  withTargetedItemUseRules(targetedItemUseBase('item:read')),
  withTargetedItemUseRules(targetedItemUseBase('item:zap')),
  // 사용 — 소지품 타입별로 마셔·읽어·zap에 위임한다(서버 담당). all은 `사용 모두`다.
  withTargetedItemUseRules(
    targetedItemUseBase('item:use').extend({ all: z.literal(true).optional() }),
  ).refine(hasNothingElseWithAll, { message: USE_ALL_MESSAGE }),
  // 설정·해제·끝·저장 명령(v46) — 규칙은 accountCommands.ts 머리말이 담당한다.
  setOptionCommandSchema,
  clearOptionCommandSchema,
  quitCommandSchema,
  saveCommandSchema,
  // 줄임말 목록·설정·삭제 명령(command-aliases D4) — 규칙은 aliasCommands.ts 머리말이 담당한다.
  aliasCommands.aliasListCommandSchema,
  aliasCommands.aliasDefineCommandSchema,
  aliasCommands.aliasDeleteCommandSchema,
  // 자기 강화 기술 명령(v48, class-self-buff-skills D14) — 규칙은 skillCommands.ts 머리말이 담당한다.
  selfBuffCommandSchema,
  // 직업 전투 기술 명령(v51, melee-attack-skills D2) — 규칙은 skillCommands.ts 머리말이 담당한다.
  meleeSkillCommandSchema,
  turnCooldownSkillCommandSchema,
  // 은행 명령(v42, bank-command-wiring D2) — action 판별 유니온, 규칙은 bankCommands.ts 머리말이 담당한다.
  bankCommandSchema,
  // 줘 물건·금화(v57, item-give-command §3.2) — 지목 규칙은 giveCommands.ts 머리말.
  itemGiveCommandSchema,
  itemGiveGoldCommandSchema,
  // 귀환·경계·눌러(v45, movement-command-extensions D10) — 규칙은 movementCommands.ts 머리말이 담당한다.
  recallCommandSchema,
  prepareCommandSchema,
  pushCommandSchema,
  // 가·들어가(v55, exit-prefix-go-command D2) — 규칙은 movementCommands.ts 머리말.
  goCommandSchema,
  // 우편 보내기 시작·확정·읽기·지우기(post-office-mail G2) — 규칙은 mailCommands.ts 머리말이 담당한다.
  mailCommands.mailComposeCommandSchema,
  mailCommands.mailSendCommandSchema,
  mailCommands.mailReadCommandSchema,
  mailCommands.mailDeleteCommandSchema,
  // 따라·내보내·그룹·그룹말(follow-group-commands §3.4) — 규칙은 groupCommands.ts 머리말이 담당한다.
  groupCommands.groupFollowCommandSchema,
  groupCommands.groupLoseCommandSchema,
  groupCommands.groupListCommandSchema,
  groupCommands.groupSayCommandSchema,
  ...familyCommands.FAMILY_COMMAND_SCHEMAS, // 패거리(family-guild-membership §3.6)
  ...marriageCommands.MARRIAGE_COMMAND_SCHEMAS, // 결혼·이혼·사랑말(marriage-commands §3.5)
  ...houseCommands.HOUSE_COMMAND_SCHEMAS, // 초대(private-house-invite §3.4)
  // 게시판 목록·쓰기 시작·확정·읽기·글삭제(room-bulletin-boards G5) — 규칙은 boardCommands.ts 머리말이 담당한다.
  boardCommands.boardListCommandSchema,
  boardCommands.boardComposeCommandSchema,
  boardCommands.boardPostCommandSchema,
  boardCommands.boardReadCommandSchema,
  boardCommands.boardDeleteCommandSchema,
  // 직업전환 열기·확정(class-change-command §3.2) — 대화·확정 규칙은 classChangeCommands.ts 머리말이 담당한다.
  classChangeCommands.classChangeOpenCommandSchema,
  classChangeCommands.classChangeCommandSchema,
  // 칭호 보기·설정·삭제와 묘사(title-description-commands §3.3) — 규칙은 titleDescriptionCommands.ts 머리말이 담당한다.
  titleDescriptionCommands.showTitleCommandSchema,
  titleDescriptionCommands.setTitleCommandSchema,
  titleDescriptionCommands.clearTitleCommandSchema,
  titleDescriptionCommands.setDescriptionCommandSchema,
])

export type ClientCommand = z.infer<typeof clientCommandSchema>
export type DoorAction = z.infer<typeof doorActionSchema>
export type ShopAction = z.infer<typeof shopActionSchema>
export type MerchantAction = z.infer<typeof merchantActionSchema>
