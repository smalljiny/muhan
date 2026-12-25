import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type Character, type ClientCommand, type ServerEvent } from 'shared'

// 굴림 결정성 — `castDebuffLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  NO_CRIT,
  PLAYER_HIT,
  START_TICK,
  expectAllSentWireValid,
  monster,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { MAGE } from '../combat/constants.js'
import { F_ISSET, PINVIS } from '../world/hexFlags.js'
import { castCommand, knownSpells, nameOf } from './castFixtures.testutil.js'
import { createAttackHandler } from './handlers/attack.js'
import { createCommandRegistry, dispatch, normalizeHandlerEvents } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'

/**
 * 투명 해제 라이브 통합 테스트(#229, 스펙 §3.8, D9·D10·D11) — 프로덕션 조립(`wiring.castDeps`·`wiring.attackDeps`)
 * 으로 투명한 A의 공격 주문·혼동·근접 공격이 `buffs[SINVIS]`를 지우고, A 응답 첫 자리·방 점유자에게
 * `world:unveiled`를, 투명을 못 보던 B에게만 `world:presence revealed`를 보내는지를 boot 순서 하네스로 관통한다.
 * 이혼대법은 풀지 않는다.
 *
 * 공통 전제: A(MAGE level 7, `buffs[SINVIS]` 활성)·B(PDINVI 없음)·C(`buffs[SDINVI]` 활성)와 몬스터 VICTIM이 모두
 * ARENA에 있다. A의 시드 int 10 → bonus 0, MAGE spell_fail chance 85(굴림 1 성공).
 *
 * 굴림 예산(시나리오별):
 * - 삭풍: spell_fail 1 + 피해 1d8 1 = 2.
 * - 혼동: spell_fail 1 + dice(2,6) 2 = 3.
 * - 근접 공격(MAGE 맨손 2d3): 명중 rng(1,30) 1 + 피해 2 + 크리 rng(1,100) 1 = 4.
 * - 이혼대법: dur rng(1,30) 1.
 */

const A = 'char-a'
const B = 'char-b'
const C = 'char-c'
const A_NAME = '은둔자'
const VICTIM = `${ARENA}:c0`
const VICTIM_NAME = '고블린'
const SINVIS_KEY = String(SPELL_NO.SINVIS)
const LONG = START_TICK + 600

const harness = useTrackedHarness()

function invisibleCaster(): Character {
  return player(A, A_NAME, ARENA, {
    class: MAGE,
    mpCurrent: 50,
    spells: knownSpells(SPELL_NO.SHURTS, SPELL_NO.SBEFUD, SPELL_NO.SCHARM),
    buffs: { [SINVIS_KEY]: { until: LONG } },
  })
}

async function enterArena(): Promise<LiveWorldHarness> {
  const h = harness({
    arenaCreatures: [monster(VICTIM, VICTIM_NAME)],
    seeds: [
      invisibleCaster(),
      player(B, '맨눈', ARENA),
      player(C, '감지자', ARENA, { buffs: { [String(SPELL_NO.SDINVI)]: { until: LONG } } }),
    ],
  })
  await h.enter(A)
  await h.enter(B)
  await h.enter(C)
  h.clearSent()
  h.markDirty.mockClear()
  return h
}

function cast(h: LiveWorldHarness, command: ClientCommand): readonly ServerEvent[] {
  const registry = createCommandRegistry(createNoopChannelAdapter({ info: vi.fn() }), {
    cast: h.wiring.castDeps,
  })
  const result = dispatch(
    registry,
    command,
    { accountId: `acct-${A}`, characterId: A },
    createPermissivePermissionAdapter(),
  )
  expect(result.outcome).toBe('handled')
  return result.events
}

function attack(h: LiveWorldHarness): readonly ServerEvent[] {
  return normalizeHandlerEvents(
    createAttackHandler(h.wiring.attackDeps)(
      { type: 'combat:attack', target: VICTIM_NAME },
      { accountId: `acct-${A}`, characterId: A },
    ),
  )
}

