// 입력란 말하기 원본 대조 표 테스트(command-line-say 스펙 §3.3·§3.4).
// 기대값은 리터럴이다 — 원본 위치는 legacy/muhan/src(EUC-KR)의 파일:줄이다.
import { describe, expect, it } from 'vitest'
import { interpretCommandLine } from './interpretCommandLine.js'

type Expected =
  | { kind: 'command'; command: { type: 'chat:message'; channel: 'say'; text: string } }
  | { kind: 'reject'; message: string }
  | { kind: 'passthrough' }

function say(text: string): Expected {
  return { kind: 'command', command: { type: 'chat:message', channel: 'say', text } }
}

const SAY_EMPTY: Expected = { kind: 'reject', message: '뭘 말하고 싶으세요?' } // command2.c:664
const TOO_LONG: Expected = { kind: 'reject', message: '너무 깁니다.' } // 포트 문구 — 채팅 동사 상한 거부 선례
const PASSTHROUGH: Expected = { kind: 'passthrough' }

describe('interpretCommandLine — 말하기 원본 대조 표(§3.3)', () => {
  it.each<[string, Expected]>([
    ['안녕하세요.', say('안녕하세요.')], // command1.c:517, command2.c:651
    ['뭐해?', say('뭐해?')], // command1.c:517 — 끝 글자 포함
    ['와!', say('와!')], // command1.c:517 — 끝 글자 포함
    ['안녕 ', say('안녕')], // command2.c:651 — 포트는 trim(서버도 trim)
    ['Hello World.', say('Hello World.')], // command1.c:460, command2.c:674 — 소문자화 전 원문
    ['북.', say('북.')], // command1.c:517 — 동사 분리(:521-527) 전에 말하기
    ['쥐 공격 ', say('쥐 공격')], // command1.c:517 — 공격 아님
    ['웃어.', say('웃어.')], // command1.c:517 — 감정표현 아님
    ['안녕 잡담 ', say('안녕 잡담')], // command1.c:517 — 잡담 아님
    ['.', say('.')], // command2.c:651 — index = len
    ['안녕하세요 말', say('안녕하세요')], // command2.c:653-659 — 마지막 공백 앞
    ['안녕 하세요 "', say('안녕 하세요')], // global.c:255, command2.c:653-659
    ["반가워 '", say('반가워')], // global.c:256
    ['HELLO 말', say('HELLO')], // command1.c:460 — fullstr은 소문자화 전
    ['안녕. 말', say('안녕.')], // command2.c:653-659
    ['말', SAY_EMPTY], // command2.c:663-664 — index == -1
    ['"', SAY_EMPTY], // global.c:255, command2.c:663-664
    ["'", SAY_EMPTY], // global.c:256, command2.c:663-664
    [' 말', SAY_EMPTY], // command2.c:663-664 — 본문 길이 0
    ['  말', SAY_EMPTY], // command2.c:655-656 — 원본은 " "을 방송(§3.7 차이)
    [' ', SAY_EMPTY], // command2.c:651 — 원본은 " "을 방송(§3.7 차이)
    ['안녕;북.', say('안녕;북.')], // alias.c:112-123 — 줄임말 본문만 ; 분할
    ['!안녕.', PASSTHROUGH], // command1.c:449-453 — 직전 명령 반복(D8)
    ['"안녕', PASSTHROUGH], // command1.c:612-616 — 없는 명령
    ['말해', PASSTHROUGH], // command1.c:838-850 — 입력이 더 길어 불일치
    ['말 ', say('말')], // command1.c:517 — 끝 공백은 말하기 줄
    [' !안녕.', say('!안녕.')], // command1.c:447-453 — 첫 글자가 !일 때만 반복
    ["'안녕", PASSTHROUGH], // command1.c:612-616 — 없는 명령
  ])('%j → %j', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual(expected)
  })

  it('가×513 + . 는 상한 초과로 송신 없이 거부한다', () => {
    // mstruct.h:89, command2.c:661 — 원본은 255바이트로 자르지만 포트는 거부(D5)
    expect(interpretCommandLine('가'.repeat(513) + '.')).toStrictEqual(TOO_LONG)
  })

  it('가×512 + 말 은 512자 본문으로 말한다', () => {
    // 포트 상한 경계 — 원본 근거 없음
    expect(interpretCommandLine('가'.repeat(512) + ' 말')).toStrictEqual(say('가'.repeat(512)))
  })
})

describe('interpretCommandLine — 말하기 경계(§3.4)', () => {
  it.each<[string, Expected]>([
    ['안녕 ', say('안녕')], // command1.c:517 — 공백
    ['안녕.', say('안녕.')], // command1.c:517 — 마침표
    ['안녕!', say('안녕!')], // command1.c:517 — 느낌표
    ['안녕?', say('안녕?')], // command1.c:517 — 물음표
  ])('끝 글자 %j는 말하기 줄이다', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual(expected)
  })

  it.each([[' '], ['   ']])('공백만인 줄 %j는 빈 본문으로 거부한다', (line) => {
    // command2.c:651 — 포트는 trim 뒤 빈 본문(§3.7 차이)
    expect(interpretCommandLine(line)).toStrictEqual(SAY_EMPTY)
  })

  it.each<[string, string]>([
    ['북.', '북.'],
    ['쥐 공격 ', '쥐 공격'],
    ['웃어.', '웃어.'],
    ['안녕 잡담 ', '안녕 잡담'],
    ['철수 안녕 얘기?', '철수 안녕 얘기?'],
    ['줄.', '줄.'],
    ['사과 버려.', '사과 버려.'],
    ['사과 버려 ', '사과 버려'],
    ['사과 버려?', '사과 버려?'],
  ])('명령 동사로 끝나는 말하기 줄 %j도 말하기가 이긴다', (line, text) => {
    // command1.c:516-520 — 말하기 판정이 동사 분리보다 먼저다
    expect(interpretCommandLine(line)).toStrictEqual(say(text))
  })

  it.each([['말'], ['"'], ["'"], [' 말']])('빈 본문 동사 줄 %j는 거부한다', (line) => {
    // command2.c:663-664
    expect(interpretCommandLine(line)).toStrictEqual(SAY_EMPTY)
  })

  it.each<[string, string, Expected]>([
    ['말하기 줄 512자', '가'.repeat(511) + '.', say('가'.repeat(511) + '.')],
    ['말하기 줄 513자', '가'.repeat(512) + '.', TOO_LONG],
    ['동사 줄 본문 512자', '가'.repeat(512) + ' 말', say('가'.repeat(512))],
    ['동사 줄 본문 513자', '가'.repeat(513) + ' 말', TOO_LONG],
    [
      '서로게이트 쌍 UTF-16 513·코드 포인트 257',
      '😀'.repeat(256) + '가 말',
      say('😀'.repeat(256) + '가'),
    ],
    ['서로게이트 쌍 코드 포인트 512', '😀'.repeat(512) + ' 말', say('😀'.repeat(512))],
    ['서로게이트 쌍 코드 포인트 513', '😀'.repeat(513) + ' 말', TOO_LONG],
  ])('상한(512): %s', (_label, line, expected) => {
    // 포트 상한 경계 — chat:message.text 스키마(zod 4 max는 UTF-16 길이가 넘으면 코드 포인트로 다시 센다)
    expect(interpretCommandLine(line)).toStrictEqual(expected)
  })

  it('탭은 동사 분리 공백이 아니라 안녕\\t말 은 passthrough다', () => {
    // command1.c:523 — 공백(' ')만 동사를 가른다
    expect(interpretCommandLine('안녕\t말')).toStrictEqual(PASSTHROUGH)
  })
})
