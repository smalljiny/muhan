import {
  MAILBOX_MAX_LETTERS,
  MAIL_LINE_MAX_BYTES,
  MAIL_PER_SENDER_MAX,
  MAIL_RECIPIENT_MAX,
  MAIL_TEXT,
  stripForbiddenChatChars,
  stripForbiddenNameChars,
  truncateLegacyBytes,
  type MailLetterView,
  type ServerEvent,
} from 'shared'
import type { MailStore, StoredLetter } from './mailStore.js'

/**
 * 우편 흐름 — 보내기 시작·확정, 읽기, 지우기(post-office-mail 스펙 §3.3, 원본 post.c:28-194).
 *
 * ## 판정 순서
 * 보내기는 ①우체국 ②받는 사람 인자 ③받는 사람 존재 ④상한 둘(받는 사람당 → 보낸이별) ⑤저장
 * 순서다. ①②는 동기 게이트(mailGates)가 핸들러에서 먼저 보고, 이 모듈은 저장소가 필요한 ③~⑤를
 * 맡는다. 시작(`composeMail`)도 ④까지 본다 — 다 쓴 편지를 버리지 않도록 미리 알리는 것이다.
 * 확정(`sendMail`)은 시작과 같은 ①~④를 다시 탄다(무상태 확정, D4) — 시작 뒤 받는 사람이
 * 지워졌거나 우편함이 찼으면 확정에서 거부된다. 줄 없는 확정은 ④를 보지 않고 원본처럼 아무것도
 * 쓰지 않은 채 보냄으로 답한다(post.c:91-95 `.`만 친 경우).
 *
 * ## 상한 둘(포트)
 * 원본에는 편지 수 제한이 없다. 받는 사람당 20통은 근사다(OQ2). ④ 개수 조회와 ⑤ 저장 사이에 다른
 * 보낸이가 끼면 넘을 수 있고, 넘친 편지는 읽기 한도(40통)가 덮는다(D3). 보낸이별 5통은 한 사람이
 * 남의 우편함을 다 채우지 못하게 한다. 같은 보낸이의 명령은 캐릭터별 직렬 레인에서 하나씩 돌아
 * 경쟁으로 넘치지 않는다. 자기 자신에게 보내는 편지도 같은 상한을 따른다.
 *
 * ## 송출 정규화(#338)
 * 저장 스키마는 금지 문자를 검사하지 않는다 — 와이어 금지 집합을 넓혀도 저장된 문서 로드가 깨지지
 * 않게 하기 위해서다. 그래서 `readMail`이 `mail:letters`를 만들 때 각 줄에서 본문 금지 문자를 지우고
 * (앞뒤 공백 보존) 79바이트로 잘라 이벤트 스키마를 늘 통과하게 한다. 보낸이 이름은 이름 금지 문자를
 * 지운 뒤 이벤트 상한(코드 포인트 64자)으로 자르고, 보이는 글자가 남지 않으면 "누군가"로 바꾼다 —
 * 이름 하나 때문에 목록 전체가 버려지지 않게 한다.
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

/** ④ 상한 둘의 판정 — 걸리면 거부 결과, 아니면 null. 시작과 확정이 함께 쓴다. */
async function checkMailboxLimits(
  store: MailStore,
  recipientId: string,
  senderId: string,
): Promise<MailServiceResult | null> {
  const count = await store.countForRecipient(recipientId)
  if (count >= MAILBOX_MAX_LETTERS) return { ok: false, message: MAIL_TEXT.mailboxFull }
  const fromSender = await store.countFromSender(recipientId, senderId)
  if (fromSender >= MAIL_PER_SENDER_MAX) return { ok: false, message: MAIL_TEXT.senderFull }
  return null
}

/** 보내기 시작 ③받는 사람 ④상한 — 서버가 찾은 저장 이름으로 쓰기를 허락한다. */
export async function composeMail(
  store: MailStore,
  actor: MailActor,
  recipient: string,
): Promise<MailServiceResult> {
  const found = await store.findActiveByName(recipient)
  if (found === null) return NO_SUCH_USER
  const refused = await checkMailboxLimits(store, found._id, actor.id)
  if (refused !== null) return refused
  return { ok: true, event: { type: 'mail:composing', recipient: found.name } }
}

/** 보내기 확정 ③받는 사람 ④상한 ⑤저장. */
export async function sendMail(
  store: MailStore,
  actor: MailActor,
  input: MailSendInput,
  now: Date,
): Promise<MailServiceResult> {
  const found = await store.findActiveByName(input.recipient)
  if (found === null) return NO_SUCH_USER
  if (input.lines.length === 0) return { ok: true, event: { type: 'mail:sent' } }
  const refused = await checkMailboxLimits(store, found._id, actor.id)
  if (refused !== null) return refused
  await store.insertLetter({
    recipientId: found._id,
    senderId: actor.id,
    senderName: actor.name,
    sentAt: now,
    lines: [...input.lines],
  })
  return { ok: true, event: { type: 'mail:sent' } }
}

/** 보이는 글자가 없는 보낸이 이름의 대체 — 클라이언트가 이름을 모를 때 쓰는 말과 같다. */
const UNKNOWN_SENDER = '누군가'

/** 저장된 보낸이 이름을 송출 이름으로 바꾼다. 코드 포인트로 잘라 이모지를 반쪽 내지 않는다. */
function toSenderName(stored: string): string {
  const name = [...stripForbiddenNameChars(stored)].slice(0, MAIL_RECIPIENT_MAX).join('')
  return name.trim() === '' ? UNKNOWN_SENDER : name
}

/** 저장된 편지 한 통을 송출 뷰로 바꾼다 — 이름 정규화, 줄의 금지 문자 제거·바이트 절단(#338). */
function toLetterView(letter: StoredLetter): MailLetterView {
  return {
    sender: toSenderName(letter.senderName),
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
