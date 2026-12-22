// composer 패거리 갈래의 공지 쓰기 단계(family-talk-news 스펙 §3.6·D9). 원본은 post.c newsedit(:353-393)이다.
// - 첫 글자가 '.'인 줄은 마침이다. 모은 줄 전부를 `family:newsWrite` 하나로 보낸다. 줄이 없어도 보낸다.
// - 그 밖의 줄은 본문 금지 문자를 지운 뒤 79바이트에서 글자 경계로 자른다(우편 갈래와 같은 규칙). 앞뒤 공백·
//   빈 줄은 남긴다. 확인 단계가 아니므로 `예`도 본문 한 줄이다.
// - 40줄이 찬 뒤의 줄은 버리고 안내만 낸다(D6).
import {
  FAMILY_NEWS_LINE_MAX_BYTES,
  FAMILY_NEWS_WRITE_MAX_LINES,
  FAMILY_TEXT,
  stripForbiddenChatChars,
  truncateLegacyBytes,
} from 'shared/protocol'
import type { ComposerBranch, ComposerStep } from './composer.js'

export interface FamilyNewsComposerState {
  readonly kind: 'family'
  readonly step: 'news'
  readonly lines: readonly string[]
}

/** 공지 쓰기 시작 상태 — 모은 줄이 없다. */
export function startFamilyNewsComposer(): FamilyNewsComposerState {
  return { kind: 'family', step: 'news', lines: [] }
}

function normalizeNewsLine(line: string): string {
  return truncateLegacyBytes(stripForbiddenChatChars(line), FAMILY_NEWS_LINE_MAX_BYTES)
}

function onNewsLine(state: FamilyNewsComposerState, line: string): ComposerStep {
  if (line.startsWith('.')) {
    return {
      state: { kind: 'idle' },
      effects: [{ kind: 'send', command: { type: 'family:newsWrite', lines: [...state.lines] } }],
      consumed: true,
    }
  }
  if (state.lines.length >= FAMILY_NEWS_WRITE_MAX_LINES) {
    return {
      state,
      effects: [{ kind: 'notice', message: FAMILY_TEXT.newsTooLong }],
      consumed: true,
    }
  }
  return {
    state: { ...state, lines: [...state.lines, normalizeNewsLine(line)] },
    effects: [],
    consumed: true,
  }
}

/** 패거리 갈래가 `news` 단계를 맡기는 처리기. */
export const familyNewsStep: ComposerBranch<FamilyNewsComposerState> = {
  onLine: onNewsLine,
  prompt: () => FAMILY_TEXT.newsLinePrompt,
  // 포트 문구 — 줄 수 표시(스펙 §3.6).
  hint: (state) => `패거리 공지를 쓰는 중 (${state.lines.length}/${FAMILY_NEWS_WRITE_MAX_LINES}줄)`,
}
