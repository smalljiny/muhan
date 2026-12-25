import {
  FAMILY_TEXT,
  stripForbiddenNameChars,
  type Character,
  type ClientCommand,
  type ServerEvent,
} from 'shared'
import { setFamily } from '../../character/personalityFlags.js'
import { toShownBossName, toShownFamilyName } from '../../family/familyName.js'
import {
  familyEntry,
  judgeApply,
  judgeApprove,
  judgeJoinOpen,
  settleSubsidy,
  type ApproveInput,
} from '../../family/familyRules.js'
import { isFoundByWhois } from '../../info/whoList.js'
import type { Family } from '../../repo/familyRepository.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { ActorContext } from '../actorContext.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import type { FamilyHandlerDeps } from '../familyDeps.js'
import {
  findAllOnline,
  findOnlineBoss,
  MAX_MEMBERSHIP_READS,
  readMembership,
  reconcileActor,
  unstableMembership,
  type MembershipRead,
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
  const families = stored.map((family) => {
    // 접속은 저장된 이름으로 본다 — 목록에 싣는 이름은 다듬은 값이다.
    const bossOnline = !family.dissolved && findOnlineBoss(deps, family.bossName) !== undefined
    return { ...familyEntry(family), bossOnline }
  })
  return { type: 'family:composing', step: 'join', families }
}

/**
 * 신청한 이름의 패거리를 찾는다. 저장된 이름이 정확히 같은 패거리가 먼저이고, 없을 때만 금지 문자를 지운 이름이
 * 같은 첫 패거리(번호 순)다(stored-family-names 스펙 §3.3). 대체 이름(`이름없음`)과는 견주지 않는다.
 */
async function findAppliedFamily(
  store: FamilyHandlerDeps['store'],
  name: string,
): Promise<Family | null> {
  const exact = await store.findFamilyByName(name)
  if (exact !== null) return exact
  const families = await store.listFamilies()
  return families.find((family) => stripForbiddenNameChars(family.name) === name) ?? null
}

