import { FAMILY_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { setFamily } from '../../character/personalityFlags.js'
import { toShownFamilyName } from '../../family/familyName.js'
import {
  judgeExpel,
  judgeLeave,
  judgeLeaveOpen,
  settleLeaveFee,
  type LeaveOpenDecision,
} from '../../family/familyRules.js'
import type { FamilyMembership } from '../../repo/familyRepository.js'
import type { ActorContext } from '../actorContext.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import type { FamilyHandlerDeps } from '../familyDeps.js'
import {
  applyMirror,
  commitCharacter,
  findOnline,
  reconcileActor,
  type ReconciledActor,
} from './familyActor.js'
import {
  announceFamily,
  sendIsolated,
  submitReconciled,
  undoAndRethrow,
  undoMembershipWrite,
  type FamilyCommand,
} from './familyCommand.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 패거리탈퇴·패거리추방 핸들러(family-guild-membership 스펙 §3.5) — 원본 `out_family`·`exit_family`
 * (command11.c:650-728)와 `fm_out`(command12.c:151-232). 확인 질문은 클라이언트가 하고, 확정 명령이 모든 선행
 * 판정을 다시 본다(D12).
 */

type LeaveCommand = Extract<FamilyCommand, { type: 'family:leaveOpen' | 'family:leave' }>
type ExpelCommand = Extract<FamilyCommand, { type: 'family:expel' }>

/** 소지금 부족 거부 두 줄(L6, command11.c:710-711). */
const SHORT_OF_GOLD = `${FAMILY_TEXT.leaveShortOfGold}\n${FAMILY_TEXT.leaveDeclined}`

/**
 * 탈퇴 시작과 확정이 함께 쓰는 선행 판정의 응답(L1~L4). 신청자는 묻지 않고 신청을 취소한다. 그 사이 신청이
 * 허가됐거나 없어졌으면 지금 소속으로 처음부터 다시 본다.
 */
async function answerOpen(
  deps: FamilyHandlerDeps,
  command: LeaveCommand,
  { live }: ReconciledActor,
  decision: LeaveOpenDecision,
): Promise<ServerEvent | undefined> {
  if (decision.kind === 'ask') return { type: 'family:composing', step: 'leave' }
  if (decision.kind !== 'cancelApplication') {
    return ruleRejected(FAMILY_TEXT[decision.kind], command.id)
  }
  const actorId = live.character._id
  if (await deps.store.cancelApplication(actorId, decision.family.id)) {
    return { type: 'family:result', result: { kind: 'applicationCancelled' } }
  }
  return reopen(deps, command, actorId)
}

/** 소속을 다시 읽어 탈퇴 시작부터 판정한다 — 확정이었어도 바뀐 소속은 다시 묻고, 바로 탈퇴시키지 않는다. */
async function reopen(
  deps: FamilyHandlerDeps,
  command: LeaveCommand,
  actorId: string,
): Promise<ServerEvent | undefined> {
  const actor = await reconcileActor(deps, actorId)
  if (actor === undefined) return undefined
  return answerOpen(deps, command, actor, judgeLeaveOpen(actor.standing))
}

/**
 * 탈퇴 확정(L1~L3·L6·L7). 소속 행을 먼저 지우고 다시 읽은 소지금에서 탈퇴비를 뺀다. 그 사이 소지금이
 * 모자라졌거나 나갔으면 행을 원래 가입 시각으로 되살린다(D14) — 탈퇴비를 내지 않고 나가는 길을 막는다. 알릴
 * 능력치 이벤트를 먼저 만들고, 만들지 못해도 금화를 빼지 않고 되살린다.
 */
async function runLeave(
  deps: FamilyHandlerDeps,
  command: LeaveCommand,
  actor: ReconciledActor,
): Promise<ServerEvent | undefined> {
  const { store, liveRegistry } = deps
  const { live, standing } = actor
  const actorId = live.character._id
  const decision = judgeLeave({ actor: standing, gold: live.character.gold })
  if (decision.kind === 'leaveShortOfGold') return ruleRejected(SHORT_OF_GOLD, command.id)
  if (decision.kind !== 'leave') return answerOpen(deps, command, actor, decision)

  const { family, joinedAt } = decision
  if (!(await store.removeMember(actorId, family.id))) return reopen(deps, command, actorId)

  const undo = () =>
    undoMembershipWrite(
      deps,
      { characterId: actorId, familyId: family.id, status: 'member', since: joinedAt },
      () => store.restoreMember(actorId, family.id, joinedAt),
    )
  const latest = liveRegistry.get(actorId)
  const gold = latest === undefined ? null : settleLeaveFee(family, latest.character.gold)
  if (latest === undefined || gold === null) {
    await undo()
    return latest && ruleRejected(SHORT_OF_GOLD, command.id)
  }

  // 원본은 패거리귀환(PFRTUN)을 끄지 않는다.
  const left = setFamily({ ...latest.character, gold }, null)
  let stats: ServerEvent
  try {
    stats = characterStatsEvent(left, deps.now())
  } catch (err) {
    return undoAndRethrow(deps, actorId, err, undo)
  }
  commitCharacter(deps, latest, left)
  sendIsolated(deps, actorId, { type: 'family:result', result: { kind: 'left', gold } })
  sendIsolated(deps, actorId, stats)
  const leftFrom = toShownFamilyName(family.name)
  announceFamily(deps, { kind: 'familyLeft', name: left.name, family: leftFrom })
  return undefined
}

type ExpelTarget =
  | {
      readonly kind: 'member'
      readonly id: string
      readonly name: string
      readonly membership: FamilyMembership | null
    }
  | { readonly kind: 'ambiguous'; readonly ids: readonly string[] }
  | { readonly kind: 'outsider' }

/**
 * 추방 대상. 입력란이 영문을 소문자로 바꿔 보내므로 이 패거리의 명부에서 대소문자만 다른 이름을 모두 모은다 —
 * 비소속 `Abc`가 있어도 패거리원 `abc`를 추방할 수 있다. 둘 이상이면 누구인지 가릴 수 없어 `ambiguous`다.
 * 명부에 없으면 접속자(가시성은 보지 않는다), 삭제되지 않은 캐릭터 순서로 찾아 X4·X5를 가른다.
 */
async function readExpelTarget(
  deps: FamilyHandlerDeps,
  familyId: number,
  name: string,
): Promise<ExpelTarget | null> {
  const [member, ...others] = await deps.store.findMembersByName(familyId, name)
  if (member !== undefined && others.length > 0) {
    return { kind: 'ambiguous', ids: [member, ...others].map(({ _id }) => _id) }
  }
  if (member !== undefined) {
    const membership = await deps.store.findMembership(member._id)
    return { kind: 'member', id: member._id, name: member.name, membership }
  }
  const found = findOnline(deps, name)?.character ?? (await deps.store.findActiveCharacter(name))
  return found && { kind: 'outsider' }
}

/**
 * 패거리추방(X1~X6). 접속하지 않은 대상은 소속 행만 지운다 — 캐릭터 거울은 다음 접속 정리가 끈다(D3).
 * 원본처럼 전 서버 공지가 없다.
 */
async function runExpel(
  deps: FamilyHandlerDeps,
  command: ExpelCommand,
  { live, standing }: ReconciledActor,
): Promise<ServerEvent | undefined> {
  const { store, liveRegistry } = deps
  const bossId = live.character._id
  // 두목이 아니면 거부가 정해져 있어 대상을 읽지 않는다.
  const hasTarget = command.target !== ''
  const target =
    hasTarget && standing.status === 'member' && standing.isBoss
      ? await readExpelTarget(deps, standing.family.id, command.target)
      : null
  const member = target?.kind === 'member' ? target : null
  const ambiguous = target?.kind === 'ambiguous' ? target.ids : []
  const decision = judgeExpel({
    actor: standing,
    hasTarget,
    targetIsSelf: member?.id === bossId || ambiguous.includes(bossId),
    // 누구인지 가릴 수 없으면 없는 사람으로 보아 X4로 거부한다.
    targetExists: target !== null && target.kind !== 'ambiguous',
    targetMembership: member?.membership ?? null,
  })
  if (decision.kind !== 'expel') return ruleRejected(FAMILY_TEXT[decision.kind], command.id)
  // 추방 판정은 대상이 있을 때만 난다.
  if (member === null) return undefined

  if (!(await store.removeMember(member.id, decision.family.id))) {
    return ruleRejected(FAMILY_TEXT.expelNotMember, command.id)
  }
  const online = liveRegistry.get(member.id)
  if (online !== undefined) applyMirror(deps, online, null)
  // 원본 출력 순서(command12.c:221-222) — 두목, 대상.
  const { name } = member
  sendIsolated(deps, bossId, { type: 'family:result', result: { kind: 'expelled', name } })
  if (online !== undefined) {
    sendIsolated(deps, member.id, { type: 'family:notice', notice: { kind: 'expelled' } })
  }
  return undefined
}

/** 패거리탈퇴·패거리추방 명령 셋의 핸들러 팩토리. */
export function createFamilyLeaveHandler(
  deps: FamilyHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, { characterId }) => {
    switch (command.type) {
      case 'family:leaveOpen':
        return submitReconciled(deps, command, characterId, (actor) =>
          answerOpen(deps, command, actor, judgeLeaveOpen(actor.standing)),
        )
      case 'family:leave':
        return submitReconciled(deps, command, characterId, (actor) =>
          runLeave(deps, command, actor),
        )
      case 'family:expel':
        return submitReconciled(deps, command, characterId, (actor) =>
          runExpel(deps, command, actor),
        )
      default:
        return undefined
    }
  }
}
