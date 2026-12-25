// 줄·줄임말 입력 해석 표 테스트(command-aliases 스펙 §1.1.1·§3.3, D6·D8·D19, 계획 OQ8·OQ9).
// interpretCommandLine을 거쳐 SOV 입력(마지막 단어가 동사)으로 목록·삭제·정의·로컬 거부를 고정한다.
// 원문 문구는 `alias.c`(iconv -f euc-kr)에서 리터럴로 옮겼다.
import { aliasDeleteCommandSchema } from 'shared/protocol'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { interpretCommandLine } from './interpretCommandLine.js'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('interpretAliasCommand (interpretCommandLine 경유)', () => {
  it.each([['줄'], ['줄임말'], ['줄임']])('%j는 목록 명령이다(alias.c:162)', (line) => {
    expect(interpretCommandLine(line)).toStrictEqual({
      kind: 'command',
      command: { type: 'alias:list', purpose: 'show' },
    })
  })

  it.each([
    ['공 줄', '공'],
    // `숫자` 접두를 떼어 숫자 이름을 만든다(alias.c:175-177).
    ['숫자1 줄', '1'],
    // 접두 뒤가 비면 떼지 않는다.
    ['숫자 줄', '숫자'],
    // 첫 숫자 조각은 동사의 서수가 되어 둘째 단어가 이름이다(parse 부산물).
    ['1 북 줄', '북'],
    // 숫자 하나뿐인 본문은 첫 인자의 서수가 되어 인자 1개 — 삭제로 간다.
    ['ㄱ 2 줄', 'ㄱ'],
    // 이름은 토크나이저가 ASCII 소문자로 바꾼 값이다.
    ['KIM 줄', 'kim'],
    // 금지 문자가 든 이름도 서버로 보낸다 — 규칙보다 먼저 저장된 항목일 수 있다(OQ8).
    ['a\u200Bb 줄', 'a\u200Bb'],
    ['\u2800 줄', '\u2800'],
    // 상한 경계: 금지 문자까지 세어 14바이트.
    ['abcdefghijkl\u200B 줄', 'abcdefghijkl\u200B'],
  ])('%j는 삭제 명령이다(이름 %j)', (line, name) => {
    expect(interpretCommandLine(line)).toStrictEqual({
      kind: 'command',
      command: { type: 'alias:delete', name },
    })
  })

  it.each([
    ['공 $1 때려 줄', '공', '$1 때려'],
    ['숫자1 북;북 줄', '1', '북;북'],
    ['ㅈ $* 잡담 줄', 'ㅈ', '$* 잡담'],
    // 본문은 원문이라 대소문자·숫자·`#`를 보존한다.
    ['철수 Kim 2 #x 때려 줄', '철수', 'Kim 2 #x 때려'],
    // 앞뒤 공백은 다듬고 본문 안 공백은 그대로 둔다.
    ['  공   $1  때려  줄', '공', '$1  때려'],
    // 첫 숫자가 서수로 빠져 이름은 둘째 단어, 본문은 첫 공백 뒤(스펙 §1.1.1 parse 부산물).
    ['2 공 $1 줄', '공', '공 $1'],
    // OQ9: 동사 앞 원문에 공백이 없으면 본문은 첫 `#` 뒤다.
    ['ㄱ#때려 줄', 'ㄱ', '때려'],
    ['ㄱ#때려#북 줄', 'ㄱ', '때려#북'],
    // 상한 경계: 한글 7자·ASCII 14자 이름(14바이트), 본문 256자.
    ['가나다라마바사 북 줄', '가나다라마바사', '북'],
    ['abcdefghijklmn x 줄', 'abcdefghijklmn', 'x'],
    [`공 ${'a'.repeat(256)} 줄`, '공', 'a'.repeat(256)],
  ])('%j는 정의 명령이다', (line, name, body) => {
    expect(interpretCommandLine(line)).toStrictEqual({
      kind: 'command',
      command: { type: 'alias:define', name, body },
    })
  })

  // 로컬 거부 순서 표 — 원본 줄 번호와 리터럴 문구.
  it.each([
    { line: ':197', input: '~! 북 줄', message: '그 코드로는 줄임말로 설정할 수 없습니다.' },
    { line: ':197', input: '숫자~! 북 줄', message: '그 코드로는 줄임말로 설정할 수 없습니다.' },
    // OQ8: 이름 금지 문자.
    { line: ':197', input: 'a\u200Bb 북 줄', message: '그 코드로는 줄임말로 설정할 수 없습니다.' },
    // 금지 문자가 길이보다 먼저다(15바이트 + 금지 문자).
    {
      line: ':197',
      input: 'abcdefghijklmn\u200Bo 북 줄',
      message: '그 코드로는 줄임말로 설정할 수 없습니다.',
    },
    { line: ':201', input: '가나다라마바사아 북 줄', message: '줄임말의 길이가 너무 깁니다.' },
    { line: ':201', input: 'abcdefghijklmno x 줄', message: '줄임말의 길이가 너무 깁니다.' },
    {
      line: ':213',
      input: `공 ${'a'.repeat(257)} 줄`,
      message: '줄임말의 전체적 길이가 너무 깁니다.',
    },
    // OQ8: 본문 금지 문자.
    { line: ':197', input: '공 a\u0007b 줄', message: '그 코드로는 줄임말로 설정할 수 없습니다.' },
    // 공백류 문자(전각 공백·탭)만 있는 본문은 trim 뒤 빈 본문이라 스키마 확인에서 거부한다(이름을 본문으로 쓰지 않는다).
    { line: ':197', input: '공 \u3000 줄', message: '그 코드로는 줄임말로 설정할 수 없습니다.' },
    { line: ':197', input: '공 \t 줄', message: '그 코드로는 줄임말로 설정할 수 없습니다.' },
    // OQ8: 삭제 이름이 14바이트를 넘으면 저장될 수 없으므로 로컬로 "없습니다".
    { line: ':191', input: 'abcdefghijklmno 줄', message: '그 이름으로 설정된 줄임말이 없습니다.' },
    {
      line: ':191',
      input: 'abcdefghijklmn\u200B 줄',
      message: '그 이름으로 설정된 줄임말이 없습니다.',
    },
  ])('$input 은 $line 문구로 로컬 거부한다', ({ input, message }) => {
    expect(interpretCommandLine(input)).toStrictEqual({ kind: 'reject', message })
  })

  // 토크나이저는 빈 이름을 만들지 않고 긴 이름은 바이트 폭에서 먼저 걸려, 입력란으로는 스키마 거부에 닿지 못한다.
  // 그래서 스키마의 실제 거부 결과(빈 이름)를 감시로 돌려준다.
  it('삭제 이름을 명령 스키마가 거부하면 :191 문구로 로컬 거부한다', () => {
    const rejected = aliasDeleteCommandSchema.safeParse({ type: 'alias:delete', name: '' })
    expect(rejected.success).toBe(false)
    const safeParse = vi.spyOn(aliasDeleteCommandSchema, 'safeParse').mockReturnValue(rejected)

    expect(interpretCommandLine('공 줄')).toStrictEqual({
      kind: 'reject',
      message: '그 이름으로 설정된 줄임말이 없습니다.',
    })
    expect(safeParse).toHaveBeenCalledWith({ type: 'alias:delete', name: '공' })
  })

  it('`줄.`은 말하기라 방 말하기다', () => {
    const said = { type: 'chat:message', channel: 'say', text: '줄.' }
    expect(interpretCommandLine('줄.')).toStrictEqual({ kind: 'command', command: said })
  })
})
