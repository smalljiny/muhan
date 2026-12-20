import { describe, expect, it } from 'vitest'
import { eucKrByteLength } from './eucKrByteLength.js'

describe('eucKrByteLength', () => {
  it('빈 문자열은 0바이트다', () => {
    expect(eucKrByteLength('')).toBe(0)
  })

  it('ASCII 한 글자는 1바이트다', () => {
    expect(eucKrByteLength('a')).toBe(1)
  })

  it('한글 한 글자는 2바이트다', () => {
    expect(eucKrByteLength('가')).toBe(2)
  })

  it('ASCII와 한글을 섞으면 각 바이트를 더한다', () => {
    expect(eucKrByteLength('a가')).toBe(3)
  })

  it('한자·전각 한 글자는 2바이트다', () => {
    expect(eucKrByteLength('漢')).toBe(2)
    expect(eucKrByteLength('Ａ')).toBe(2)
  })

  it('서로게이트 쌍은 코드 포인트 1개로 세어 2바이트다', () => {
    expect(eucKrByteLength('😀')).toBe(2)
  })

  it('0x7F는 1바이트, 0x80은 2바이트다', () => {
    expect(eucKrByteLength('\u007f')).toBe(1)
    expect(eucKrByteLength('\u0080')).toBe(2)
  })
})
