import {
  StatIndex,
  bonusOf,
  effectiveStatsAt,
  type ItemInstance,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import type { CommandHandler } from '../commandHandler.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { StealthRng } from '../../world/worldRng.js'
import { hideItemSucceeds, hideWaitInterval } from '../../world/stealth.js'
import { F_CLR, F_ISSET, F_SET, OHIDDN, ONOTAK } from '../../world/hexFlags.js'
import {
  resolveRoomItem,
  resolveRoomItemById,
  type RoomTargetSelector,
} from '../../world/roomTargetResolvers.js'
import { composeCharacterFlags } from '../../character/flags.js'
import type { HideCooldowns } from '../hideCooldowns.js'
import { pleaseWaitMessage } from '../castGates.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorObservedForFlags } from '../observerBroadcast.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import { toRoomTargetSelector } from '../targetSelector.js'
import { resolveLiveScope } from './itemHandlerCommon.js'
import { roomViewFor, sendObserverRoomView, type ItemObserverDeps } from './itemObservers.js'

/**
 * world:hideItem 핸들러 의존성 seam. 조립은 `ws/hideWiring.ts`가 맡는다.
 *
 * `cooldowns`(LT_HIDES)와 `stealthRng`는 자기 은신(`HideHandlerDeps`)과 **같은 인스턴스**다 — 나누면 두 명령을
 * 번갈아 써서 대기를 피한다. 방 뷰 입력·방 송신기는 줍기와 같은 인스턴스다. 캐릭터 문서를 바꾸지 않으므로
 * 레지스트리는 조회만 받고, 마킹과 은신 해제 헬퍼를 받지 않는다.
 */
export interface HideItemHandlerDeps extends ItemObserverDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get'>
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  /** 현재 절대 틱(epoch 초). 핸들러가 1회만 읽는다. */
  readonly now: () => number
  readonly stealthRng: StealthRng
  readonly cooldowns: HideCooldowns
}

/** 거부 원문 — command5.c:803·:808. */
const HIDE_ITEM_MESSAGES = {
  notFound: '그런것은 여기 없어요.',
  cannotHide: '당신은 그것을 숨길 수 없습니다.',
} as const

function resolveTarget(
  room: RoomNode,
  selector: RoomTargetSelector,
  observerFlags: string,
): ItemInstance | undefined {
  return selector.kind === 'instance'
    ? resolveRoomItemById(room, selector.instanceId, observerFlags)
    : resolveRoomItem(room, selector.query, observerFlags, selector.ordinal ?? 1)
}

/**
 * 물건의 OHIDDN을 `hidden`으로 맞추고 실제로 바뀌었는지 돌려준다. 판정은 비트로 한다 — 짧은 hex는 F_SET·F_CLR이
 * 늘려 놓아 문자열 비교로는 바뀐 것처럼 보인다.
 *
 * 라이브 가변 carve-out: 방에 들어오는 물건은 모두 생성 때 속성을 복사한 개체라(`toItemInstance`·`toFloorItem`·
 * `instantiateObjectTemplate`·`makeMoneyItem`) 원형과 객체를 나누지 않는다.
 * 그래서 넣기의 `shotscur`처럼 필드만 바꿔 배열 자리와 물건 참조를 그대로 둔다.
 */
function setItemHidden(item: ItemInstance, hidden: boolean): boolean {
  if (F_ISSET(item.flags, OHIDDN) === hidden) return false
  item.flags = hidden ? F_SET(item.flags, OHIDDN) : F_CLR(item.flags, OHIDDN)
  return true
}

/**
 * 본인을 뺀 방 점유자에게 `world:itemHideObserved`를 보낸다. 이름 미해석이면 생략하고 던지지 않는다. 투명한
 * 행위자는 감지하지 못하는 관찰자를 건너뛴다. `actorFlags`는 굴림에 쓴 합성 스냅샷이다(hide.ts 선례).
 */
function notifyObservers(
  deps: HideItemHandlerDeps,
  room: RoomNode,
  actorId: string,
  actorFlags: string,
  itemName: string,
  succeeded: boolean,
): void {
  const fields = { actorId, roomId: room.roomId, step: 'itemHideObserved' }
  isolateCall(safeLogError(deps.logger), fields, '물건 숨기기 관찰자 통지 전송 실패', () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const event: ServerEvent = {
      type: 'world:itemHideObserved',
      actor: { characterId: actorId, name },
      itemName,
      succeeded,
    }
    deps.sendToRoom(
      room,
      actorObservedForFlags(deps.resolveActorFlags, event, actorId, actorFlags),
      new Set([actorId]),
    )
  })
}

