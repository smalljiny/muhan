import { StatIndex, bonusOf, effectiveStatsAt, type ClientCommand, type ServerEvent } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { F_ISSET, PBLIND } from '../../world/hexFlags.js'
import { SEARCH_TRACK_TEXT, canTrack, trackChance, trackInterval } from '../../world/searchTrack.js'
import type { ActorContext } from '../actorContext.js'
import { pleaseWaitMessage } from '../castGates.js'
import type { CommandHandler } from '../router.js'
import type { SearchTrackHandlerDeps } from '../searchTrackDeps.js'
import { notifySearchTrackObservers } from '../searchTrackObservers.js'
import { makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope } from './itemHandlerCommon.js'

/**
 * `world:track{id?}`를 오라클 track(command4.c:881-930)으로 잇는 핸들러 팩토리(스펙 §3.4).
 *
 * ## 단계(오라클 순서)
 *   0. 라이브 엔트리·방 해석(없으면 `error{internal}`, 부수효과 없음). `now` 1회.
 *   1. 직업(:890-893) — `canTrack` 아니면 거부. 부수효과 없음.
 *   2. 은신 해제(:895) — **대기 검사 전**이라 대기 거부여도 은신이 풀린다(검색과 반대, D5).
 *   3. 대기(:897-903) — 남았으면 `pleaseWaitMessage`로 거부.
 *   4. 대기 기록(:905-906) — `5 - bonus[민첩]`. 0 이하면 다음 시도에 대기가 없다.
 *   5. 실명(:908-911) — 은신 해제 뒤 엔트리로 합성한 flags의 PBLIND. 대기 기록·은신 해제는 남는다.
 *   6. 굴림(:912-917) — `rng(1,100) > trackChance`면 `failed`.
 *   7. 흔적(:919-922) — `room.track ?? ''`이 비면 `none`.
 *   8. 성공(:924-926) — 관찰자 통지 뒤 본인 `found{direction: room.track}`.
 *
 * 방 흔적은 읽기만 한다.
 */
export function createTrackHandler(deps: SearchTrackHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    if (command.type !== 'world:track') return undefined

    // (0) 시각 1회 → 라이브·방.
    const now = deps.now()
    const characterId = actor.characterId
    const scope = resolveLiveScope(deps, characterId, command.id)
    if (!scope.ok) return scope.error
    const { room } = scope
    const character = scope.live.character

    // (1) 직업.
    if (!canTrack(character.class)) {
      return makeErrorEvent('rule_rejected', SEARCH_TRACK_TEXT.notRanger, command.id)
    }

    // (2) 은신 해제 → (3) 대기 → (4) 대기 기록.
    deps.releaseStealth(characterId)
    const wait = deps.trackCooldowns.remaining(characterId, now)
    if (wait > 0) return makeErrorEvent('rule_rejected', pleaseWaitMessage(wait), command.id)
    const dexBonus = bonusOf(effectiveStatsAt(character, now)[StatIndex.dexterity])
    deps.trackCooldowns.consume(characterId, now, trackInterval(dexBonus))

    // (5) 실명 — 은신 해제 뒤 엔트리로 합성한다.
    const released = deps.liveRegistry.get(characterId)?.character ?? character
    const flags = composeCharacterFlags(released, now)
    if (F_ISSET(flags, PBLIND)) {
      return makeErrorEvent('rule_rejected', SEARCH_TRACK_TEXT.blindTrack, command.id)
    }

    // (6) 굴림 → (7) 흔적.
    if (deps.rng(1, 100) > trackChance({ level: character.level, dexBonus })) {
      return [{ type: 'world:tracked', outcome: 'failed', direction: null }]
    }
    const direction = room.track ?? ''
    if (direction === '') return [{ type: 'world:tracked', outcome: 'none', direction: null }]

    // (8) 관찰자 → 본인.
    // 관찰자 통지(command4.c:926)는 성공 때만이다.
    notifySearchTrackObservers(
      deps,
      room,
      characterId,
      flags,
      { step: 'trackObserved', message: '추적 관찰자 통지 전송 실패' },
      (observed) => ({ type: 'world:trackObserved', actor: observed }),
    )
    return [{ type: 'world:tracked', outcome: 'found', direction }]
  }
}
