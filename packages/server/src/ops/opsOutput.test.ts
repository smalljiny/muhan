import { describe, it, expect } from 'vitest'
import { containsConnectionScheme, dbErrorLine, errorMessage, EXIT_FAILURE } from './opsOutput.js'

describe('opsOutput', () => {
  it('env·DB 실패 종료 코드는 2다', () => {
    expect(EXIT_FAILURE).toBe(2)
  })

  it('errorMessage는 Error면 메시지를, 아니면 문자열로 바꾼 값을 준다', () => {
    expect(errorMessage(new Error('끊김'))).toBe('끊김')
    expect(errorMessage(undefined)).toBe('undefined')
  })

  it.each([
    {
      name: 'mongodb 접속 문자열',
      raw: 'a mongodb://user:pw@host/db b',
      line: 'a <접속 문자열> b',
    },
    {
      name: 'mongodb+srv 접속 문자열 여럿',
      raw: 'mongodb+srv://u:p@h/x mongodb://u:p@h/y',
      line: '<접속 문자열> <접속 문자열>',
    },
    { name: '스킴만 묶은 안내 문구', raw: 'use "mongodb://"', line: 'use "mongodb://"' },
    { name: '줄바꿈과 연속 공백', raw: '첫\n\t 둘   셋', line: '첫 둘 셋' },
  ])('dbErrorLine은 $name를 한 줄로 정리한다', ({ raw, line }) => {
    expect(dbErrorLine(new Error(raw))).toBe(`DB 오류: ${line}`)
  })

  it('dbErrorLine은 Error가 아닌 값에 든 접속 문자열도 가린다', () => {
    expect(dbErrorLine('mongodb://user:pw@host/db')).toBe('DB 오류: <접속 문자열>')
  })

  it.each([
    {
      name: '대문자 스킴',
      raw: '실패 MONGODB://ops:s3cret@h/db 끝',
      line: '실패 <접속 문자열> 끝',
    },
    { name: '섞인 스킴', raw: 'MongoDB+SRV://ops:s3cret@h/db', line: '<접속 문자열>' },
    {
      name: '스킴 뒤가 큰따옴표',
      raw: '실패 mongodb://"ops:s3cret@h/db" 끝',
      line: '실패 <접속 문자열> 끝',
    },
    {
      name: '스킴 뒤가 작은따옴표',
      raw: "실패 mongodb+srv://'ops':'s3cret'@h/db 끝",
      line: '실패 <접속 문자열> 끝',
    },
    {
      name: '큰따옴표로 묶은 접속 문자열',
      raw: '실패 "mongodb://ops:s3cret@h/db" 끝',
      line: '실패 "<접속 문자열> 끝',
    },
    {
      name: '작은따옴표로 묶은 접속 문자열',
      raw: "실패 'mongodb://ops:s3cret@h/db' 끝",
      line: "실패 '<접속 문자열> 끝",
    },
  ])('dbErrorLine은 $name을 가려 사용자 이름과 비밀번호를 남기지 않는다', ({ raw, line }) => {
    const result = dbErrorLine(new Error(raw))

    expect(result).not.toContain('ops')
    expect(result).not.toContain('s3cret')
    expect(result).toBe(`DB 오류: ${line}`)
  })

  it.each([
    'use "mongodb+srv://"',
    "use 'mongodb://' here",
    'Invalid scheme, expected connection string to start with "mongodb://" or "mongodb+srv://"',
  ])('dbErrorLine은 스킴만 적힌 안내 문구를 그대로 둔다: %s', (raw) => {
    expect(dbErrorLine(new Error(raw))).toBe(`DB 오류: ${raw}`)
  })

  it.each([
    {
      name: '스킴 뒤 공백',
      raw: '실패 mongodb:// ops:s3cret@h/db 끝',
      line: '실패 <접속 문자열> 끝',
    },
    {
      name: '비밀번호 안의 공백',
      raw: '실패 mongodb://ops:my s3cret@h/db 끝',
      line: '실패 <접속 문자열> 끝',
    },
    {
      name: '비밀번호 안의 탭',
      raw: '실패 mongodb+srv://ops:my\ts3cret@h/db 끝',
      line: '실패 <접속 문자열> 끝',
    },
    {
      name: '비밀번호 안의 줄바꿈',
      raw: '실패 mongodb://ops:my\r\ns3cret@h/db 끝',
      line: '실패 <접속 문자열> 끝',
    },
    {
      name: '비밀번호 안의 @',
      raw: '실패 mongodb://ops:my@s3cret@h/db 끝',
      line: '실패 <접속 문자열> 끝',
    },
    {
      name: '비밀번호 안의 @와 공백',
      raw: '실패 mongodb://ops:my@ s3cret@h/db 끝',
      line: '실패 <접속 문자열> 끝',
    },
    {
      name: '닫는 따옴표와 공백 뒤의 자격 증명',
      raw: '실패 mongodb://" ops:s3cret@h/db 끝',
      line: '실패 <접속 문자열> 끝',
    },
    {
      name: '닫는 따옴표와 구두점 뒤의 자격 증명',
      raw: "실패 mongodb://', ops:s3cret@h/db 끝",
      line: '실패 <접속 문자열> 끝',
    },
    {
      name: '공백이 든 접속 문자열 둘',
      raw: '첫째 mongodb://ops:my s3cret@h/x 둘째 MongoDB+SRV://ops:my s3cret@h/y 끝',
      line: '첫째 <접속 문자열> 둘째 <접속 문자열> 끝',
    },
    {
      name: '안내 문구 앞의 공백이 든 접속 문자열',
      raw: 'mongodb://ops:my s3cret@h/x use "mongodb://", 끝',
      line: '<접속 문자열> use "mongodb://", 끝',
    },
  ])('dbErrorLine은 $name을 마지막 @와 호스트까지 가린다', ({ raw, line }) => {
    const result = dbErrorLine(new Error(raw))

    expect(result).not.toContain('ops')
    expect(result).not.toContain('s3cret')
    expect(result).toBe(`DB 오류: ${line}`)
  })

  it.each([',', '.', ';', ':', ')', ']', '}'])(
    'dbErrorLine은 안내 문구의 닫는 따옴표 뒤에 %s가 붙어도 그대로 둔다',
    (mark) => {
      const raw = `use "mongodb://"${mark} or 'mongodb+srv://'${mark}`

      expect(dbErrorLine(new Error(raw))).toBe(`DB 오류: ${raw}`)
    },
  )

  it.each(['스킴은 mongodb:// 이다', '스킴은 mongodb+srv://'])(
    'dbErrorLine은 @ 없이 스킴 바로 뒤가 공백이거나 끝이면 그대로 둔다: %s',
    (raw) => {
      expect(dbErrorLine(new Error(raw))).toBe(`DB 오류: ${raw}`)
    },
  )

  it.each([
    {
      name: '호스트만 있는 접속 문자열',
      raw: '실패 mongodb://host/db 끝',
      line: '실패 <접속 문자열> 끝',
    },
    {
      name: '따옴표 뒤에 글자가 이어진 문자열',
      raw: '실패 mongodb://"host 끝',
      line: '실패 <접속 문자열> 끝',
    },
  ])('dbErrorLine은 @가 없는 $name을 공백 앞까지 가린다', ({ raw, line }) => {
    expect(dbErrorLine(new Error(raw))).toBe(`DB 오류: ${line}`)
  })

  it.each([
    { name: 'ESC', raw: '끊김 \u001b[31m빨강', line: '끊김 \\u001b[31m빨강' },
    { name: 'U+200B', raw: '무\u200b한', line: '무\\u200b한' },
    { name: 'U+202E', raw: '무\u202e한', line: '무\\u202e한' },
    { name: '짝 없는 상위 서로게이트', raw: '무\ud83d한', line: '무\\ud83d한' },
    { name: '짝 없는 하위 서로게이트', raw: '무\ude00한', line: '무\\ude00한' },
  ])('dbErrorLine은 $name를 코드 표기로 드러낸다', ({ raw, line }) => {
    expect(dbErrorLine(new Error(raw))).toBe(`DB 오류: ${line}`)
  })

  it.each([
    {
      name: '비밀번호 안에 숨은 문자가 있는',
      raw: '실패 mongodb://ops:my\u200bs3\u001bcret@h/db 끝',
      line: '실패 <접속 문자열> 끝',
    },
    {
      name: '비밀번호 안에 숨은 문자와 공백이 함께 있는',
      raw: '실패 mongodb+srv://ops:my\u200b \u202es3cret@h/db 끝',
      line: '실패 <접속 문자열> 끝',
    },
    {
      name: '밖에 숨은 문자가 있는',
      raw: '실\u001b패 mongodb://ops:my s3cret@h/db 끝\u200b',
      line: '실\\u001b패 <접속 문자열> 끝\\u200b',
    },
    {
      name: '안팎에 숨은 문자가 있는',
      raw: '\u202e실패 mongodb://ops:my\u200b s3cret@h/db 끝',
      line: '\\u202e실패 <접속 문자열> 끝',
    },
    {
      name: '바로 뒤가 줄바꿈인',
      raw: '실패 mongodb://ops:my s3cret@h/db\n끝',
      line: '실패 <접속 문자열> 끝',
    },
  ])('dbErrorLine은 $name 접속 문자열을 조각 없이 가린다', ({ raw, line }) => {
    const result = dbErrorLine(new Error(raw))

    expect(result).not.toMatch(/ops|my|s3|cret/)
    expect(result).toBe(`DB 오류: ${line}`)
  })

  it.each([
    { text: 'mongodb://h', found: true },
    { text: 'mongodb+srv://h', found: true },
    { text: '앞 MongoDB+SRV://h', found: true },
    { text: '', found: false },
    { text: 'mongodb:/h', found: false },
    { text: 'mongodb+x://h', found: false },
    { text: '나래', found: false },
  ])('containsConnectionScheme은 거듭 불러도 $text에 $found를 준다', ({ text, found }) => {
    expect([1, 2, 3].map(() => containsConnectionScheme(text))).toEqual([found, found, found])
  })

  it.each(['연결이 끊겼습니다: 시간 초과', "ENOENT: open 'C:\\srv\\안건.txt'"])(
    'dbErrorLine은 숨은 문자가 없는 문구를 글자까지 그대로 둔다: %s',
    (raw) => {
      expect(dbErrorLine(new Error(raw))).toBe(`DB 오류: ${raw}`)
    },
  )

  it.each([
    { name: '@ 없는 스킴', unit: 'mongodb://', tail: '' },
    { name: '공백이 이어진 스킴', unit: 'mongodb:// ', tail: '' },
    { name: '안내 문구', unit: '"mongodb://", ', tail: '' },
    { name: '자격 증명이 든 스킴', unit: 'mongodb://ops:my s3cret@h ', tail: '' },
    { name: '끝에만 @가 있는 스킴', unit: 'mongodb:// ', tail: 'ops:s3cret@h' },
    { name: '스킴 하나 뒤의 많은 @', unit: '@ ', tail: 'mongodb://' + 'ops @'.repeat(50_000) },
  ])('dbErrorLine은 $name이 많은 20만 자 넘는 입력을 1초 안에 정리한다', ({ unit, tail }) => {
    const raw = unit.repeat(Math.ceil(210_000 / unit.length)) + tail
    const startedAt = performance.now()
    const result = dbErrorLine(new Error(raw))
    const elapsedMs = performance.now() - startedAt

    expect(raw.length).toBeGreaterThan(200_000)
    expect(elapsedMs).toBeLessThan(1000)
    expect(result).not.toContain('ops')
    expect(result).not.toContain('s3cret')
  })
})
