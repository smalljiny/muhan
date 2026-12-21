import {
  MAILBOX_MAX_LETTERS,
  MAIL_LINE_MAX_BYTES,
  MAIL_RECIPIENT_MAX,
  MAIL_TEXT,
  stripForbiddenChatChars,
  truncateLegacyBytes,
  type MailLetterView,
  type ServerEvent,
} from 'shared'
import type { MailStore, StoredLetter } from './mailStore.js'

/**
 * 우편 흐름 — 보내기 시작·확정, 읽기, 지우기(post-office-mail 스펙 §3.3, 원본 post.c:28-194).
 *
 * ## 판정 순서
 * 보내기는 ①우체국 ②받는 사람 인자 ③받는 사람 존재 ④우편함 상한 ⑤저장 순서다. ①②는 동기
 * 게이트(mailGates)가 핸들러에서 먼저 보고, 이 모듈은 저장소가 필요한 ③~⑤를 맡는다.
 * 확정(`sendMail`)은 시작과 같은 ①~③을 다시 탄다(무상태 확정, D4) — 시작 뒤 받는 사람이
 * 지워졌으면 확정에서 거부된다. 줄 없는 확정은 원본처럼 아무것도 쓰지 않고 보냄으로 답한다
 * (post.c:91-95 `.`만 친 경우).
 *
 * ## 우편함 상한은 근사(OQ2)
 * ④ 개수 조회와 ⑤ 저장 사이에 다른 보낸이가 끼면 상한을 넘을 수 있다. 같은 보낸이의 경쟁은
 * 캐릭터별 직렬 레인이 없애고, 넘친 편지는 읽기 한도(40통)가 덮는다(D3).
 *
 * ## 송출 정규화(#338)
 * 저장 스키마는 금지 문자를 검사하지 않는다 — 와이어 금지 집합을 넓혀도 저장된 문서 로드가 깨지지
 * 않게 하기 위해서다. 그래서 `readMail`이 `mail:letters`를 만들 때 각 줄에서 본문 금지 문자를 지우고
 * (앞뒤 공백 보존) 79바이트로 잘라 이벤트 스키마를 늘 통과하게 한다. 보낸이 이름은 저장 스키마가
 * 1자 이상을 보장하므로 이벤트 상한(64자)으로만 자른다.
 *
 * 시각은 인자로 받는다. 저장소 오류는 잡지 않고 그대로 전파한다(로그·`internal` 응답은 핸들러 몫).
 */

/** 흐름 결과 — 성공 이벤트 또는 원문 거부 문구. */
export type MailServiceResult =
  | { readonly ok: true; readonly event: ServerEvent }
  | { readonly ok: false; readonly message: string }

/** 보내는 캐릭터. */
export interface MailActor {
  readonly id: string
  readonly name: string
}

/** 확정 입력 — 와이어 `mail:send`의 본문. */
export interface MailSendInput {
  readonly recipient: string
  readonly lines: readonly string[]
}

const NO_SUCH_USER: MailServiceResult = { ok: false, message: MAIL_TEXT.noSuchUser }

/** 보내기 시작 ③ — 받는 사람을 찾아 서버가 찾은 저장 이름으로 쓰기를 허락한다. */
export async function composeMail(store: MailStore, recipient: string): Promise<MailServiceResult> {
  const found = await store.findActiveByName(recipient)
  if (found === null) return NO_SUCH_USER
  return { ok: true, event: { type: 'mail:composing', recipient: found.name } }
}

/** 보내기 확정 ③받는 사람 ④우편함 ⑤저장. */
export async function sendMail(
  store: MailStore,
  actor: MailActor,
  input: MailSendInput,
  now: Date,
): Promise<MailServiceResult> {
  const found = await store.findActiveByName(input.recipient)
  if (found === null) return NO_SUCH_USER
  if (input.lines.length === 0) return { ok: true, event: { type: 'mail:sent' } }
  const count = await store.countForRecipient(found._id)
  if (count >= MAILBOX_MAX_LETTERS) return { ok: false, message: MAIL_TEXT.mailboxFull }
  await store.insertLetter({
    recipientId: found._id,
    senderId: actor.id,
    senderName: actor.name,
    sentAt: now,
    lines: [...input.lines],
  })
  return { ok: true, event: { type: 'mail:sent' } }
}

/** 저장된 편지 한 통을 송출 뷰로 바꾼다 — 금지 문자 제거·바이트 절단(#338). */
function toLetterView(letter: StoredLetter): MailLetterView {
  return {
    sender: letter.senderName.slice(0, MAIL_RECIPIENT_MAX),
    sentAt: letter.sentAt.getTime(),
    lines: letter.lines.map((line) =>
      truncateLegacyBytes(stripForbiddenChatChars(line), MAIL_LINE_MAX_BYTES),
    ),
  }
}

/** 읽기 — 보낸 순 목록을 돌려준다. 읽어도 지우지 않는다(post.c:152 없음 문구). */
export async function readMail(store: MailStore, characterId: string): Promise<MailServiceResult> {
  const letters = await store.listForRecipient(characterId)
  if (letters.length === 0) return { ok: false, message: MAIL_TEXT.noLetters }
  return { ok: true, event: { type: 'mail:letters', letters: letters.map(toLetterView) } }
}

/** 지우기 — 편지가 없어도 같은 결과다(post.c:189). */
export async function deleteMail(
  store: MailStore,
  characterId: string,
): Promise<MailServiceResult> {
  await store.deleteAllForRecipient(characterId)
  return { ok: true, event: { type: 'mail:deleted' } }
}
