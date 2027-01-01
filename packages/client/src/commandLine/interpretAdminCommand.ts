// 관리 명령(방송·접속자 목록·계정 제한)의 입력줄 해석(essential-admin-commands 스펙 §3.1).
// - 클라이언트는 자기 역할을 모른다. 인자가 없거나 틀려도 거부하지 않고 보내, 권한이 없는 사람에게 사용법이 드러나지
//   않게 한다. 판정은 서버가 하고, 권한이 없으면 옮기지 않은 명령과 같은 답을 준다.
// - 글자를 바꾸거나 숫자를 서수로 떼지 않게 토크나이저 결과 대신 친 줄과 동사 앞 원문을 읽는다.

import type { AdminRunCommand } from 'shared/protocol'

import { command, type CommandLineInterpretation } from './types.js'

type AdminAction = AdminRunCommand['action']

/** 동사 표(oracleVerbTable)의 handler 값으로 action을 고른다. 다른 `dm_*`는 옮기지 않았다. */
function actionOf(handler: string | null, head: string): AdminAction | null {
  switch (handler) {
    case 'dm_broadecho':
      return { kind: 'broadcast', text: head }
    case 'dm_users':
      return { kind: 'users' }
    case 'dm_loadlockout':
      return { kind: 'restrict', args: head.split(' ').filter((word) => word !== '') }
    default:
      return null
  }
}

/** 관리 명령을 `admin:run`으로 푼다. line은 친 줄 그대로, head는 동사 앞 원문이다. 맡지 않는 동사면 null이다. */
export function interpretAdminCommand(
  handler: string | null,
  line: string,
  head: string,
): CommandLineInterpretation | null {
  const action = actionOf(handler, head)
  return action === null ? null : command({ type: 'admin:run', line, action })
}

/** 관리 명령으로 풀렸는지. */
export function isAdminRun(result: CommandLineInterpretation): boolean {
  return result.kind === 'command' && result.command.type === 'admin:run'
}
