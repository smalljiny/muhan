import type { ClientCommand, CreatureInstance, RoomNode, ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { F_ISSET, PBLIND } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import {
  PEEK_STEAL_CLASS,
  PEEK_STEAL_TEXT,
  PEEK_WAIT_SEC,
  canPeekOrSteal,
  isPeekProtected,
  listPeekItems,
  peekChance,
  peekNoticeChance,
  targetIsMale,
} from '../../world/peekSteal.js'
import type { ActorContext } from '../actorContext.js'
import { pleaseWaitMessage } from '../castGates.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { broadcastToObservers } from '../observerBroadcast.js'
import type { PeekStealHandlerDeps } from '../peekStealDeps.js'
import type { CommandHandler } from '../router.js'
import { makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope } from './itemHandlerCommon.js'

// 라우터가 핸들러 import 한 줄로 묶음 타입까지 받도록 다시 내보낸다(searchTrack 선례).
export type { PeekStealHandlerDeps } from '../peekStealDeps.js'

/** 엿봐 대상 — 방 몬스터 또는 방 사람(라이브 엔트리). */
type PeekTarget =
  | { readonly kind: 'creature'; readonly creature: CreatureInstance }
  | { readonly kind: 'player'; readonly id: string; readonly live: LiveCharacter }

/** 이름 해석 — 방 뷰와 같은 리졸버, 미해석이면 라이브 문서 이름으로 폴백한다(이벤트 이름은 빈 문자열 불가). */
function nameOf(deps: PeekStealHandlerDeps, live: LiveCharacter): string {
  const name = deps.resolveCharacterName(live.character._id)
  return name === undefined || name === '' ? live.character.name : name
}

/**
 * 들킴 통지(command4.c:1011-1015) — 사람 대상에게 `world:peekNoticed`(대상이 본인이면 돌려주어 본인 응답에 싣는다),
 * 행위자·대상을 뺀 방에 `world:peekObserved`. 대상 송신은 격리하고, 관찰자 송신은 `broadcastToObservers`가
 * 격리·투명 필터(행위자, 사람 대상)를 맡는다(D12).
 */
function notifyNoticed(
  deps: PeekStealHandlerDeps,
  room: RoomNode,
  actor: LiveCharacter,
  target: PeekTarget,
): ServerEvent[] {
  const actorId = actor.character._id
  const noticed: ServerEvent = {
    type: 'world:peekNoticed',
    actor: { characterId: actorId, name: nameOf(deps, actor) },
  }
  const toSelf: ServerEvent[] = []
  if (target.kind === 'player') {
    if (target.id === actorId) {
      toSelf.push(noticed)
    } else {
      const targetId = target.id
      isolateCall(
        safeLogError(deps.logger),
        { actorId, targetId, step: 'peekNoticed' },
        '엿봐 대상 통지 전송 실패 — 건너뛴다',
        () => deps.sendToCharacter(targetId, noticed),
      )
    }
  }
  const targetName = target.kind === 'player' ? nameOf(deps, target.live) : target.creature.name
  const subject = target.kind === 'player' ? [target.id] : []
  broadcastToObservers(deps, room, actorId, {
    observed: (actorName) => ({
      type: 'world:peekObserved',
      actor: { characterId: actorId, name: actorName },
      targetName,
      targetKind: target.kind,
    }),
    killed: false,
    logFields: { actorId, step: 'peekObserved' },
    alsoExclude: subject,
    subjectIds: subject,
  })
  return toSelf
}

/**
 * `world:peek{target, ordinal?, id?}`를 원본 peek(command4.c:940-1028)으로 잇는 핸들러 팩토리(스펙 §3.2).
 *
 * ## 단계(원본 순서)
 *   0. `now` 1회, 라이브·방 해석(없으면 `error{internal}`, 부수효과 없음). 행위자 flags 1회 합성.
 *   1. 직업(:959-962) → 2. 실명(:964-969) — 대상 해석보다 먼저다.
 *   3. 대상(:971-983) — 몬스터 → 사람(본인 허용). 없으면 P4 문구. 사람의 라이브 엔트리가 없으면 `error{internal}`.
 *   4. 대기(:985-991) → 5. 대기 기록(:993-994) — 굴림·보호 검사 **전**이다.
 *   6. 보호 비트(:996-999) — 대상 flags(몬스터 `creature.flags`, 사람 합성 flags)로 판정한다(D7).
 *   7. 성공 굴림(:1001-1007) — 넘으면 `world:peeked{failed}`.
 *   8. 들킴 굴림(:1009-1016) — **늘** 굴린다(CARETAKER 이상도 소비). 들키면 대상·관찰자에게 알린다.
 *   9. 목록(:1018-1024) — 대상 미착용 소지품의 보이는 이름을 소지 순서대로.
 *
 * 은신·투명을 풀지 않고, 상태·마킹을 바꾸지 않는다.
 */
export function createPeekHandler(deps: PeekStealHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    if (command.type !== 'world:peek') return undefined
    const reject = (message: string) => makeErrorEvent('rule_rejected', message, command.id)

    // (0) 시각 1회 → 라이브·방 → flags 1회.
    const now = deps.now()
    const characterId = actor.characterId
    const scope = resolveLiveScope(deps, characterId, command.id)
    if (!scope.ok) return scope.error
    const { live, room } = scope
    const { character } = live
    const flags = composeCharacterFlags(character, now)

    // (1) 직업 → (2) 실명.
    if (!canPeekOrSteal(character.class)) return reject(PEEK_STEAL_TEXT.peekClass)
    if (F_ISSET(flags, PBLIND)) return reject(PEEK_STEAL_TEXT.peekBlind)

    // (3) 대상 — 몬스터 → 사람.
    let target: PeekTarget
    const creature = deps.resolveRoomCreature(room, command.target, flags, command.ordinal)
    if (creature !== undefined) {
      target = { kind: 'creature', creature }
    } else {
      const observer = { characterId, flags }
      const targetId = deps.resolveRoomPlayer(room, command.target, observer, command.ordinal)
      if (targetId === undefined) return reject(PEEK_STEAL_TEXT.peekNotFound)
      const targetLive = deps.liveRegistry.get(targetId)
      if (targetLive === undefined) {
        return makeErrorEvent('internal', '대상 라이브 상태를 찾을 수 없습니다', command.id)
      }
      target = { kind: 'player', id: targetId, live: targetLive }
    }

    // (4) 대기 → (5) 대기 기록.
    const wait = deps.peekCooldowns.remaining(characterId, now)
    if (wait > 0) return reject(pleaseWaitMessage(wait))
    deps.peekCooldowns.consume(characterId, now, PEEK_WAIT_SEC)

    // (6) 보호 비트 — 사람 대상도 몬스터 비트 번호로 읽는다(D7).
    const targetFlags =
      target.kind === 'creature' ? target.creature.flags : deps.resolveActorFlags(target.id)
    if (isPeekProtected(targetFlags, character.class)) return reject(PEEK_STEAL_TEXT.peekProtected)

    // (7) 성공 굴림.
    const targetLevel =
      target.kind === 'creature' ? target.creature.level : target.live.character.level
    const chance = peekChance({ level: character.level, targetLevel, class: character.class })
    if (deps.rng(1, 100) > chance) {
      return [{ type: 'world:peeked', outcome: 'failed', targetMale: null, items: [] }]
    }

    // (8) 들킴 굴림 — `&&` 왼쪽이 굴림이라 CARETAKER 이상도 소비한다.
    const noticed =
      deps.rng(1, 100) > peekNoticeChance(character.level) &&
      character.class < PEEK_STEAL_CLASS.CARETAKER
    const lead = noticed ? notifyNoticed(deps, room, live, target) : []

    // (9) 목록.
    const items =
      target.kind === 'creature'
        ? target.creature.inventory
        : target.live.inventory.filter((object) => !object.equipped)
    const targetMale = targetIsMale(
      target.kind === 'creature'
        ? { kind: 'creature', flags: target.creature.flags }
        : { kind: 'player', gender: target.live.character.gender ?? 0 },
    )
    return [
      ...lead,
      { type: 'world:peeked', outcome: 'seen', targetMale, items: listPeekItems(items, flags) },
    ]
  }
}
