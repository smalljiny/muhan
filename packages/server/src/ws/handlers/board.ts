import { BOARD_TEXT, type ClientCommand, type RoomNode, type ServerEvent } from 'shared'
import { BankLaneFullError, type BankLaneTask } from '../../bank/bankLane.js'
import {
  checkBoardType,
  checkDeleteUsage,
  findBoardItem,
  type BoardObject,
  isDm,
  resolveBoard,
} from '../../board/boardGates.js'
import {
  deleteBoardPost,
  listBoard,
  normalizeBoardName,
  postBoard,
  readBoardPost,
  type BoardServiceResult,
} from '../../board/boardService.js'
import type { ActorContext } from '../actorContext.js'
import type { BoardHandlerDeps } from '../boardDeps.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { actorObservedFor } from '../observerBroadcast.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 게시판 명령 핸들러 — `board:list`·`board:compose`·`board:post`·`board:read`·`board:delete`
 * (room-bulletin-boards 스펙 §3.3, 계획 Story 5·"스펙과 다르게 판단한 점" 4·5·11).
 *
 * ## 동기 단계와 레인(`ws/handlers/mail.ts` 구조: prepare → settle → submit)
 * - 쓰기 시작은 저장소가 필요 없어 레인을 타지 않고 동기로 답한다(찾기 → 관찰자 통지 → type 검사).
 * - 나머지는 레인이 비어 있으면 동기 게이트를 그 자리에서 돌린다. 거부는 반환값 `error{rule_rejected}`이고,
 *   통과하면 저장소 단계를 레인에 넣고 `undefined`를 돌려준다 — 결과는 정착 시점 `sendToCharacter`다.
 * - 레인이 바쁘면 **동기 단계째로** 대기열에 넣고 차례에 그때 상태로 다시 판정한다(거부도 `sendToCharacter`).
 *   차례에 라이브가 없으면 아무것도 하지 않는다. 대기열이 차면 `BOARD_TEXT.busy`를 동기로 돌려준다.
 *
 * ## 관찰자 통지
 * 행위자를 뺀 같은 방 점유자에게 `board:observed`를 `actorObservedFor`로 보낸다(투명 행위자는 감지 못 하는
 * 관찰자에게 보내지 않는다). 행위자 이름은 송출 정규화(`normalizeBoardName`)를 거치고, 비면 생략한다.
 * 송신 실패는 로그만 남기고 본인 응답을 막지 않는다.
 *
 * 저장소 오류는 error 로그 + `error{internal}`로 답한다. 로그에는 글 제목·본문을 넣지 않는다.
 * 라우터 모듈을 import하지 않는다(순환 방지).
 */

type BoardCommand = Extract<ClientCommand, { type: `board:${string}` }>

/** 저장소를 처리할 수 없을 때의 내부 오류 문구. */
export const BOARD_INTERNAL_MESSAGE = '게시판 일을 처리할 수 없습니다'

/** 목록 경로의 장면 — 명령을 친 캐릭터와 그가 있는 방. */
export interface BoardScene {
  readonly characterId: string
  readonly room: RoomNode
}

type StoreRun = () => Promise<BoardServiceResult>

/** 동기 단계 결과 — 거부 이벤트, 동기 응답(쓰기 시작), 또는 레인에서 돌릴 저장소 단계. */
type BoardPrepared =
  | { readonly kind: 'run'; readonly run: StoreRun }
  | { readonly kind: 'reply'; readonly event: ServerEvent }

function isBoardCommand(command: ClientCommand): command is BoardCommand {
  return command.type.startsWith('board:')
}

function reply(event: ServerEvent): BoardPrepared {
  return { kind: 'reply', event }
}

function rejected(message: string, commandId: string | undefined): BoardPrepared {
  return reply(ruleRejected(message, commandId))
}

/** 관찰자 통지 — 행위자 제외 같은 방, 투명 필터, 이름 정규화 뒤 비면 생략, 송신 실패는 로그만. */
function notifyObservers(
  deps: BoardHandlerDeps,
  scene: BoardScene,
  action: Extract<ServerEvent, { type: 'board:observed' }>['action'],
): void {
  const { characterId, room } = scene
  const fields = { actorId: characterId, roomId: room.roomId, step: 'boardObserved', action }
  isolateCall(safeLogError(deps.logger), fields, '게시판 관찰자 통지 전송 실패', () => {
    const actor = normalizeBoardName(deps.resolveCharacterName(characterId) ?? '')
    if (actor === '') return
    const event: ServerEvent = { type: 'board:observed', actor, action }
    deps.sendToRoom(
      room,
      actorObservedFor(deps.resolveActorFlags, event, characterId),
      new Set([characterId]),
    )
  })
}

