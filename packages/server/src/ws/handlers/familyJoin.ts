import { FAMILY_TEXT, type Character, type ClientCommand, type ServerEvent } from 'shared'
import { setFamily } from '../../character/personalityFlags.js'
import {
  familyEntry,
  judgeApply,
  judgeApprove,
  judgeJoinOpen,
  settleSubsidy,
  type ApproveInput,
} from '../../family/familyRules.js'
import { findWhoTarget, isFoundByWhois } from '../../info/whoList.js'
import type { Family } from '../../repo/familyRepository.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { ActorContext } from '../actorContext.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import type { FamilyHandlerDeps } from '../familyDeps.js'
import { commitCharacter, findOnline, type ReconciledActor } from './familyActor.js'
import {
  announceFamily,
  sendIsolated,
  submitReconciled,
  undoMembershipWrite,
  type FamilyCommand,
} from './familyCommand.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 패거리가입·가입허가 핸들러(family-guild-membership 스펙 §3.5) — 원본 `family`·`add_family`(command11.c:494-583)와
 * `boss_family`(command11.c:585-648). 이름 입력과 확인 질문은 클라이언트가 하고, 확정 명령이 모든 선행 판정을
 * 다시 본다(D12).
 */

type JoinOpenCommand = Extract<FamilyCommand, { type: 'family:joinOpen' }>
type ApplyCommand = Extract<FamilyCommand, { type: 'family:apply' }>
type ApproveCommand = Extract<FamilyCommand, { type: 'family:approve' }>

/** 패거리가입 시작 — 이미 소속·신청이 아니면(J1·J2) 전체 목록과 두목 접속 여부를 보낸다(J3). */
async function runJoinOpen(
  deps: FamilyHandlerDeps,
  command: JoinOpenCommand,
  { standing }: ReconciledActor,
): Promise<ServerEvent> {
  const decision = judgeJoinOpen(standing)
  if (decision.kind !== 'open') return ruleRejected(FAMILY_TEXT[decision.kind], command.id)
  const stored = await deps.store.listFamilies()
  const online = deps.liveRegistry.list()
  const isOnline = (name: string) =>
    findWhoTarget(online, name, ({ character }) => character.name) !== undefined
  const families = stored.map((family) => {
    const entry = familyEntry(family)
    return { ...entry, bossOnline: entry.boss !== null && isOnline(entry.boss) }
  })
  return { type: 'family:composing', step: 'join', families }
}

/** 가입 신청 확정(J1·J2·J7·J4·J5·J9). 신청 쓰기는 소속 행이 없을 때만 되므로 실패하면 J2다. */
async function runApply(
  deps: FamilyHandlerDeps,
  command: ApplyCommand,
  { live, standing }: ReconciledActor,
): Promise<ServerEvent> {
  const { store } = deps
  const { _id: actorId, name } = live.character
  const family = await store.findFamilyByName(command.name)
  const boss = family === null ? undefined : findOnline(deps, family.bossName)
  const decision = judgeApply({ actor: standing, family, bossOnline: boss !== undefined })
  if (decision.kind === 'joinBossOffline') {
    return ruleRejected(FAMILY_TEXT.joinBossOffline(decision.bossName), command.id)
  }
  if (decision.kind !== 'apply') return ruleRejected(FAMILY_TEXT[decision.kind], command.id)

  if (!(await store.insertApplicant(actorId, decision.family.id, deps.nowDate()))) {
    return ruleRejected(FAMILY_TEXT.joinAlreadyApplied, command.id)
  }
  // 원본은 두목에게 먼저 알린다(command11.c:576-579).
  if (boss !== undefined) {
    sendIsolated(deps, boss.character._id, {
      type: 'family:notice',
      notice: { kind: 'applicationReceived', name },
    })
  }
  return { type: 'family:result', result: { kind: 'applied', family: decision.family.name } }
}

/** 가입허가 판정에 넣을 대상. 접속하지 않았거나 보이지 않으면 소속 행을 읽지 않는다. */
async function readApplicant(
  { store, resolveActorFlags }: FamilyHandlerDeps,
  bossId: string,
  target: LiveCharacter | undefined,
): Promise<ApproveInput['target']> {
  if (target === undefined) return null
  const { _id: targetId, gold } = target.character
  if (!isFoundByWhois(resolveActorFlags(bossId), resolveActorFlags(targetId))) return null
  return { visible: true, membership: await store.findMembership(targetId), gold }
}

/** 두 사람을 다시 본 결과. 거부면 아무것도 바꾸지 않았고, 허가면 갱신한 두 사람을 싣는다. */
type ApprovalOutcome =
  | { readonly kind: 'targetNotOnline' | 'approveShortOfGold' }
  | { readonly kind: 'approved'; readonly boss: Character; readonly joined: Character }

