import { describe, it, expect } from 'vitest'
import { resolveHpMax, resolveMpMax, serverEventSchema, type ServerEvent } from 'shared'
import { F_ISSET, PUPDMG } from '../world/hexFlags.js'
import {
  UP_DMG_CHARACTER_ID,
  buildUpDmgHarness,
  seedUpDmgCharacter,
  type UpDmgLiveWorldHarness,
} from './upDmgLiveWorld.testutil.js'

/**
 * 잠력격발 재시작 복원(#249 G2) — 저장 문서의 `upDmg`가 재진입에서 어떻게 보이는가.
 *
 * 오프라인 보정(`shiftCharacterTimers`)은 `until`·`readyAt`을 delta만큼 밀 뿐 활성 여부를 정하지 않는다.
 * 활성 여부는 언제나 **소비 시점 `now`** 로 다시 판정한다 — 진입 뷰 `character:stats`는 진입 뷰를 만드는
 * 시점, 등록 전투상태 flags(PUPDMG)는 배치 래퍼가 합성하는 시점이다. 그래서 hydrate 틱에 `until`과 같아진
 * 효과도 배치 틱이 한 틱 늦으면 비활성으로 보인다(경계 4번째 경우).
 *
 * 실 `createLiveWorldWiring` 진입 경로만 탄다(`upDmgLiveWorld.testutil.ts`). 진입 경로는 만료를 정리하지 않으므로,
 * 정리 전 만료값으로 배치된 경우는 접속 뒤 첫 만료 슬롯이 만료 이벤트·`character:stats`를 1회씩 보낸다(D19·D21).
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

/** 본인에게 간 만료 통지(만료 이벤트·슬롯 스탯) — 진입 뷰 이벤트는 `sent`에 섞이지 않는다. */
function expiryNotices(h: UpDmgLiveWorldHarness): ServerEvent[] {
  return h.sent
    .filter(
      ({ to, event }) =>
        to === UP_DMG_CHARACTER_ID &&
        (event.type === 'combat:upDmgExpired' || event.type === 'character:stats'),
    )
    .map(({ event }) => event)
}

/** 배치 다음 틱부터 만료 슬롯을 `count`틱 실행한다. */
function runSlotsAfterPlace(h: UpDmgLiveWorldHarness, count: number): void {
  const placed = h.now()
  for (let i = 1; i <= count; i += 1) {
    h.setNow(placed + i)
    h.runExpirySlot()
  }
}

describe('잠력격발 재시작 복원 — 접속 뒤 첫 만료 슬롯 통지(G2·D21)', () => {
  it('정리 전 만료 스냅샷: 다음 슬롯이 만료 이벤트·기본 최대치 character:stats를 1회씩 보내고 이후 슬롯은 0회', async () => {
    const seed = seedUpDmgCharacter({ lastSeenTick: 1121, upDmg: { until: 1120, readyAt: 2200 } })
    const h = buildUpDmgHarness(seed)
    await h.enter({ hydrateTick: 2000 })
    expect(expiryNotices(h)).toEqual([])

    runSlotsAfterPlace(h, 3)

    const notices = expiryNotices(h)
    expect(notices.map((e) => e.type)).toEqual(['combat:upDmgExpired', 'character:stats'])
    expect(notices[1]).toMatchObject({ hpMax: resolveHpMax(seed), mpMax: resolveMpMax(seed) })
    expect(h.live().upDmg).toEqual({ until: null, readyAt: 3079 })
  })

  it('hydrate·배치 경계: 배치 틱 2001 다음 슬롯이 만료 이벤트·character:stats를 1회씩 보낸다', async () => {
    const seed = seedUpDmgCharacter({ lastSeenTick: 1120, upDmg: { until: 1120, readyAt: 2200 } })
    const h = buildUpDmgHarness(seed)
    await h.enter({ hydrateTick: 2000, placeTick: 2001 })
    expect(expiryNotices(h)).toEqual([])

    runSlotsAfterPlace(h, 3)

    expect(expiryNotices(h).map((e) => e.type)).toEqual(['combat:upDmgExpired', 'character:stats'])
    expect(h.live().upDmg).toEqual({ until: null, readyAt: 3080 })
  })

  it('정리 저장 후: 이후 슬롯은 아무것도 보내지 않는다', async () => {
    const seed = seedUpDmgCharacter({ lastSeenTick: 1121, upDmg: { until: null, readyAt: 2200 } })
    const h = buildUpDmgHarness(seed)
    await h.enter({ hydrateTick: 2000 })

    runSlotsAfterPlace(h, 3)

    expect(expiryNotices(h)).toEqual([])
    expect(h.live().upDmg).toEqual({ until: null, readyAt: 3079 })
  })
})
