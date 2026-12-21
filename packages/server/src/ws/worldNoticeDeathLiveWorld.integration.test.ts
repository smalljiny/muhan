import { describe, it, expect, vi } from 'vitest'
import type { ServerEvent } from 'shared'

// 굴림 결정성 — wiring이 `defaultCombatRng`를 하드코딩하므로 그 export만 스크립트 큐로 바꾼다
// (`creatureTickLiveWorld.integration.test.ts`·`pvpLiveWorld.integration.test.ts`와 같은 문서화된 예외).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  REVIVE,
  MONSTER_HIT,
  MISS,
  COUNTER_HIT,
  monster,
  player,
  useTrackedHarness,
} from './creatureTickLiveWorld.testutil.js'
import { createAttackHandler } from './handlers/attack.js'
import { normalizeHandlerEvents } from './router.js'
import { RSUVIV } from '../world/moveGates.js'
import { roomFlags } from '../world/roomFixtures.testutil.js'

/**
 * 사망 공지 라이브 통합 테스트(스펙 §3.5, D14·D19, OQ4) — boot 순서 하네스의 프로덕션 조립(`createLiveWorldWiring`)
 * 에서 두 통지 지점이 실제로 공지를 내는지 고정한다. 통지기 deps의 `liveRegistry.list`는 선택이라(OQ4) 조립이
 * 전체 레지스트리를 넘기는지는 이 테스트만 확인한다.
 *
 * 굴림 예산: 몬스터 근접 명중 1 + 표적 반격 빗맞음 1(`MONSTER_HIT`·`MISS`), 맨손 PvP 명중 3(`COUNTER_HIT`).
 */

const P = 'char-p'
const O = 'char-o'
const A = 'char-a'
const B = 'char-b'
const P_NAME = '갑돌'
const A_NAME = '임꺽정'
const B_NAME = '홍길동'

const harness = useTrackedHarness()

const noticesFor = (events: readonly ServerEvent[]) =>
  events.filter((event) => event.type === 'chat:notice')

describe('사망 공지 — 프로덕션 조립 경로', () => {
  it('몬스터에게 죽은 플레이어의 사망 공지가 다른 방 접속자와 본인에게 처치 몬스터 이름으로 간다', async () => {
    const m = monster(`${ARENA}:c0`, '고블린', { enemies: [P] })
    const h = harness({
      arenaCreatures: [m],
      seeds: [player(P, P_NAME, ARENA, { hpCurrent: 1 }), player(O, '순례자', REVIVE)],
    })
    await h.enter(P)
    await h.enter(O)
    h.clearSent()

    combatRngScript.load([MONSTER_HIT, MISS])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    const expected = {
      type: 'chat:notice',
      notice: { kind: 'died', name: P_NAME, killer: { kind: 'creature', name: '고블린' } },
    }
    expect(noticesFor(h.eventsFor(O))).toEqual([expected])
    expect(noticesFor(h.eventsFor(P))).toEqual([expected])
    // 본인에게는 부활 알림(world:room)보다 먼저 간다.
    const mine = h.eventsFor(P).map((event) => event.type)
    expect(mine.indexOf('chat:notice')).toBeLessThan(mine.indexOf('world:room'))
  })

  it('대련장(RSUVIV)에서 몬스터에게 죽으면 공지하지 않는다', async () => {
    const m = monster(`${ARENA}:c0`, '고블린', { enemies: [P] })
    const h = harness({
      arenaCreatures: [m],
      arenaFlags: roomFlags(RSUVIV),
      seeds: [player(P, P_NAME, ARENA, { hpCurrent: 1 }), player(O, '순례자', REVIVE)],
    })
    await h.enter(P)
    await h.enter(O)
    h.clearSent()

    combatRngScript.load([MONSTER_HIT, MISS])
    h.runCreatureTick()

    expect(h.live(P).currentRoom).toBe(REVIVE)
    expect(noticesFor(h.eventsFor(O))).toEqual([])
    expect(noticesFor(h.eventsFor(P))).toEqual([])
  })

  it('PvP 사망 공지는 처치자를 플레이어 이름으로 싣고 다른 방 접속자에게도 간다', async () => {
    const h = harness({
      seeds: [
        player(A, A_NAME, ARENA, { chaos: true }),
        player(B, B_NAME, ARENA, { chaos: true, hpCurrent: 1 }),
        player(O, '순례자', REVIVE),
      ],
    })
    for (const id of [A, B, O]) await h.enter(id)
    h.clearSent()

    combatRngScript.load([...COUNTER_HIT])
    normalizeHandlerEvents(
      createAttackHandler(h.wiring.attackDeps)(
        { type: 'combat:attack', target: B_NAME },
        { accountId: `acct-${A}`, characterId: A },
      ),
    )
    expect(combatRngScript.remaining()).toBe(0)

    const expected = {
      type: 'chat:notice',
      notice: { kind: 'died', name: B_NAME, killer: { kind: 'player', name: A_NAME } },
    }
    expect(h.live(B).currentRoom).toBe(REVIVE)
    for (const id of [A, B, O]) expect(noticesFor(h.eventsFor(id))).toEqual([expected])
  })
})
