import { FAMILY_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { toShownFamilyName } from '../../family/familyName.js'
import { findWarTarget, judgeWar } from '../../family/familyWarRules.js'
import type { Family } from '../../repo/familyRepository.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { ActorContext } from '../actorContext.js'
import type { FamilyHandlerDeps } from '../familyDeps.js'
import { safeLogError } from '../isolate.js'
import { broadcastWorldNotice, type ChatNoticeEvent } from '../worldNotice.js'
import { findOnlineBoss, mirrorId } from './familyActor.js'
import {
  announceFamily,
  sendIsolated,
  submitReconciled,
  type FamilyCommand,
} from './familyCommand.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/** 선전포고(`family:war`) 핸들러 — 원본 `call_war`(special1.c:178-256), family-war 스펙 §3.2. */

type WarCommand = Extract<FamilyCommand, { type: 'family:war' }>

/** 새로 읽은 표에서 이 사람이 두목인 패거리. 두목이 아니면 null이다. 소속은 정리를 마친 거울로 본다. */
function bossedFamily(families: readonly Family[], live: LiveCharacter): Family | null {
  const own = families.find(({ id }) => id === mirrorId(live))
  if (own === undefined || own.dissolved) return null
  return own.bossName === live.character.name ? own : null
}

/** 취소와 수락을 알린다(원본 `broadcast`). 잡담듣기 거부자는 빼지만 명령을 친 본인은 늘 받는다(D3). */
function announceToListeners(
  deps: FamilyHandlerDeps,
  actorId: string,
  notice: ChatNoticeEvent['notice'],
): void {
  const event: ChatNoticeEvent = { type: 'chat:notice', notice }
  const { liveRegistry, sendToCharacter, logger } = deps
  sendIsolated(deps, actorId, event)
  broadcastWorldNotice(
    { liveRegistry, sendToCharacter, logError: safeLogError(logger) },
    () => event,
    { refuseNoBroadcast: true, exclude: actorId },
  )
}

/** 선포, 취소, 수락(W1~W11). 표를 읽은 뒤부터 공지까지는 한 동기 구간이다. */
async function runWar(
  deps: FamilyHandlerDeps,
  command: WarCommand,
  actorId: string,
): Promise<ServerEvent | undefined> {
  const { store, liveRegistry } = deps
  const families = await store.listFamilies()
  const live = liveRegistry.get(actorId)
  if (live === undefined) return undefined

  const target = findWarTarget(families, command.target)
  const decision = judgeWar({
    own: bossedFamily(families, live),
    hasTarget: command.target !== '',
    target,
    bossOnline: target !== null && findOnlineBoss(deps, target.bossName) !== undefined,
    status: store.war.current(),
  })
  switch (decision.kind) {
    case 'declare': {
      const { family, target: enemy } = decision
      store.war.change({ kind: 'declared', challenger: family, target: enemy })
      announceFamily(deps, {
        kind: 'warDeclared',
        family: toShownFamilyName(family.name),
        target: toShownFamilyName(enemy.name),
      })
      return undefined
    }
    case 'cancel':
      store.war.change({ kind: 'none' })
      announceToListeners(deps, actorId, {
        kind: 'warCancelled',
        family: toShownFamilyName(decision.family.name),
      })
      return undefined
    case 'accept': {
      const { family, challenger } = decision
      store.war.change({ kind: 'war', accepter: family, challenger })
      announceToListeners(deps, actorId, {
        kind: 'warAccepted',
        family: toShownFamilyName(family.name),
      })
      return undefined
    }
    case 'warBossOffline':
      return ruleRejected(FAMILY_TEXT.warBossOffline(decision.bossName), command.id)
    default:
      return ruleRejected(FAMILY_TEXT[decision.kind], command.id)
  }
}

/** 선전포고 명령의 핸들러 팩토리. */
export function createFamilyWarHandler(
  deps: FamilyHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, { characterId }) => {
    // 라우터는 family:war에만 이 핸들러를 연결한다 — 형제 핸들러와 같은 방어선.
    if (command.type !== 'family:war') return undefined
    return submitReconciled(deps, command, characterId, () => runWar(deps, command, characterId))
  }
}
