import type { CharacterRepository } from '../repo/characterRepository.js'
import type { MailLetter, MailLetterInsert, MailRepository } from '../repo/mailRepository.js'

/**
 * 우편 저장소 계약(post-office-mail 스펙 §3.1, 계획 OQ7).
 *
 * 우편 흐름(mailService)이 쓰는 저장소 메서드를 한 묶음으로 둔다. 받는 사람 이름 조회
 * (`findActiveByName`)도 여기에 함께 둔다 — 진입 seam(`LiveWorldWiringBundle.characterRepo`)을
 * 넓히지 않고, `mailStore`가 없는 조립에서 우편 기능과 함께 사라지게 하기 위해서다(OQ7).
 *
 * 묶음 파일이 타입만 가져가도록 런타임 의존은 `createMailStore` 하나뿐이고 import는 모두 타입이다.
 */

/** 편지 한 통 저장 입력 — `_id`·`schemaVersion`은 저장소가 채운다. */
export type MailLetterInput = MailLetterInsert

/** 저장소가 돌려주는 편지 한 통(보낸 시각 오름차순 목록의 원소). */
export type StoredLetter = MailLetter

/** 우편 흐름이 쓰는 저장소 계약. 모든 메서드는 저장소 오류를 그대로 throw한다. */
export interface MailStore {
  /** 이름으로 삭제되지 않은 캐릭터를 찾는다(OQ1 후보 규칙). 없으면 null. */
  findActiveByName(name: string): Promise<{ _id: string; name: string } | null>
  insertLetter(letter: MailLetterInput): Promise<void>
  listForRecipient(recipientId: string): Promise<StoredLetter[]>
  hasLetters(recipientId: string): Promise<boolean>
  countForRecipient(recipientId: string): Promise<number>
  /** 한 보낸이가 그 받는 사람 앞에 보낸 편지 수. */
  countFromSender(recipientId: string, senderId: string): Promise<number>
  deleteAllForRecipient(recipientId: string): Promise<void>
  /** 그 받는 사람의 편지 중 목록의 id만 지운다. 빈 목록은 throw한다. */
  deleteLetters(recipientId: string, letterIds: readonly string[]): Promise<void>
}

/** createMailStore가 우편 저장소에서 쓰는 메서드. */
export type MailStoreMails = Pick<
  MailRepository,
  | 'insertLetter'
  | 'listForRecipient'
  | 'hasLetters'
  | 'countForRecipient'
  | 'countFromSender'
  | 'deleteAllForRecipient'
  | 'deleteLetters'
>

/** createMailStore가 캐릭터 저장소에서 쓰는 메서드. */
export type MailStoreCharacters = Pick<CharacterRepository, 'findActiveByName'>

/** 부팅 조립 — 우편 저장소와 캐릭터 저장소를 MailStore 하나로 묶는다. 인자를 그대로 넘긴다. */
export function createMailStore(mails: MailStoreMails, characters: MailStoreCharacters): MailStore {
  return {
    findActiveByName: (name) => characters.findActiveByName(name),
    insertLetter: (letter) => mails.insertLetter(letter),
    listForRecipient: (recipientId) => mails.listForRecipient(recipientId),
    hasLetters: (recipientId) => mails.hasLetters(recipientId),
    countForRecipient: (recipientId) => mails.countForRecipient(recipientId),
    countFromSender: (recipientId, senderId) => mails.countFromSender(recipientId, senderId),
    deleteAllForRecipient: (recipientId) => mails.deleteAllForRecipient(recipientId),
    deleteLetters: (recipientId, letterIds) => mails.deleteLetters(recipientId, letterIds),
  }
}