/** 목록 동기 단계 — 관찰자 통지 → type 검사(board.c:105-117). 물건은 이미 찾았다. */
function prepareListing(
  deps: BoardHandlerDeps,
  scene: BoardScene,
  item: BoardObject,
  commandId: string | undefined,
  actorIsDm: boolean,
  notify = true,
): BoardPrepared {
  if (notify) notifyObservers(deps, scene, 'list')
  const typed = checkBoardType(item)
  if (!typed.ok) return rejected(typed.message, commandId)
  return { kind: 'run', run: () => listBoard(deps.store, typed.board, { isDm: actorIsDm }) }
}

/** 동기 단계 — 라이브·방을 읽어 게이트를 보고, 통과하면 저장소 단계를 만든다. */
function prepare(
  deps: BoardHandlerDeps,
  command: BoardCommand,
  characterId: string,
): BoardPrepared {
  const live = deps.liveRegistry.get(characterId)
  const room = deps.resolveRoom(characterId)
  if (live === undefined || room === undefined) return reply(internalError(command.id))
  const scene: BoardScene = { characterId, room }
  const flags = deps.resolveActorFlags(characterId)
  const actorIsDm = isDm(live.character.class)
  const actor = { id: characterId, name: live.character.name, isDm: actorIsDm }
  const { store } = deps
  switch (command.type) {
    case 'board:list': {
      const found = findBoardItem(room, flags, { requireSpecial: false })
      if (!found.ok) return rejected(found.message, command.id)
      return prepareListing(deps, scene, found.item, command.id, actorIsDm)
    }
    case 'board:compose': {
      const found = findBoardItem(room, flags, { requireSpecial: false })
      if (!found.ok) return rejected(found.message, command.id)
      notifyObservers(deps, scene, 'write')
      const typed = checkBoardType(found.item)
      if (!typed.ok) return rejected(typed.message, command.id)
      return reply({ type: 'board:composing' })
    }
    case 'board:post': {
      // 쓰는 동안 이동했을 수 있다 — 다시 해석하고, 실패면 초안은 버린다(OQ2).
      const resolved = resolveBoard(room, flags, { requireSpecial: false })
      if (!resolved.ok) return rejected(resolved.message, command.id)
      const draft = { title: command.title, lines: command.lines }
      const now = deps.nowDate()
      return { kind: 'run', run: () => postBoard(store, resolved.board, actor, draft, now) }
    }
    case 'board:read': {
      const resolved = resolveBoard(room, flags, {
        requireSpecial: false,
        notFoundMessage: BOARD_TEXT.readWhat,
      })
      if (!resolved.ok) return rejected(resolved.message, command.id)
      // 통지는 저장소 조회 뒤에 나간다 — 그사이 방을 옮겼거나 떠났으면 생략한다.
      const notify = () => {
        if (deps.resolveRoom(characterId) === room) notifyObservers(deps, scene, 'read')
      }
      const { number } = command
      return { kind: 'run', run: () => readBoardPost(store, resolved.board, number, actor, notify) }
    }
    case 'board:delete': {
      const usage = checkDeleteUsage(command.number, actorIsDm)
      if (!usage.ok) return rejected(usage.message, command.id)
      const resolved = resolveBoard(room, flags, { requireSpecial: true })
      if (!resolved.ok) return rejected(resolved.message, command.id)
      const { number } = command
      return { kind: 'run', run: () => deleteBoardPost(store, resolved.board, number, actor) }
    }
  }
}

function internalError(commandId: string | undefined): ServerEvent {
  return makeErrorEvent('internal', BOARD_INTERNAL_MESSAGE, commandId)
}

/** 레인에 넣는다. 대기열이 차면 포트 문구를 돌려준다. 그 밖의 오류는 조립 오류라 그대로 던진다. */
function submit(
  deps: BoardHandlerDeps,
  commandId: string | undefined,
  characterId: string,
  task: BankLaneTask,
): HandlerResult | undefined {
  try {
    deps.lane.submit(characterId, task)
    return undefined
  } catch (err) {
    if (err instanceof BankLaneFullError) return ruleRejected(BOARD_TEXT.busy, commandId)
    throw err
  }
}

