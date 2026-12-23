import type { CharacterRepository } from '../repo/characterRepository.js'
import type { Memo, MemoInsert, MemoRepository } from '../repo/memoRepository.js'

/**
 * 메모 저장소 계약(offline-memo-notes 스펙 §3.1).
 *
 * 메모 흐름이 쓰는 저장소 메서드와 받는 사람 이름 조회(`findActiveByName`)를 한 묶음으로 둔다
 * (`mailStore.ts` 선례). `memoStore`가 없는 조립에서는 메모 기능이 통째로 사라진다.
 */

/** 메모 한 건 저장 입력 — `_id`·`schemaVersion`은 저장소가 채운다. */
export type MemoInput = MemoInsert

/** 저장소가 돌려주는 메모 한 건(남긴 시각 오름차순 목록의 원소). */
export type StoredMemo = Memo

/** 메모 흐름이 쓰는 저장소 계약. 모든 메서드는 저장소 오류를 그대로 throw한다. */
export interface MemoStore {
  /** 이름으로 삭제되지 않은 캐릭터를 찾는다. 없으면 null. */
  findActiveByName(name: string): Promise<{ _id: string; name: string } | null>
  insertMemo(memo: MemoInput): Promise<void>
  countForRecipient(recipientId: string): Promise<number>
  /** 한 보낸이가 그 받는 사람 앞에 남긴 메모 수. */
  countFromSender(recipientId: string, senderId: string): Promise<number>
  listForRecipient(recipientId: string): Promise<StoredMemo[]>
  /** 받는 사람 앞 메모 중 목록의 `_id`만 지운다. */
  deleteDelivered(recipientId: string, ids: readonly string[]): Promise<void>
}

/** createMemoStore가 메모 저장소에서 쓰는 메서드. */
export type MemoStoreMemos = Pick<
  MemoRepository,
  'insertMemo' | 'countForRecipient' | 'countFromSender' | 'listForRecipient' | 'deleteDelivered'
>

/** createMemoStore가 캐릭터 저장소에서 쓰는 메서드. */
export type MemoStoreCharacters = Pick<CharacterRepository, 'findActiveByName'>

/** 부팅 조립 — 메모 저장소와 캐릭터 저장소를 MemoStore 하나로 묶는다. 인자를 그대로 넘긴다. */
export function createMemoStore(memos: MemoStoreMemos, characters: MemoStoreCharacters): MemoStore {
  return {
    findActiveByName: (name) => characters.findActiveByName(name),
    insertMemo: (memo) => memos.insertMemo(memo),
    countForRecipient: (recipientId) => memos.countForRecipient(recipientId),
    countFromSender: (recipientId, senderId) => memos.countFromSender(recipientId, senderId),
    listForRecipient: (recipientId) => memos.listForRecipient(recipientId),
    deleteDelivered: (recipientId, ids) => memos.deleteDelivered(recipientId, ids),
  }
}
