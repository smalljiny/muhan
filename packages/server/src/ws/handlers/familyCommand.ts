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
import { submitOrReject } from './laneSteps.js'

/** 패거리 명령 핸들러의 공용 앞단 — 레인 실행과 응답 송신(family-guild-membership 스펙 §3.5). */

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
 * 있다. 되돌리지 못하면 손으로 복구할 수 있게 원래 행을 기록한다. 오류로 끝나면 거울과 행이 어긋난 채일 수
 * 있어 미확인으로 표시한다 — 거울이 꺼진 사람은 이 표시가 있어야 주기 점검이 찾는다.
 */
export async function undoMembershipWrite(
  deps: FamilyHandlerDeps,
  row: FamilyMembership,
  undo: () => Promise<boolean>,
): Promise<void> {
  const logFailure = (err?: unknown) =>
    safeLogError(deps.logger)({ err, ...row }, '패거리 소속 행을 되돌리지 못했다')
  try {
    const undone = await undo().catch((err: unknown) => {
      logFailure(err)
      throw err
    })
    if (!undone) logFailure()
    await reconcileActor(deps, row.characterId)
  } catch (err) {
    deps.store.tracker.markUnverified(row.characterId)
    throw err
  }
}

/**
 * 소속 행을 쓴 뒤 상태를 바꾸기 전에 난 오류를 정리한다 — 행을 되돌리고 원래 오류를 다시 던진다. 되돌리기까지
 * 실패하면 그 오류는 기록만 하고 원래 오류를 잃지 않는다.
 */
export async function undoAndRethrow(
  deps: FamilyHandlerDeps,
  characterId: string,
  cause: unknown,
  undo: () => Promise<void>,
): Promise<never> {
  try {
    await undo()
  } catch (err) {
    safeLogError(deps.logger)({ err, characterId }, '패거리 소속 되돌리기가 오류로 끝났다')
  }
  throw cause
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
 * 패거리 레인을 거치는 명령인가 — 소속이나 공지를 바꾸는 명령만 그렇다(family-membership-hardening 스펙 §3.6).
 * 명령 종류가 늘면 여기서 컴파일이 막힌다.
 */
function usesFamilyLane(command: FamilyCommand): boolean {
  switch (command.type) {
    case 'family:approve':
    case 'family:expel':
    case 'family:leave':
    case 'family:newsWrite':
      return true
    case 'family:news':
      return command.action === 'delete'
    case 'family:joinOpen':
    case 'family:apply':
    case 'family:leaveOpen':
    case 'family:who':
    case 'family:members':
    case 'family:list':
    case 'family:say':
      return false
  }
}

/**
 * 일을 패거리 레인에 넣고 끝날 때까지 기다린다. 레인이 찼으면 `BankLaneFullError`로 reject한다. 일이 던진 오류는
 * 패거리 레인이 기록하므로 여기서는 끝난 것으로만 본다. 레인이 자리를 비우기 전에 다음 명령이 들어오지 않게,
 * 기다리는 쪽을 푼 뒤에는 다른 것을 기다리지 않는다.
 */
function runInFamilyLane(
  { lane }: FamilyHandlerDeps,
  familyId: number,
  task: () => Promise<void>,
): Promise<void> {
  return new Promise((resolve) => {
    lane.submit(String(familyId), async () => {
      try {
        await task()
      } finally {
        resolve()
      }
    })
  })
}

/** 사람 레인의 차례 — 패거리 레인은 지금 거울로 고른다. 거울이 꺼져 있으면 바로 돈다. */
async function runPersonTurn(
  deps: FamilyHandlerDeps,
  command: FamilyCommand,
  characterId: string,
  flow: FamilyFlow,
): Promise<void> {
  const live = deps.liveRegistry.get(characterId)
  if (live === undefined) return
  const run = () => runFamilyFlow(deps, command, characterId, flow)
  const familyId = usesFamilyLane(command) ? mirrorId(live) : null
  if (familyId === null) return run()
  try {
    await runInFamilyLane(deps, familyId, run)
  } catch (err) {
    if (!(err instanceof BankLaneFullError)) throw err
    if (deps.liveRegistry.get(characterId) === undefined) return
    deps.sendToCharacter(characterId, ruleRejected(FAMILY_TEXT.busy, command.id))
  }
}

/**
 * 흐름을 행위자의 사람 레인에 넣는다. 라이브 없음과 사람 레인 포화만 동기로 답하고, 패거리 레인 포화와 흐름의
 * 결과는 차례가 온 뒤 본인에게 보낸다. 패거리 레인의 일은 사람 레인을 기다리지 않으므로 교착이 없다.
 */
export function submitFamily(
  deps: FamilyHandlerDeps,
  command: FamilyCommand,
  characterId: string,
  flow: FamilyFlow,
): HandlerResult {
  if (deps.liveRegistry.get(characterId) === undefined) return internalError(command)
  const rejected = submitOrReject(
    deps.personLane,
    characterId,
    () => runPersonTurn(deps, command, characterId, flow),
    () => ruleRejected(FAMILY_TEXT.busy, command.id),
  )
  return rejected ?? []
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
