import { existsSync, readFileSync } from 'node:fs'
import type { GoldenFixture } from '../types.js'
import { makeManualFixture, writeFixtureFile } from './fixtureIo.js'

// 재생성 명령이 `import { buildFixture, writeFixtureFile }`로 소비하므로 writer를 re-export한다.
export { writeFixtureFile }

/**
 * 이름 정렬 골든 fixture 생성기 — 원본 `strcmp`(EUC-KR 원 바이트 사전순)의 독립 참조(스펙 §8).
 *
 * 원본은 방 몬스터·바닥 아이템 목록을 이름 `strcmp`로 끼워 넣는다. 이 생성기는 이름을
 * **원 바이트**로 다루고 `Buffer.compare`(unsigned 바이트 사전순 = `strcmp`)로 정렬해
 * expected를 만든다. 문자열 비교 함수(SUT)는 import하지 않는다(anti-tautology).
 *
 * ## 묶음
 * 1. 몬스터 전체 — `legacy/muhan/objmon/m00`~`m28` 중 있는 파일의 creature 레코드 이름
 * 2. 아이템 전체 — `legacy/muhan/objmon/o00`~`o26` 중 있는 파일의 object 레코드 이름
 * 3. 합성 바이트 — KS X 1001 칸 바이트로 직접 만든 한자·전각·기호 이름과, 같은 첫 글자
 *    `검`(0xB0CB)으로 시작하는 실데이터 이름을 섞은 소집합
 *
 * 실데이터 이름의 lead 바이트는 0xB0~0xC8(KS 한글)뿐이라 한자·전각·기호 이름이 없다.
 * 그래서 그 영역의 순서는 합성 바이트 묶음으로 확인한다.
 *
 * 각 묶음 안에서 빈 이름은 건너뛰고, `TextDecoder('euc-kr', { fatal: true })`로 디코드가
 * 실패하는 이름(U+FFFD가 될 이름)은 빼며, 같은 바이트 이름은 처음 것 하나만 둔다.
 * 백스페이스(0x08) 같은 제어 바이트가 섞인 이름도 디코드되면 그대로 둔다.
 *
 * ## 재생성 (수동 트리거)
 * `legacy/muhan/objmon`은 읽기만 한다. bare `node`는 상대 import의 `.js`→`.ts`를 해석하지
 * 못하므로 임시 테스트를 vitest로 1회 실행하고 제거한다:
 *
 * ```
 * cd packages/shared
 * cat > src/oracle/generators/__regen.test.ts <<'EOF'
 * import { it } from 'vitest'
 * import { buildFixture, writeFixtureFile } from './nameOrderFixture.js'
 * it('regen', () => {
 *   writeFixtureFile('./src/oracle/fixtures/name_order.json',
 *     buildFixture(() => new Date('2026-12-20T00:00:00.000Z')))
 * })
 * EOF
 * pnpm exec vitest run src/oracle/generators/__regen.test.ts
 * rm src/oracle/generators/__regen.test.ts
 * ```
 */

/** `packages/port/templates.js:9` SZ.object — object 구조체 크기. */
const OBJECT_RECORD_SIZE = 352
/** `packages/port/templates.js:9` SZ.creature — creature 구조체 크기. */
const CREATURE_RECORD_SIZE = 1184
/** `templates.js:13`·`:20` OBJ.name·CRT.name — 두 구조체 모두 name이 오프셋 0이다. */
const NAME_OFFSET = 0
/** name 다음 필드(description)가 오프셋 80이라 name은 최대 80B, NUL까지다. */
const NAME_MAX = 80

/** 생성기 파일 기준 `legacy/muhan/objmon/` 경로(저장소 루트까지 다섯 단계 위). */
const OBJMON_DIR = new URL('../../../../../legacy/muhan/objmon/', import.meta.url)

/** 같은 첫 글자 소집합의 기준 글자 `검`(KS 0xB0CB). */
const SHARED_FIRST_CHAR = [0xb0, 0xcb] as const

/**
 * 합성 바이트 이름 — KS X 1001 칸 바이트를 직접 적는다.
 * 기호 행 0xA1·0xA2·0xA6·0xA8·0xA9, 전각 행 0xA3, 한자 행 0xCA~0xFD에서 고른다.
 */