/** 굴림을 싣고 실행한 뒤 소비 수·잔여 0을 단언한다(빈 큐 공허 통과 방지). */
function withRolls(
  rolls: readonly number[],
  act: () => readonly ServerEvent[],
): readonly ServerEvent[] {
  combatRngScript.load([...rolls])
  const events = act()
  expect(combatRngScript.consumed()).toHaveLength(rolls.length)
  expect(combatRngScript.remaining()).toBe(0)
  return events
}

/** 투명·목록 관련 이벤트만 — 수신자별로 `world:unveiled`와 `world:presence revealed`를 본다. */
function visibilityEventsFor(h: LiveWorldHarness, id: string): string[] {
  return h.eventsFor(id).flatMap((e) => {
    if (e.type === 'world:unveiled') return [`unveiled:${e.cause}`]
    if (e.type === 'world:presence' && e.subject.characterId === A)
      return [`presence:${e.change.change}`]
    return []
  })
}

function savesOfA(h: LiveWorldHarness): number {
  return h.markDirty.mock.calls.filter(([col, id]) => col === 'characters' && id === A).length
}

const SCENARIOS = [
  {
    label: '공격 주문(삭풍)',
    cause: 'offensive',
    rolls: [1, 8],
    act: (h: LiveWorldHarness) =>
      cast(h, castCommand(nameOf(SPELL_NO.SHURTS), { target: VICTIM_NAME })),
    result: 'magic:cast',
  },
  {
    label: '혼동',
    cause: 'befuddle',
    rolls: [1, 3, 4],
    act: (h: LiveWorldHarness) =>
      cast(h, castCommand(nameOf(SPELL_NO.SBEFUD), { target: VICTIM_NAME })),
    result: 'magic:cast',
  },
  {
    label: '근접 공격',
    cause: 'attack',
    rolls: [PLAYER_HIT, 1, 1, NO_CRIT],
    act: attack,
    result: 'combat:attacked',
  },
] as const

describe('투명 해제 — 프로덕션 조립 경로', () => {
  it.each(SCENARIOS)(
    '$label: A 응답 첫 자리·B·C에 world:unveiled, B에만 revealed, A의 SINVIS 삭제',
    async (s) => {
      const h = await enterArena()
      expect(F_ISSET(h.state(A).flags, PINVIS)).toBe(true)

      const events = withRolls(s.rolls, () => s.act(h))

      expect(events[0]).toEqual({
        type: 'world:unveiled',
        actor: { characterId: A, name: A_NAME },
        cause: s.cause,
      })
      expect(events[1]?.type).toBe(s.result)
      expect(visibilityEventsFor(h, B)).toEqual([`unveiled:${s.cause}`, 'presence:revealed'])
      expect(visibilityEventsFor(h, C)).toEqual([`unveiled:${s.cause}`])
      expect(visibilityEventsFor(h, A)).toEqual([])
      expect(SINVIS_KEY in (h.live(A).buffs ?? {})).toBe(false)
      expect(SINVIS_KEY in (h.lastSaved(A)?.buffs ?? {})).toBe(false)
      expect(savesOfA(h)).toBeGreaterThanOrEqual(1)
      expect(F_ISSET(h.state(A).flags, PINVIS)).toBe(false)
      expect(h.logger.error).not.toHaveBeenCalled()
      expectAllSentWireValid(h)
    },
  )

  it('이혼대법 시전은 A의 투명을 풀지 않는다 (D9)', async () => {
    const h = await enterArena()

    const events = withRolls([1], () =>
      cast(h, castCommand(nameOf(SPELL_NO.SCHARM), { target: VICTIM_NAME })),
    )

    expect(events.map((e) => e.type)).not.toContain('world:unveiled')
    expect(visibilityEventsFor(h, B)).toEqual([])
    expect(visibilityEventsFor(h, C)).toEqual([])
    expect(SINVIS_KEY in (h.live(A).buffs ?? {})).toBe(true)
    expect(F_ISSET(h.state(A).flags, PINVIS)).toBe(true)
    expectAllSentWireValid(h)
  })
})
