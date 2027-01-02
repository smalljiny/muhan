import { describe, it, expect, vi } from 'vitest'
import type { Character, ClientCommand, ServerEvent } from 'shared'

// 굴림 결정성 — `stealthLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  START_TICK,
  only,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { RANGER, THIEF } from '../combat/constants.js'
import { F_ISSET, OHIDDN } from '../world/hexFlags.js'
import { makeItem } from '../world/roomFixtures.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch } from './router.js'

/**
 * 물건 숨기기 라이브 월드 통합 테스트 — `createLiveWorldWiring`의 deps를 plugin과 같은 `buildGameCommandDeps`로
 * 라우터에 연결해 숨기기부터 다시 줍기까지와, 자기 은신과 나누는 대기를 관통한다.
 */

const A = 'char-a'
const B = 'char-b'
const A_NAME = '숨긴이'
const APPLE = 'i-apple'
const PEAR = 'i-pear'
const PASS = 1
const FAIL = 100

const harness = useTrackedHarness()

interface World {
  readonly h: LiveWorldHarness
  run(
    characterId: string,
    command: ClientCommand,
    rolls?: readonly number[],
  ): readonly ServerEvent[]
}

async function buildWorld(actor: Partial<Character> = {}): Promise<World> {
  const h = harness({
    seeds: [
      player(A, A_NAME, ARENA, { class: THIEF, ...actor }),
      player(B, '구경꾼', ARENA, { class: RANGER }),
    ],
  })
  h.arena.items.push(
    makeItem(PEAR, '배', undefined, [], { type: 1 }),
    makeItem(APPLE, '사과', undefined, [], { type: 1 }),
  )
  await h.enter(A)
  await h.enter(B)
  h.clearSent()
  h.markDirty.mockClear()
  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(h.wiring, h.wiring.liveWorldBinding),
  )
  return {
    h,
    run(characterId, command, rolls = []) {
      combatRngScript.load(rolls)
      const result = dispatch(
        registry,
        command,
        { accountId: `acct-${characterId}`, characterId },
        createPermissivePermissionAdapter(),
      )
      expect(result.outcome).toBe('handled')
      expect(combatRngScript.remaining()).toBe(0)
      return result.events
    },
  }
}

const itemIds = (events: readonly ServerEvent[]) =>
  only(events, 'world:room').items.map((item) => item.instanceId)

const waitRejection = (message: string) => [
  { type: 'error', code: 'rule_rejected', message, correlationId: 'r1' },
]

describe('물건 숨기기 — 프로덕션 조립 경로', () => {
  it('숨기면 목록에서 빠지고 `모두` 줍기가 건너뛰며, 검색이 찾고 이름으로 줍는다', async () => {
    const { h, run } = await buildWorld()

    // 숨기기 — 본인과 관찰자의 목록에서 빠진다.
    const hid = run(A, { type: 'world:hideItem', target: '사과' }, [PASS])
    expect(combatRngScript.consumed()).toEqual([[1, 100, PASS]])
    expect(hid.map((e) => e.type)).toEqual(['world:itemHid', 'world:room'])
    expect(hid[0]).toEqual({ type: 'world:itemHid', succeeded: true })
    expect(itemIds(hid)).toEqual([PEAR])
    const seen = h.eventsFor(B)
    expect(seen.map((e) => e.type)).toEqual(['world:itemHideObserved', 'world:room'])
    expect(seen[0]).toEqual({
      type: 'world:itemHideObserved',
      actor: { characterId: A, name: A_NAME },
      itemName: '사과',
      succeeded: true,
    })
    expect(itemIds(seen)).toEqual([PEAR])
    expect(h.eventsFor(A)).toEqual([])

    // `모두` 줍기 — 배만 줍고 사과는 바닥에 남는다.
    const gotAll = run(B, { type: 'item:get', all: true })
    expect(only(gotAll, 'item:gotAll').items).toEqual(['배'])
    expect(h.arena.items.map((item) => item.instanceId)).toEqual([APPLE])
    expect(itemIds(gotAll)).toEqual([])

    // 검색 — 숨긴 물건 하나가 굴림 후보다.
    const searched = run(B, { type: 'world:search' }, [PASS])
    expect(searched).toEqual([{ type: 'world:searched', finds: [{ kind: 'item', name: '사과' }] }])

    // 이름으로 줍기 — 바닥이 빈다.
    const got = run(B, { type: 'item:get', target: '사과' })
    expect(only(got, 'item:got').itemName).toBe('사과')
    expect(h.arena.items).toEqual([])
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('숨긴 물건의 id로 줍기를 보내면 없는 id와 같은 거부가 오고 바닥에 남으며, 이름으로는 줍는다', async () => {
    const { h, run } = await buildWorld()
    run(A, { type: 'world:hideItem', target: '사과' }, [PASS])
    h.clearSent()

    const missing = run(B, { type: 'item:get', instanceId: 'i-none', id: 'r1' })
    const hidden = run(B, { type: 'item:get', instanceId: APPLE, id: 'r1' })

    expect(missing).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '그런건 여기 없어요.',
        correlationId: 'r1',
      },
    ])
    expect(hidden).toEqual(missing)
    expect(h.eventsFor(A)).toEqual([])
    const apple = h.arena.items.find((item) => item.instanceId === APPLE)
    expect(apple !== undefined && F_ISSET(apple.flags, OHIDDN)).toBe(true)

    const got = run(B, { type: 'item:get', target: '사과' })
    expect(only(got, 'item:got').itemName).toBe('사과')
    expect(h.arena.items.map((item) => item.instanceId)).toEqual([PEAR])
  })

  it('자기 은신 뒤의 물건 숨기기가 은신의 대기에 걸린다', async () => {
    const { h, run } = await buildWorld()
    run(A, { type: 'world:hide' }, [FAIL])

    h.setNow(START_TICK + 2)
    expect(run(A, { type: 'world:hideItem', target: '사과', id: 'r1' })).toEqual(
      waitRejection('3초동안 기다리세요.'),
    )
    h.setNow(START_TICK + 5)
    expect(run(A, { type: 'world:hideItem', target: '사과' }, [FAIL])).toEqual([
      { type: 'world:itemHid', succeeded: false },
    ])
  })

  it('물건 숨기기 뒤의 자기 은신이 물건 숨기기의 대기에 걸린다', async () => {
    const { h, run } = await buildWorld()
    run(A, { type: 'world:hideItem', target: '사과' }, [FAIL])

    h.setNow(START_TICK + 2)
    expect(run(A, { type: 'world:hide', id: 'r1' })).toEqual(waitRejection('3초동안 기다리세요.'))
    h.setNow(START_TICK + 5)
    expect(run(A, { type: 'world:hide' }, [PASS])).toEqual([{ type: 'world:hid', succeeded: true }])
  })

  it('숨은 채 숨기면 자신의 은신이 풀리지 않고 캐릭터 문서를 저장하지 않는다', async () => {
    const hidden = { until: START_TICK + 300 }
    const { h, run } = await buildWorld({ hidden })
    const before = h.liveRegistry.get(A)

    run(A, { type: 'world:hideItem', target: '사과' }, [PASS])

    expect(h.live(A).hidden).toEqual(hidden)
    expect(h.liveRegistry.get(A)).toBe(before)
    expect(h.markDirty).not.toHaveBeenCalled()
    expect(h.eventsFor(B).filter((e) => e.type === 'world:presence')).toEqual([])
  })
})
