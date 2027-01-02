import type { Account } from 'shared'
import { CONFIRM_FLAG, reject } from './opsCommand.js'

/** 줄 수 있는 역할. `builder`는 쓰는 명령이 없어 받지 않는다(essential-admin-commands 스펙 §3.6). */
const GRANTABLE_ROLES = ['player', 'dm', 'admin'] as const satisfies readonly Account['role'][]
export type GrantableRole = (typeof GRANTABLE_ROLES)[number]

/** `ops:account`의 사용법. */
export const USAGE = [
  '사용법: ops:account <하위 명령> [인자]',
  '  show <캐릭터>                             그 계정의 역할과 상태를 본다',
  `  role <캐릭터> <${GRANTABLE_ROLES.join('|')}> [--yes]   그 계정의 역할을 바꾼다`,
  `${CONFIRM_FLAG}가 없으면 미리 보기만 한다(종료 코드 1).`,
] as const

/** 줄 수 있는 역할만 받는다. 접속 문자열을 잘못 넣었을 수 있어 넣은 값을 찍지 않는다. */
export function parseRole(raw: string): GrantableRole {
  return (
    GRANTABLE_ROLES.find((role) => role === raw) ??
    reject(`역할은 ${GRANTABLE_ROLES.join(', ')} 중 하나여야 합니다`)
  )
}
