import { describe, it, expect } from 'vitest'
import { KSX1001_ROWS } from './ksx1001Table.js'

/**
 * KS X 1001 정적 표 검증 — 변환기와 같은 Node euc-kr 디코더(`fatal: true`) 결과와
 * 칸마다 같은지 고정한다(스펙 §3.1, D1·D2). Node ICU 디코더가 바뀌면 이 테스트가 깨진다.
 * C9·FE 행은 Node 디코더가 PUA(U+E000~U+E0BB)로 디코드하므로 표에 포함한다.
 */

const LEAD_MIN = 0xa1
const LEAD_MAX = 0xfe
const TRAIL_MIN = 0xa1
const TRAIL_MAX = 0xfe
const EMPTY = '\u0000'

const decoder = new TextDecoder('euc-kr', { fatal: true })

/** 2바이트를 디코드한다. 디코드 실패면 빈 칸 표시(U+0000)를 돌려준다. */
function decodePair(lead: number, trail: number): string {
  try {
    return decoder.decode(new Uint8Array([lead, trail]))
  } catch {
    return EMPTY
  }
}

/** 표 칸(코드포인트 단위)을 돌려준다. */
function cell(lead: number, trail: number): string {
  const row = KSX1001_ROWS[lead - LEAD_MIN]
  if (row === undefined) throw new Error(`행 없음: ${lead.toString(16)}`)
  const ch = Array.from(row)[trail - TRAIL_MIN]
  if (ch === undefined) throw new Error(`칸 없음: ${lead.toString(16)}${trail.toString(16)}`)
  return ch
}

function codePoint(ch: string): number {
  const cp = ch.codePointAt(0)
  if (cp === undefined) throw new Error('빈 문자열')
  return cp
}

describe('KSX1001_ROWS 모양', () => {
  it('94행이고 행마다 94 코드포인트다', () => {
    expect(KSX1001_ROWS.length).toBe(94)
    for (const row of KSX1001_ROWS) {
      expect(Array.from(row).length).toBe(94)
    }
  })
})

describe('Node euc-kr 디코더 대조', () => {
  it('lead A1~FE × trail A1~FE 모든 칸이 디코더 결과와 같다(실패는 빈 칸)', () => {
    const mismatches: string[] = []
    for (let lead = LEAD_MIN; lead <= LEAD_MAX; lead++) {
      for (let trail = TRAIL_MIN; trail <= TRAIL_MAX; trail++) {
        if (cell(lead, trail) !== decodePair(lead, trail)) {
          mismatches.push(`${lead.toString(16)}${trail.toString(16)}`)
        }
      }
    }
    expect(mismatches).toEqual([])
  })

  it('빈 칸이 아닌 칸은 8,412개이고 코드포인트가 중복되지 않는다', () => {
    const seen = new Set<number>()
    let filled = 0
    for (const row of KSX1001_ROWS) {
      for (const ch of row) {
        if (ch === EMPTY) continue
        filled++
        seen.add(codePoint(ch))
      }
    }
    expect(filled).toBe(8412)
    expect(seen.size).toBe(8412)
  })
})

describe('바이트 순 단조 증가', () => {
  it('KS 한글 2,350자(lead B0~C8)의 코드포인트가 바이트 순으로 단조 증가한다', () => {
    const cps: number[] = []
    for (let lead = 0xb0; lead <= 0xc8; lead++) {
      for (let trail = TRAIL_MIN; trail <= TRAIL_MAX; trail++) {
        const ch = cell(lead, trail)
        expect(ch).not.toBe(EMPTY)
        cps.push(codePoint(ch))
      }
    }
    expect(cps.length).toBe(2350)
    for (let i = 1; i < cps.length; i++) {
      expect(cps[i]).toBeGreaterThan(cps[i - 1] ?? Infinity)
    }
  })

  it('호환 자모(A4A1~A4D3)가 U+3131부터 바이트 순으로 단조 증가한다', () => {
    const cps: number[] = []
    for (let trail = 0xa1; trail <= 0xd3; trail++) {
      const ch = cell(0xa4, trail)
      expect(ch).not.toBe(EMPTY)
      cps.push(codePoint(ch))
    }
    expect(cps[0]).toBe(0x3131)
    for (let i = 1; i < cps.length; i++) {
      expect(cps[i]).toBeGreaterThan(cps[i - 1] ?? Infinity)
    }
  })
})
