// 추종·그룹 입력란 해석(follow-group-commands 스펙 §3.9, D14). interpretCommandLine을 거쳐 동사 표의
// `따라`·`내보내`·`그룹`·`무리`·`그룹말`·`무리말`·`=`가 고른 handler로 해석되는지 본다.
import { CHAT_TEXT_MAX, GROUP_TEXT, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { CHAT_LOCAL_REJECT } from './interpretChatCommand.js'
import { interpretCommandLine } from './interpretCommandLine.js'

function sent(command: ClientCommand) {
  return { kind: 'command', command }
}

function rejected(message: string) {
  return { kind: 'reject', message }
}

describe('interpretGroupCommand', () => {
  it.each<[string, string, ClientCommand]>([
    ['이름', '철수 따라', { type: 'group:follow', target: '철수' }],
    ['뒤 인자는 버린다', '철수 영희 따라', { type: 'group:follow', target: '철수' }],
    ['서수 1은 싣지 않는다', '철수 1 따라', { type: 'group:follow', target: '철수' }],
    ['서수 상한', '철수 99 따라', { type: 'group:follow', target: '철수', ordinal: 99 }],
    // command4.c:648 — 자기 자신 판정은 서버가 한다.
    ['나는 그대로 보낸다', '나 따라', { type: 'group:follow', target: '나' }],
    [
      '이름은 32자로 자른다',
      `${'가'.repeat(33)} 따라`,
      { type: 'group:follow', target: '가'.repeat(32) },
    ],
  ])('따라: %s', (_name, line, command) => {
    expect(interpretCommandLine(line)).toStrictEqual(sent(command))
  })

  it.each([
    ['인자 없음', '따라', GROUP_TEXT.followNoArgs],
    ['동사의 서수만 있는 줄도 인자 없음', '2 따라', GROUP_TEXT.followNoArgs],
    ['서수 0', '철수 0 따라', GROUP_TEXT.followNotHere],
    ['서수 100', '철수 100 따라', GROUP_TEXT.followNotHere],
  ])('따라 거부: %s', (_name, line, message) => {
    expect(interpretCommandLine(line)).toStrictEqual(rejected(message))
  })

  it.each<[string, string, ClientCommand]>([
    // command4.c:738 — 인자가 없으면 내 대장을 떠난다.
    ['인자 없음', '내보내', { type: 'group:lose' }],
    ['동사의 서수만 있는 줄도 인자 없음', '2 내보내', { type: 'group:lose' }],
    ['이름', '철수 내보내', { type: 'group:lose', target: '철수' }],
    ['뒤 인자는 버린다', '철수 영희 내보내', { type: 'group:lose', target: '철수' }],
    ['서수 1은 싣지 않는다', '철수 1 내보내', { type: 'group:lose', target: '철수' }],
    ['서수 상한', '철수 99 내보내', { type: 'group:lose', target: '철수', ordinal: 99 }],
    ['나는 그대로 보낸다', '나 내보내', { type: 'group:lose', target: '나' }],
  ])('내보내: %s', (_name, line, command) => {
    expect(interpretCommandLine(line)).toStrictEqual(sent(command))
  })

  it.each(['철수 0 내보내', '철수 100 내보내'])('내보내 거부: 서수 범위 밖 %j', (line) => {
    expect(interpretCommandLine(line)).toStrictEqual(rejected(GROUP_TEXT.loseNotFollower))
  })

  it.each(['그룹', '무리', '철수 그룹', '철수 영희 무리', '철수 0 그룹'])(
    '그룹 목록은 인자를 보지 않는다: %j',
    (line) => {
      expect(interpretCommandLine(line)).toStrictEqual(sent({ type: 'group:list' }))
    },
  )
})

describe.each(['그룹말', '무리말', '='])('interpretGroupSay: %s', (verb) => {
  it.each([
    // 그룹 없음(command10.c:267)이 빈 본문(:274)보다 먼저라 서버가 판정한다.
    ['빈 본문', verb, ''],
    ['공백뿐인 본문', `   ${verb}`, ''],
    ['한 단어', `안녕 ${verb}`, '안녕'],
    ['대소문자·숫자·기호·안쪽 공백 보존', `Hello  #2  3 World! ${verb}`, 'Hello  #2  3 World!'],
    ['줄 앞뒤 공백', `  안녕 하세요   ${verb}`, '안녕 하세요'],
    ['상한', `${'가'.repeat(CHAT_TEXT_MAX)} ${verb}`, '가'.repeat(CHAT_TEXT_MAX)],
  ])('%s', (_name, line, text) => {
    expect(interpretCommandLine(line)).toStrictEqual(sent({ type: 'group:say', text }))
  })

  it('상한을 넘으면 자르지 않고 거부한다', () => {
    expect(interpretCommandLine(`${'가'.repeat(CHAT_TEXT_MAX + 1)} ${verb}`)).toStrictEqual(
      rejected(CHAT_LOCAL_REJECT.tooLong),
    )
  })
})
