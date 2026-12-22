// 사용자정보 결과의 로그 문구를 만드는 순수 함수(user-finger-lookup 스펙 §3.7). describeEvent는 위임만 한다.
// 원문은 legacy/muhan/src/command11.c이고 문구는 shared `FINGER_TEXT`가 단일 출처다.
// - 머리 줄 `%s %+25s %s`(command11.c:430-431·440-441·452-453) — `+`는 문자열에 효과가 없어 오른쪽 맞춤이다.
// - 접속 줄 — 접속 중(454) 또는 마지막 접속시간(432·442).
// - 편지 줄 — 없음(459) 또는 새 편지 날짜(466). mail이 null이면 줄이 없다.
import {
  classLabel,
  FINGER_TEXT,
  raceLabel,
  type FingerResultEvent,
  type ServerEvent,
} from 'shared/protocol'

import { formatCtime } from './describeMailEvent'
import { padLegacyStart } from './legacyPad'

const RACE_WIDTH = 25

function presenceLine(presence: FingerResultEvent['presence']): string {
  if (presence.kind === 'online') return FINGER_TEXT.online
  const { lastSeenAt } = presence
  const seen = lastSeenAt === null ? FINGER_TEXT.lastSeenUnknown : formatCtime(lastSeenAt)
  return `${FINGER_TEXT.lastSeenPrefix} ${seen}`
}

function mailLines(mail: FingerResultEvent['mail']): string[] {
  if (mail === null) return []
  if (mail.kind === 'none') return [FINGER_TEXT.noMail]
  return [`${FINGER_TEXT.newMailPrefix} ${formatCtime(mail.at)}`]
}

/** 사용자정보 결과면 표시 문구를, 아니면 undefined를 돌려준다. */
export function describeFingerEvent(event: ServerEvent): string | undefined {
  if (event.type !== 'finger:result') return undefined
  const race = padLegacyStart(raceLabel(event.race), RACE_WIDTH)
  const header = `${event.name} ${race} ${classLabel(event.class)}`
  return [header, presenceLine(event.presence), ...mailLines(event.mail)].join('\n')
}
