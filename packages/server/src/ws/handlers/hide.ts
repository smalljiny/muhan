import { StatIndex, bonusOf, type ClientCommand, type RoomNode, type ServerEvent } from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import type { EntryLogger } from '../../world/liveCharacterEntry.js'
import type { ResolveCharacterName } from '../../world/roomTargetResolvers.js'
import type { StealthRng } from '../../world/worldRng.js'
import { HIDE_DURATION_SEC, hideSucceeds, hideWaitInterval } from '../../world/stealth.js'
import { F_ISSET, PBLIND, PINVIS } from '../../world/hexFlags.js'
import { isInvisibleTo, type ResolveActorFlags } from '../../world/occupantVisibility.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { isHiddenActive, setHidden } from '../../character/personalityFlags.js'
import type { HideCooldowns } from '../hideCooldowns.js'
import type { PresenceBroadcaster } from '../presenceBroadcaster.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { pleaseWaitMessage } from '../castGates.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { makeErrorEvent } from '../serverEvent.js'

/**
 * world:hide 핸들러 의존성 seam(전역 금지 — 인자 주입). 조립은 `ws/liveWorldWiring.ts`가 맡고, 송신기·이름
 * 리졸버·presence 방송기·레지스트리·마킹은 다른 명령 deps와 **같은 인스턴스**다(#3).
 *
 * - `liveRegistry`: 라이브 캐릭터 단일 출처. 은신 변화는 새 문서를 `register`한다(불변 갱신).
 * - `resolveRoom`: by-character 방 리졸버 — 관찰자 통지·전이 방송 대상 방.
 * - `now`: 현재 절대 틱(묶음 단일 `bundle.now`, epoch 초). 핸들러가 1회만 읽는다.
 * - `stealthRng`: `mrand(1,100)` 굴림 seam(`world/worldRng.ts`).
 * - `cooldowns`: LT_HIDES 대기 저장소(비영속, D4).
 * - `sendToRoom`·`resolveCharacterName`: 관찰자 `world:hideObserved` 전송.
 * - `resolveActorFlags`: 투명 행위자의 관찰자 통지에서 관찰자 PDINVI 판정(wiring 공용 flags 리졸버).
 * - `presence`: 은신 전이(`concealed`·`revealed`) 방송.
 * - `logger`: 관찰자 전송 격리 로그.
 */
export interface HideHandlerDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  readonly now: () => number
  readonly markCharacterDirty: MarkCharacterDirty
  readonly stealthRng: StealthRng
  readonly cooldowns: HideCooldowns
  readonly resolveCharacterName: ResolveCharacterName
  readonly sendToRoom: SendToRoom
  readonly resolveActorFlags: ResolveActorFlags
  readonly presence: Pick<PresenceBroadcaster, 'broadcastVisibility'>
  readonly logger: Pick<EntryLogger, 'error'>
}

const LIVE_MISSING = '캐릭터 라이브 상태를 찾을 수 없습니다'
const ROOM_MISSING = '현재 방을 찾을 수 없습니다'

/**
 * 관찰자 통지 — 본인을 뺀 방 점유자에게 `world:hideObserved`. 이름 미해석이면 생략, 던지지 않는다.
 * 행위자가 투명(PINVIS)이면 수신자별로 판정해, 행위자가 그 관찰자에게 `isInvisibleTo`(PDINVI 없음)면 보내지
 * 않는다 — 이벤트가 이름을 싣고 그 관찰자 목록에 행위자가 없기 때문이다(스펙 §3.9, D13). 투명하지 않으면 D3대로
 * 같은 이벤트를 모두에게 보낸다. `actorFlags`는 굴림에 쓴 합성 스냅샷이다(숨어는 PINVIS를 바꾸지 않는다).
 */
function notifyObservers(
  deps: HideHandlerDeps,
  room: RoomNode,
  actorId: string,
  actorFlags: string,
  succeeded: boolean,
): void {
  const fields = { actorId, roomId: room.roomId, step: 'hideObserved' }
  isolateCall(safeLogError(deps.logger), fields, '숨어 관찰자 통지 전송 실패', () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const event: ServerEvent = {
      type: 'world:hideObserved',
      actor: { characterId: actorId, name },
      succeeded,
    }
    const exclude = new Set([actorId])
    if (!F_ISSET(actorFlags, PINVIS)) {
      deps.sendToRoom(room, event, exclude)
      return
    }
    deps.sendToRoom(
      room,
      (observerId) =>
        isInvisibleTo(actorFlags, deps.resolveActorFlags(observerId), actorId, observerId)
          ? undefined
          : event,
      exclude,
    )
  })
}

