// 우편 이벤트의 로그 한 행 문구를 만드는 순수 함수(post-office-mail 스펙 §3.6, 계획 Story 7). describeEvent는
// 위임만 한다. 원문은 legacy/muhan/src/post.c·player.c이고 문구는 shared `MAIL_TEXT`가 단일 출처다.
// - mail:composing — 쓰기 안내(post.c:60)는 글쓰기 칸이 대신하므로 줄을 남기지 않는다(null).
// - mail:sent(post.c:93)·mail:deleted(post.c:189)·mail:waiting(player.c:253) — 원문 한 줄.
// - mail:letters — 표로 그리므로 줄을 남기지 않는다(null).
// - formatCtime은 사용자정보와 쪽지의 날짜가 쓴다. ctime 형식 `Www Mmm dd hh:mm:ss yyyy`(dd는 공백 채움 2칸)를
//   Asia/Seoul로 조립한다.
import { MAIL_TEXT, type ServerEvent } from 'shared/protocol'

const SEOUL_CTIME_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Seoul',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  year: 'numeric',
})

/** epoch ms를 서울 시각 ctime 형식(끝 줄바꿈 없음)으로 쓴다. */
export function formatCtime(epochMs: number): string {
  const parts = new Map<string, string>()
  for (const part of SEOUL_CTIME_FORMAT.formatToParts(epochMs)) parts.set(part.type, part.value)
  const get = (type: Intl.DateTimeFormatPartTypes): string => parts.get(type) ?? ''
  const day = get('day').padStart(2, ' ')
  const time = `${get('hour')}:${get('minute')}:${get('second')}`
  return `${get('weekday')} ${get('month')} ${day} ${time} ${get('year')}`
}

/** 우편 이벤트면 표시 문구를, 줄을 남기지 않는 이벤트면 null을, 그 밖이면 undefined를 돌려준다. */
export function describeMailEvent(event: ServerEvent): string | null | undefined {
  switch (event.type) {
    case 'mail:composing':
    case 'mail:letters':
      return null
    case 'mail:sent':
      return MAIL_TEXT.sent
    case 'mail:deleted':
      return MAIL_TEXT.deleted
    case 'mail:waiting':
      return MAIL_TEXT.waiting
    default:
      return undefined
  }
}
