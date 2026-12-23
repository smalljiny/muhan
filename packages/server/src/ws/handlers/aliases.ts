import {
  ALIAS_LINE_MAX_BYTES,
  ALIAS_MAX_COUNT,
  ALIAS_TEXT,
  legacyByteWidth,
  stripForbiddenNameChars,
  type AliasEntry,
  type Character,
  type ClientCommand,
  type ServerEvent,
} from 'shared'
import type { CommandHandler } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { OptionsHandlerDeps } from './options.js'
import { makeErrorEvent } from '../serverEvent.js'

/**
 * 줄임말 명령 핸들러 — `alias:list`·`alias:define`·`alias:delete`(command-aliases 스펙 §3.3, D4·D6·D14·D20).
 *
 * ## 오라클 대응 (`alias.c:153-228` ply_aliases, `:133-151` add_alias)
 *   - 목록(:162-172): 표 전체를 `alias:table{reason:'list'}`로 돌려준다. 빈 표 문구("설정된 줄임말이 없습니다.")와
 *     `%-14s` 행 모양은 클라이언트 표시 몫이다. 진입·재개 동기화(`purpose:'sync'`)는 같은 표를 `reason:'sync'`로 싣는다.
 *   - 삭제(:177-192): 같은 이름 항목을 지우고 뒤 항목을 당긴다(순서 유지). 정확히 같은 이름이 없으면 이름 금지
 *     문자를 지운 이름이 같은 첫 항목을 지운다(포트 확장, stored-name-rule-gaps 스펙 §3.2). 그래도 없으면 "그
 *     이름으로 설정된 줄임말이 없습니다."(:191).
 *   - 정의(:194-227): `~!`(:196)·이름 14바이트(:200)는 클라이언트 로컬 거부와 스키마가 맡는다(D6). 핸들러는 원본
 *     순서대로 중복(:204-208) → "이름 본문" 70바이트(:211-214) → 50개(add_alias :138-141)를 판정하고, 통과하면
 *     끝에 붙인다(:144-148). 원본 cut_command는 "명령어 이름 본문" 길이를 재지만, 포트는 와이어로 받은 이름과
 *     본문의 원본 바이트 폭에 구분 공백 1을 더해 잰다.
 *
 * ## 확정 (D14·D20)
 * 원본은 정의·삭제마다 `save_alias`로 파일을 즉시 썼다(:186·:227). 포트는 다른 모든 문서 쓰기와 같은 write-behind를
 * 따른다 — 새 배열을 담은 새 문서를 라이브 `register` → `markCharacterDirty` 1회 순서로 확정한다(options 선례).
 * 라이브 배열은 늘 새 배열로 바꾸고 제자리에서 고치지 않는다. 모두 지우면 키를 지우지 않고 `[]`를 저장한다.
 *
 * 반환(상태 이벤트라 correlationId 없음): 성공은 `[alias:table{reason, entries}]`, 원문 거부는
 * `error{rule_rejected}`(id 있으면 correlationId 반향), 라이브 미등록은 `error{internal}`이고 확정하지 않는다.
 */

const LIVE_MISSING = '캐릭터 라이브 상태를 찾을 수 없습니다'

type AliasTableReason = Extract<ServerEvent, { type: 'alias:table' }>['reason']

function tableEvent(reason: AliasTableReason, entries: readonly AliasEntry[]): ServerEvent[] {
  return [{ type: 'alias:table', reason, entries: [...entries] }]
}

/** 새 표를 담은 문서를 새 라이브 엔트리로 register한 뒤 1회 마킹한다. */
function commit(deps: OptionsHandlerDeps, live: LiveCharacter, aliases: AliasEntry[]): void {
  const updated: Character = { ...live.character, aliases }
  deps.liveRegistry.register({ ...live, character: updated })
  deps.markCharacterDirty(updated._id, updated)
}

/** 원본 정의 판정 — 거부 문구 또는 통과(undefined). 순서: 중복 → 70바이트 → 50개. */
function defineRejection(table: readonly AliasEntry[], entry: AliasEntry): string | undefined {
  if (table.some((e) => e.name === entry.name)) return ALIAS_TEXT.duplicate
  if (legacyByteWidth(entry.name) + 1 + legacyByteWidth(entry.body) > ALIAS_LINE_MAX_BYTES) {
    return ALIAS_TEXT.lineTooLong
  }
  if (table.length >= ALIAS_MAX_COUNT) return ALIAS_TEXT.full
  return undefined
}

/**
 * 지울 항목의 위치(없으면 -1). 이름이 정확히 같은 항목이 먼저고, 없으면 이름 금지 문자를 지운 이름이 같은 첫
 * 항목이다. 금지 문자뿐인 요청은 보이는 글자가 없으므로 정확히 같은 항목만 찾는다.
 */
function findDeleteIndex(table: readonly AliasEntry[], name: string): number {
  const exact = table.findIndex((e) => e.name === name)
  if (exact >= 0) return exact
  const visible = stripForbiddenNameChars(name)
  if (visible === '') return -1
  return table.findIndex((e) => stripForbiddenNameChars(e.name) === visible)
}

/** 세 줄임말 명령을 한 핸들러가 `command.type`으로 나눠 처리한다. deps는 설정 명령과 같다(D20). */
export function createAliasHandler(deps: OptionsHandlerDeps): CommandHandler {
  return (
    command: ClientCommand,
    actor: ActorContext,
  ): ServerEvent | readonly ServerEvent[] | undefined => {
    // defensive narrow — 라우터는 alias:* 세 type에만 이 핸들러를 연결한다.
    if (
      command.type !== 'alias:list' &&
      command.type !== 'alias:define' &&
      command.type !== 'alias:delete'
    ) {
      return undefined
    }
    const live = deps.liveRegistry.get(actor.characterId)
    if (live === undefined) return makeErrorEvent('internal', LIVE_MISSING, command.id)
    // 키 부재는 빈 표다.
    const table = live.character.aliases ?? []

    switch (command.type) {
      case 'alias:list':
        return tableEvent(command.purpose === 'sync' ? 'sync' : 'list', table)
      case 'alias:define': {
        const entry: AliasEntry = { name: command.name, body: command.body }
        const rejection = defineRejection(table, entry)
        if (rejection !== undefined) return makeErrorEvent('rule_rejected', rejection, command.id)
        const next = [...table, entry]
        commit(deps, live, next)
        return tableEvent('set', next)
      }
      case 'alias:delete': {
        const index = findDeleteIndex(table, command.name)
        if (index < 0) return makeErrorEvent('rule_rejected', ALIAS_TEXT.notFound, command.id)
        const next = table.filter((_, i) => i !== index)
        commit(deps, live, next)
        return tableEvent('deleted', next)
      }
    }
  }
}
