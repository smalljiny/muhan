// 관리 명령의 결과 admin:result의 로그 한 행 문구를 만드는 순수 함수(essential-admin-commands 스펙 §3.4·§3.5).
//
// 접속자 표의 원문은 legacy/muhan/src/dm1.c(dm1) dm_users의 printf다.
// - 원본의 행(dm1:267-296)은 레벨, 직업, 이름(투명하면 앞에 `*`), 방 번호와 이름, `%02ld:%02ld`의 쉰 시간이 한 줄이다.
//   휴대폰에서는 그 줄이 아무 데서나 접혀 누구의 값인지 알기 어려우므로, 한 사람을 세 줄로 나누고 둘째 줄부터 들인다.
// - 원본이 보이던 접속 주소와 마지막 명령은 없다. 서버가 싣지 않는다.
// - 레벨 칸은 `누구`처럼 세 자리에 맞춘다. 이름은 `*제한`에 온전히 쳐야 하므로 자르지 않는다. 방 이름도 제 줄이 있어
//   원본과 달리 자르지 않는다.
// - 끊겨 기다리는 사람은 쉰 시간 뒤에 `끊김`을 붙인다(포트에만 있는 상태).
//
// 원본 ANSI 색은 재현하지 않는다.
import { classLabel } from 'shared/protocol'
import type { ServerEvent } from 'shared/protocol'

import { fixedWidth } from './legacyPad'

type AdminResultEvent = Extract<ServerEvent, { type: 'admin:result' }>
type AdminUser = Extract<AdminResultEvent, { kind: 'users' }>['users'][number]

const INVISIBLE_MARK = '*'
const UNKNOWN_ROOM = '(알 수 없음)'
const HEADER = '레벨  직업  사용자'
// 머리의 폭.
const RULE = '-'.repeat(18)

function roomField({ room }: AdminUser): string {
  return room === null ? UNKNOWN_ROOM : `${room.roomId}: ${room.name}`
}

// `%02ld:%02ld` — 한 시간이 넘어도 분으로 센다.
function idleField({ idleSeconds }: AdminUser): string {
  const pad2 = (value: number) => String(value).padStart(2, '0')
  return `${pad2(Math.floor(idleSeconds / 60))}:${pad2(idleSeconds % 60)}`
}

function userRows(user: AdminUser): string[] {
  const level = String(user.level).padStart(3)
  const mark = user.invisible ? INVISIBLE_MARK : ' '
  return [
    `[${level}] ${fixedWidth(classLabel(user.class), 4)} ${mark}${user.name}`,
    `  방 ${roomField(user)}`,
    `  쉰 시간 ${idleField(user)}${user.disconnected ? ' 끊김' : ''}`,
  ]
}

/** 관리 명령 결과 한 행의 표시 문자열. undefined면 admin:result가 아니다(호출자가 다른 규칙으로 그린다). */
export function describeAdminEvent(event: ServerEvent): string | undefined {
  if (event.type !== 'admin:result') return undefined
  if (event.kind === 'restricted') {
    return `${event.name}님의 ${event.released ? '계정 제한을 풀었습니다.' : '계정을 제한했습니다.'}`
  }
  return [HEADER, RULE, ...event.users.flatMap(userRows)].join('\n')
}
