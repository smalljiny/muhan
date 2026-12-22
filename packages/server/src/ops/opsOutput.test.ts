import { describe, it, expect } from 'vitest'
import { dbErrorLine, errorMessage, EXIT_FAILURE } from './opsOutput.js'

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
})
