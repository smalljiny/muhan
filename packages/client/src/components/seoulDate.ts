// epoch ms를 서울 시각으로 나누는 순수 함수. 게시판 문구(describeBoardEvent)와 로그 표(logTable)가 함께 쓴다.
const SEOUL_DATE_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
})

export interface SeoulDate {
  readonly year: number
  readonly month: number
  readonly day: number
  readonly hour: number
  readonly minute: number
}

/** epoch ms를 서울 시각 숫자 부분값으로 나눈다. */
export function seoulDate(epochMs: number): SeoulDate {
  const parts = new Map<string, string>()
  for (const part of SEOUL_DATE_FORMAT.formatToParts(epochMs)) parts.set(part.type, part.value)
  const get = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.get(type) ?? '0')
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
  }
}
