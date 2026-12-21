// composer 우편 갈래(post-office-mail 계획 Story 8 T8.2, 스펙 §3.6·D7, OQ5). 원본은 postedit(post.c:83-118).
// - 첫 글자가 '.'인 줄은 확정이다. 나머지 글자는 버리고 모은 줄 전부를 `mail:send` 하나로 보낸다
//   (post.c:91-95). 줄이 없어도 보낸다 — 서버가 저장하지 않고 답한다.
// - 그 밖의 줄은 본문 금지 문자를 지운 뒤 79바이트에서 글자 경계로 자른다(D7, post.c:110). 앞뒤 공백·빈 줄은 남긴다.
// - 40줄이 찬 뒤의 줄은 버리고 안내만 낸다(D3). 취소 줄(`!!`)은 없다(OQ5) — 일반 줄로 모인다.

import {
  MAIL_LINE_MAX_BYTES,
  MAIL_MAX_LINES,
  MAIL_TEXT,
  stripForbiddenChatChars,
  truncateLegacyBytes,
} from 'shared/protocol'
import type { ComposerBranch, ComposerStep } from './composer.js'

export interface MailComposerState {
  readonly kind: 'mail'
  readonly recipient: string
  readonly lines: readonly string[]
}

/** 우편 갈래 시작 상태 — 줄 없이 받는 사람만 둔다. */
export function startMailComposer(recipient: string): MailComposerState {
  return { kind: 'mail', recipient, lines: [] }
}

/** 입력란 한 줄을 편지 한 줄로 정규화한다(D7). */
export function normalizeMailLine(line: string): string {
  return truncateLegacyBytes(stripForbiddenChatChars(line), MAIL_LINE_MAX_BYTES)
}

function onMailLine(state: MailComposerState, line: string): ComposerStep {
  if (line.startsWith('.')) {
    return {
      state: { kind: 'idle' },
      effects: [
        {
          kind: 'send',
          command: { type: 'mail:send', recipient: state.recipient, lines: [...state.lines] },
        },
      ],
      consumed: true,
    }
  }
  if (state.lines.length >= MAIL_MAX_LINES) {
    return { state, effects: [{ kind: 'notice', message: MAIL_TEXT.tooLong }], consumed: true }
  }
  return {
    state: { ...state, lines: [...state.lines, normalizeMailLine(line)] },
    effects: [],
    consumed: true,
  }
}

export const mailComposerBranch: ComposerBranch<MailComposerState> = {
  onLine: onMailLine,
  // 첫 줄 전은 "-: ", 그 뒤는 ": "(포트 자리표시).
  prompt: (state) => (state.lines.length === 0 ? '-: ' : ': '),
  // 포트 문구 — 줄 수 표시(스펙 §3.6 "자리표시와 줄 수만 보인다").
  hint: (state) =>
    `${state.recipient}에게 편지를 쓰는 중 (${state.lines.length}/${MAIL_MAX_LINES}줄)`,
}
