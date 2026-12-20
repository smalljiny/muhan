import { KSX1001_ROWS } from './ksx1001Table.js'

/**
 * EUC-KR 바이트 strcmp 이름 비교(스펙 §3.1, D1·D3·D10).
 *
 * 문자마다 키를 정하고 이어 붙인 바이트 열을 사전순(unsigned)으로 비교한다.
 * - U+0000~007F → 1바이트
 * - KS X 1001 표에 있는 문자 → 2바이트 코드(lead·trail 0xA1~0xFE)
 * - 표에 없는 한글 음절(U+AC00~D7A3) → CP949 확장 코드 2바이트(lead 0x81~0xC6)
 * - 그 밖 → `0xFF, cp>>16, (cp>>8)&0xFF, cp&0xFF` 4바이트
 * 첫 바이트로 길이가 정해지는 접두 없는 키라 문자별 비교 결과가 키 전체 비교와 같고,
 * 문자→키가 단사이므로 단사 전순서다.
 */

const KS_BASE = 0xa1
const EMPTY_CELL = 0
const HANGUL_FIRST = 0xac00
const HANGUL_LAST = 0xd7a3
/** CP949 확장 영역에서 trail 0x81~0xFE를 쓰는 lead 수(0x81~0xA0). */
const WIDE_LEADS = 32
const WIDE_TRAILS = 178
const NARROW_TRAILS = 84

/** 코드포인트 → KS 2바이트 코드(lead<<8 | trail). 모듈 로드 때 1회 펼친다. */
const ksCodes: ReadonlyMap<number, number> = (() => {
  const map = new Map<number, number>()
  KSX1001_ROWS.forEach((row, i) => {
    let j = 0
    for (const ch of row) {
      const cp = ch.codePointAt(0) as number
      if (cp !== EMPTY_CELL) map.set(cp, ((KS_BASE + i) << 8) | (KS_BASE + j))
      j++
    }
  })
  return map
})()

/** 한글 음절 오프셋(cp - U+AC00) → 확장 순번. KS 한글이면 -1. 모듈 로드 때 1회 계산한다. */
const extOrdinals: Int16Array = (() => {
  const ordinals = new Int16Array(HANGUL_LAST - HANGUL_FIRST + 1)
  let next = 0
  for (let cp = HANGUL_FIRST; cp <= HANGUL_LAST; cp++) {
    ordinals[cp - HANGUL_FIRST] = ksCodes.has(cp) ? -1 : next++
  }
  return ordinals
})()

/** trail 칸 순번 → trail 바이트(0x41~5A, 0x61~7A, 0x81~). */
function trailByte(index: number): number {
  if (index < 26) return 0x41 + index
  if (index < 52) return 0x61 + index - 26
  return 0x81 + index - 52
}

/** 확장 순번 → CP949 확장 코드(lead<<8 | trail). */
function extCode(ordinal: number): number {
  const wideCells = WIDE_LEADS * WIDE_TRAILS
  if (ordinal < wideCells) {
    return ((0x81 + Math.floor(ordinal / WIDE_TRAILS)) << 8) | trailByte(ordinal % WIDE_TRAILS)
  }
  const rest = ordinal - wideCells
  return ((0xa1 + Math.floor(rest / NARROW_TRAILS)) << 8) | trailByte(rest % NARROW_TRAILS)
}

/** 코드포인트 하나의 키 바이트를 out에 붙인다. */
function pushCharKey(cp: number, out: number[]): void {
  if (cp <= 0x7f) {
    out.push(cp)
    return
  }
  const ks = ksCodes.get(cp)
  if (ks !== undefined) {
    out.push(ks >> 8, ks & 0xff)
    return
  }
  if (cp >= HANGUL_FIRST && cp <= HANGUL_LAST) {
    const code = extCode(extOrdinals[cp - HANGUL_FIRST] as number)
    out.push(code >> 8, code & 0xff)
    return
  }
  out.push(0xff, cp >> 16, (cp >> 8) & 0xff, cp & 0xff)
}

/** 이름의 EUC-KR 비교 키. 표 안 문자만으로 된 이름이면 EUC-KR 원 바이트와 같다. */
export function eucKrKey(name: string): Uint8Array {
  const out: number[] = []
  for (const ch of name) pushCharKey(ch.codePointAt(0) as number, out)
  return Uint8Array.from(out)
}

/** 두 이름을 EUC-KR 바이트 strcmp(unsigned char) 순으로 비교한다. 부호만 의미가 있다. */
export function compareEucKr(a: string, b: string): number {
  if (a === b) return 0
  const ia = a[Symbol.iterator]()
  const ib = b[Symbol.iterator]()
  const ka: number[] = []
  const kb: number[] = []
  for (;;) {
    const na = ia.next()
    const nb = ib.next()
    if (na.done === true) return nb.done === true ? 0 : -1
    if (nb.done === true) return 1
    if (na.value === nb.value) continue
    ka.length = 0
    kb.length = 0
    pushCharKey(na.value.codePointAt(0) as number, ka)
    pushCharKey(nb.value.codePointAt(0) as number, kb)
    // 키가 접두 없는 부호라 서로 다른 문자의 키는 공통 길이 안에서 반드시 갈린다.
    const len = Math.min(ka.length, kb.length)
    for (let i = 0; i < len; i++) {
      const d = (ka[i] as number) - (kb[i] as number)
      if (d !== 0) return d
    }
    return ka.length - kb.length
  }
}

/** 테스트 전용 — 펼친 KS X 1001 Map 항목 수. index.ts에서는 내보내지 않는다. */
export function ksx1001MapSize(): number {
  return ksCodes.size
}
