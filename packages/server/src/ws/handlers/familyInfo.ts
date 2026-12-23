import { FAMILY_TEXT, type ClientCommand, type FamilyListingView, type ServerEvent } from 'shared'
import { toShownFamilyName } from '../../family/familyName.js'
import {
  familyEntry,
  judgeFamilyWho,
  judgeRoster,
  onlineFamilyPeople,
  type FamilyWhoInput,
} from '../../family/familyRules.js'
import { isFoundByWhois } from '../../info/whoList.js'
import { F_ISSET, PBLIND } from '../../world/hexFlags.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { ActorContext } from '../actorContext.js'
import type { FamilyHandlerDeps } from '../familyDeps.js'
import { findOnline, readStanding, reconcileActor, type ReconciledActor } from './familyActor.js'
import { submitFamily, submitReconciled, type FamilyCommand } from './familyCommand.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 패거리 조회 명령 핸들러(family-guild-membership 스펙 §3.5) — 패거리누구(command11.c:773-845)·패거리원
 * (command12.c:301-336)·모든패거리(command11.c:847-865). 문구 조립은 클라이언트가 한다.
 */

type WhoCommand = Extract<FamilyCommand, { type: 'family:who' }>
type MembersCommand = Extract<FamilyCommand, { type: 'family:members' }>

/** 접속하지 않았거나 보이지 않는 대상. */
const HIDDEN: FamilyWhoInput['subject'] = { kind: 'target', visible: false }

const listing = (view: FamilyListingView): ServerEvent => ({ type: 'family:listing', view })

/** 연결이 있는 접속자. 원본은 `fd == -1`인 사람을 뺀다(command11.c:828). */
function connectedPeople({ liveRegistry, resolveConnection }: FamilyHandlerDeps) {
  return liveRegistry
    .list()
    .map(({ character }) => ({ id: character._id, name: character.name }))
    .filter(({ id }) => resolveConnection(id) !== undefined)
}

/** 패거리누구 판정에 넣을 사람. 실명(W1)이거나 보이지 않는 대상이면 소속을 읽지 않는다. */
async function readWhoSubject(
  deps: FamilyHandlerDeps,
  actorId: string,
  flags: string,
  asked: string | undefined,
  target: LiveCharacter | undefined,
): Promise<FamilyWhoInput['subject'] | undefined> {
  if (F_ISSET(flags, PBLIND)) return HIDDEN
  if (asked === undefined) {
    const actor = await reconcileActor(deps, actorId)
    return actor && { kind: 'self', standing: actor.standing }
  }
  if (target === undefined) return HIDDEN
  if (!isFoundByWhois(flags, deps.resolveActorFlags(target.character._id))) return HIDDEN
  // 대상은 읽기만 한다 — 대상의 거울과 소속 행은 그 사람의 명령·접속이 정리한다.
  const standing = await readStanding(deps.store, target.character)
  return { kind: 'target', visible: true, standing }
}

/** 패거리누구 — 실명(W1) → 대상 한 명(W2) 또는 본인 패거리의 접속자(W3~W5). */
async function runWho(
  deps: FamilyHandlerDeps,
  command: WhoCommand,
  actorId: string,
): Promise<ServerEvent | undefined> {
  const { store, resolveActorFlags } = deps
  const flags = resolveActorFlags(actorId)
  const { target: asked } = command
  const target = asked === undefined ? undefined : findOnline(deps, asked)
  const subject = await readWhoSubject(deps, actorId, flags, asked, target)
  if (subject === undefined) return undefined

  // 대상 갈래(whois·whoisNone)에서만 쓴다. 그때는 대상이 있다.
  const name = target?.character.name ?? ''
  const blind = F_ISSET(flags, PBLIND)
  const decision = judgeFamilyWho({ blind, subject })
  switch (decision.kind) {
    case 'whoBlind':
    case 'targetNotOnline':
    case 'whoNone':
      return ruleRejected(FAMILY_TEXT[decision.kind], command.id)
    case 'whoisNone':
      return ruleRejected(FAMILY_TEXT.whoisNone(name), command.id)
    case 'whois': {
      const { family, status } = decision
      return listing({ kind: 'whois', name, family: toShownFamilyName(family.name), status })
    }
    case 'online': {
      const { family, status } = decision
      const connected = connectedPeople(deps)
      const ids = connected.map(({ id }) => id)
      const rows = await store.findMembershipsIn(family.id, ids)
      const people = [...onlineFamilyPeople(connected, rows)]
      return listing({ kind: 'online', family: toShownFamilyName(family.name), status, people })
    }
  }
}

/** 패거리원 — 패거리원만(M1) 오프라인까지 명부를 본다(M2). */
async function runMembers(
  deps: FamilyHandlerDeps,
  command: MembersCommand,
  { standing }: ReconciledActor,
): Promise<ServerEvent> {
  const decision = judgeRoster(standing)
  if (decision.kind !== 'roster') return ruleRejected(FAMILY_TEXT[decision.kind], command.id)
  const { id, name } = decision.family
  const members = [...(await deps.store.listRoster(id))]
  return listing({ kind: 'roster', family: toShownFamilyName(name), members })
}

/** 모든패거리(F1) — 자격을 보지 않고 해체한 패거리까지 싣는다. */
async function runList({ store }: FamilyHandlerDeps): Promise<ServerEvent> {
  return listing({ kind: 'all', families: (await store.listFamilies()).map(familyEntry) })
}

/** 패거리 조회 명령 셋의 핸들러 팩토리. */
export function createFamilyInfoHandler(
  deps: FamilyHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, { characterId }) => {
    switch (command.type) {
      case 'family:who':
        return submitFamily(deps, command, characterId, () => runWho(deps, command, characterId))
      case 'family:members':
        return submitReconciled(deps, command, characterId, (actor) =>
          runMembers(deps, command, actor),
        )
      case 'family:list':
        return submitFamily(deps, command, characterId, () => runList(deps))
      default:
        return undefined
    }
  }
}
