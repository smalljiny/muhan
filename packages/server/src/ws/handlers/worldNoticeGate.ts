import type { ServerEvent } from 'shared'
import { pleaseWaitMessage } from '../castGates.js'
import type { WorldNoticeCooldown } from '../worldNoticeCooldown.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 전체 공지의 대기시간을 확인한다(world-notice-cooldown 스펙 §3.2). 낼 수 있으면 기록하고 undefined, 아니면
 * 기록하지 않고 거부 이벤트를 돌려준다. 원래 판정이 끝난 뒤, 상태를 바꾸기 바로 앞에서 같은 동기 구간에 부른다.
 */
export function claimWorldNotice(
  { noticeCooldown }: { readonly noticeCooldown: WorldNoticeCooldown },
  characterId: string,
  now: number,
  correlationId: string | undefined,
): ServerEvent | undefined {
  const remaining = noticeCooldown.remaining(characterId, now)
  if (remaining > 0) return ruleRejected(pleaseWaitMessage(remaining), correlationId)
  noticeCooldown.record(characterId, now)
  return undefined
}
