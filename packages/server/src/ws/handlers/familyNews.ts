import { FAMILY_TEXT, type ClientCommand, type ServerEvent } from 'shared'
import { judgeNews, judgeNewsWrite, toNewsView } from '../../family/familyTalkNewsRules.js'
import type { ActorContext } from '../actorContext.js'
import type { FamilyHandlerDeps } from '../familyDeps.js'
import { mirrorId, type ReconciledActor } from './familyActor.js'
import { submitReconciled, type FamilyCommand } from './familyCommand.js'
import type { HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 패거리공지(`family:news`·`family:newsWrite`) 핸들러 — 원본 `family_news`·`newsedit`(post.c:287-393),
 * family-talk-news 스펙 §3.3.
 *
 * - 패거리 번호는 레인에서 정리한 소속에서만 얻는다. 다른 패거리의 공지를 읽거나 지우는 길이 없다.
 * - 줄 편집 상태를 갖지 않는다. 클라이언트가 모은 줄을 한 번에 받고 소속(N1)을 다시 본다(D9).
 */

type NewsCommand = Extract<FamilyCommand, { type: 'family:news' }>
type NewsWriteCommand = Extract<FamilyCommand, { type: 'family:newsWrite' }>

/** 공지 읽기·쓰기 시작·지우기(N1~N7). */
async function runNews(
  { store }: FamilyHandlerDeps,
  { action, id }: NewsCommand,
  { standing }: ReconciledActor,
): Promise<ServerEvent> {
  const familyId = standing.status === 'member' ? standing.family.id : null
  const lines = familyId !== null && action === 'read' ? await store.readNews(familyId) : []
  const decision = judgeNews({ actor: standing, action, lines })
  switch (decision.kind) {
    case 'read':
      return { type: 'family:newsShown', lines: toNewsView(lines) }
    case 'write':
      return { type: 'family:composing', step: 'news' }
    case 'delete':
      // 지우기 판정은 패거리원에게만 난다.
      if (familyId !== null) await store.clearNews(familyId)
      return { type: 'family:result', result: { kind: 'newsDeleted' } }
    default:
      return ruleRejected(FAMILY_TEXT[decision.kind], id)
  }
}

/** 모은 줄 남기기(N1·N8·N9). 줄이 없으면 저장하지 않고 남겼다고 답한다. */
async function runNewsWrite(
  { store, nowDate }: FamilyHandlerDeps,
  { lines, id }: NewsWriteCommand,
  { standing }: ReconciledActor,
): Promise<ServerEvent> {
  const appended =
    standing.status === 'member' && lines.length > 0
      ? await store.appendNews(standing.family.id, lines, nowDate())
      : null
  const { kind } = judgeNewsWrite({ actor: standing, appended })
  return kind === 'newsWritten'
    ? { type: 'family:result', result: { kind } }
    : ruleRejected(FAMILY_TEXT[kind], id)
}

/**
 * 새로 접속한 패거리원에게 공지를 보낸다(player.c:234-241). 공지가 없으면 보내지 않는다. 읽는 사이 나갔거나
 * 다시 배치됐거나 거울이 `familyId`를 떠났으면 그만둔다. 확인부터 송신까지는 같은 동기 구간이다.
 */
export async function sendEntryNews(
  {
    store,
    liveRegistry,
    sendToCharacter,
  }: Pick<FamilyHandlerDeps, 'store' | 'liveRegistry' | 'sendToCharacter'>,
  characterId: string,
  familyId: number,
  isCurrent: () => boolean,
): Promise<void> {
  const lines = await store.readNews(familyId)
  const live = isCurrent() ? liveRegistry.get(characterId) : undefined
  if (lines.length === 0 || live === undefined || mirrorId(live) !== familyId) return
  sendToCharacter(characterId, { type: 'family:newsShown', lines: toNewsView(lines) })
}

/** 패거리공지 명령 둘의 핸들러 팩토리. */
export function createFamilyNewsHandler(
  deps: FamilyHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, { characterId }) => {
    switch (command.type) {
      case 'family:news':
        return submitReconciled(deps, command, characterId, (actor) =>
          runNews(deps, command, actor),
        )
      case 'family:newsWrite':
        return submitReconciled(deps, command, characterId, (actor) =>
          runNewsWrite(deps, command, actor),
        )
      default:
        return undefined
    }
  }
}
