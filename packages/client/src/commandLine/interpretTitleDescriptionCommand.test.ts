// 칭호·칭호삭제·묘사 입력란 해석 표 테스트(title-description-commands 스펙 §3.6) — 원본 alias.c
// set_title(:322-351)·clear_title(:353-370), command12.c description(:463-498)의 원문 줄 판정 순서를 고정한다.
import { clientCommandSchema, type ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { isTitleDescriptionHandler } from './interpretTitleDescriptionCommand.js'

/** 입력란 진입점 결과가 정확히 이 명령이고 와이어 스키마도 통과한다. */
function expectCommand(line: string, expected: ClientCommand): void {
  expect(interpretCommandLine(line)).toStrictEqual({ kind: 'command', command: expected })
  expect(clientCommandSchema.safeParse(expected).success).toBe(true)
}

function expectReject(line: string, message: string): void {
  expect(interpretCommandLine(line)).toStrictEqual({ kind: 'reject', message })
}

const HANGUL_39 = '가'.repeat(39)

describe('칭호 — 보기', () => {
  it.each([
    // alias.c:329-334
    ['T1 alias.c:329-334 동사만', '칭호'],
    // alias.c:329-334 — 접두 동사
    ['T1 alias.c:329-334 접두 동사', '칭'],
    // alias.c:329-334 — 공백뿐이면 인자가 없다
    ['T1 alias.c:329-334 공백만', '   칭호'],
    // alias.c:329-334 — 숫자 조각은 동사의 서수라 인자 수에 들지 않는다
    ['T1 alias.c:329-334 숫자만', '3 칭호'],
    ['포트 차이 금지 문자만', '\u200D\u200E 칭호'],
    ['포트 차이 금지 문자 + 공백(#378)', ' \u200D \u0007  칭호'],
  ])('%s: %j → showTitle', (_name, line) => {
    expectCommand(line, { type: 'character:showTitle' })
  })
})

describe('칭호 — 설정', () => {
  it.each([
    // alias.c:335-337
    ['T2 alias.c:335-337 한글 78바이트', HANGUL_39],
    // alias.c:335-337
    ['T2 alias.c:335-337 ASCII 78바이트', 'a'.repeat(78)],
    // alias.c:339-342 — 앞 공백 둘·끝 공백 하나를 그대로 둔다
    ['T3 alias.c:339-342 앞뒤 공백', '  {빨무한 대전 '],
    // alias.c:339-342 — 토크나이저와 달리 원문 대소문자를 보존한다
    ['T3 alias.c:339-342 대소문자', 'Dark KNIGHT'],
  ])('%s: %j', (_name, title) => {
    expectCommand(`${title} 칭호`, { type: 'character:setTitle', title })
  })

  it('접두 동사 `칭`으로도 설정한다', () => {
    expectCommand('검객 칭', { type: 'character:setTitle', title: '검객' })
  })

  it('금지 문자는 지우고 나머지 공백은 그대로 보낸다', () => {
    expectCommand(' 검\u200E객  칭호', { type: 'character:setTitle', title: ' 검객 ' })
  })

  it.each([
    // alias.c:335-337
    ['T2 alias.c:335-337 한글 39자 + ASCII 1', `${HANGUL_39}a`],
    // alias.c:335-337
    ['T2 alias.c:335-337 ASCII 79바이트', 'a'.repeat(79)],
    // alias.c:335-337 — 금지 문자를 지우기 전 폭으로 잰다
    ['T2 alias.c:335-337 금지 문자 포함 79바이트', `${'a'.repeat(78)}\u0007`],
    // alias.c:335-337 — 폭 판정이 빈칸 판정보다 앞선다
    ['T2 alias.c:335-337 금지 문자만 79바이트', '\u0007'.repeat(79)],
  ])('%s → 로컬 거부', (_name, title) => {
    expectReject(`${title} 칭호`, '칭호가 너무 깁니다.')
  })
})

describe('칭호삭제', () => {
  it.each([
    // alias.c:353-370 — 칭호가 있는지는 서버가 판정한다
    ['X1 alias.c:353-370 동사만', '칭호삭제'],
    // alias.c:353-370
    ['X1 alias.c:353-370 접두 동사', '칭호삭'],
    // alias.c:353-370 — 인자를 읽지 않는다
    ['X2·X3 alias.c:353-370 인자 무시', '아무거나 칭호삭제'],
    // alias.c:353-370 — 길이 판정이 없다
    ['X2·X3 alias.c:353-370 긴 인자', `${'가'.repeat(60)} 칭호삭제`],
  ])('%s: %s → clearTitle', (_name, line) => {
    expectCommand(line, { type: 'character:clearTitle' })
  })
})

describe('묘사', () => {
  it.each([
    // command12.c:480-485
    ['D2 command12.c:480-485 동사만', '묘사'],
    // command12.c:480-485
    ['D2 command12.c:480-485 접두 동사', '묘'],
    ['포트 차이 공백만', '   묘사'],
    ['포트 차이 금지 문자만', '\u200D\u200E 묘사'],
    ['포트 차이 금지 문자 + 공백(#378)', ' \u200D \u0007 묘사'],
  ])('%s: %j → 지우기', (_name, line) => {
    expectCommand(line, { type: 'character:setDescription', description: '' })
  })

  it.each([
    // command12.c:487-490
    ['D3 command12.c:487-490 줄 31바이트', `${'a'.repeat(26)} 묘사`, 'a'.repeat(26)],
    // command12.c:487-490
    ['D3 command12.c:487-490 접두 동사 줄 31바이트', `${'a'.repeat(28)} 묘`, 'a'.repeat(28)],
    // command12.c:492-495
    ['D4 command12.c:492-495 끝 공백 없음', '웃으며 묘사', '웃으며'],
    // command12.c:492-495 — 더 친 공백은 원문이라 자르지 않는다
    ['D4 command12.c:492-495 더 친 공백', ' 웃으며  묘사', ' 웃으며 '],
    // command12.c:492-495 — 숫자만이어도 원문 몸통이다
    ['D4 command12.c:492-495 숫자만', '3 묘사', '3'],
    ['금지 문자 제거', '웃\u200E으며 묘사', '웃으며'],
  ])('%s: %j', (_name, line, description) => {
    expectCommand(line, { type: 'character:setDescription', description })
  })

  it.each([
    // command12.c:487-490
    ['D3 command12.c:487-490 줄 32바이트', `${'a'.repeat(27)} 묘사`],
    // command12.c:487-490
    ['D3 command12.c:487-490 접두 동사 줄 32바이트', `${'a'.repeat(29)} 묘`],
    // command12.c:487-490 — 금지 문자를 지우기 전 폭으로 잰다
    ['D3 command12.c:487-490 금지 문자 포함 32바이트', `${'a'.repeat(26)}\u0007 묘사`],
    // command12.c:487-490 — 길이 판정이 빈칸 판정보다 앞선다
    ['D3 command12.c:487-490 공백만 32바이트', `${' '.repeat(28)}묘사`],
  ])('%s → 로컬 거부', (_name, line) => {
    expectReject(line, '묘사가 너무 깁니다.')
  })
})

describe('다른 해석은 그대로다', () => {
  it.each([['웃으며 묘사.'], ['웃으며 묘사 '], ['검객 칭호!'], ['검객 칭호?']])(
    '%j는 말하기다',
    (line) => {
      const result = interpretCommandLine(line)
      expect(result.kind === 'command' && result.command.type).toMatch(/^chat:/)
    },
  )

  it.each<[string, ClientCommand]>([
    ['설정', { type: 'character:setOption' }],
    ['줄임말', { type: 'alias:list', purpose: 'show' }],
    ['검 새이름 명명', { type: 'item:rename', target: '검', name: '새이름' }],
  ])('기존 동사 %s', (line, expected) => {
    expectCommand(line, expected)
  })

  it.each([['set_title'], ['clear_title'], ['description']])('%s는 이 해석의 handler다', (name) => {
    expect(isTitleDescriptionHandler(name)).toBe(true)
  })

  it.each([[null], ['set'], ['constructor']])('%s는 이 해석의 handler가 아니다', (name) => {
    expect(isTitleDescriptionHandler(name)).toBe(false)
  })
})
