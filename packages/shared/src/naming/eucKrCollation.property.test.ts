import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { compareEucKr, eucKrKey } from './eucKrCollation.js'

/**
 * compareEucKr property 검증(스펙 §3.1, D1·D3·D10).
 * 참조는 EUC-KR 바이트를 Buffer.compare로 비교한 부호다. 바이트는 직접 생성하고
 * ICU 디코더(TextDecoder)로 이름을 얻으므로 비교 함수의 인코드 경로를 쓰지 않는다.
 * eucKrKey는 키 왕복 단언에만 쓴다.
 */

const decoder = new TextDecoder('euc-kr', { fatal: true })

/** 디코더가 받는 KS 2바이트 칸 목록(PUA로 디코드되는 C9·FE 행 칸도 포함). */
const KS_CELLS: readonly (readonly [number, number])[] = (() => {
  const cells: [number, number][] = []
  for (let lead = 0xa1; lead <= 0xfe; lead++) {
    for (let trail = 0xa1; trail <= 0xfe; trail++) {
      try {
        decoder.decode(new Uint8Array([lead, trail]))
        cells.push([lead, trail])
      } catch {
        // 디코드 실패 칸은 생성하지 않는다
      }
    }
  }
  return cells
})()

/** 원소 하나: ASCII 1바이트 또는 KS 2바이트. */
const unitArb: fc.Arbitrary<readonly number[]> = fc.oneof(
  fc.integer({ min: 0x20, max: 0x7e }).map((b) => [b]),
  fc.constantFrom(...KS_CELLS).map(([lead, trail]) => [lead, trail]),
)

const unitsArb = (maxLength: number): fc.Arbitrary<number[]> =>
  fc.array(unitArb, { maxLength }).map((units) => units.flat())

/** 공통 접두 풀 — 접두가 같은 쌍이 자주 나오게 한다. */
const PREFIX_POOL: readonly number[][] = [
  [],
  [0xb0, 0xed, 0xba, 0xed, 0xb8, 0xb0], // 고블린
  [0x41],
  [0xa3, 0xce],
  [0xe7, 0xb5],
]

const bytesArb: fc.Arbitrary<Buffer> = fc
  .tuple(fc.constantFrom(...PREFIX_POOL), unitsArb(6))
  .map(([prefix, rest]) => Buffer.from([...prefix, ...rest]))

const decode = (bytes: Buffer): string => decoder.decode(bytes)

describe('compareEucKr vs Buffer.compare', () => {
  it('부호가 EUC-KR 바이트 strcmp와 같다', () => {
    fc.assert(
      fc.property(bytesArb, bytesArb, (ba, bb) => {
        expect(Math.sign(compareEucKr(decode(ba), decode(bb)))).toBe(
          Math.sign(Buffer.compare(ba, bb)),
        )
      }),
      { numRuns: 2000 },
    )
  })

  it('키가 원 바이트로 왕복한다', () => {
    fc.assert(
      fc.property(bytesArb, (b) => {
        expect(Buffer.from(eucKrKey(decode(b))).equals(b)).toBe(true)
      }),
      { numRuns: 2000 },
    )
  })
})

/** 확장 한글·이모지·U+FFFD·라틴 확장을 섞은 임의 Unicode 문자열. */
const charArb: fc.Arbitrary<string> = fc.oneof(
  fc.string({ unit: 'grapheme-ascii', maxLength: 1 }),
  fc.string({ unit: 'binary', maxLength: 1 }),
  fc.integer({ min: 0xac00, max: 0xd7a3 }).map((cp) => String.fromCodePoint(cp)),
  fc.integer({ min: 0x1f300, max: 0x1faff }).map((cp) => String.fromCodePoint(cp)),
  fc.integer({ min: 0x0100, max: 0x024f }).map((cp) => String.fromCodePoint(cp)),
  fc.constantFrom('\ufffd', '永', 'Ｎ', '가', '똠', '\ud800'),
)
const nameArb: fc.Arbitrary<string> = fc
  .array(charArb, { maxLength: 6 })
  .map((parts) => parts.join(''))

describe('compareEucKr 전순서', () => {
  it('반대칭·반사·단사', () => {
    fc.assert(
      fc.property(nameArb, nameArb, (a, b) => {
        expect(compareEucKr(a, a)).toBe(0)
        expect(Math.sign(compareEucKr(a, b))).toBe(-Math.sign(compareEucKr(b, a)) || 0)
        if (a !== b) expect(compareEucKr(a, b)).not.toBe(0)
      }),
      { numRuns: 2000 },
    )
  })

  it('정렬 결과의 이웃 쌍이 모두 음수다', () => {
    fc.assert(
      fc.property(fc.uniqueArray(nameArb, { maxLength: 30 }), (names) => {
        const sorted = [...names].sort(compareEucKr)
        for (let i = 1; i < sorted.length; i++) {
          expect(compareEucKr(sorted[i - 1] as string, sorted[i] as string)).toBeLessThan(0)
        }
      }),
      { numRuns: 500 },
    )
  })
})
