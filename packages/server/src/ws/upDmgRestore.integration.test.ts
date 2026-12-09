import { describe, it, expect } from 'vitest'
import { resolveHpMax, resolveMpMax, serverEventSchema } from 'shared'
import { F_ISSET, PUPDMG } from '../world/hexFlags.js'
import { buildUpDmgHarness, seedUpDmgCharacter } from './upDmgLiveWorld.testutil.js'

/**
 * 잠력격발 재시작 복원(#249 G2) — 저장 문서의 `upDmg`가 재진입에서 어떻게 보이는가.
 *
 * 오프라인 보정(`shiftCharacterTimers`)은 `until`·`readyAt`을 delta만큼 밀 뿐 활성 여부를 정하지 않는다.
 * 활성 여부는 언제나 **소비 시점 `now`** 로 다시 판정한다 — 진입 뷰 `character:stats`는 진입 뷰를 만드는
 * 시점, 등록 전투상태 flags(PUPDMG)는 배치 래퍼가 합성하는 시점이다. 그래서 hydrate 틱에 `until`과 같아진
 * 효과도 배치 틱이 한 틱 늦으면 비활성으로 보인다(경계 4번째 경우).
 *
 * 실 `createLiveWorldWiring` 진입 경로만 탄다(`upDmgLiveWorld.testutil.ts`). 만료 슬롯 통지 단언은 만료 슬롯을
 * 조립하는 Story가 이 파일에 더한다.
 */

describe('잠력격발 재시작 복원 — 저장 상태 4경우(G2)', () => {
  it('활성 스냅샷: lastSeenTick 1000·{1120, 2200}을 틱 2000에 복원하면 {2120, 3200}이고 진입 스탯 +100·PUPDMG', async () => {
    const seed = seedUpDmgCharacter({ lastSeenTick: 1000, upDmg: { until: 1120, readyAt: 2200 } })
    const h = buildUpDmgHarness(seed)

    await h.enter({ hydrateTick: 2000 })

    expect(h.live().upDmg).toEqual({ until: 2120, readyAt: 3200 })
    expect(h.entryStats()).toMatchObject({
      hpMax: resolveHpMax(seed) + 100,
      mpMax: resolveMpMax(seed) + 100,
    })
    expect(serverEventSchema.safeParse(h.entryStats()).success).toBe(true)
    expect(F_ISSET(h.state().flags, PUPDMG)).toBe(true)
  })

  it('정리 전 만료 스냅샷: lastSeenTick 1121·{1120, 2200}을 틱 2000에 복원하면 {1999, 3079}이고 기본 스탯·PUPDMG 없음', async () => {
    const seed = seedUpDmgCharacter({ lastSeenTick: 1121, upDmg: { until: 1120, readyAt: 2200 } })
    const h = buildUpDmgHarness(seed)

    await h.enter({ hydrateTick: 2000 })

    expect(h.live().upDmg).toEqual({ until: 1999, readyAt: 3079 })
    expect(h.entryStats()).toMatchObject({ hpMax: resolveHpMax(seed), mpMax: resolveMpMax(seed) })
    expect(F_ISSET(h.state().flags, PUPDMG)).toBe(false)
  })

  it('정리 저장 후: {null, 2200}은 비활성 그대로이고 readyAt만 delta만큼 밀린다', async () => {
    const seed = seedUpDmgCharacter({ lastSeenTick: 1121, upDmg: { until: null, readyAt: 2200 } })
    const h = buildUpDmgHarness(seed)

    await h.enter({ hydrateTick: 2000 })

    expect(h.live().upDmg).toEqual({ until: null, readyAt: 3079 })
    expect(h.entryStats()).toMatchObject({ hpMax: resolveHpMax(seed), mpMax: resolveMpMax(seed) })
    expect(F_ISSET(h.state().flags, PUPDMG)).toBe(false)
  })

  it('hydrate·배치 경계: hydrate 틱 2000에 until=2000으로 보정돼도 배치 틱 2001이면 기본 스탯·PUPDMG 없음', async () => {
    const seed = seedUpDmgCharacter({ lastSeenTick: 1120, upDmg: { until: 1120, readyAt: 2200 } })
    const h = buildUpDmgHarness(seed)

    await h.enter({ hydrateTick: 2000, placeTick: 2001 })

    // 보정값은 hydrate 틱 기준이다 — 그 틱에는 아직 활성(now == until)이었다.
    expect(h.live().upDmg).toEqual({ until: 2000, readyAt: 3080 })
    // 소비 시점(배치 틱 2001)에는 만료라 진입 스탯·등록 flags 모두 비활성으로 본다.
    expect(h.entryStats()).toMatchObject({ hpMax: resolveHpMax(seed), mpMax: resolveMpMax(seed) })
    expect(F_ISSET(h.state().flags, PUPDMG)).toBe(false)
  })
})
