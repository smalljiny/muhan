import { FINGER_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { BankLaneFullError } from '../../bank/bankLane.js'
import { lookupFinger, type FingerLookupResult } from '../../finger/fingerService.js'
import type { ActorContext } from '../actorContext.js'
import type { FingerHandlerDeps } from '../fingerDeps.js'
import { safeLogError } from '../isolate.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 사용자정보 명령 핸들러 — `finger:lookup`(user-finger-lookup 스펙 §3.5).
 *
 * 동기 반환은 라이브 없음(`error{internal}`), 빈 이름(command11.c:405-408), 레인 포화뿐이다. 조회는 캐릭터별
 * 직렬 레인에서 돌고 결과와 거부는 정착 시점에 본인에게 `sendToCharacter`로 보낸다.
 *
 * 저장소 오류는 error 로그 + `error{internal}`로 답한다. 로그에는 조회 이름을 넣지 않는다.
 *
 * 라우터 모듈을 import하지 않는다(순환 방지) — 시그니처는 라우터 `CommandHandler`와 구조적으로 맞는다.
 */

type FingerCommand = Extract<ClientCommand, { type: 'finger:lookup' }>

function internalError(command: FingerCommand): ServerEvent {
  return makeErrorEvent('internal', FINGER_TEXT.internal, command.id)
}

/**
 * 레인 차례 — 조회 결과나 거부를 본인에게 보낸다. 차례가 왔을 때 관찰자 라이브가 없으면(세션 종료) 보내지
 * 않는다. 조회 중에 나간 관찰자는 송신기가 건너뛴다.
 */
async function runFinger(
  deps: FingerHandlerDeps,
  command: FingerCommand,
  characterId: string,
): Promise<void> {
  let result: FingerLookupResult | undefined
  try {
    result = await lookupFinger(deps, characterId, command.name)
  } catch (err) {
    safeLogError(deps.logger)(
      { err, characterId, type: command.type },
      '사용자정보 명령의 저장소 단계가 오류로 끝났다',
    )
    deps.sendToCharacter(characterId, internalError(command))
    return
  }
  if (result === undefined) return
  deps.sendToCharacter(
    characterId,
    result.kind === 'found' ? result.event : ruleRejected(result.message, command.id),
  )
}

/** 사용자정보 명령 핸들러 팩토리. */
export function createFingerHandler(
  deps: FingerHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, actor) => {
    // defensive narrow — 라우터는 finger:lookup에만 이 핸들러를 연결한다.
    if (command.type !== 'finger:lookup') return undefined
    const { characterId } = actor
    if (deps.liveRegistry.get(characterId) === undefined) return internalError(command)
    if (command.name === '') return ruleRejected(FINGER_TEXT.needName, command.id)
    try {
      deps.lane.submit(characterId, () => runFinger(deps, command, characterId))
      return undefined
    } catch (err) {
      if (err instanceof BankLaneFullError) return ruleRejected(FINGER_TEXT.busy, command.id)
      throw err
    }
  }
}
