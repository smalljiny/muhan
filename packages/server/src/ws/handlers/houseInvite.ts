import { HOUSE_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { BankLaneFullError } from '../../bank/bankLane.js'
import { NO_HOUSE_ID } from '../../house/houseDirectory.js'
import { judgeInvite, type InviteDecision } from '../../house/houseRules.js'
import { toSenderName } from '../../mail/senderName.js'
import { hasFlag } from '../../world/door.js'
import { RONMAR } from '../../world/roomFlags.js'
import type { ActorContext } from '../actorContext.js'
import type { HouseHandlerDeps } from '../houseDeps.js'
import { safeLogError } from '../isolate.js'
import { makeErrorEvent } from '../serverEvent.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 초대 핸들러 — `house:invite`(private-house-invite 스펙 §3.4).
 *
 * 앞의 저장과 상관없는 거부와 명단 보기는 바로 답한다. 나머지는 집 번호별 레인에서 처음부터 다시 판정하고 결과를
 * 본인에게 보낸다. 초대받은 사람에게는 알리지 않는다. 라우터 모듈을 import하지 않는다(순환 방지).
 */

type InviteCommand = Extract<ClientCommand, { type: 'house:invite' }>
type InviteAnswer = Exclude<InviteDecision, { kind: 'change' }>

const internalError = (command: InviteCommand): ServerEvent =>
  makeErrorEvent('internal', '초대 명단을 처리할 수 없습니다', command.id)

function judge(
  { directory, resolveRoom }: HouseHandlerDeps,
  characterId: string,
  { target }: InviteCommand,
): InviteDecision {
  const houseId = directory.houseIdOf(characterId)
  const room = resolveRoom(characterId)
  return judgeInvite({
    houseId,
    inPrivateRoom: room !== undefined && hasFlag(room.flags, RONMAR),
    target,
    invites: directory.invitesOf(houseId),
  })
}

/** 저장된 이름이 나중에 넓어진 이름 규칙에 걸릴 수 있어, 보내는 이름만 `toSenderName`으로 거른다. */
function answer(decision: InviteAnswer, command: InviteCommand): ServerEvent {
  return decision.kind === 'refuse'
    ? ruleRejected(HOUSE_TEXT[decision.reason], command.id)
    : { type: 'house:inviteList', names: decision.names.map(toSenderName) }
}

/** 지금 번호의 레인에 넣는다. 가득 찼으면 거부 이벤트를 돌려준다. */
function submitChange(
  deps: HouseHandlerDeps,
  command: InviteCommand,
  characterId: string,
): ServerEvent | undefined {
  const houseId = deps.directory.houseIdOf(characterId)
  try {
    deps.lane.submit(String(houseId), () => runChange(deps, command, characterId, houseId))
    return undefined
  } catch (err) {
    if (err instanceof BankLaneFullError) return ruleRejected(HOUSE_TEXT.busy, command.id)
    throw err
  }
}

/** `laneHouseId` 레인의 차례. 이 레인은 그 번호의 명단만 고친다. */
async function runChange(
  deps: HouseHandlerDeps,
  command: InviteCommand,
  characterId: string,
  laneHouseId: number,
): Promise<void> {
  const { directory, liveRegistry, sendToCharacter } = deps
  if (liveRegistry.get(characterId) === undefined) return
  const houseId = directory.houseIdOf(characterId)
  if (houseId !== laneHouseId && houseId !== NO_HOUSE_ID) {
    // 기다리는 사이 번호가 바뀌었다. 여기서 고치면 새 번호의 레인과 겹쳐 한쪽 변경이 사라진다.
    const refusal = submitChange(deps, command, characterId)
    if (refusal !== undefined) sendToCharacter(characterId, refusal)
    return
  }
  const decision = judge(deps, characterId, command)
  if (decision.kind !== 'change') {
    sendToCharacter(characterId, answer(decision, command))
    return
  }
  const event = await saveChange(deps, command, { characterId, houseId, decision })
  // 저장하는 사이 세션이 끝났으면 응답만 버린다.
  if (liveRegistry.get(characterId) !== undefined) sendToCharacter(characterId, event)
}

/** 저장에 성공한 뒤에만 표를 바꾼다. */
async function saveChange(
  { directory, store, nowDate, logger }: HouseHandlerDeps,
  command: InviteCommand,
  {
    characterId,
    houseId,
    decision: { change, name, names },
  }: {
    readonly characterId: string
    readonly houseId: number
    readonly decision: Extract<InviteDecision, { kind: 'change' }>
  },
): Promise<ServerEvent> {
  try {
    await store.saveInvites(houseId, names, nowDate())
  } catch (err) {
    safeLogError(logger)({ err, characterId, houseId }, '초대 명단을 저장하지 못했다')
    return internalError(command)
  }
  directory.replaceInvites(houseId, names)
  return { type: 'house:inviteChanged', name, change }
}

/** 초대 핸들러 팩토리. */
export function createHouseInviteHandler(
  deps: HouseHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => ServerEvent | undefined {
  return (command, { characterId }) => {
    // defensive narrow — 라우터는 house:invite에만 이 핸들러를 연결한다.
    if (command.type !== 'house:invite') return undefined
    if (deps.liveRegistry.get(characterId) === undefined) return internalError(command)
    const decision = judge(deps, characterId, command)
    // 명단이 찼는지는 앞의 저장에 따라 달라지므로 바뀌는 경우와 함께 차례를 기다린다.
    if (decision.kind === 'change' || (decision.kind === 'refuse' && decision.reason === 'full')) {
      return submitChange(deps, command, characterId)
    }
    return answer(decision, command)
  }
}
