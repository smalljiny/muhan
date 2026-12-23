import { describe, expect, it } from 'vitest'
import { maskedMessage } from './opsOutput.js'

/** BOM(U+FEFF)과 공백류. JavaScript의 `\s`는 BOM도 공백으로 본다. 숨은 문자는 이스케이프로만 적는다. */

const MASK = '<접속 문자열>'

describe('BOM이 낀 접속 문자열 가리기', () => {
  it.each([
    {
      name: '@ 없이 잘린 비밀번호 안의 BOM',
      raw: 'mongodb://ops:my\ufeffs3cret',
      line: MASK,
    },
    {
      name: '@ 없는 비밀번호 안에 이어진 BOM',
      raw: '실패 mongodb+srv://ops:my\ufeff\ufeffs3cret\ufeff 끝',
      line: `실패 ${MASK} 끝`,
    },
    {
      name: '호스트 뒤의 BOM',
      raw: '실패 mongodb://ops:s3cret@db.example\ufeff/muhan 끝',
      line: `실패 ${MASK} 끝`,
    },
    {
      name: '마지막 @ 바로 뒤의 BOM',
      raw: '실패 mongodb://ops:s3cret@\ufeffdb.example/muhan 끝',
      line: `실패 ${MASK} 끝`,
    },
    {
      name: '스킴 바로 뒤의 BOM',
      raw: '실패 mongodb://\ufeffops:s3cret 끝',
      line: `실패 ${MASK} 끝`,
    },
    {
      name: '닫는 큰따옴표 바로 뒤의 BOM',
      raw: '실패 mongodb://"\ufeffops:s3cret 끝',
      line: `실패 ${MASK} 끝`,
    },
    {
      name: '닫는 작은따옴표 바로 뒤의 BOM',
      raw: "실패 mongodb+srv://'\ufeffops:s3cret 끝",
      line: `실패 ${MASK} 끝`,
    },
    {
      name: '접속 문자열 둘에 하나씩 든 BOM',
      raw: '첫째 mongodb://ops:my\ufeffs3cret 둘째 mongodb://\ufeffops:s3cret 끝',
      line: `첫째 ${MASK} 둘째 ${MASK} 끝`,
    },
  ])('$name은 가리는 범위를 끊지 않는다', ({ raw, line }) => {
    const result = maskedMessage(new Error(raw))

    expect(result).not.toMatch(/ops|my|s3cret|db\.example|muhan/)
    expect(result).toBe(line)
  })
})

describe('오류 줄의 BOM', () => {
  it.each([
    { name: '글자 사이의 BOM', raw: '무\ufeff한', line: '무\\ufeff한' },
    { name: '이어진 BOM', raw: '무\ufeff\ufeff한', line: '무\\ufeff\\ufeff한' },
    { name: '앞뒤 끝의 BOM', raw: '\ufeff무한\ufeff', line: '\\ufeff무한\\ufeff' },
    { name: '공백 사이의 BOM', raw: '무 \n\ufeff\t\u00a0한', line: '무 \\ufeff 한' },
    {
      name: '접속 문자열 밖의 BOM',
      raw: '\ufeff실패 mongodb://ops:s3cret@db.example 끝\ufeff',
      line: `\\ufeff실패 ${MASK} 끝\\ufeff`,
    },
  ])('$name은 코드 표기로 드러나고 옆의 공백만 줄어든다', ({ raw, line }) => {
    expect(maskedMessage(raw)).toBe(line)
  })
})

describe('BOM이 아닌 공백류', () => {
  it.each([
    { name: '줄바꿈', space: '\n' },
    { name: '캐리지 리턴', space: '\r' },
    { name: '탭', space: '\t' },
    { name: 'U+000B', space: '\u000b' },
    { name: 'U+000C', space: '\u000c' },
    { name: '보통 공백', space: ' ' },
    { name: 'U+00A0', space: '\u00a0' },
    { name: 'U+1680', space: '\u1680' },
    { name: 'U+2003', space: '\u2003' },
    { name: 'U+2028', space: '\u2028' },
    { name: 'U+2029', space: '\u2029' },
    { name: 'U+202F', space: '\u202f' },
    { name: 'U+205F', space: '\u205f' },
    { name: 'U+3000', space: '\u3000' },
  ])('$name은 이어진 만큼 공백 하나가 되고 가리는 범위를 끝낸다', ({ space }) => {
    expect(maskedMessage(`무${space}한`)).toBe('무 한')
    expect(maskedMessage(`${space}무${space.repeat(3)}한${space}`)).toBe(' 무 한 ')
    expect(maskedMessage(`mongodb://ops:s3cret${space}끝`)).toBe(`${MASK} 끝`)
    expect(maskedMessage(`mongodb://ops:s3cret@db.example${space}끝`)).toBe(`${MASK} 끝`)
    expect(maskedMessage(`mongodb://${space}끝`)).toBe('mongodb:// 끝')
    expect(maskedMessage(`"mongodb://"${space}끝`)).toBe('"mongodb://" 끝')
  })

  it('서로 다른 공백류가 이어져도 공백 하나가 된다', () => {
    expect(maskedMessage('무\r\n\t\u2028\u2029\u00a0 한')).toBe('무 한')
  })
})
