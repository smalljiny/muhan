import {
  StatIndex,
  bonusOf,
  effectiveStatsAt,
  type ClientCommand,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { F_ISSET, PBLIND, PDINVI } from '../../world/hexFlags.js'
import { MOVE_GATE_MALE } from '../../world/moveGates.js'
import { orderOccupants } from '../../world/nameOrder.js'
import { collectSearchFinds, searchChance, searchInterval } from '../../world/searchTrack.js'
import type { ActorContext } from '../actorContext.js'
import { pleaseWaitMessage } from '../castGates.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorObservedForFlags } from '../observerBroadcast.js'
import type { CommandHandler } from '../router.js'
import type { SearchTrackHandlerDeps } from '../searchTrackDeps.js'
import { makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope } from './itemHandlerCommon.js'

// 라우터가 핸들러 import 한 줄로 묶음 타입까지 받도록 다시 내보낸다(플랜 T5.4).
export type { SearchTrackHandlerDeps } from '../searchTrackDeps.js'

/**
 * 방 점유자를 원본 `first_ply` 순서로 읽는다 — `orderOccupants`(방 뷰와 같은 순서). 이름이 해석되지 않는 id는
 * 라이브에 없는 id라 flags가 비어 굴림 후보가 아니므로 빠져도 굴림 수·결과가 같다.
 */
function searchOccupants(deps: SearchTrackHandlerDeps, room: RoomNode): string[] {
  return orderOccupants(room.occupants, deps.resolveCharacterName).map(
    (occupant) => occupant.characterId,
  )
}

/** 관찰 이벤트의 행위자 표기(`occupantRef`). */
type ObservedActor = { readonly characterId: string; readonly name: string }

/**
 * 검색·추적 공용 관찰자 통지 — 본인을 뺀 방 전원에게 `build(actor)` 이벤트를 보낸다. 행위자가 투명하면 PDINVI
 * 없는 관찰자를 건너뛴다(D11, `hide.ts` 선례). 이름 미해석이면 보내지 않고, 송신 실패는 격리한다.
 */
export function notifySearchTrackObservers(
  deps: SearchTrackHandlerDeps,
  room: RoomNode,
  actorId: string,
  actorFlags: string,
  log: { readonly step: string; readonly message: string },
  build: (actor: ObservedActor) => ServerEvent,
): void {
  const logFields = { actorId, roomId: room.roomId, step: log.step }
  isolateCall(safeLogError(deps.logger), logFields, log.message, () => {
    const name = deps.resolveCharacterName(actorId)
    if (name === undefined || name === '') return
    const event = build({ characterId: actorId, name })
    deps.sendToRoom(
      room,
      actorObservedForFlags(deps.resolveActorFlags, event, actorId, actorFlags),
      new Set([actorId]),
    )
  })
}

/**
 * `world:search{id?}`를 오라클 search(command5.c:549-641)로 잇는 핸들러 팩토리(스펙 §3.3).
 *
 * ## 단계(오라클 순서, D5)
 *   0. 라이브 엔트리·방 해석(없으면 `error{internal}`, 부수효과 없음). `now` 1회, flags 1회 합성.
 *   1. 확률(:563-573) — `searchChance`. 신앙심은 `now` 시각 유효 능력치의 `bonusOf`다. 부수효과 없음.
 *   2. 대기(:575-581) — 남았으면 `pleaseWaitMessage`로 거부. **은신 해제 전**이라 은신이 유지된다.
 *   3. 은신 해제(:583) — `releaseStealth`.
 *   4. 대기 기록(:585-589) — 포졸 3초, 그 밖 7초.
 *   5. 후보 굴림(:591-631) — 출구 → 바닥 물건 → 사람 → 몬스터, 후보마다 가시성 검사 전에 `rng(1,100)` 1회.
 *   6. 관찰자 통지(:633-637).
 *   7. 본인 `[world:searched{finds}]`(빈 배열이면 클라이언트가 "아무것도 찾지 못했습니다"를 그린다).
 *
 * 찾은 결과는 출력뿐이다 — 방·대상의 플래그와 은신을 바꾸지 않고, 찾아진 사람에게 따로 알리지 않는다(D8).
 */
export function createSearchHandler(deps: SearchTrackHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    if (command.type !== 'world:search') return undefined

    // (0) 시각 1회 → 라이브·방 → flags 1회.
    const now = deps.now()
    const characterId = actor.characterId
    const scope = resolveLiveScope(deps, characterId, command.id)
    if (!scope.ok) return scope.error
    const { live, room } = scope
    const { character } = live
    const flags = composeCharacterFlags(character, now)

    // (1) 확률 — 순수 계산.
    const chance = searchChance({
      class: character.class,
      level: character.level,
      pietyBonus: bonusOf(effectiveStatsAt(character, now)[StatIndex.piety]),
      blind: F_ISSET(flags, PBLIND),
    })

    // (2) 대기 → (3) 은신 해제 → (4) 대기 기록.
    const wait = deps.searchCooldowns.remaining(characterId, now)
    if (wait > 0) return makeErrorEvent('rule_rejected', pleaseWaitMessage(wait), command.id)
    deps.releaseStealth(characterId)
    deps.searchCooldowns.consume(characterId, now, searchInterval(character.class))

    // (5) 후보 굴림.
    const finds = collectSearchFinds(
      {
        exits: room.exits,
        items: room.items,
        creatures: room.creatures,
        occupants: searchOccupants(deps, room),
        searcherId: characterId,
        seesInvisible: F_ISSET(flags, PDINVI),
        chance,
        resolveFlags: deps.resolveActorFlags,
        resolveName: deps.resolveCharacterName,
      },
      () => deps.rng(1, 100),
    )

    // (6) 관찰자 → (7) 본인.
    // 원본의 방 알림 두 줄("주변을 샅샅이 뒤져봅니다"·"뭘 발견한것 같군요!")을 `found` 하나로 합친다(D3).
    notifySearchTrackObservers(
      deps,
      room,
      characterId,
      flags,
      { step: 'searchObserved', message: '검색 관찰자 통지 전송 실패' },
      (observed) => ({
        type: 'world:searchObserved',
        actor: observed,
        found: finds.length > 0,
        actorMale: character.gender === MOVE_GATE_MALE,
      }),
    )
    return [{ type: 'world:searched', finds }]
  }
}
