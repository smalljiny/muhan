import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { serverEventSchema } from 'shared'
import { intInRangeArb } from 'shared/property/arbitraries.testutil'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_SET } from '../world/hexFlags.js'
import { NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { buildHealthResult, buildInfoSheetResult } from '../ws/handlers/infoSheetCommand.js'
import { statusMarkers } from './statusSheet.js'

/**
 * 건강·정보 결과 조립 property — 임의 캐릭터 값·flags 비트 조합에서 조립 함수 결과가 늘
 * `serverEventSchema`를 통과한다(status-health-info-commands 스펙 §3.8, 계획 P3 — 조립 함수를 직접 부른다).
 *
 * 캐릭터는 `makeCharacter`에 덮어써 `characterSchema`를 통과한 문서만 쓴다. 방어력은 `computeAc`의 clamp
 * 범위 [-127, 127]에서 나오는 `100 - ac` 전 구간이다.
 */

const vitalArb = intInRangeArb(0, 100_000)
/** 합성 flags — 64비트 중 임의 비트 조합. */
const flagsArb = fc
  .uniqueArray(intInRangeArb(0, 63), { maxLength: 64 })
  .map((bits) => bits.reduce((hex, bit) => F_SET(hex, bit), NO_FLAGS))

const characterArb = fc
  .record({
    hpCurrent: vitalArb,
    mpCurrent: vitalArb,
    experience: intInRangeArb(0, 2_000_000_000),
    level: intInRangeArb(1, 300),
    class: intInRangeArb(0, 15),
    alignment: intInRangeArb(-1000, 1000),
    gold: intInRangeArb(0, 2_000_000_000),
  })
  .map((overrides) => makeCharacter(overrides))

const statArb = intInRangeArb(0, 63)
/** realm 누적 경험치 — mprofic 110 clamp 경계(5억)를 넘는 값까지. */
const realmArb = intInRangeArb(0, 600_000_000)

/** 정보 전용 캐릭터 값 — 종족·능력치·realm 누적 경험치·주문 store(16바이트)를 더한다. */
const infoCharacterArb = fc
  .record({
    base: characterArb,
    race: intInRangeArb(0, 15),
    stats: fc.tuple(statArb, statArb, statArb, statArb, statArb),
    realm: fc.tuple(realmArb, realmArb, realmArb, realmArb),
    spells: fc.array(intInRangeArb(0, 255), { minLength: 16, maxLength: 16 }),
    chaos: fc.boolean(),
  })
  .map(({ base, ...overrides }) => makeCharacter({ ...base, ...overrides }))

describe('buildHealthResult — 스키마 유효성', () => {
  it('임의 hp·mp·경험치·레벨·직업·성향·flags·최면·방어력에서 serverEventSchema를 통과한다', () => {
    fc.assert(
      fc.property(
        characterArb,
        flagsArb,
        fc.boolean(),
        vitalArb,
        vitalArb,
        intInRangeArb(-27, 227),
        (character, flags, charmed, hpMax, mpMax, defense) => {
          // 최면이면 만료 시각을 now(0)보다 뒤로 둔다.
          const markers = statusMarkers(flags, charmed ? 1 : undefined, 0)
          const result = buildHealthResult({ character, flags, markers, hpMax, mpMax, defense })
          expect(serverEventSchema.safeParse(result).success).toBe(true)
          expect(result.markers.charmed).toBe(charmed)
        },
      ),
    )
  })
})

describe('buildInfoSheetResult — 스키마 유효성', () => {
  it('임의 경험치·레벨·직업·종족·성향·주문 store·flags·무게·개수에서 serverEventSchema를 통과한다', () => {
    fc.assert(
      fc.property(
        infoCharacterArb,
        flagsArb,
        fc.record({
          hpMax: vitalArb,
          mpMax: vitalArb,
          defense: intInRangeArb(-27, 227),
          weight: intInRangeArb(0, 100_000),
          itemCount: intInRangeArb(0, 400),
        }),
        (character, flags, values) => {
          const markers = statusMarkers(flags, undefined, 0)
          const result = buildInfoSheetResult({ character, flags, markers, ...values })
          expect(serverEventSchema.safeParse(result).success).toBe(true)
          expect(result.expRemaining).toBeGreaterThanOrEqual(0)
        },
      ),
    )
  })
})