/** 가입 신청 확정(J1·J2·J7·J4·J5·J9). 신청 쓰기는 소속 행이 없을 때만 되므로 실패하면 J2다. */
async function runApply(
  deps: FamilyHandlerDeps,
  command: ApplyCommand,
  { live, standing }: ReconciledActor,
): Promise<ServerEvent> {
  const { store } = deps
  const { _id: actorId, name } = live.character
  const family = await findAppliedFamily(store, command.name)
  const boss = family === null ? undefined : findOnlineBoss(deps, family.bossName)
  const decision = judgeApply({ actor: standing, family, bossOnline: boss !== undefined })
  if (decision.kind === 'joinBossOffline') {
    return ruleRejected(FAMILY_TEXT.joinBossOffline(toShownBossName(decision.bossName)), command.id)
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
  const appliedTo = toShownFamilyName(decision.family.name)
  return { type: 'family:result', result: { kind: 'applied', family: appliedTo } }
}

/** 가입허가 대상과 판정 입력. */
interface Applicant {
  readonly id: string
  readonly input: NonNullable<ApproveInput['target']>
}

/**
 * 가입허가 대상을 찾는다. 입력란이 영문을 소문자로 바꿔 보내므로 대소문자만 다른 접속자를 모두 모아 이
 * 패거리의 신청자만 남긴다. 둘 이상이면 누구인지 가릴 수 없어 없는 사람으로 본다 — 보조금이 엉뚱한 사람에게
 * 가지 않게 한다. 신청자가 없으면 처음 찾은 사람을 신청 행 없이 돌려주어 A3·A4로 거부한다.
 */
async function findApplicant(
  deps: FamilyHandlerDeps,
  bossId: string,
  familyId: number,
  name: string,
): Promise<Applicant | null> {
  const { store, resolveActorFlags } = deps
  const people = findAllOnline(deps, name).map(({ character: { _id: id, gold } }) => ({
    id,
    gold,
    visible: isFoundByWhois(resolveActorFlags(bossId), resolveActorFlags(id)),
  }))
  const [first] = people
  if (first === undefined) return null

  const rows = await store.findMembershipsIn(
    familyId,
    people.map(({ id }) => id),
  )
  const applications = rows.filter(({ status }) => status === 'applicant')
  if (applications.length > 1) return null
  const [membership = null] = applications
  const { id, gold, visible } =
    people.find((person) => person.id === membership?.characterId) ?? first
  return { id, input: { visible, membership, gold } }
}

/** 신청 행을 올린 허가. */
interface PromotedApproval {
  readonly bossId: string
  readonly targetId: string
  readonly familyId: number
  /** 신청 시각 — 되돌릴 때 쓴다. */
  readonly appliedAt: Date
}

/** 등록할 사람 하나 — 바꾼 캐릭터와 그 능력치 이벤트. */
interface PreparedPerson {
  readonly live: LiveCharacter
  readonly character: Character
  readonly stats: ServerEvent
}

/** 올린 행의 재판정. 거부 `kind`는 문구 표의 키다. 어느 쪽이든 아직 아무것도 바꾸지 않았다. */
type ApprovalOutcome =
  | { readonly kind: 'targetNotOnline' | 'approveShortOfGold' | 'approveTargetGoldFull' }
  | {
      readonly kind: 'approveNotApplicant'
      /** 올린 행이 없어진 패거리에 남아 있는가. */
      readonly orphaned: boolean
    }
  | {
      readonly kind: 'approved'
      readonly family: Family
      readonly boss: PreparedPerson
      readonly joined: PreparedPerson
    }

/**
 * 다시 읽은 소속과 두 사람의 지금 소지금으로 허가를 다시 판정하고, 등록할 캐릭터 둘과 능력치 이벤트 둘을
 * 만든다(family-membership-hardening 스펙 §3.7). 가시성은 다시 보지 않는다.
 */
function prepareApproval(
  deps: FamilyHandlerDeps,
  { bossId, targetId, familyId }: PromotedApproval,
  { membership, family }: MembershipRead,
): ApprovalOutcome {
  const stillMember = membership?.status === 'member' && membership.familyId === familyId
  if (!stillMember) return { kind: 'approveNotApplicant', orphaned: false }
  if (family === null || family.dissolved) return { kind: 'approveNotApplicant', orphaned: true }

  const boss = deps.liveRegistry.get(bossId)
  const target = deps.liveRegistry.get(targetId)
  if (boss === undefined || target === undefined) return { kind: 'targetNotOnline' }
  const settled = settleSubsidy(family, boss.character.gold, target.character.gold)
  if (settled.kind !== 'settled') return settled

  const now = deps.now()
  const prepare = (live: LiveCharacter, character: Character): PreparedPerson => ({
    live,
    character,
    stats: characterStatsEvent(character, now),
  })
  return {
    kind: 'approved',
    family,
    boss: prepare(boss, { ...boss.character, gold: settled.bossGoldAfter }),
    // 대상 쪽 정리가 거울을 먼저 켰어도 금화는 반영해야 하므로 둘을 합쳐 등록한다.
    joined: prepare(
      target,
      setFamily({ ...target.character, gold: settled.targetGoldAfter }, family.id),
    ),
  }
}

/**
 * 허가를 원본 순서(command11.c:640-645)로 알린다 — 두목, 전 서버, 대상. 금화가 바뀐 두 사람에게는 능력치 창
 * 갱신을 덧붙인다(`characterStatsEvent` 발생 규약).
 */
function announceApproval(
  deps: FamilyHandlerDeps,
  family: Family,
  boss: PreparedPerson,
  joined: PreparedPerson,
): void {
  const { _id: bossId } = boss.character
  const { _id: targetId, name, gold } = joined.character
  sendIsolated(deps, bossId, { type: 'family:result', result: { kind: 'approved', name } })
  sendIsolated(deps, bossId, boss.stats)
  announceFamily(deps, { kind: 'familyJoined', name, family: toShownFamilyName(family.name) })
  sendIsolated(deps, targetId, { type: 'family:notice', notice: { kind: 'joinApproved', gold } })
  sendIsolated(deps, targetId, joined.stats)
}

/**
 * 올린 행의 뒷일 — 소속을 다시 읽어 재판정하고 두 사람을 등록한 뒤 알린다. 거울이 꺼진 대상은 이 패거리의
 * 레인 밖에서 돌아 그 사이 탈퇴할 수 있으므로, 읽는 동안 소속 판이 바뀌었으면 다시 읽는다. 실패한 쓰기도 판을
 * 올려 판만으로는 떠났다고 보지 않는다.
 *
 * 마지막 읽기부터 알림까지는 한 동기 구간이다. 되돌리기는 등록하기 전의 오류에만 한다 — 등록을 시작했으면
 * 금화가 이미 옮겨졌을 수 있다.
 */
async function completeApproval(
  deps: FamilyHandlerDeps,
  command: ApproveCommand,
  approval: PromotedApproval,
): Promise<ServerEvent | undefined> {
  const { store } = deps
  const { targetId, familyId, appliedAt } = approval
  const undo = () =>
    undoMembershipWrite(
      deps,
      { characterId: targetId, familyId, status: 'applicant', since: appliedAt },
      () => store.demoteMember(targetId, familyId, appliedAt),
    )

  let outcome: ApprovalOutcome | undefined
  try {
    for (let reads = 0; outcome === undefined; reads += 1) {
      if (reads === MAX_MEMBERSHIP_READS) throw unstableMembership(targetId)
      const revision = store.tracker.revisionOf(targetId)
      const read = await readMembership(store, targetId)
      if (store.tracker.revisionOf(targetId) === revision) {
        outcome = prepareApproval(deps, approval, read)
      }
    }
  } catch (err) {
    return undoAndRethrow(deps, targetId, err, undo)
  }

  if (outcome.kind === 'approved') {
    const { family, boss, joined } = outcome
    // 둘 다 등록한 뒤 받는 쪽부터 마킹한다 — 마킹이 던져도 한쪽 금화만 바뀌지 않는다(`giveGold.ts` 선례).
    deps.liveRegistry.register({ ...boss.live, character: boss.character })
    deps.liveRegistry.register({ ...joined.live, character: joined.character })
    deps.markCharacterDirty(joined.character._id, joined.character)
    deps.markCharacterDirtyRelocating(boss.character._id, boss.character)
    announceApproval(deps, family, boss, joined)
    return undefined
  }
  if (outcome.kind === 'approveNotApplicant') {
    // 신청으로 되돌릴 패거리가 없다. 대상이 나갔으면 정리가 행을 지우지 않으므로 여기서 지운다. 읽었을 때 이미
    // 없던 행은 지우지 않는다 — 대상의 탈퇴가 되돌려지며 되살린 행일 수 있다.
    if (outcome.orphaned) await store.removeMember(targetId, familyId)
    await reconcileActor(deps, targetId)
  } else {
    await undo()
  }
  return ruleRejected(FAMILY_TEXT[outcome.kind], command.id)
}

/** 가입허가(A1~A6). 신청 행을 조건부로 올린 뒤 `completeApproval`이 다시 판정한다(D14). */
async function runApprove(
  deps: FamilyHandlerDeps,
  command: ApproveCommand,
  { live, standing }: ReconciledActor,
): Promise<ServerEvent | undefined> {
  const { store } = deps
  const { _id: bossId, gold: bossGold } = live.character
  const hasTarget = command.target !== ''
  // 두목이 아니면 거부가 정해져 있어 대상을 읽지 않는다.
  const target =
    hasTarget && standing.status === 'member' && standing.isBoss
      ? await findApplicant(deps, bossId, standing.family.id, command.target)
      : null
  const decision = judgeApprove({
    actor: standing,
    hasTarget,
    target: target?.input ?? null,
    bossGold,
  })
  if (decision.kind !== 'approve') return ruleRejected(FAMILY_TEXT[decision.kind], command.id)
  // 허가 판정은 대상이 있을 때만 난다.
  if (target === null) return undefined

  const { family, appliedAt } = decision
  const { id: targetId } = target
  if (!(await store.promoteApplicant(targetId, family.id, deps.nowDate()))) {
    return ruleRejected(FAMILY_TEXT.approveNotApplicant, command.id)
  }
  return completeApproval(deps, command, { bossId, targetId, familyId: family.id, appliedAt })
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
