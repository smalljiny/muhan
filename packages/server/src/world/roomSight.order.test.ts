import { describe, expect, it } from 'vitest'
import { CARETAKER } from '../combat/constants.js'
import { DWARF, ELF } from '../items/flags.js'
import { F_ISSET, PBLIND } from './hexFlags.js'
import { flagsHex, NO_FLAGS } from './roomFixtures.testutil.js'
import { judgeSight, type Sight, type SightTraits } from './roomSight.js'

/**
 * 판정 순서를 바꿔도 결과가 같다는 증명(어두운 방 비용 스펙 §3.2, G4) — 순서를 바꾸기 전 `judgeSight`를 이 파일에
 * 그대로 옮겨 기준으로 삼고, 모든 입력 조합을 열거해 견준다.
 */

interface SightCase {
  readonly observerFlags: string
  readonly observer: SightTraits
  readonly roomDark: boolean
  readonly occupantLit: boolean
}

/** 바꾸기 전 순서: 실명 → 밝은 방 → 본인 빛 → 다른 점유자의 빛 → 종족 → 직업 → 어두움(원본도 빛이 종족보다 먼저다). */
function oldOrderSight({ observerFlags, observer, roomDark, occupantLit }: SightCase): Sight {
  if (F_ISSET(observerFlags, PBLIND)) return 'blind'
  if (!roomDark) return 'clear'
  if (observer.hasLight) return 'clear'
  if (occupantLit) return 'clear'
  if (observer.race === DWARF || observer.race === ELF) return 'clear'
  if (observer.charClass >= CARETAKER) return 'clear'
  return 'dark'
}

const BOOLS = [false, true] as const
/** 미등록(0)부터 마지막 종족(mtype.h 1~8)까지. */
const RACES = Array.from({ length: 9 }, (_, race) => race)
/** 미등록(0)부터 DM(12)까지와 그 위 하나. */
const CLASSES = Array.from({ length: 14 }, (_, charClass) => charClass)

const CASES: readonly SightCase[] = RACES.flatMap((race) =>
  CLASSES.flatMap((charClass) =>
    BOOLS.flatMap((hasLight) =>
      BOOLS.flatMap((blind) =>
        BOOLS.flatMap((roomDark) =>
          BOOLS.map((occupantLit) => ({
            observerFlags: blind ? flagsHex(PBLIND) : NO_FLAGS,
            observer: { race, charClass, hasLight },
            roomDark,
            occupantLit,
          })),
        ),
      ),
    ),
  ),
)

describe('judgeSight — 순서를 바꾸기 전과 같은 결과', () => {
  it('종족·직업·본인 빛·실명·어둠·다른 점유자의 빛의 모든 조합에서 같다', () => {
    const mismatches = CASES.filter(
      (c) =>
        judgeSight({
          observerFlags: c.observerFlags,
          observerTraits: () => c.observer,
          roomDark: c.roomDark,
          anyOccupantLit: () => c.occupantLit,
        }) !== oldOrderSight(c),
    )

    expect(mismatches).toEqual([])
  })

  it('조합 수가 전체이고 세 결과가 모두 나온다', () => {
    expect(CASES).toHaveLength(9 * 14 * 2 ** 4)
    expect(new Set(CASES.map(oldOrderSight))).toEqual(new Set(['clear', 'dark', 'blind']))
  })
})
