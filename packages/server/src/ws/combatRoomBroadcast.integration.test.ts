import { describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외). 나머지 dice export는 실제 구현 그대로다.
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  MISS,
  COUNTER_HIT,
  monster,
  player,
  only,
  useTrackedHarness,
} from './creatureTickLiveWorld.testutil.js'

/**
 * 전투 결과 방 전파 — 두 세션 프로덕션 조립 통합 테스트(#186, 스펙 G2 tick·G5).
 *
 * `createLiveWorldWiring`이 만든 하나의 방 송신기(sendToRoom)를 통지기가 쓰는지 확인한다. 같은 방에 있지만
 * 라운드에 참여하지 않은 세션도 tick 라운드 몬스터 사망 방 뷰를 받아야 한다.
 */

const A = 'char-a'
const B = 'char-b'

/** 하네스 생성 — afterEach가 송신 이벤트 전체의 와이어 스키마를 검사하고 굴림 큐를 비운다. */
const harness = useTrackedHarness()

describe('전투 결과 방 전파 — tick 라운드 몬스터 사망', () => {
  it('반격으로 몬스터가 죽으면 같은 방 비참여 세션도 그 몬스터가 빠진 world:room을 받는다', async () => {
    const m = monster(`${ARENA}:c0`, '고블린', { hpmax: 10, hpcur: 1, enemies: [A] })
    const h = harness({
      arenaCreatures: [m],
      seeds: [player(A, '갑돌', ARENA), player(B, '을순', ARENA)],
    })
    await h.enter(A)
    await h.enter(B)
    // 진입 seam의 presence(B 진입 시 A가 받는 world:presence)가 아래 정확한 목록 단언에 섞이지 않게 비운다.
    h.clearSent()

    // 굴림 예산 4: 몬스터 근접 A 빗맞음 1 + A 반격 명중 3(처치).
    combatRngScript.load([MISS, ...COUNTER_HIT])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    // 비참여 점유자 B: 방 뷰 1건만 받는다(combat:round 없음 — 라운드 수신자 불변).
    const bEvents = h.eventsFor(B)
    expect(bEvents.map((e) => e.type)).toEqual(['world:room'])
    const bView = only(bEvents, 'world:room')
    expect(bView.roomId).toBe(ARENA)
    expect(bView.creatures.map((c) => c.instanceId)).not.toContain(m.instanceId)

    // 당사자 A: 기존과 같다.
    expect(h.eventsFor(A).map((e) => e.type)).toEqual([
      'combat:round',
      'character:stats',
      'world:room',
    ])
    expect(h.creatureIn(h.arena, m.instanceId)).toBeUndefined()
  })
})