const SYNTHETIC_NAMES: readonly (readonly number[])[] = [
  [0xb0, 0xcb, 0xa1, 0xda], // 검★ (기호 0xA1 행)
  [0xb0, 0xcb, 0xa2, 0xb7], // 검◁ (기호 0xA2 행)
  [0xb0, 0xcb, 0xa6, 0xa1], // 검─ (기호 0xA6 행)
  [0xb0, 0xcb, 0xa8, 0xe7], // 검① (기호 0xA8 행)
  [0xb0, 0xcb, 0xa9, 0xa1], // 검æ (기호 0xA9 행)
  [0xb0, 0xcb, 0xa3, 0xc1], // 검Ａ (전각 0xA3 행)
  [0xb0, 0xcb, 0xca, 0xa1], // 검伽 (한자 0xCA 행)
  [0xca, 0xa1, 0xb0, 0xcb], // 伽검 (한자 0xCA 행)
  [0xcb, 0xa2], // 岬 (한자 0xCB 행)
  [0xfd, 0xa1], // 爻 (한자 0xFD 행)
  [0xa3, 0xc1, 0xa3, 0xb1], // Ａ１ (전각 0xA3 행)
  [0xa1, 0xda, 0xb0, 0xcb], // ★검 (기호 0xA1 행)
  [0xa2, 0xb7], // ◁ (기호 0xA2 행)
  [0xa6, 0xa1], // ─ (기호 0xA6 행)
  [0xa8, 0xe7], // ① (기호 0xA8 행)
  [0xa9, 0xa1], // æ (기호 0xA9 행)
]

/** fixture 한 case의 input — 파일·레코드 순(합성 묶음은 실데이터 뒤 합성) 이름 목록. */
export type NameOrderInput = { names: string[] }

type NameOrderCase = { input: NameOrderInput; expected: string[]; note: string }

const fatalDecoder = new TextDecoder('euc-kr', { fatal: true })

/** 이름 원 바이트와 디코드 결과. */
type RawName = { bytes: Buffer; text: string }

/** 빈 이름·디코드 실패를 거르고 같은 바이트 이름을 하나만 남긴다(처음 순서 유지). */
function collect(raw: Iterable<Buffer>): RawName[] {
  const seen = new Set<string>()
  const out: RawName[] = []
  for (const bytes of raw) {
    if (bytes.length === 0) continue
    const key = bytes.toString('hex')
    if (seen.has(key)) continue
    let text: string
    try {
      text = fatalDecoder.decode(bytes)
    } catch {
      continue
    }
    seen.add(key)
    out.push({ bytes, text })
  }
  return out
}

/** `<prefix>00`~`<prefix><last>` 중 있는 파일에서 레코드 순 name 원 바이트를 읽는다. */
function* readRecordNames(prefix: 'm' | 'o', last: number, recordSize: number): Generator<Buffer> {
  for (let i = 0; i <= last; i++) {
    const file = new URL(`${prefix}${String(i).padStart(2, '0')}`, OBJMON_DIR)
    if (!existsSync(file)) continue
    const data = readFileSync(file)
    for (let base = 0; base + recordSize <= data.length; base += recordSize) {
      const start = base + NAME_OFFSET
      let end = start
      while (end < start + NAME_MAX && data[end] !== 0) end++
      yield data.subarray(start, end)
    }
  }
}

/** 원 바이트 `Buffer.compare`(= strcmp) 순으로 정렬한 이름 목록. */
function byteSorted(names: readonly RawName[]): string[] {
  return [...names].sort((a, b) => Buffer.compare(a.bytes, b.bytes)).map((n) => n.text)
}

function toCase(names: readonly RawName[], note: string): NameOrderCase {
  return { input: { names: names.map((n) => n.text) }, note, expected: byteSorted(names) }
}

/** 세 묶음(몬스터·아이템·합성 바이트) 케이스를 만든다. */
export function buildCases(): NameOrderCase[] {
  const monsters = collect(readRecordNames('m', 28, CREATURE_RECORD_SIZE))
  const items = collect(readRecordNames('o', 26, OBJECT_RECORD_SIZE))
  const sharedFirst = [...monsters, ...items]
    .filter((n) => n.bytes[0] === SHARED_FIRST_CHAR[0] && n.bytes[1] === SHARED_FIRST_CHAR[1])
    .map((n) => n.bytes)
  const synthetic = collect([...sharedFirst, ...SYNTHETIC_NAMES.map((b) => Buffer.from(b))])
  return [
    toCase(monsters, '몬스터 전체 — legacy/muhan/objmon m## creature 레코드 name'),
    toCase(items, '아이템 전체 — legacy/muhan/objmon o## object 레코드 name'),
    toCase(
      synthetic,
      '합성 바이트 — KS 칸 바이트로 만든 한자·전각·기호 이름 + 첫 글자 검인 legacy/muhan/objmon 이름',
    ),
  ]
}

/** 케이스를 골든 fixture로 감싼다. `generatedAt`은 주입 clock으로 결정적이다. */
export function buildFixture(clock: () => Date): GoldenFixture<NameOrderInput, string[]> {
  return makeManualFixture(
    'name_order',
    'strcmp(EUC-KR 원 바이트, Buffer.compare) 정렬 — 몬스터·아이템 묶음은 legacy/muhan/objmon m##(1184B)·o##(352B) 레코드 name(templates.js 오프셋 0, 80B, NUL까지), 셋째 묶음은 합성 바이트(KS X 1001 칸 바이트로 만든 한자·전각·기호 이름)',
    buildCases(),
    clock,
  )
}
