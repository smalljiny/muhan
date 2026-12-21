import { MAIL_TEXT, type RoomNode } from 'shared'
import { hasFlag } from '../world/door.js'
import { RPOSTO } from '../world/roomFlags.js'

/**
 * 우편 명령의 동기 게이트 — 원본 `postsend`(post.c:39-47)·`postread`(post.c:143-146)·
 * `postdelete`(post.c:182-185)의 앞 판정을 옮긴다(post-office-mail 스펙 G1·G2).
 *
 * 보내기는 ①우체국 ②받는 사람 인자 순서로 본다. 첫 거부에서 멈추고 원문 문구를 돌려준다.
 * 보내기 문구는 "여기는", 읽기·지우기 문구는 "이곳은"으로 원문이 다르다.
 * ③받는 사람 존재 이하 저장소가 필요한 판정은 mailService가 맡는다.
 *
 * 순수 함수다 — 입력을 읽기만 하고 저장소·시각·rng를 쓰지 않는다.
 */

/** 게이트 결과. */
export type MailGateResult =
  { readonly ok: true } | { readonly ok: false; readonly message: string }

/** 보내기 동기 게이트 입력. */
export interface MailSendGateInput {
  /** 행위자 현재 방 flags — RPOSTO만 읽는다. */
  readonly roomFlags: RoomNode['flags']
  /** 받는 사람 인자. 없거나 빈 문자열이면 인자 없음이다. */
  readonly recipient?: string | undefined
}

const PASS: MailGateResult = { ok: true }

/** 보내기 ①우체국(post.c:40) ②받는 사람 인자(post.c:45). */
export function checkMailSendSync(input: MailSendGateInput): MailGateResult {
  if (!hasFlag(input.roomFlags, RPOSTO)) return { ok: false, message: MAIL_TEXT.notPostOfficeSend }
  if (input.recipient === undefined || input.recipient === '') {
    return { ok: false, message: MAIL_TEXT.noRecipient }
  }
  return PASS
}

/** 읽기(post.c:144)·지우기(post.c:183)의 우체국 문구. 두 원문이 같다. */
const NOT_POST_OFFICE: Readonly<Record<'read' | 'delete', string>> = {
  read: MAIL_TEXT.notPostOffice,
  delete: MAIL_TEXT.notPostOffice,
}

/** 읽기·지우기 ①우체국. */
export function checkPostOffice(
  roomFlags: RoomNode['flags'],
  action: 'read' | 'delete',
): MailGateResult {
  if (!hasFlag(roomFlags, RPOSTO)) return { ok: false, message: NOT_POST_OFFICE[action] }
  return PASS
}