/** 대기열에서 차례가 온 명령 — 라이브가 없으면 아무것도 하지 않고, 있으면 그때 상태로 다시 판정한다. */
function runQueued(
  deps: BoardHandlerDeps,
  command: BoardCommand,
  characterId: string,
): Promise<void> | undefined {
  if (deps.liveRegistry.get(characterId) === undefined) return undefined
  const prepared = prepare(deps, command, characterId)
  return settlePrepared(deps, command.type, command.id, characterId, prepared)
}

/**
 * 동기 단계 결과를 정착시킨다 — 거부는 본인에게 보내고, 저장소 단계는 돌려 결과를 보낸다.
 * 저장소 오류는 본문 없이 기록하고 `error{internal}`로 답한다.
 */
async function settlePrepared(
  deps: BoardHandlerDeps,
  type: BoardCommand['type'],
  commandId: string | undefined,
  characterId: string,
  prepared: BoardPrepared,
): Promise<void> {
  if (prepared.kind === 'reply') {
    deps.sendToCharacter(characterId, prepared.event)
    return
  }
  let result: BoardServiceResult
  try {
    result = await prepared.run()
  } catch (err) {
    const fields = { err, characterId, type }
    safeLogError(deps.logger)(fields, '게시판 명령의 저장소 단계가 오류로 끝났다')
    deps.sendToCharacter(characterId, internalError(commandId))
    return
  }
  const event = result.ok ? result.event : ruleRejected(result.message, commandId)
  deps.sendToCharacter(characterId, event)
}

/** 목록 동기 단계(라이브 확인 포함) — `봐`가 찾은 물건 참조 그대로 통지 → type 검사. */
function prepareLookListing(
  deps: BoardHandlerDeps,
  scene: BoardScene,
  item: BoardObject,
  commandId: string | undefined,
  notify = true,
): BoardPrepared {
  const live = deps.liveRegistry.get(scene.characterId)
  if (live === undefined) return reply(internalError(commandId))
  return prepareListing(deps, scene, item, commandId, isDm(live.character.class), notify)
}

/**
 * 목록 경로 — `봐`가 찾은 게시판 물건으로 관찰자 통지 → type 검사 → 레인 목록(계획 "스펙과 다르게 판단한 점" 5).
 * 레인이 비어 있으면 동기 거부는 반환값이다. 레인이 바쁘면 명령 경로처럼 동기 단계째 대기열에 넣고, 차례에
 * 라이브가 없으면 아무것도 하지 않으며 있으면 같은 물건으로 다시 판정한다(거부는 `sendToCharacter`).
 * 그사이 방이 바뀌었으면 관찰자 통지만 생략한다.
 * 레인에 넣으면 빈 배열 `[]`을 돌려준다(`runLook`의 `??` 연쇄를 끊는다). 대기열이 차면 busy 거부다.
 */
export function startBoardListing(
  deps: BoardHandlerDeps,
  scene: BoardScene,
  item: BoardObject,
  commandId: string | undefined,
): HandlerResult {
  const { characterId } = scene
  if (!deps.lane.isIdle(characterId)) {
    const queued = () => {
      if (deps.liveRegistry.get(characterId) === undefined) return undefined
      // 읽기 통지 재확인과 같은 원칙 — 목록은 그대로 보낸다.
      const stillThere = deps.resolveRoom(characterId) === scene.room
      const prepared = prepareLookListing(deps, scene, item, commandId, stillThere)
      return settlePrepared(deps, 'board:list', commandId, characterId, prepared)
    }
    return submit(deps, commandId, characterId, queued) ?? []
  }
  const prepared = prepareLookListing(deps, scene, item, commandId)
  if (prepared.kind === 'reply') return prepared.event
  const task = () => settlePrepared(deps, 'board:list', commandId, characterId, prepared)
  return submit(deps, commandId, characterId, task) ?? []
}

/** 게시판 명령 핸들러 팩토리 — 다섯 type을 `command.type`으로 가른다. */
export function createBoardHandler(
  deps: BoardHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, actorContext) => {
    // defensive narrow — 라우터는 게시판 다섯 type에만 이 핸들러를 연결한다.
    if (!isBoardCommand(command)) return undefined
    const { characterId } = actorContext
    // 쓰기 시작은 저장소가 필요 없어 레인을 타지 않는다.
    if (command.type !== 'board:compose' && !deps.lane.isIdle(characterId)) {
      const task = () => runQueued(deps, command, characterId)
      return submit(deps, command.id, characterId, task)
    }
    const prepared = prepare(deps, command, characterId)
    if (prepared.kind === 'reply') return prepared.event
    const task = () => settlePrepared(deps, command.type, command.id, characterId, prepared)
    return submit(deps, command.id, characterId, task)
  }
}
