import {
  MEMO_INBOX_MAX,
  MEMO_LINE_MAX_BYTES,
  MEMO_PER_SENDER_MAX,
  MEMO_TEXT,
  memoExceedsLimit,
  normalizeChatText,
  truncateLegacyBytes,
  type MemoView,
} from 'shared'
import { toSenderName } from '../mail/senderName.js'
import type { MemoStore, StoredMemo } from './memoStore.js'

/**
 * 메모 흐름 — 남기기 판정과 송출 정규화(offline-memo-notes 스펙 §3.3·§3.5, 원본 command12.c:84-149).
 *
 * ## 판정 순서
 * 받는 사람 존재(W3) → 길이(W4) → 빈 본문(W7) → 받는 사람당 상한(포트) → 보낸이별
 * 상한(포트) → 저장 → 남김(W10).
 * W4가 W7보다 먼저라 공백만으로 80바이트를 넘긴 본문은 "너무 깁니다"로 끝난다. 받는 사람의
 * 접속 여부는 보지 않는다(D8).
 *
 * ## 상한 둘(D4)
 * 받는 사람당 20건은 근사다. 개수 조회와 저장 사이에 다른 보낸이가 끼면 넘을 수 있고, 넘친 메모는
 * 읽기 한도(40건)가 덮는다. 보낸이별 5건은 한 사람이 남의 메모함을 다 채우지 못하게 한다. 같은
 * 보낸이의 명령은 캐릭터별 직렬 레인에서 하나씩 돌아 경쟁으로 넘치지 않는다. 자기 자신에게 남기는
 * 메모도 같은 상한을 따른다.
 *
 * ## 송출 정규화(#338)
 * 저장 스키마는 금지 문자를 검사하지 않으므로 `toMemoView`가 이벤트 스키마를 늘 통과하게 바꾼다.
 * 본문은 다시 정규화해 80바이트로 자른다. 보낸이 이름은 우편과 함께 쓰는 `toSenderName`이 이름 금지
 * 문자를 지운 뒤 코드 포인트 64자로 자르고, 보이는 글자가 남지 않으면 "누군가"로 바꾼다.
 *
 * 시각은 인자로 받는다. 저장소 오류는 잡지 않고 그대로 전파한다(로그·`internal` 응답은 핸들러 몫).
 */

/** 남기기 결과 — 남김 또는 거부 문구. */
export type MemoWriteResult =
  { readonly kind: 'written' } | { readonly kind: 'rejected'; readonly message: string }

/** 메모를 남기는 캐릭터. */
export interface MemoActor {
  readonly id: string
  readonly name: string
}

/** 남기기 입력 — 와이어 `memo:write`의 본문. */
export interface MemoWriteInput {
  readonly recipient: string
  readonly text: string
}

function rejected(message: string): MemoWriteResult {
  return { kind: 'rejected', message }
}

/** 메모 한 건을 원본 판정 순서로 남긴다. 거부면 아무것도 저장하지 않는다. */
export async function writeMemo(
  store: MemoStore,
  actor: MemoActor,
  input: MemoWriteInput,
  now: Date,
): Promise<MemoWriteResult> {
  const found = await store.findActiveByName(input.recipient)
  if (found === null) return rejected(MEMO_TEXT.noSuchUser)
  if (memoExceedsLimit(input.recipient, input.text)) return rejected(MEMO_TEXT.tooLong)
  const body = normalizeChatText(input.text)
  if (body === '') return rejected(MEMO_TEXT.emptyBody)
  const count = await store.countForRecipient(found._id)
  if (count >= MEMO_INBOX_MAX) return rejected(MEMO_TEXT.inboxFull)
  const fromSender = await store.countFromSender(found._id, actor.id)
  if (fromSender >= MEMO_PER_SENDER_MAX) return rejected(MEMO_TEXT.senderFull)
  await store.insertMemo({
    recipientId: found._id,
    senderId: actor.id,
    senderName: actor.name,
    sentAt: now,
    text: body,
  })
  return { kind: 'written' }
}

/**
 * 저장된 메모 한 건을 송출 뷰로 바꾼다(#338). 저장 스키마는 금지 문자를 검사하지 않으므로 이름과
 * 본문을 다시 정규화한다. 본문은 다 지워져 비어도 그대로 보낸다.
 */
export function toMemoView(memo: StoredMemo): MemoView {
  return {
    sender: toSenderName(memo.senderName),
    sentAt: memo.sentAt.getTime(),
    text: truncateLegacyBytes(normalizeChatText(memo.text), MEMO_LINE_MAX_BYTES),
  }
}
