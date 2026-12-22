// 메모 이벤트의 로그 한 행 문구를 만드는 순수 함수(offline-memo-notes 스펙 §3.6). describeEvent는 위임만 한다.
// 원문은 legacy/muhan/src/command12.c이고 문구는 shared `MEMO_TEXT`가 단일 출처다.
// - memo:written — 원문 한 줄(command12.c:147).
// - memo:delivered — 원본 메모 파일 내용(command12.c:135-145). 메모마다 머리줄·본문줄 두 줄이고 메모 사이에
//   빈 줄이 없다. 원본의 색은 옮기지 않는다(D11).
import { MEMO_TEXT, type MemoView, type ServerEvent } from 'shared/protocol'

import { formatCtime } from './describeMailEvent'

/** 메모 한 건 — 서울 시각 머리줄과 본문줄. */
function describeMemo({ sender, sentAt, text }: MemoView): string {
  // 함수 인자로 바꿔 이름 안의 `$&` 같은 치환 패턴이 해석되지 않게 한다.
  const header = MEMO_TEXT.header.replace('{sender}', () => sender)
  return `${formatCtime(sentAt)}${header}\n${MEMO_TEXT.bodyPrefix}${text}`
}

/** 메모 이벤트면 표시 문구를, 아니면 undefined를 돌려준다. */
export function describeMemoEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    case 'memo:written':
      return MEMO_TEXT.written
    case 'memo:delivered':
      return event.memos.map(describeMemo).join('\n')
    default:
      return undefined
  }
}
