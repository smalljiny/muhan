// 채팅 동사 입력 해석 테스트(chat-channels-and-tell 스펙 §3.11·D20·G6) — 모두 interpretCommandLine 경유.
// 자유 텍스트 채팅 동사는 토크나이저 결과 대신 동사 앞 원문을 그대로 쓰고, 듣기거부만 토크나이저 경로다.
import { describe, expect, it } from 'vitest'
import { interpretCommandLine } from './interpretCommandLine.js'

describe('interpretCommandLine 채팅 동사', () => {
  it.each([
    ['안녕 잡담', { type: 'chat:global', channel: 'broadcast', text: '안녕' }],
    ['안녕 잡', { type: 'chat:global', channel: 'broadcast', text: '안녕' }],
    ['만세 환호', { type: 'chat:global', channel: 'cheer', text: '만세' }],
    ['도와줘 외쳐', { type: 'chat:message', channel: 'yell', text: '도와줘' }],
    ['웃는다 표현', { type: 'chat:message', channel: 'pose', text: '웃는다' }],
    ['철수 안녕 얘기', { type: 'chat:tell', target: '철수', text: '안녕' }],
    ['철수 안녕 이야기', { type: 'chat:tell', target: '철수', text: '안녕' }],
    ['고마워 대답', { type: 'chat:reply', text: '고마워' }],
    ['고마워 /', { type: 'chat:reply', text: '고마워' }],
    ['듣기거부', { type: 'chat:ignore' }],
    ['철수 듣기거부', { type: 'chat:ignore', target: '철수' }],
  ])('%j를 채팅 명령으로 해석한다', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
  })

  it.each([
    ['잡담', '무슨 말을 하시려구요?'],
    ['환호', '무슨 말을 하시려구요?'],
    ['외쳐', '무슨말을 외치려구요?'],
    ['표현', '무슨말을 표현하시려구요?'],
    ['철수 얘기', '무슨 말을 전하시려구요?'],
    ['얘기', '누구에게 말을 전하시려구요?'],
    ['대답', '무슨 말을 전하시려구요?'],
    ['/', '무슨 말을 전하시려구요?'],
  ])('빈 본문 %j는 원본 문구로 로컬 거부한다', (line, message) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
  })

  it('동사 앞 원문의 대소문자·숫자·기호·단어 수를 그대로 보낸다', () => {
    expect(interpretCommandLine('Hello World 123 #1 a b c 잡담')).toStrictEqual({
      kind: 'command',
      command: { type: 'chat:global', channel: 'broadcast', text: 'Hello World 123 #1 a b c' },
    })
  })

  it('얘기는 첫 단어를 대소문자 그대로 대상으로 본다', () => {
    expect(interpretCommandLine('Kim Hi There 얘기')).toStrictEqual({
      kind: 'command',
      command: { type: 'chat:tell', target: 'Kim', text: 'Hi There' },
    })
  })

  it('앞뒤 공백만 지우고 가운데 공백은 보존한다', () => {
    expect(interpretCommandLine('  안녕  하세요 잡담')).toStrictEqual({
      kind: 'command',
      command: { type: 'chat:global', channel: 'broadcast', text: '안녕  하세요' },
    })
  })

  it.each([
    ['가'.repeat(513) + ' 잡담'],
    ['가'.repeat(41) + ' 안녕 얘기'],
    ['가'.repeat(513) + ' 외쳐'],
    ['가'.repeat(513) + ' 대답'],
    ['철수 ' + '가'.repeat(513) + ' 얘기'],
  ])('상한을 넘는 입력은 자르지 않고 송신 없이 거부한다 (%#)', (line) => {
    expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message: '너무 깁니다.' })
  })

  it('상한과 같은 길이는 보낸다', () => {
    const text = '가'.repeat(512)
    expect(interpretCommandLine(`${text} 잡담`)).toStrictEqual({
      kind: 'command',
      command: { type: 'chat:global', channel: 'broadcast', text },
    })
  })

  it('41자 대상의 듣기거부는 송신 없이 거부한다', () => {
    expect(interpretCommandLine('가'.repeat(41) + ' 듣기거부')).toStrictEqual({
      kind: 'reject',
      message: '너무 깁니다.',
    })
  })

  it.each([
    ['안녕 잡담 ', '안녕 잡담'],
    ['안녕.', '안녕.'],
    ['철수 안녕 얘기?', '철수 안녕 얘기?'],
  ])('말하기 줄 %j는 방 말하기다(말하기 판정이 앞선다)', (line, text) => {
    const said = { kind: 'command', command: { type: 'chat:message', channel: 'say', text } }
    expect(interpretCommandLine(line)).toStrictEqual(said)
  })
})
