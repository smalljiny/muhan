import { MEMO_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { BankLaneFullError } from '../../bank/bankLane.js'
import { writeMemo, type MemoWriteResult } from '../../memo/memoService.js'
import type { ActorContext } from '../actorContext.js'
import { safeLogError } from '../isolate.js'
import type { MemoHandlerDeps } from '../memoDeps.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 메모 명령 핸들러 — `memo:write`(offline-memo-notes 스펙 §3.3, D18).
 *
 * 우편과 달리 저장소 없이 판정할 동기 게이트가 없어 모든 단계를 캐릭터별 직렬 레인에서 돌린다. 동기 반환은
 * 라이브 없음(`error{internal}`)과 레인 포화(`MEMO_TEXT.busy`)뿐이고, 결과와 거부는 정착 시점에 본인에게
 * `sendToCharacter`로 보낸다. 받는 사람에게는 보내지 않는다(D8).
 *
 * 레인은 보낸이별이다. 남기기는 그 안에서 받는 사람별 차례(`deps.perRecipient`)를 기다려 메모함 상한을 지킨다.
 *
 * 저장소 오류는 error 로그 + `error{internal}`로 답한다. 로그에는 메모 본문과 받는 사람을 넣지 않는다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지) — 시그니처는 라우터 `CommandHandler`와 구조적으로 맞는다.
 */

type MemoCommand = Extract<ClientCommand, { type: 'memo:write' }>

function internalError(command: MemoCommand): ServerEvent {
  return makeErrorEvent('internal', MEMO_TEXT.internal, command.id)
}

/** 레인 차례 — 라이브가 없으면(세션 종료) 아무것도 하지 않고, 있으면 판정·저장한 결과를 본인에게 보낸다. */
async function runMemo(
  deps: MemoHandlerDeps,
  command: MemoCommand,
  characterId: string,
): Promise<void> {
  const live = deps.liveRegistry.get(characterId)
  if (live === undefined) return
  const sender = { id: characterId, name: live.character.name }
  let result: MemoWriteResult
  try {
    result = await writeMemo(deps.store, sender, command, deps.nowDate(), deps.perRecipient)
  } catch (err) {
    safeLogError(deps.logger)(
      { err, characterId, type: command.type },
      '메모 명령의 저장소 단계가 오류로 끝났다',
    )
    deps.sendToCharacter(characterId, internalError(command))
    return
  }
  deps.sendToCharacter(
    characterId,
    result.kind === 'written' ? { type: 'memo:written' } : ruleRejected(result.message, command.id),
  )
}

/** 메모 명령 핸들러 팩토리. */
export function createMemoHandler(
  deps: MemoHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, actor) => {
    // defensive narrow — 라우터는 memo:write에만 이 핸들러를 연결한다.
    if (command.type !== 'memo:write') return undefined
    const { characterId } = actor
    if (deps.liveRegistry.get(characterId) === undefined) return internalError(command)
    try {
      deps.lane.submit(characterId, () => runMemo(deps, command, characterId))
      return undefined
    } catch (err) {
      if (err instanceof BankLaneFullError) return ruleRejected(MEMO_TEXT.busy, command.id)
      throw err
    }
  }
}
