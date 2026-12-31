// 시스템·세션·입퇴장·배회 몬스터 이벤트의 로그 문구를 만드는 순수 함수.
// - world:presence는 announce일 때만 입퇴장 문장을 쓴다. 문장은 presence.ts가 만든다.
// - world:wandered는 배회 몬스터의 등장과 퇴장 문장이다. 여러 마리가 나타나면 원본처럼 앞에 `(xN) `을 붙인다.
//   퇴장 문구는 떠났다는 것이 드러나게 원본(`당신 주위를 방황하고 있습니다.`)에서 고쳤다.
// - error는 서버가 보낸 message를 그대로 쓴다.
// - debug:echo:result는 서버가 되돌려준, 해석하지 못한 명령 입력이다. 모르는 명령이면 원본의 문구
//   (command1.c의 process_cmd)로 답하고, 아직 옮기지 않은 명령 등은 없다고 하지 않는다.
// - 나머지는 화면의 다른 부분이 이미 보여 주거나(연결 상태·캐릭터 선택·소지품) 결과 이벤트(item:got 등)가
//   문장으로 알리므로 줄을 쓰지 않는다.
import { withJosa } from 'shared/naming'
import type { ServerEvent } from 'shared/protocol'

import { unknownVerbOf } from '../commandLine/commandCorrections'
import { formatPresenceNotice } from '../transport/presence'

type WanderedEvent = Extract<ServerEvent, { type: 'world:wandered' }>

function describeWandered({ name, change }: WanderedEvent): string {
  const subject = withJosa(name, '이/가')
  if (change.change === 'left') return `${subject} 주위를 방황하다 떠났습니다.`
  const count = change.count > 1 ? `(x${change.count}) ` : ''
  return `${count}${subject} 도착하였습니다.`
}

function describeEcho(text: string): string {
  const verb = unknownVerbOf(text)
  return verb === null ? `해석하지 못한 명령: ${text}` : `"${verb}": 이런 명령어는 없네요.`
}

/** 로그 문구. null이면 줄을 쓰지 않고, undefined면 이 함수가 맡는 이벤트가 아니다. */
export function describeSystemEvent(event: ServerEvent): string | null | undefined {
  switch (event.type) {
    case 'world:presence':
      return event.change.announce ? formatPresenceNotice(event) : null
    case 'world:wandered':
      return describeWandered(event)
    case 'error':
      return event.message
    case 'debug:echo:result':
      return describeEcho(event.text)
    case 'system:hello':
    case 'system:reload':
    case 'session:characterList':
    case 'session:nameRejected':
    case 'session:entered':
    case 'session:resumed':
    case 'inventory:added':
      return null
    default:
      return undefined
  }
}
