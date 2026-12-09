import { describe, it, expect, vi } from 'vitest'
import type { ClientCommand } from 'shared'

// 굴림 결정성 — `creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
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
  useTrackedHarness,
} from './creatureTickLiveWorld.testutil.js'
import { createAttackHandler } from './handlers/attack.js'
import { characterStatsEvent } from './characterStatsEvent.js'

/**
 * 오프너 처치 기여자 통지 통합 테스트(스펙 §3.5·G5, OQ3) — 프로덕션 조립(`wiring.attackDeps`)으로 만든 공격
 * 핸들러가 처치하면, 공격자를 뺀 기여자가 `character:stats`를 전송으로 받는다. 이어지는 tick 라운드는
 * 스모크로만 본다 — tick 수집기의 `begin()`이 집합을 비우므로, 이 시나리오는 두 수집기를 공유하는 회귀를
 * 원리상 잡지 못한다(그 분리 가드는 `combatWiring.test.ts`가 맡는다).
 */

const A = 'char-a'
const B = 'char-b'
const VICTIM = `${ARENA}:c0`
const BYSTANDER = `${ARENA}:c1`

const harness = useTrackedHarness()

const attack: ClientCommand = { type: 'combat:attack', target: '고블린' }

describe('오프너 처치 기여자 통지 — 프로덕션 조립 경로', () => {
  it('공격자 외 기여자가 stats를 받는다 + tick 라운드 통지 스모크 — 오프너 수령자에게 추가 stats 없음', async () => {
    // 피해자: hp 1이라 오프너 한 대에 죽는다. B는 enemies·원장에 있어 분배 기여자다.
    // 구경꾼: 다음 tick에 A와 라운드를 치러 통지기를 돌린다(이름이 달라 오프너 지목에 끼지 않는다).
    const h = harness({
      arenaCreatures: [
        monster(VICTIM, '고블린', { hpcur: 1, enemies: [B] }),
        monster(BYSTANDER, '오크', { enemies: [A] }),
      ],
      seeds: [player(A, '공격자', ARENA), player(B, '조력자', ARENA)],
    })
    await h.enter(A)
    await h.enter(B)
    h.clearSent()
    h.wiring.attackDeps.ledgers.for(VICTIM).set(B, 10)
    const bExpBefore = h.live(B).experience
    const handler = createAttackHandler(h.wiring.attackDeps)

    // 굴림 예산 3: 오프너 명중·피해·크리.
    combatRngScript.load([...COUNTER_HIT])
    const returned = handler(attack, { accountId: `acct-${A}`, characterId: A })
    expect(combatRngScript.remaining()).toBe(0)

    expect(returned).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'combat:attacked', died: true })]),
    )
    expect(h.live(B).experience).toBeGreaterThan(bExpBefore)
    // 전송 전체 완전 일치 — B는 기여자 stats → 관찰자 통지 → 사망 방 뷰 순서로 받고, 공격자 A에게는 전송 0건
    // (반환 이벤트로만 받는다).
    expect(h.allSent()).toEqual([
      [B, characterStatsEvent(h.live(B), h.now())],
      [
        B,
        expect.objectContaining({
          type: 'combat:observed',
          attacker: { characterId: A, name: '공격자' },
          targetInstanceId: VICTIM,
          died: true,
        }),
      ],
      [B, expect.objectContaining({ type: 'world:room', roomId: ARENA })],
    ])

    // 다음 tick(오프너 쿨다운 1초 경과): 구경꾼 근접 A 빗맞음 1 + A 반격 빗맞음 1. 피해·경험치가 없는 라운드다.
    h.clearSent()
    h.setNow(h.now() + 1)
    combatRngScript.load([MISS, MISS])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    // tick 라운드 통지 스모크 — 오프너 수령자(A·B)에게 추가 stats가 없다.
    expect(h.eventsFor(B)).toEqual([])
    expect(h.eventsFor(A).map((e) => e.type)).toEqual(['combat:round'])
  })
})