/**
 * `world:hide{id?}` 명령을 오라클 hide() 자기 은신(`command5.c:741-796`)으로 연결하는 핸들러 팩토리.
 *
 * ## 오라클 단계 대응
 *   1. 대기(LT_HIDES, `command5.c:753-763`) — `t < ltime + interval`이면 "N초동안 기다리세요."
 *      (`misc.c:734-742`, `pleaseWaitMessage`)로 거부한다. 통과하면 **굴림 전에** 대기를 소모한다 —
 *      실패한 시도도 대기를 쓴다(THIEF·ASSASSIN·RANGER 5초, 그 밖 15초).
 *   2. 클래스·전투·침묵 검사 없음 — 누구나 시도한다.
 *   3. 성공률(`command5.c:765-780`) — `world/stealth.ts` `hideSucceeds`. dex는 캐릭터 기본 스탯
 *      `stats[dexterity]`를 `bonusOf`로 바꾼다(D6, 도망 관례). 실명(PBLIND)은 클래스 식 뒤 상한 20(D7).
 *   4. 굴림(`command5.c:782-796`) — 성공이면 은신을 `now + 300`까지 켠다(D5 — 원본 만료 기준 "마지막 hide
 *      시도 + 300"과 동치). 실패면 끈다(이미 숨어 있었어도). 직전 은신이 없거나 만료면 쓰지 않는다.
 *   5. 통지 — 본인 `world:hid{succeeded}`(반환), 방 관찰자 `world:hideObserved{succeeded}`.
 *      D3: 원본은 성공해도 방에 알린다(as-shipped, `command5.c:785`·`:790` `broadcast_rom`). 이미 숨은 상태에서
 *      다시 시도해도 원본처럼 `world:hideObserved`(이름 포함)를 보낸다 — 숨은 사람의 존재·이름이 그 방에 드러나는
 *      의도적 노출이다(원본 우선, PHIDDN 여부로 거르지 않는다). 투명(PINVIS) 행위자는 감지(PDINVI) 없는 관찰자에게
 *      보내지 않는다 — 원본은 `%M`을 "누군가"로 가리지만(`misc.c:138-140`) 포트는 노출만 막는다(D13). 점유자 목록 변화는 presence `concealed`(비은신 →
 *      성공)·`revealed`(활성 은신 → 실패)가 맡는다. 전이 방송은 레지스트리 교체 **뒤**다 — 방송기가 flags를
 *      레지스트리에서 다시 합성한다.
 *
 * D4: 대기는 비영속(`ws/hideCooldowns.ts`)이고 은신 만료는 영속 `hidden.until`이 맡는다.
 * D2: 물건 숨기기(`숨겨 <물건>`, `command5.c:798-834`)는 옮기지 않는다 — 명령은 인자가 없다.
 *
 * 반환:
 *   - 시도 → `[world:hid{succeeded}]`(상태 이벤트라 correlationId 없음).
 *   - 대기 중 → `error{rule_rejected, pleaseWaitMessage}`(id 있으면 correlationId 반향).
 *   - 라이브 미등록·방 미해석 → `error{internal}`(대기를 소모하지 않는다).
 */
export function createHideHandler(deps: HideHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // (1) defensive narrow — 라우터는 world:hide에만 이 핸들러를 연결한다.
    if (command.type !== 'world:hide') return undefined

    // (2) 시각 1회 → 라이브 조회 → 방 해석.
    const now = deps.now()
    const characterId = actor.characterId
    const live = deps.liveRegistry.get(characterId)
    if (live === undefined) return makeErrorEvent('internal', LIVE_MISSING, command.id)
    const room = deps.resolveRoom(characterId)
    if (room === undefined) return makeErrorEvent('internal', ROOM_MISSING, command.id)

    // (3) 대기 검사 → 굴림 전 대기 소모.
    const { character } = live
    const wait = deps.cooldowns.remaining(characterId, now)
    if (wait > 0) return makeErrorEvent('rule_rejected', pleaseWaitMessage(wait), command.id)
    deps.cooldowns.consume(characterId, now, hideWaitInterval(character.class))

    // (4) flags 1회 합성(PBLIND·PHIDDN 같은 시점) → 굴림.
    const flags = composeCharacterFlags(character, now)
    const wasHidden = isHiddenActive(character, now)
    const succeeded = hideSucceeds(
      {
        class: character.class,
        level: character.level,
        dexBonus: bonusOf(character.stats[StatIndex.dexterity]),
        blind: F_ISSET(flags, PBLIND),
      },
      deps.stealthRng(),
    )

    // (5) 상태 변화 — 실패이면서 직전 비은신(null·만료)이면 쓸 것이 없다.
    if (succeeded || wasHidden) {
      const updated = setHidden(character, succeeded ? now + HIDE_DURATION_SEC : null)
      deps.liveRegistry.register({ ...live, character: updated })
      deps.markCharacterDirty(characterId, updated)
    }

    // (6) 관찰자 통지(D3) → 은신 전이 방송. 통지는 직전 은신 여부와 무관하다 — 이미 숨은 채 재시도해도 원본처럼
    //     방에 알린다(의도적 노출, D3).
    notifyObservers(deps, room, characterId, flags, succeeded)
    if (succeeded && !wasHidden)
      deps.presence.broadcastVisibility(room, { characterId }, 'concealed')
    if (!succeeded && wasHidden)
      deps.presence.broadcastVisibility(room, { characterId }, 'revealed')

    return [{ type: 'world:hid', succeeded }]
  }
}
