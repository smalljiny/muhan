import type { GoldenFixture } from '../types.js'
import { makeManualFixture, writeFixtureFile } from './fixtureIo.js'

// 재생성 명령이 `import { buildFixture, writeFixtureFile }`로 소비하므로 writer를 re-export한다.
export { writeFixtureFile }

/**
 * profic 골든 fixture 생성기 — manual 오라클.
 *
 * 원본 `player.c:1120-1196`의 직업별 prof_array[12]와 보간식을 server 코드와 별개로 옮겨 적는다. server를
 * import하지 않아야 두 사본의 옮겨 적기 실수가 `packages/server/src/combat/weaponProficiency.test.ts`의
 * approve에서 드러난다. 직업 번호도 mtype.h의 값을 직접 쓴다.
 *
 * ## 재생성 (수동 트리거)
 * ```
 * cd packages/shared
 * node ../server/node_modules/tsx/dist/cli.mjs --eval "import { buildFixture, writeFixtureFile } from './src/oracle/generators/proficFixture.ts'; writeFixtureFile('./src/oracle/fixtures/profic.json', buildFixture(() => new Date('2026-12-23T00:00:00.000Z')))"
 * ```
 */

/** profic 입력 — 직업 번호와 그 무기 칸의 누적값. */
export interface ProficInput {
  readonly class: number
  readonly value: number
}

/** 원본 switch의 case 묶음과 그 표(player.c:1128-1181). 5076·3939232는 원본 값 그대로다. */
const ORACLE_TABLES: readonly { classes: readonly number[]; thresholds: readonly number[] }[] = [
  {
    // FIGHTER·INVINCIBLE·CARETAKER·SUB_DM·DM
    classes: [4, 9, 10, 11, 12],
    thresholds: [0, 768, 1024, 1440, 1910, 16000, 31214, 167000, 268488, 695000, 934808, 500000000],
  },
  {
    // BARBARIAN
    classes: [2],
    thresholds: [
      0, 1536, 2048, 2880, 3820, 32000, 62428, 334000, 536976, 1390000, 1869616, 500000000,
    ],
  },
  {
    // THIEF·RANGER
    classes: [8, 7],
    thresholds: [
      0, 2304, 3072, 4320, 5730, 48000, 93642, 501000, 805464, 2085000, 2804424, 500000000,
    ],
  },
  {
    // CLERIC·PALADIN·ASSASSIN
    classes: [3, 6, 1],
    thresholds: [
      0, 3072, 4096, 5076, 7640, 64000, 124856, 668000, 1073952, 2780000, 3939232, 500000000,
    ],
  },
  {
    // MAGE
    classes: [5],
    thresholds: [
      0, 5376, 7168, 10080, 13370, 112000, 218498, 1169000, 1879416, 4865000, 6543656, 500000000,
    ],
  },
]

function thresholdsOf(cls: number): readonly number[] {
  const table = ORACLE_TABLES.find((entry) => entry.classes.includes(cls))
  if (table === undefined) throw new Error(`원본 표에 없는 직업: ${cls}`)
  return table.thresholds
}

/** 원본 보간식(player.c:1183-1193). 5억 이상은 원본이 정의되지 않은 동작이라 110으로 정한다. */
export function oracleProfic(cls: number, value: number): number {
  const thresholds = thresholdsOf(cls)
  const upper = thresholds.findIndex((threshold) => value < threshold)
  if (upper === -1) return 110
  const lo = thresholds[upper - 1] ?? 0
  const hi = thresholds[upper] ?? 0
  return 10 * (upper - 1) + Math.trunc(((value - lo) * 10) / (hi - lo))
}

/** 직업 1~12마다 0, 각 임계(5억 포함)의 바로 앞과 경계, 5억 초과를 담는다. */
export function buildCases(): GoldenFixture<ProficInput, number>['cases'] {
  return Array.from({ length: 12 }, (_, i) => i + 1).flatMap((cls) => {
    const boundaries = thresholdsOf(cls)
      .slice(1)
      .flatMap((threshold) => [threshold - 1, threshold])
    return [0, ...boundaries, 500000001].map((value) => ({
      input: { class: cls, value },
      expected: oracleProfic(cls, value),
    }))
  })
}

/** 케이스를 골든 fixture로 감싼다. `generatedAt`은 주입 clock으로 결정적 스탬프. */
export function buildFixture(clock: () => Date): GoldenFixture<ProficInput, number> {
  return makeManualFixture('profic', 'player.c:1120-1196', buildCases(), clock)
}
