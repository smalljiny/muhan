// composer 편지 초안(web-client-compose-box 스펙 §3.1·§3.5). 원본은 postedit(post.c:83-118)이다.
// - 쓰는 글은 글쓰기 칸이 들고, 상태에는 받는 사람만 둔다. 한 줄씩 받지 않으므로 갈래 처리기가 없다.
// - 원본에는 그만두는 방법이 없다. 칸의 `그만두기`가 남기는 말은 포트 문구다.
// composer.ts와 composerState.ts를 import하지 않는다(순환 의존).

import type { ClientCommand } from 'shared/protocol'

export interface MailComposerState {
  readonly kind: 'mail'
  readonly recipient: string
}

export const MAIL_CANCELLED = '편지 쓰기를 그만두었습니다.'

export function startMailComposer(recipient: string): MailComposerState {
  return { kind: 'mail', recipient }
}

export function mailSendCommand(recipient: string, lines: readonly string[]): ClientCommand {
  return { type: 'mail:send', recipient, lines: [...lines] }
}