/**
 * `world:hideItem{target?, ordinal?, instanceId?, id?}`를 오라클 hide()의 물건 갈래(`command5.c:753-763`·`:798-834`)로
 * 잇는 핸들러 팩토리(hide-room-object 스펙 §3.2·§3.3).
 *
 * ## 단계(오라클 순서)
 *   1. 라이브 캐릭터·방 해석 → 지목 접기. 여기서 끝나면 대기를 쓰지 않는다.
 *   2. 대기(LT_HIDES) 검사 → 소모. 뒤에서 거부되거나 실패해도 돌려주지 않는다(D3).
 *   3. 방 바닥에서 물건 찾기 — 투명(OINVIS)은 감지가 있을 때만, 이미 숨긴 물건(OHIDDN)은 이름으로만 찾는다.
 *   4. ONOTAK이면 거부. 장면물(OSCENE)은 원본이 보지 않아 막지 않는다(D5).
 *   5. 굴림 — 성공이면 OHIDDN을 켜고 실패면 끈다. 이미 숨긴 물건에 실패하면 드러난다(D4).
 *   6. 관찰자 `world:itemHideObserved` → (표시가 바뀌었으면) 각자 기준 `world:room`(D6).
 *
 * 자신의 은신·침묵·전투·실명을 보지 않고 은신을 풀지 않는다 — 원본이 이 갈래에서 PHIDDN을 건드리지 않는다.
 *
 * 반환: 굴림까지 갔으면 `[world:itemHid, (바뀌었으면) world:room]`. 대기·못 찾음·숨길 수 없음은
 * `error{rule_rejected}`, 라이브·방 미해석은 `error{internal}`이고 둘 다 명령 id를 반향한다.
 */
export function createHideItemHandler(deps: HideItemHandlerDeps): CommandHandler {
  return (command, actor): ServerEvent | readonly ServerEvent[] | undefined => {
    // (1) 라우터는 world:hideItem에만 연결한다. 지목 미성립은 스키마가 막아 라이브에서 도달하지 않는다.
    if (command.type !== 'world:hideItem') return undefined
    const { characterId } = actor
    const reject = (message: string) => makeErrorEvent('rule_rejected', message, command.id)
    const now = deps.now()
    const scope = resolveLiveScope(deps, characterId, command.id)
    if (!scope.ok) return scope.error
    const { room } = scope
    const { character } = scope.live
    const selector = toRoomTargetSelector(command)
    if (selector === undefined)
      return makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, command.id)

    // (2) 대기 검사 → 소모.
    const wait = deps.cooldowns.remaining(characterId, now)
    if (wait > 0) return reject(pleaseWaitMessage(wait))
    deps.cooldowns.consume(characterId, now, hideWaitInterval(character.class))

    // (3)·(4) 물건 해석. flags는 여기서 1회만 합성해 투명 감지와 관찰자 통지에 함께 쓴다.
    const flags = composeCharacterFlags(character, now)
    const item = resolveTarget(room, selector, flags)
    if (item === undefined) return reject(HIDE_ITEM_MESSAGES.notFound)
    if (F_ISSET(item.flags, ONOTAK)) return reject(HIDE_ITEM_MESSAGES.cannotHide)

    // (5) 굴림 → 표시 변경.
    const succeeded = hideItemSucceeds(
      {
        class: character.class,
        level: character.level,
        dexBonus: bonusOf(effectiveStatsAt(character, now)[StatIndex.dexterity]),
      },
      deps.stealthRng(),
    )
    const changed = setItemHidden(item, succeeded)

    // (6) 관찰자 → 본인.
    notifyObservers(deps, room, characterId, flags, item.name, succeeded)
    const result: ServerEvent = { type: 'world:itemHid', succeeded }
    if (!changed) return [result]
    sendObserverRoomView(deps, room, characterId, 'hideItem')
    return [result, roomViewFor(deps, room, characterId)]
  }
}
