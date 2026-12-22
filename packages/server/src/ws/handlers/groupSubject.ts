import type { Character } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { isInvisibleTo } from '../../world/occupantVisibility.js'
import type { GroupHandlerDeps } from '../groupDeps.js'

/**
 * 추종·그룹 핸들러가 함께 쓰는 "이름을 보일 사람" — 원본 `%M`처럼 수신자 시점으로 이름을 가리는 규칙을 한곳에
 * 둔다(follow-group-commands 스펙 §3.5).
 */

/** 이름과 합성 flags — 수신자 시점 가림 판정의 대상. */
export interface Subject {
  readonly id: string
  readonly name: string
  readonly flags: string
}

/** 이미 읽은 캐릭터로 만든다 — 명령 행위자처럼 flags를 한 번만 합성할 때 쓴다. */
export const subjectFrom = (character: Character, now: number): Subject => ({
  id: character._id,
  name: character.name,
  flags: composeCharacterFlags(character, now),
})

/** 이름이 해석되는 사람만 돌려준다. 빈 문자열은 이름이 아니다. */
export function subjectOf(
  deps: Pick<GroupHandlerDeps, 'resolveCharacterName' | 'resolveActorFlags'>,
  id: string,
): Subject | undefined {
  const name = deps.resolveCharacterName(id)
  if (name === undefined || name === '') return undefined
  return { id, name, flags: deps.resolveActorFlags(id) }
}

/** 관찰자가 보는 이름(원본 `%M`). 투명해서 못 보면 null이다. */
export const nameSeenBy = (
  subject: Subject,
  observerId: string,
  observerFlags: string,
): string | null =>
  isInvisibleTo(subject.flags, observerFlags, subject.id, observerId) ? null : subject.name
