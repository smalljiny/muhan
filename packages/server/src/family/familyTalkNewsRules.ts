import {
  FAMILY_NEWS_LINE_MAX_BYTES,
  FAMILY_TEXT,
  normalizeChatText,
  stripForbiddenChatChars,
  truncateLegacyBytes,
  type ClientCommand,
} from 'shared'
import type { FamilyStanding } from './familyReconcile.js'

/**
 * family/familyTalkNewsRules — 패거리말과 패거리공지의 순수 판정(family-talk-news 스펙 §3.2·§3.3). 원본 family_talk
 * (command11.c:729-771)와 family_news·newsedit(post.c:287-393)의 판정 순서만 옮긴다. 수신자 찾기·저장·송신은
 * 핸들러가 한다. 표시 W·N 번호는 스펙 §1.1.1·§1.1.2다.
 */

export interface FamilySayInput {
  /** 패거리원인가(PFAMIL). 신청자는 아니다. */
  readonly isMember: boolean
  /** 침묵 상태인가(PSILNC). */
  readonly silenced: boolean
  /** 와이어로 받은 본문. */
  readonly text: string
}

export type FamilySayDecision =
  { readonly ok: true; readonly text: string } | { readonly ok: false; readonly message: string }

/** 패거리말 판정(W1~W3). 통과하면 정규화한 본문을 돌려준다. */
export function judgeFamilySay({ isMember, silenced, text }: FamilySayInput): FamilySayDecision {
  // W1 command11.c:743, W2 command11.c:747, W3 command11.c:752
  if (!isMember) return { ok: false, message: FAMILY_TEXT.sayNotMember }
  if (silenced) return { ok: false, message: FAMILY_TEXT.saySilenced }
  const body = normalizeChatText(text)
  if (body === '') return { ok: false, message: FAMILY_TEXT.sayEmpty }
  return { ok: true, text: body }
}

export interface NewsInput {
  readonly actor: FamilyStanding
  readonly action: Extract<ClientCommand, { type: 'family:news' }>['action']
  /** 저장된 공지. 패거리원의 읽기가 아니면 읽지 않고 빈 배열을 준다. */
  readonly lines: readonly string[]
}

/** 거부 `kind`는 `FAMILY_TEXT`의 키다. */
export type NewsDecision =
  | { readonly kind: 'rosterNotMember' | 'newsNotBoss' | 'newsBadOption' | 'newsNone' }
  | { readonly kind: 'read' | 'write' | 'delete' }

/** 패거리공지 판정(N1~N7). 쓰기 시작은 두목인지 보지 않는다(D7). */
export function judgeNews({ actor, action, lines }: NewsInput): NewsDecision {
  // N1 post.c:299, N3 post.c:324, N5 post.c:333, N7 post.c:342
  if (actor.status !== 'member') return { kind: 'rosterNotMember' }
  if (action === 'delete' && !actor.isBoss) return { kind: 'newsNotBoss' }
  if (action === 'invalid') return { kind: 'newsBadOption' }
  if (action === 'read' && lines.length === 0) return { kind: 'newsNone' }
  return { kind: action }
}

export interface NewsWriteInput {
  readonly actor: FamilyStanding
  /** 저장소가 줄을 붙였는가. 붙일 줄이 없거나 패거리원이 아니라 저장하지 않았으면 null이다. */
  readonly appended: boolean | null
}

export interface NewsWriteDecision {
  readonly kind: 'rosterNotMember' | 'newsFull' | 'newsWritten'
}

/** 공지 남기기 판정(N1·N8). 붙이지 못한 까닭은 전체 상한으로 본다(D6). */
export function judgeNewsWrite({ actor, appended }: NewsWriteInput): NewsWriteDecision {
  // N1 post.c:299 — 쓰는 사이 추방됐을 수 있어 다시 본다. N8 post.c:362
  if (actor.status !== 'member') return { kind: 'rosterNotMember' }
  return { kind: appended === false ? 'newsFull' : 'newsWritten' }
}

/** 저장된 공지 줄을 와이어 규칙에 맞춘다 — 금지 문자 제거와 바이트 절단. 우편 송출 정규화와 같다(#338). */
export function toNewsView(lines: readonly string[]): string[] {
  return lines.map((line) =>
    truncateLegacyBytes(stripForbiddenChatChars(line), FAMILY_NEWS_LINE_MAX_BYTES),
  )
}
