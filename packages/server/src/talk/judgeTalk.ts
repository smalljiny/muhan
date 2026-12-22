import type { CreatureInstance, TalkEntry } from 'shared'
import { F_ISSET, MTALKS, MTLKAG } from '../world/hexFlags.js'

/**
 * 대화 순수 판정 — 원본 `talk`(command8.c:826-868)의 K4~K8 갈래를 고른다(monster-keyword-talk §3.5).
 * 몬스터 해석·은신 해제·적대 등록·전송은 핸들러가 결과를 보고 한다. 입력을 바꾸지 않는다.
 *
 * 판정 순서(앞 판정이 이긴다):
 * 1. `base` — 키워드가 없거나 MTALKS가 없음(:826-842). 문구가 비면 `text`가 null이다(:837-839).
 * 2. `silent` — 대화 목록이 없음(:845-847). 원본은 아무 출력 없이 끝나고 MTLKAG도 보지 않는다.
 * 3. `reply` — 키가 완전히 같은 첫 항목(:852-862). MTLKAG를 보지 않는다.
 * 4. `shrug` — 일치 없음(:865-867).
 */

/** `judgeTalk` 입력 — `keyword`가 null이면 기본 대화, `entries`가 undefined면 자원에 파일이 없다. */
export interface TalkInput {
  readonly creature: Pick<CreatureInstance, 'flags' | 'talk'>
  readonly keyword: string | null
  readonly entries: readonly TalkEntry[] | undefined
}

/** 대화 판정 결과. `hostile`이면 핸들러가 플레이어를 몬스터의 적으로 등록한다. */
export type TalkOutcome =
  | { readonly kind: 'base'; readonly text: string | null; readonly hostile: boolean }
  | { readonly kind: 'silent' }
  | { readonly kind: 'reply'; readonly entry: TalkEntry }
  | { readonly kind: 'shrug'; readonly hostile: boolean }

/** 키가 키워드와 완전히 같은 첫 항목(:852-864 `strcmp`). 대소문자·공백을 다듬지 않는다. */
export function matchKeyword(
  entries: readonly TalkEntry[],
  keyword: string,
): TalkEntry | undefined {
  return entries.find((entry) => entry.key === keyword)
}

/** 대화 한 건을 판정한다(§1.1.1 K4~K8). */
export function judgeTalk({ creature, keyword, entries }: TalkInput): TalkOutcome {
  const hostile = F_ISSET(creature.flags, MTLKAG)
  if (keyword === null || !F_ISSET(creature.flags, MTALKS)) {
    const text = creature.talk ?? ''
    return { kind: 'base', text: text === '' ? null : text, hostile }
  }
  if (entries === undefined || entries.length === 0) return { kind: 'silent' }

  const entry = matchKeyword(entries, keyword)
  return entry === undefined ? { kind: 'shrug', hostile } : { kind: 'reply', entry }
}
