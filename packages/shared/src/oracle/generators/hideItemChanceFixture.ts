import type { GoldenFixture } from '../types.js'
import { makeManualFixture, writeFixtureFile } from './fixtureIo.js'

// 재생성 명령이 `import { buildFixture, writeFixtureFile }`로 소비하므로 writer를 re-export한다.
export { writeFixtureFile }

/**
 * hide_item_chance 골든 옮겨 적기-diff fixture 생성기 — manual 오라클.
 *
 * 원본 `command5.c:811-819`(hide 물건 갈래)의 직업별 chance 식을 **독립 리터럴**로 옮겨 적고, 결정적 굴림 n과
 * 함께 성공/실패(성공 = `n <= chance`, `:825`) 케이스로 감싼다. SUT `hideItemSucceeds`(server/world/stealth)를
 * import하지 않고, 직업도 mtype.h 값으로 직접 쓴다(ASSASSIN 1·FIGHTER 4·MAGE 5·RANGER 7·THIEF 8·INVINCIBLE 9·
 * CARETAKER 10·SUB_DM 11·DM 12).
 *
 * 자기 은신(hideChanceFixture.ts)과 다른 점: 초인 이상(class >= 10)도 그 밖의 식이고, 실명 상한이 없다.
 *
 * SUT 소비 approve는 server가 담당한다(`packages/server/src/world/stealth.test.ts`).
 *
 * ## 재생성 (수동 트리거)
 * ```
 * cd packages/shared
 * node ../server/node_modules/tsx/dist/cli.mjs --eval "import { buildFixture, writeFixtureFile } from './src/oracle/generators/hideItemChanceFixture.ts'; writeFixtureFile('./src/oracle/fixtures/hide_item_chance.json', buildFixture(() => new Date('2026-12-24T00:00:00.000Z')))"
 * ```
 */

/** hide_item_chance 굴림 입력 — 직업·레벨·민첩 보너스(bonus[dexterity])·결정적 굴림값 n. */
interface HideItemChanceInput {
  readonly class: number
  readonly level: number
  readonly dexBonus: number
  readonly n: number
}

type Case = GoldenFixture<HideItemChanceInput, boolean>['cases'][number]

/** 독립 옮겨 적기 — command5.c:811-819. (level+3)/4는 C 정수 나눗셈이고 하한은 없다. */
function oracleChance(cls: number, level: number, dexBonus: number): number {
  const l4 = Math.trunc((level + 3) / 4)
  if (cls === 8 || cls === 1) return Math.min(90, 10 + 5 * l4 + 5 * dexBonus) // THIEF·ASSASSIN
  if (cls === 7) return 5 + 9 * l4 + 3 * dexBonus // RANGER — 상한 없음
  return Math.min(90, 5 + 3 * l4 + 3 * dexBonus)
}

function makeCase(cls: number, level: number, dexBonus: number, n: number, label: string): Case {
  const chance = oracleChance(cls, level, dexBonus)
  return {
    input: { class: cls, level, dexBonus, n },
    expected: n <= chance,
    note: `${label}: chance=${chance}, n=${n}`,
  }
}

/** chance 경계 두 케이스 — n=chance 성공, n=chance+1 실패. */
function boundary(cls: number, level: number, dexBonus: number, label: string): Case[] {
  const chance = oracleChance(cls, level, dexBonus)
  return [chance, chance + 1].map((n) => makeCase(cls, level, dexBonus, n, label))
}

/** 직업 식 → 몫 경계 → 상한 → 포졸 무상한 → 음수 확률 순서로 케이스를 조립한다. */
export function buildCases(): Case[] {
  return [
    ...[8, 1, 7, 4, 5, 9, 10, 11, 12].flatMap((cls) => boundary(cls, 5, 2, `class ${cls} 식`)),
    // 몫은 L4까지 1, L5~L8은 2, L9부터 3이다. 실수 나눗셈·반올림이면 어긋난다.
    ...[8, 7, 4].flatMap((cls) =>
      [4, 5, 8, 9].flatMap((level) => boundary(cls, level, 0, `class ${cls} L${level} 몫 경계`)),
    ),
    ...[8, 1, 4, 9, 10, 11, 12].flatMap((cls) => boundary(cls, 160, 7, `class ${cls} 상한 90`)),
    ...boundary(8, 57, 0, '도둑 상한 바로 아래'),
    ...boundary(8, 65, 0, '도둑 95가 상한 90으로'),
    ...boundary(4, 109, 0, '그 밖 상한 바로 아래'),
    ...boundary(4, 113, 0, '그 밖 92가 상한 90으로'),
    ...boundary(7, 37, 0, '포졸은 90을 넘는다'),
    makeCase(7, 100, 7, 100, '포졸 무상한'),
    makeCase(8, 1, -4, 1, '도둑 음수 확률'),
    makeCase(4, 1, -4, 1, '그 밖 음수 확률'),
    ...boundary(7, 1, -4, '포졸 음수 보너스'),
  ]
}

/** 케이스를 골든 fixture로 감싼다. `generatedAt`은 주입 clock으로 결정적 스탬프. */
export function buildFixture(clock: () => Date): GoldenFixture<HideItemChanceInput, boolean> {
  return makeManualFixture('hide_item_chance', 'command5.c:811-819', buildCases(), clock)
}
