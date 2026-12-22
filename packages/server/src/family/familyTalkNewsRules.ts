import { FAMILY_TEXT, normalizeChatText } from 'shared'

/**
 * family/familyTalkNewsRules — 패거리말의 순수 판정(family-talk-news 스펙 §3.2). 원본 family_talk
 * (command11.c:729-771)의 판정 순서만 옮긴다. 수신자 찾기와 송신은 핸들러가 한다. 표시 W 번호는 스펙 §1.1.1이다.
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
