import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { compareEucKr } from '../../naming/eucKrCollation.js'
import { approve } from '../runner.js'
import { goldenFixtureSchema, type GoldenFixture } from '../types.js'
import { buildCases, buildFixture, type NameOrderInput } from './nameOrderFixture.js'

// 고정 clock — 결정적 generatedAt 스탬프에 사용한다(머리말 재생성 명령과 같은 값).
const FIXED_CLOCK = () => new Date('2026-12-20T00:00:00.000Z')

function loadCheckedIn(): GoldenFixture<NameOrderInput, string[]> {
  const url = new URL('../fixtures/name_order.json', import.meta.url)
  const parsed: unknown = JSON.parse(readFileSync(url, 'utf8'))
  const result = goldenFixtureSchema.safeParse(parsed)
  if (!result.success) throw new Error(`name_order.json 스키마 위반: ${result.error.message}`)
  return result.data as GoldenFixture<NameOrderInput, string[]>
}

/** fixture 전체 이름 집합(입력 기준). */
function allNames(fixture: GoldenFixture<NameOrderInput, string[]>): string[] {
  return fixture.cases.flatMap((c) => c.input.names)
}

/** KS X 1001 기호 행(lead 0xA1·0xA2·0xA6·0xA8·0xA9)의 문자 집합 — 칸 바이트를 디코드해 만든다. */
const KS_SYMBOL_ROW_CHARS: ReadonlySet<string> = (() => {
  const decoder = new TextDecoder('euc-kr')
  const chars = new Set<string>()
  for (const lead of [0xa1, 0xa2, 0xa6, 0xa8, 0xa9]) {
    for (let trail = 0xa1; trail <= 0xfe; trail++) {
      const ch = decoder.decode(Uint8Array.of(lead, trail))
      if (ch !== '\uFFFD') chars.add(ch)
    }
  }
  return chars
})()

describe('buildCases — 손계산 lock (name_order)', () => {
  // 합성 묶음에서 고른 네 이름의 원 바이트 첫 바이트:
  //   ★검 a1 da b0 cb → 첫 바이트 0xA1(기호 행)
  //   Ａ１ a3 c1 a3 b1 → 첫 바이트 0xA3(전각 행)
  //   검사 b0 cb bb e7 → 첫 바이트 0xB0(한글, 실데이터 이름)
  //   伽검 ca a1 b0 cb → 첫 바이트 0xCA(한자 행)
  // 첫 바이트 오름차순이 곧 strcmp 순서다: ★검 < Ａ１ < 검사 < 伽검.
  it('기호·전각·한글·한자 이름의 상대 순서가 첫 바이트 손계산과 같다', () => {
    const lockNames = ['★검', 'Ａ１', '검사', '伽검']
    const mixed = buildCases().find((c) => c.input.names.includes('伽검'))
    expect(mixed).toBeDefined()
    const relative = (mixed?.expected ?? []).filter((n) => lockNames.includes(n))
    expect(relative).toEqual(['★검', 'Ａ１', '검사', '伽검'])
  })

  it('같은 첫 글자 검 뒤에서는 기호(0xA1) < 전각(0xA3) < 한글(0xB0~) < 한자(0xCA~) 순이다', () => {
    const mixed = buildCases().find((c) => c.input.names.includes('검伽'))
    const relative = (mixed?.expected ?? []).filter((n) =>
      ['검★', '검Ａ', '검사', '검伽'].includes(n),
    )
    expect(relative).toEqual(['검★', '검Ａ', '검사', '검伽'])
  })
})

describe('buildCases — 묶음 구성 (name_order)', () => {
  it('몬스터·아이템·합성 세 묶음을 만든다', () => {
    const cases = buildCases()
    expect(cases).toHaveLength(3)
    expect(cases.map((c) => c.note)).toEqual([
      expect.stringContaining('몬스터'),
      expect.stringContaining('아이템'),
      expect.stringContaining('합성 바이트'),
    ])
  })

  it('묶음 안에 같은 이름이 없고 빈 이름이 없다', () => {
    for (const c of buildCases()) {
      expect(new Set(c.input.names).size).toBe(c.input.names.length)
      expect(c.input.names.every((n) => n.length > 0)).toBe(true)
    }
  })

  it('expected는 input의 순열이다', () => {
    for (const c of buildCases()) {
      expect([...c.expected].sort()).toEqual([...c.input.names].sort())
    }
  })

  it('백스페이스(0x08)가 섞인 실데이터 이름도 디코드되면 포함한다', () => {
    const monsters = buildCases()[0]?.input.names ?? []
    expect(monsters.some((n) => n.includes('\b'))).toBe(true)
  })
})

describe('buildFixture (name_order)', () => {
  it('goldenFixtureSchema를 통과하고 fn·method·source가 맞다', () => {
    const fixture = buildFixture(FIXED_CLOCK)
    expect(goldenFixtureSchema.safeParse(fixture).success).toBe(true)
    expect(fixture.fn).toBe('name_order')
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.oracle.source).toContain('legacy/muhan/objmon')
    expect(fixture.oracle.source).toContain('strcmp')
    expect(fixture.oracle.source).toContain('합성 바이트')
  })

  it('generatedAt이 주입 clock으로 결정적이다', () => {
    const a = buildFixture(FIXED_CLOCK)
    const b = buildFixture(FIXED_CLOCK)
    expect(a.oracle.generatedAt).toBe(b.oracle.generatedAt)
    expect(a.oracle.generatedAt).toBe('2026-12-20T00:00:00.000Z')
  })
})

describe('체크인된 name_order.json fixture', () => {
  it('스키마를 통과하고 cases가 buildCases()와 같다', () => {
    const fixture = loadCheckedIn()
    expect(fixture.fn).toBe('name_order')
    expect(fixture.oracle.method).toBe('manual')
    expect(fixture.cases).toEqual(buildCases())
  })

  // 실데이터 묶음(몬스터·아이템)의 이름은 lead 바이트가 0xB0~0xC8(KS 한글)뿐이라
  // 한자·전각·기호 이름이 없다. 아래 포함 단언은 합성 묶음까지 합친 fixture 전체 기준이다.
  it('fixture 전체에 한자·전각·기호 이름이 각 1개 이상 있다', () => {
    const names = allNames(loadCheckedIn())
    expect(names.some((n) => /[\u4e00-\u9fff]/.test(n))).toBe(true)
    expect(names.some((n) => /[\uff00-\uffef]/.test(n))).toBe(true)
    expect(names.some((n) => [...n].some((ch) => KS_SYMBOL_ROW_CHARS.has(ch)))).toBe(true)
  })

  it('U+FFFD를 담은 이름이 없다', () => {
    expect(allNames(loadCheckedIn()).some((n) => n.includes('\uFFFD'))).toBe(false)
  })

  it('approve: compareEucKr 정렬이 원 바이트 정렬과 같다', () => {
    approve(loadCheckedIn(), (input) => [...input.names].sort(compareEucKr))
  })
})
