import {
  checkCharacterName,
  clientCommandSchema,
  DELETE_CONFIRM_VALUE,
  type CharacterSummary,
} from 'shared'
import type { ClientCommand, NameRejectReason, ServerEvent } from 'shared'
import {
  CharacterLimitError,
  CharacterNameTakenError,
  OwnershipError,
} from '../../auth/sessionAuthPort.js'
import { readEchoableId, readStringField } from '../frame.js'
import { BAD_PAYLOAD_MESSAGE, makeErrorEvent } from '../serverEvent.js'
import { ConnectionState, type SessionContext } from './sessionModel.js'
import { hydrateAndEnter } from './worldEntry.js'

/** 선택 상태에서 한 번에 만들고 지우는 명령의 처리(character-create-screen 스펙 §3.2). */

type CreateCommand = Extract<ClientCommand, { type: 'session:createCharacter' }>
type DeleteCommand = Extract<ClientCommand, { type: 'session:deleteCharacter' }>

/** 캐릭터 자리가 없다는 error 이벤트를 만든다. */
export function characterLimitError(correlationId?: string): ServerEvent {
  return makeErrorEvent(
    'rule_rejected',
    '캐릭터는 다섯까지 만들 수 있습니다. 새로 만들려면 먼저 캐릭터를 삭제하십시요.',
    correlationId,
  )
}

/** 남의 캐릭터이거나 없는 캐릭터라는 error 이벤트를 만든다. */
export function ownershipError(correlationId?: string): ServerEvent {
  return makeErrorEvent('unauthorized', '해당 캐릭터에 대한 권한이 없다', correlationId)
}

function nameRejected(reason: NameRejectReason, correlationId?: string): ServerEvent {
  return {
    type: 'session:nameRejected',
    reason,
    ...(correlationId !== undefined && { correlationId }),
  }
}

/** 답을 보낸다. 화면에서 고르는 중이라는 신호이므로 진행 제한을 다시 잰다. 기다리는 사이 닫혔으면 하지 않는다. */
function respond(session: SessionContext, event: ServerEvent): void {
  if (session.isClosed()) return
  session.rearmDeadline()
  session.emit(event)
}

async function sendCharacterList(session: SessionContext): Promise<void> {
  if (session.isClosed()) return
  const characters = await session.sessionAuth.listCharacters(session.account.accountId)
  respond(session, { type: 'session:characterList', characters })
}

async function createAndEnter(
  session: SessionContext,
  command: CreateCommand,
): Promise<ConnectionState> {
  const { type: _type, id, name: rawName, ...choices } = command
  const checked = checkCharacterName(rawName)
  if (!checked.ok) {
    respond(session, nameRejected(checked.reason, id))
    return ConnectionState.characterSelect
  }

  let created: CharacterSummary
  try {
    created = await session.sessionAuth.createCharacter(session.account.accountId, {
      ...choices,
      name: checked.name,
    })
  } catch (error) {
    if (error instanceof CharacterNameTakenError) {
      respond(session, nameRejected('taken', id))
    } else if (error instanceof CharacterLimitError) {
      respond(session, characterLimitError(id))
      // 화면이 아는 목록이 낡아서 자리가 있는 줄 알고 보낸 것이다.
      await sendCharacterList(session)
    } else {
      throw error
    }
    return ConnectionState.characterSelect
  }
  if (session.isClosed()) return ConnectionState.characterSelect
  return hydrateAndEnter(session, created.characterId, ConnectionState.characterSelect)
}

async function deleteAndList(session: SessionContext, command: DeleteCommand): Promise<void> {
  // 원작 strcmp처럼 다듬지 않고 견준다.
  if (command.confirm !== DELETE_CONFIRM_VALUE) {
    const message = `삭제하려면 「${DELETE_CONFIRM_VALUE}」라고 정확히 입력하십시요.`
    respond(session, makeErrorEvent('rule_rejected', message, command.id))
    return
  }
  try {
    await session.sessionAuth.deleteCharacter(session.account.accountId, command.characterId)
  } catch (error) {
    if (!(error instanceof OwnershipError)) throw error
    respond(session, ownershipError(command.id))
    return
  }
  await sendCharacterList(session)
}

/** 만들기나 삭제 명령이면 처리하고 다음 상태를 돌려준다. 다른 프레임이면 손대지 않고 undefined다. */
export async function handleCharacterRequest(
  session: SessionContext,
  frame: unknown,
): Promise<ConnectionState | undefined> {
  const type = readStringField(frame, 'type')
  if (type !== 'session:createCharacter' && type !== 'session:deleteCharacter') return undefined

  const parsed = clientCommandSchema.safeParse(frame)
  if (!parsed.success) {
    // 우리 화면이 보내지 않는 값이라 진행으로 치지 않는다. 제한을 다시 재지 않는다.
    session.emit(makeErrorEvent('bad_payload', BAD_PAYLOAD_MESSAGE, readEchoableId(frame)))
    return ConnectionState.characterSelect
  }
  if (parsed.data.type === 'session:createCharacter') return createAndEnter(session, parsed.data)
  if (parsed.data.type === 'session:deleteCharacter') await deleteAndList(session, parsed.data)
  return ConnectionState.characterSelect
}
