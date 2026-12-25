import type { CharacterRepository } from '../repo/characterRepository.js'
import type { MailRepository } from '../repo/mailRepository.js'

/**
 * 사용자정보 조회 저장소 계약(user-finger-lookup 스펙 §3.3).
 *
 * 우편 기능 묶음(`MailStore`)을 넓히지 않고 따로 둔다(D6, `memoStore.ts` 선례) — `mailStore` 없는
 * 조립의 의미를 바꾸지 않는다.
 */

/** 이름으로 찾은 캐릭터의 조회 프로필. 저장 문서에 없는 시각은 키가 없다. */
export interface FingerProfile {
  readonly _id: string
  readonly name: string
  readonly class: number
  readonly race: number
  readonly lastSeenAtMs?: number
  readonly lastSeenTick?: number
}

/** 사용자정보 흐름이 쓰는 저장소 계약. 모든 메서드는 저장소 오류를 그대로 throw한다. */
export interface FingerStore {
  /** 이름으로 삭제되지 않은 캐릭터의 조회 프로필. 없으면 null. 후보 규칙은 findActiveByName과 같다. */
  findProfileByName(name: string): Promise<FingerProfile | null>
  /** 받는 사람 앞 가장 최근 편지의 보낸 시각(epoch ms). 편지가 없으면 null. */
  latestMailAt(recipientId: string): Promise<number | null>
}

/** 부팅 조립 — 캐릭터 저장소와 우편 저장소의 조회 하나씩을 FingerStore로 묶는다. */
export function createFingerStore(
  characters: Pick<CharacterRepository, 'findFingerProfileByName'>,
  mails: Pick<MailRepository, 'latestSentAt'>,
): FingerStore {
  return {
    findProfileByName: (name) => characters.findFingerProfileByName(name),
    latestMailAt: (recipientId) => mails.latestSentAt(recipientId),
  }
}
