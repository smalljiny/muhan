import {
  TITLE_DESCRIPTION_TEXT,
  type Character,
  type ClientCommand,
  type ServerEvent,
} from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { OptionsHandlerDeps } from './options.js'
import {
  clearTitle,
  emittedDescription,
  emittedTitle,
  setDescription,
  setTitle,
} from '../../character/titleDescription.js'
import { makeErrorEvent } from '../serverEvent.js'

/**
 * 칭호·칭호삭제·묘사 명령 핸들러(title-description-commands 스펙 §3.5).
 *
 * ## 오라클 대응
 *   - `칭호` 무인자(alias.c:329-334): 지금 칭호를 돌려준다. 칭호가 없으면 `title: null`이고, 직업·레벨 칭호는
 *     클라이언트가 그린다.
 *   - `칭호`(alias.c:339-345): 받은 원문을 그대로 저장한다. 길이·금지 문자는 와이어 스키마가 막는다.
 *   - `칭호삭제`(alias.c:359-368): 칭호가 없으면 원문으로 거부하고, 있으면 지운다.
 *   - `묘사`(command12.c:480-496): 빈 몸통은 지우기다. 이미 지운 묘사를 또 지워도 원본처럼 확정한다.
 *
 * ## 확정
 * 새 문서를 라이브 `register` → `markCharacterDirty` 1회 순서로 확정한다(설정 명령 선례). 보기와 거부는 상태를
 * 바꾸지 않는다. 원본에 방 통지가 없어 결과는 본인에게만 1건 간다(D12).
 */

const LIVE_MISSING = '캐릭터 라이브 상태를 찾을 수 없습니다'

type TitleChange = Extract<ServerEvent, { type: 'character:title' }>['change']

function titleEvent(change: TitleChange, c: Character): ServerEvent {
  return {
    type: 'character:title',
    change,
    name: c.name,
    class: c.class,
    level: c.level,
    title: emittedTitle(c) ?? null,
  }
}

/** 갱신한 캐릭터를 새 라이브 엔트리로 register한 뒤 1회 마킹한다. */
function commit(deps: OptionsHandlerDeps, live: LiveCharacter, updated: Character): void {
  deps.liveRegistry.register({ ...live, character: updated })
  deps.markCharacterDirty(updated._id, updated)
}

/** 네 명령을 한 핸들러가 `command.type`으로 나눠 처리한다. deps는 설정 명령과 같다. */
export function createTitleDescriptionHandler(deps: OptionsHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // defensive narrow — 라우터는 아래 네 type에만 이 핸들러를 연결한다.
    if (
      command.type !== 'character:showTitle' &&
      command.type !== 'character:setTitle' &&
      command.type !== 'character:clearTitle' &&
      command.type !== 'character:setDescription'
    ) {
      return undefined
    }
    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) return makeErrorEvent('internal', LIVE_MISSING, command.id)

    switch (command.type) {
      case 'character:showTitle':
        return [titleEvent('current', live.character)]
      case 'character:setTitle': {
        const updated = setTitle(live.character, command.title)
        commit(deps, live, updated)
        return [titleEvent('set', updated)]
      }
      case 'character:clearTitle': {
        const result = clearTitle(live.character)
        if (!result.ok) {
          return makeErrorEvent('rule_rejected', TITLE_DESCRIPTION_TEXT.titleNotSet, command.id)
        }
        commit(deps, live, result.character)
        return [titleEvent('cleared', result.character)]
      }
      case 'character:setDescription': {
        const updated = setDescription(live.character, command.description)
        commit(deps, live, updated)
        return [{ type: 'character:described', description: emittedDescription(updated) }]
      }
    }
  }
}
