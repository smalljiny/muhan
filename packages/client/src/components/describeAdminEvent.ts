// 관리 명령의 결과 admin:result의 로그 한 행 문구를 만드는 순수 함수(essential-admin-commands 스펙 §3.4·§3.5).
//
// 접속자 표의 원문은 legacy/muhan/src/dm1.c(dm1) dm_users의 printf다.
// - 행(dm1:267-296): `[%2d] ` + `%-4.4s ` + `%s%-10.10s `(투명하면 앞에 `*`) + `%5hd: ` + `%-12.12s ` + `%02ld:%02ld`.
// - 원본이 보이던 접속 주소와 마지막 명령의 열은 없다. 서버가 싣지 않는다.
// - 레벨 칸은 `누구`처럼 세 자리에 맞춘다. 이름은 `*제한`에 온전히 쳐야 하므로 자르지 않는다.
// - 끊겨 기다리는 사람은 쉰 시간 뒤에 `끊김`을 붙인다(포트에만 있는 상태).
//
// 열 폭은 EUC-KR 바이트(legacyPad)로 센다. 원본 ANSI 색은 재현하지 않는다.
import { classLabel } from 'shared/protocol'
import type { ServerEvent } from 'shared/protocol'

import { fixedWidth, padLegacy, padLegacyStart } from './legacyPad'

type AdminResultEvent = Extract<ServerEvent, { type: 'admin:result' }>
type AdminUser = Extract<AdminResultEvent, { kind: 'users' }>['users'][number]

const NAME_WIDTH = 12
const ROOM_ID_WIDTH = 5
const ROOM_NAME_WIDTH = 12
// 번호, `: `, 이름을 합친 폭.
const ROOM_WIDTH = ROOM_ID_WIDTH + 2 + ROOM_NAME_WIDTH
const RULE_WIDTH = 55
const INVISIBLE_MARK = '*'
const UNKNOWN_ROOM = '(알 수 없음)'

const HEADER = `레벨  직업  ${padLegacy('사용자', NAME_WIDTH)} ${padLegacy('방 번호: 이름', ROOM_WIDTH)} 쉰 시간`

function roomField({ room }: AdminUser): string {
  if (room === null) return padLegacy(UNKNOWN_ROOM, ROOM_WIDTH)
  const id = padLegacyStart(String(room.roomId), ROOM_ID_WIDTH)
  return `${id}: ${fixedWidth(room.name, ROOM_NAME_WIDTH)}`
}

// `%02ld:%02ld` — 한 시간이 넘어도 분으로 센다.
function idleField({ idleSeconds }: AdminUser): string {
  const pad2 = (value: number) => String(value).padStart(2, '0')
  return `${pad2(Math.floor(idleSeconds / 60))}:${pad2(idleSeconds % 60)}`
}

function userRow(user: AdminUser): string {
  return (
    `[${String(user.level).padStart(3)}] ${fixedWidth(classLabel(user.class), 4)} ` +
    `${user.invisible ? INVISIBLE_MARK : ' '}${padLegacy(user.name, NAME_WIDTH)} ` +
    `${roomField(user)} ${idleField(user)}${user.disconnected ? ' 끊김' : ''}`
  )
}

/** 관리 명령 결과 한 행의 표시 문자열. undefined면 admin:result가 아니다(호출자가 다른 규칙으로 그린다). */
export function describeAdminEvent(event: ServerEvent): string | undefined {
  if (event.type !== 'admin:result') return undefined
  if (event.kind === 'restricted') {
    return `${event.name}님의 ${event.released ? '계정 제한을 풀었습니다.' : '계정을 제한했습니다.'}`
  }
  return [HEADER, '-'.repeat(RULE_WIDTH), ...event.users.map(userRow)].join('\n')
}
