import type { Character } from 'shared'
import { isMarried } from '../../marriage/marriageRules.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { MarriageHandlerDeps } from '../marriageDeps.js'

/**
 * 접속 중인 배우자를 찾는다. 미혼이거나 라이브에 없으면 undefined다. 원본 `find_who`(command11.c:1251·:1304)처럼
 * 가시성을 보지 않는다(D5).
 *
 * 저장된 이름과 정확히 같은 사람만 배우자다. 이름은 대소문자를 구분해 유일하므로, 접어서 찾으면 `Kim`의
 * 배우자가 남인 `kim`에게 닿는다.
 */
export function findLiveSpouse(
  deps: Pick<MarriageHandlerDeps, 'liveRegistry'>,
  character: Character,
): LiveCharacter | undefined {
  if (!isMarried(character)) return undefined
  const { spouseName } = character
  return deps.liveRegistry.list().find((entry) => entry.character.name === spouseName)
}