/**
 * 올린 행의 뒷일 — 두 사람과 소지금을 다시 읽어 가입보조금을 옮기고 대상의 거울을 켠다. 모두 한 동기
 * 구간이다. 가시성은 다시 보지 않는다.
 */
function commitApproval(
  deps: FamilyHandlerDeps,
  family: Family,
  bossId: string,
  targetId: string,
): ApprovalOutcome {
  const boss = deps.liveRegistry.get(bossId)
  const target = deps.liveRegistry.get(targetId)
  if (boss === undefined || target === undefined) return { kind: 'targetNotOnline' }
  const settled = settleSubsidy(family, boss.character.gold, target.character.gold)
  if (settled === null) return { kind: 'approveShortOfGold' }

  // 대상 쪽 정리가 거울을 먼저 켰어도 금화는 반영해야 하므로 둘을 합쳐 등록한다. 받는 쪽을 먼저 마킹한다.
  const joined = setFamily({ ...target.character, gold: settled.targetGoldAfter }, family.id)
  const paid = { ...boss.character, gold: settled.bossGoldAfter }
  commitCharacter(deps, target, joined)
  commitCharacter(deps, boss, paid, deps.markCharacterDirtyRelocating)
  return { kind: 'approved', boss: paid, joined }
}

/**
 * 허가를 원본 순서(command11.c:640-645)로 알린다 — 두목, 전 서버, 대상. 금화가 바뀐 두 사람에게는 능력치 창
 * 갱신을 덧붙인다(`characterStatsEvent` 발생 규약).
 */
function announceApproval(
  deps: FamilyHandlerDeps,
  family: Family,
  boss: Character,
  joined: Character,
): void {
  const { _id: targetId, name, gold } = joined
  const now = deps.now()
  sendIsolated(deps, boss._id, { type: 'family:result', result: { kind: 'approved', name } })
  sendIsolated(deps, boss._id, characterStatsEvent(boss, now))
  announceFamily(deps, { kind: 'familyJoined', name, family: family.name })
  sendIsolated(deps, targetId, { type: 'family:notice', notice: { kind: 'joinApproved', gold } })
  sendIsolated(deps, targetId, characterStatsEvent(joined, now))
}

/** 가입허가(A1~A6). 신청 행을 조건부로 올린 뒤 다시 판정하고, 어긋나면 되돌려 거부한다(D14). */
async function runApprove(
  deps: FamilyHandlerDeps,
  command: ApproveCommand,
  { live, standing }: ReconciledActor,
): Promise<ServerEvent | undefined> {
  const { store } = deps
  const { _id: bossId, gold: bossGold } = live.character
  const found = findOnline(deps, command.target)
  const target = await readApplicant(deps, bossId, found)
  const hasTarget = command.target !== ''
  const decision = judgeApprove({ actor: standing, hasTarget, target, bossGold })
  if (decision.kind !== 'approve') return ruleRejected(FAMILY_TEXT[decision.kind], command.id)
  // 허가 판정은 대상이 있을 때만 난다.
  if (found === undefined) return undefined

  const { family, appliedAt } = decision
  const targetId = found.character._id
  if (!(await store.promoteApplicant(targetId, family.id, deps.nowDate()))) {
    return ruleRejected(FAMILY_TEXT.approveNotApplicant, command.id)
  }
  const outcome = commitApproval(deps, family, bossId, targetId)
  if (outcome.kind !== 'approved') {
    await undoMembershipWrite(
      deps,
      { characterId: targetId, familyId: family.id, status: 'applicant', since: appliedAt },
      () => store.demoteMember(targetId, family.id, appliedAt),
    )
    return ruleRejected(FAMILY_TEXT[outcome.kind], command.id)
  }
  announceApproval(deps, family, outcome.boss, outcome.joined)
  return undefined
}

/** 패거리가입·가입허가 명령 셋의 핸들러 팩토리. */
export function createFamilyJoinHandler(
  deps: FamilyHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, { characterId }) => {
    switch (command.type) {
      case 'family:joinOpen':
        return submitReconciled(deps, command, characterId, (actor) =>
          runJoinOpen(deps, command, actor),
        )
      case 'family:apply':
        return submitReconciled(deps, command, characterId, (actor) =>
          runApply(deps, command, actor),
        )
      case 'family:approve':
        return submitReconciled(deps, command, characterId, (actor) =>
          runApprove(deps, command, actor),
        )
      default:
        return undefined
    }
  }
}
