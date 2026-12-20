import { describe, it, expect } from 'vitest'
import { compareEucKr, eucKrKey, ksx1001MapSize } from './eucKrCollation.js'

/**
 * EUC-KR 바이트 strcmp 비교 고정 벡터(스펙 §3.1, D1·D3·D10).
 * 기대 키는 CP949 코드표에서 손으로 옮겨 적은 값이다.
 */

const hex = (name: string): string =>
  [...eucKrKey(name)].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join('')

/** 한 바이트라도 KS 한글(B0A1~C8FE)로 디코드되면 KS 한글 음절이다. */
const ksDecoder = new TextDecoder('euc-kr', { fatal: true })
function ksHangulSet(): Set<string> {
  const set = new Set<string>()
  for (let lead = 0xb0; lead <= 0xc8; lead++) {
    for (let trail = 0xa1; trail <= 0xfe; trail++) {
      set.add(ksDecoder.decode(new Uint8Array([lead, trail])))
    }
  }
  return set
}

describe('eucKrKey', () => {
  it('ASCII는 1바이트 그대로다', () => {
    expect([...eucKrKey('Az ~')]).toEqual([0x41, 0x7a, 0x20, 0x7e])
    expect([...eucKrKey('')]).toEqual([])
  })

  it('KS X 1001 표에 있는 문자는 2바이트 코드다', () => {
    expect(hex('가')).toBe('B0A1')
    expect(hex('힝')).toBe('C8FE')
    expect(hex('永')).toBe('E7B5')
    expect(hex('Ｎ')).toBe('A3CE')
    expect(hex('　')).toBe('A1A1')
  })

  it('표에 없는 한글 음절은 CP949 확장 코드다', () => {
    expect(hex('갂')).toBe('8141')
    expect(hex('똠')).toBe('8C63')
    expect(hex('햏')).toBe('C164')
    expect(hex('쀍')).toBe('97CD')
  })

  it('확장 음절 8,822자의 키는 모두 다르고 마지막이 C652다', () => {
    const ks = ksHangulSet()
    expect(ks.size).toBe(2350)
    const keys: string[] = []
    for (let cp = 0xac00; cp <= 0xd7a3; cp++) {
      const ch = String.fromCodePoint(cp)
      if (!ks.has(ch)) keys.push(hex(ch))
    }
    expect(keys).toHaveLength(8822)
    expect(new Set(keys).size).toBe(8822)
    expect(keys[0]).toBe('8141')
    expect(keys[keys.length - 1]).toBe('C652')
    // 키 사전순이 코드포인트 순과 같다
    expect([...keys].sort()).toEqual(keys)
  })

  it('그 밖 문자는 0xFF로 시작하는 4바이트다(서로게이트 쌍은 한 문자)', () => {
    expect([...eucKrKey('\ufffd')]).toEqual([0xff, 0x00, 0xff, 0xfd])
    expect([...eucKrKey('😀')]).toEqual([0xff, 0x01, 0xf6, 0x00])
    expect([...eucKrKey('é')]).toEqual([0xff, 0x00, 0x00, 0xe9])
  })

  it('짝 없는 서로게이트도 4바이트 키다', () => {
    expect([...eucKrKey('\ud800')]).toEqual([0xff, 0x00, 0xd8, 0x00])
  })

  it('U+0000은 1바이트 0이다(표의 빈 칸 표시와 섞이지 않는다)', () => {
    expect([...eucKrKey('\u0000')]).toEqual([0x00])
  })
})

describe('compareEucKr', () => {
  it('확장 한글은 KS 한글보다 앞이다', () => {
    expect(compareEucKr('똠', '가')).toBeLessThan(0)
    expect(compareEucKr('가', '똠')).toBeGreaterThan(0)
  })

  it('한자는 한글보다 뒤다', () => {
    expect(compareEucKr('永', '힝')).toBeGreaterThan(0)
  })

  it('전각 문자는 한글보다 앞이다(JS 기본 비교와 반대)', () => {
    expect(compareEucKr('Ｎ', '가')).toBeLessThan(0)
    expect('Ｎ' < '가').toBe(false)
  })

  it('U+FFFD·이모지는 ASCII·KS·확장 한글보다 뒤다', () => {
    for (const late of ['\ufffd', '😀']) {
      for (const early of ['~', 'A', '가', '永', 'Ｎ', '갂', '똠', '\ufeff']) {
        expect(compareEucKr(`x${late}`, `x${early}`)).toBeGreaterThan(0)
        expect(compareEucKr(`x${early}`, `x${late}`)).toBeLessThan(0)
      }
    }
  })

  it('ASCII는 바이트 순이다(대문자가 앞)', () => {
    expect(compareEucKr('A', 'a')).toBeLessThan(0)
    expect(compareEucKr('Z', 'a')).toBeLessThan(0)
  })

  it('접두는 더 긴 이름보다 앞이다', () => {
    expect(compareEucKr('고블린', '고블린 대장')).toBeLessThan(0)
    expect(compareEucKr('고블린 대장', '고블린')).toBeGreaterThan(0)
  })

  it('같은 이름은 0이다', () => {
    for (const x of ['', '고블린', '😀永똠A', '\ufffd']) {
      expect(compareEucKr(x, x)).toBe(0)
    }
  })

  it('ASCII와 2바이트·4바이트 문자 사이도 바이트 순이다', () => {
    expect(compareEucKr('~', '\u0080')).toBeLessThan(0)
    expect(compareEucKr('z', '똠')).toBeLessThan(0)
  })
})

describe('펼친 KS X 1001 Map', () => {
  it('8,412항목이다', () => {
    expect(ksx1001MapSize()).toBe(8412)
  })
})
