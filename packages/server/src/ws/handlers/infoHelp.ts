import type { ServerEvent } from 'shared'
import { defaultHelpCorpus, type HelpCorpus } from '../../help/helpCorpus.js'
import { resolveHelpDoc } from '../../help/helpLookup.js'
import type { InfoHandlerDeps } from '../infoDeps.js'
import { safeLogError } from '../isolate.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { InfoCommand } from './infoCommandTypes.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 도움말(원본 help, command4.c:118-203)·환영(welcome, command4.c:212-225) 응답 조립 (스펙 §3.3·D13).
 *
 * 자원은 첫 요청 때 `defaultHelpCorpus()`가 읽는다. 로더가 throw하면 로그 1건을 남기고 `error{internal}`
 * (명령 id 반향)로 답한다. 성공은 본인에게 `info:result{action, lines}` 1건이며 상관 키를 싣지 않고,
 * 거부는 `error{rule_rejected, 원문}`이 명령 id를 반향한다. 상태를 바꾸지 않는다.
 */

type HelpCommand = Extract<InfoCommand, { action: 'help' }>
type WelcomeCommand = Extract<InfoCommand, { action: 'welcome' }>

/** 로그만 쓰는 deps 부분 — 새 deps를 더하지 않는다. */
type HelpDeps = Pick<InfoHandlerDeps, 'logger'>

const HELP_INTERNAL_MESSAGE = '도움말 자원을 읽을 수 없습니다'

/** 자원을 읽는다. 실패하면 로그를 남기고 돌려줄 internal 오류를 싣는다. */
function readCorpus(
  deps: HelpDeps,
  command: InfoCommand,
  loadCorpus: () => HelpCorpus,
): { ok: true; corpus: HelpCorpus } | { ok: false; error: ServerEvent } {
  try {
    return { ok: true, corpus: loadCorpus() }
  } catch (err) {
    safeLogError(deps.logger)({ err, action: command.action }, '도움말 자원 로드 실패')
    return { ok: false, error: makeErrorEvent('internal', HELP_INTERNAL_MESSAGE, command.id) }
  }
}

/** 도움말 — 스펙 §3.4 순서로 고른 문서 한 편 또는 원문 거부. */
export function runHelp(
  deps: HelpDeps,
  command: HelpCommand,
  loadCorpus: () => HelpCorpus = defaultHelpCorpus,
): ServerEvent {
  const read = readCorpus(deps, command, loadCorpus)
  if (!read.ok) return read.error
  const doc = resolveHelpDoc(read.corpus, command.topic, command.handler)
  if (!doc.ok) return ruleRejected(doc.message, command.id)
  return { type: 'info:result', action: 'help', lines: [...doc.lines] }
}

/** 환영 — 환영 문서 한 편. */
export function runWelcome(
  deps: HelpDeps,
  command: WelcomeCommand,
  loadCorpus: () => HelpCorpus = defaultHelpCorpus,
): ServerEvent {
  const read = readCorpus(deps, command, loadCorpus)
  if (!read.ok) return read.error
  return { type: 'info:result', action: 'welcome', lines: [...read.corpus.welcome] }
}
