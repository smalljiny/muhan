/**
 * 도움말 주제 판정 (원본 help, command4.c:118-203 — 스펙 §3.4).
 *
 * 순서: 빈 주제 → 목차, `주술` → 주술 목록, `정책` → 정책, handler가 있으면 명령 문서(help.<cmdno>),
 * 주술 이름이면 주술 문서(spell.<spellNo>), 그 밖은 거부. 문서가 없으면 원본 view_file처럼
 * "화일을 읽을 수 없습니다."(misc.c:347)로 거부한다. 상태를 바꾸지 않는 순수 함수다.
 *
 * 번호 표와 자원은 일반 객체라 `'__proto__'`·`'constructor'` 같은 프로토타입 키를 막으려고
 * 모든 조회를 `Object.hasOwn` 가드 뒤에 한다.
 */
import { SPELL_CATALOG, type SpellEntry } from 'shared'
import { HELP_COMMAND_NO } from 'shared/protocol'
import type { HelpCorpus } from './helpCorpus.js'

/** 거부 원문. `info/messages.ts`는 병행 토픽 충돌 지점이라 쓰지 않는다. */
export const HELP_MESSAGES = {
  noFile: '화일을 읽을 수 없습니다.',
  noTopic: '그 명령어에 대한 도움말은 없습니다.',
} as const

export type HelpDocResult =
  | { readonly ok: true; readonly lines: readonly string[] }
  | { readonly ok: false; readonly message: string }

/**
 * 주제에 맞는 주술을 고른다(D8). 카탈로그 순서로 완전 일치가 있으면 그 주술, 없으면 첫 접두 주술이다.
 * 원본의 모호 거부(c4:193-198)는 주석 처리되어 있어 거부하지 않는다. `matchSpellName`은 모호하면
 * 거부하므로 재사용하지 않는다. 빈 주제는 모든 이름의 접두라 여기서 바로 null을 돌려준다
 * (resolveHelpDoc은 1단계에서 빈 주제를 목차로 보내므로 여기까지 오지 않는다).
 */
export function matchHelpSpell(
  topic: string,
  catalog: readonly SpellEntry[] = SPELL_CATALOG,
): SpellEntry | null {
  if (topic === '') return null
  let firstPrefix: SpellEntry | null = null
  for (const spell of catalog) {
    if (spell.koreanName === topic) return spell
    if (firstPrefix === null && spell.koreanName.startsWith(topic)) firstPrefix = spell
  }
  return firstPrefix
}

function docOrNoFile(
  docs: Readonly<Record<string, readonly string[]>>,
  key: number,
): HelpDocResult {
  const id = String(key)
  if (!Object.hasOwn(docs, id)) return { ok: false, message: HELP_MESSAGES.noFile }
  return { ok: true, lines: docs[id]! }
}

/** 스펙 §3.4 순서로 도움말 문서 한 편 또는 원문 거부를 고른다. */
export function resolveHelpDoc(
  corpus: HelpCorpus,
  topic: string,
  handler: string | null,
): HelpDocResult {
  if (topic === '') return { ok: true, lines: corpus.index }
  if (topic === '주술') return { ok: true, lines: corpus.spells }
  if (topic === '정책') return { ok: true, lines: corpus.policy }
  if (handler !== null) {
    if (!Object.hasOwn(HELP_COMMAND_NO, handler)) {
      return { ok: false, message: HELP_MESSAGES.noFile }
    }
    return docOrNoFile(corpus.commands, HELP_COMMAND_NO[handler]!)
  }
  const spell = matchHelpSpell(topic)
  if (spell === null) return { ok: false, message: HELP_MESSAGES.noTopic }
  return docOrNoFile(corpus.spellDocs, spell.spellNo)
}
