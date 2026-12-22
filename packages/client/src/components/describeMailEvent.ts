// 우편 이벤트의 로그 한 행 문구를 만드는 순수 함수(post-office-mail 스펙 §3.6, 계획 Story 7). describeEvent는
// 위임만 한다. 원문은 legacy/muhan/src/post.c·player.c이고 문구는 shared `MAIL_TEXT`가 단일 출처다.
// - mail:composing — 쓰기 안내 두 줄(post.c:60, 한 print 문). 끝의 `-: ` 자리표시는 입력란이 대신한다.
// - mail:sent(post.c:93)·mail:deleted(post.c:189)·mail:waiting(player.c:253) — 원문 한 줄.
// - mail:letters — 원본 우편 파일 내용(view_file, post.c:155-161). 편지마다 `\n---\n<보낸이> (<ctime>)님에게서의
//   편지:\n\n` 머리(post.c:97-108) 뒤에 본문 줄이 이어진다. 로그 한 행의 앞 줄바꿈을 버리므로 통 사이에는 빈 줄
//   하나가 남는다(계획 결정 12). 원본은 ctime 끝 줄바꿈을 지운다(post.c:104).
// - 날짜는 ctime 형식 `Www Mmm dd hh:mm:ss yyyy`(dd는 공백 채움 2칸)를 Asia/Seoul로 조립한다.
import { MAIL_TEXT, type MailLetterView, type ServerEvent } from 'shared/protocol'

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

/** 편지 한 통 — 구분선·머리·빈 줄 뒤 본문. */
function describeLetter(letter: MailLetterView): string {
  const header = `${letter.sender} (${formatCtime(letter.sentAt)})님에게서의 편지:`
  return ['---', header, '', ...letter.lines].join('\n')
}

/** 우편 이벤트면 표시 문구를, 아니면 undefined를 돌려준다. */
export function describeMailEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    case 'mail:composing':
      return `${MAIL_TEXT.composePrompt}\n${MAIL_TEXT.composeLineLimit}`
    case 'mail:sent':
      return MAIL_TEXT.sent
    case 'mail:deleted':
      return MAIL_TEXT.deleted
    case 'mail:waiting':
      return MAIL_TEXT.waiting
    case 'mail:letters':
      return event.letters.map(describeLetter).join('\n\n')
    default:
      return undefined
  }
}
