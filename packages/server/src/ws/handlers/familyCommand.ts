import { FAMILY_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { BankLaneFullError } from '../../bank/bankLane.js'
import type { FamilyHandlerDeps } from '../familyDeps.js'
import type { FamilyMembership } from '../../repo/familyRepository.js'
import { isolateCall, safeLogError } from '../isolate.js'
import { makeErrorEvent } from '../serverEvent.js'
import { broadcastWorldNotice } from '../worldNotice.js'
import { mirrorId, reconcileActor, type ReconciledActor } from './familyActor.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/** 패거리 명령 핸들러의 공용 앞단 — 레인 실행과 응답 송신(family-guild-membership 스펙 §3.5, D14). */

export type FamilyCommand = Extract<ClientCommand, { type: `family:${string}` }>

/**
 * 레인 차례에 도는 흐름. 돌려준 이벤트를 본인에게 보내고, `undefined`면 보내지 않는다. 결과 뒤에 다른 사람에게
 * 보낼 것이 있으면 흐름이 본인 결과부터 순서대로 직접 보내고 `undefined`를 돌려준다.
 */
type FamilyFlow = () => Promise<ServerEvent | undefined>

const INTERNAL_MESSAGE = '패거리 일을 처리할 수 없습니다'

export function internalError(command: FamilyCommand): ServerEvent {
  return makeErrorEvent('internal', INTERNAL_MESSAGE, command.id)
}

/** 상태를 바꾼 뒤의 송신 — 하나가 던져도 다음 송신을 잇는다. */
export function sendIsolated(
  deps: FamilyHandlerDeps,
  characterId: string,
  event: ServerEvent,
): void {
  isolateCall(safeLogError(deps.logger), { characterId }, '패거리 결과 송신 실패', () =>
    deps.sendToCharacter(characterId, event),
  )
}

/** 가입·탈퇴를 전 서버에 알린다(원본 `broadcast_all`). 본인과 잡담듣기 거부자도 받는다. */
export function announceFamily(
  { liveRegistry, sendToCharacter, logger }: FamilyHandlerDeps,
  notice: Extract<ServerEvent, { type: 'chat:notice' }>['notice'],
): void {
  broadcastWorldNotice(
    { liveRegistry, sendToCharacter, logError: safeLogError(logger) },
    () => ({ type: 'chat:notice', notice }),
    { refuseNoBroadcast: false },
  )
}

/**
 * 앞서 쓴 소속 행을 되돌리고(D14) 거울을 되돌린 행에 맞춘다 — 그 사이 다른 정리가 낡은 행으로 거울을 바꿨을 수
 * 있다. 되돌리지 못하면 손으로 복구할 수 있게 원래 행을 기록한다.
 */
export async function undoMembershipWrite(
  deps: FamilyHandlerDeps,
  row: FamilyMembership,
  undo: () => Promise<boolean>,
): Promise<void> {
  const logFailure = (err?: unknown) =>
    safeLogError(deps.logger)({ err, ...row }, '패거리 소속 행을 되돌리지 못했다')
  const undone = await undo().catch((err: unknown) => {
    logFailure(err)
    throw err
  })
  if (!undone) logFailure()
  await reconcileActor(deps, row.characterId)
}

async function runFamilyFlow(
  deps: FamilyHandlerDeps,
  command: FamilyCommand,
  characterId: string,
  flow: FamilyFlow,
): Promise<void> {
  if (deps.liveRegistry.get(characterId) === undefined) return
  let event: ServerEvent | undefined
  try {
    event = await flow()
  } catch (err) {
    safeLogError(deps.logger)(
      { err, characterId, type: command.type },
      '패거리 명령의 저장소 단계가 오류로 끝났다',
    )
    event = internalError(command)
  }
  if (event !== undefined) deps.sendToCharacter(characterId, event)
}

/**
 * 흐름을 행위자 패거리의 레인에 넣는다. 레인 키는 거울의 패거리 번호이고 없으면 `'0'`이다. 라이브 없음과
 * 레인 포화만 동기로 답하고 나머지는 흐름이 끝난 뒤 본인에게 보낸다.
 */
export function submitFamily(
  deps: FamilyHandlerDeps,
  command: FamilyCommand,
  characterId: string,
  flow: FamilyFlow,
): HandlerResult {
  const live = deps.liveRegistry.get(characterId)
  if (live === undefined) return internalError(command)
  try {
    deps.lane.submit(String(mirrorId(live) ?? 0), () =>
      runFamilyFlow(deps, command, characterId, flow),
    )
    return []
  } catch (err) {
    if (err instanceof BankLaneFullError) return ruleRejected(FAMILY_TEXT.busy, command.id)
    throw err
  }
}

/** `submitFamily`에 행위자 소속 정리(§3.4)를 앞세운다. 정리하는 사이 나갔으면 흐름을 돌리지 않는다. */
export function submitReconciled(
  deps: FamilyHandlerDeps,
  command: FamilyCommand,
  characterId: string,
  flow: (actor: ReconciledActor) => Promise<ServerEvent | undefined>,
): HandlerResult {
  return submitFamily(deps, command, characterId, async () => {
    const actor = await reconcileActor(deps, characterId)
    return actor === undefined ? undefined : flow(actor)
  })
}
