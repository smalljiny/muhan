import { describe, it, expect, vi } from 'vitest'
import {
  SPELL_NO,
  emptySpellStore,
  setKnown,
  type Character,
  type ClientCommand,
  type ServerEvent,
} from 'shared'

// 굴림 결정성 — `creatureTickLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { combatRngScript } from './scriptedCombatRng.testutil.js'
import {
  ARENA,
  COUNTER_HIT,
  MISS,
  MONSTER_HIT,
  expectedCounterDamage,
  monster,
  only,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { FIGHTER, MAGE } from '../combat/constants.js'
import { spellFailChance } from '../magic/spellFail.js'
import { toCaster } from '../magic/caster.js'
import { ospOrThrow } from '../magic/offensiveSpell.testutil.js'
import { CAST_OK, SHURTS, SHURTS_MAX, SHURTS_OSP } from './castFixtures.testutil.js'
import { createAttackHandler } from './handlers/attack.js'
import { createCommandRegistry, dispatch, normalizeHandlerEvents } from './router.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { distributeCreatureDeath } from '../combat/deathDistribution.js'

/**
 * 주문 시전 라이브 통합 테스트(스펙 §3.3·G3) — 프로덕션 조립(`wiring.castDeps`)을 라우터 레지스트리로 꺼낸
 * `progress:cast` 핸들러가 몬스터 tick·근접 공격 핸들러와 같은 원장·전투 레지스트리·사망 seam·오프너 수집기를
 * 공유하는지를 boot 순서 하네스로 관통한다.
 *
 * 굴림 예산(MAGE 삭풍 몬스터 명중): spell_fail `rng(1,100)` 1 + 피해 `1d8` 1. 사망 seam은 이 큐를 쓰지 않는다.
 */

const A = 'char-a'
const B = 'char-b'
const VICTIM = `${ARENA}:c0`

/** tier5 도술사 전용 주문 — 비-MAGE 시전은 주사위 뒤 mage-only로 끝난다. */
const SICEBL = SPELL_NO.SICEBL
const SICEBL_OSP = ospOrThrow(SICEBL)

/** spell_fail 실패 굴림 — chance < 100이면 실패(전제는 테스트가 단언한다). */
const CAST_FAIL = 100

const harness = useTrackedHarness()

function mage(id: string, name: string, overrides: Partial<Character> = {}): Character {
  return player(id, name, ARENA, {
    class: MAGE,
    mpCurrent: 50,
    spells: setKnown(emptySpellStore(), SHURTS),
    ...overrides,
  })
}

function castAt(target: string, spell = '삭풍'): ClientCommand {
  return { type: 'progress:cast', spell, target }
}

/** wiring의 `castDeps`로 등록한 레지스트리에 시전 명령을 디스패치한다(조건부 등록·dispatch 경로까지 관통). */
function cast(
  h: LiveWorldHarness,
  casterId: string,
  command: ClientCommand,
): readonly ServerEvent[] {
  const registry = createCommandRegistry(createNoopChannelAdapter({ info: vi.fn() }), {
    cast: h.wiring.castDeps,
  })
  const result = dispatch(
    registry,
    command,
    { accountId: `acct-${casterId}`, characterId: casterId },
    createPermissivePermissionAdapter(),
  )
  expect(result.outcome).toBe('handled')
  return result.events
}

function creatureOrThrow(h: LiveWorldHarness, instanceId: string) {
  const c = h.creatureIn(h.arena, instanceId)
  if (c === undefined) throw new Error(`방에 몬스터 없음: ${instanceId}`)
  return c
}

describe('주문 시전 — 프로덕션 조립 경로', () => {
  it('(a) 주문에 맞고 살아남은 몬스터는 시전자를 적으로 등록하고 다음 tick에 시전자를 공격한다', async () => {
    const h = harness({ arenaCreatures: [monster(VICTIM, '고블린')], seeds: [mage(A, '시전자')] })
    await h.enter(A)
    h.clearSent()
    const creatureHpBefore = creatureOrThrow(h, VICTIM).hpcur

    combatRngScript.load([CAST_OK, SHURTS_MAX])
    const events = cast(h, A, castAt('고블린'))
    expect(combatRngScript.remaining()).toBe(0)

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats'])
    expect(only(events, 'magic:cast')).toMatchObject({ outcome: 'hit', killed: false })
    const hit = creatureOrThrow(h, VICTIM)
    expect(hit.hpcur).toBeLessThan(creatureHpBefore)
    expect(hit.enemies).toEqual([A])

    // 다음 tick — 몬스터 근접 명중 1 + 시전자 반격 빗맞음 1.
    const hpBefore = h.state(A).hpCurrent
    h.clearSent()
    combatRngScript.load([MONSTER_HIT, MISS])
    h.runCreatureTick()
    expect(combatRngScript.remaining()).toBe(0)

    expect(h.state(A).hpCurrent).toBeLessThan(hpBefore)
    expect(only(h.eventsFor(A), 'combat:round').received).toMatchObject({
      kind: 'melee',
      hit: true,
    })
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('(b) 근접·선행 시전 없이 첫 주문으로 처치하면 경험치가 오르고 응답 stats·world:room에 반영된다', async () => {
    const h = harness({
      arenaCreatures: [monster(VICTIM, '고블린', { hpcur: 1, experience: 1000 })],
      seeds: [mage(A, '시전자')],
    })
    await h.enter(A)
    h.clearSent()
    const expBefore = h.live(A).experience

    combatRngScript.load([CAST_OK, SHURTS_MAX])
    const events = cast(h, A, castAt('고블린'))
    expect(combatRngScript.remaining()).toBe(0)

    expect(events.map((e) => e.type)).toEqual(['magic:cast', 'character:stats', 'world:room'])
    expect(only(events, 'magic:cast')).toMatchObject({ outcome: 'hit', killed: true })
    const expAfter = h.live(A).experience
    expect(expAfter).toBeGreaterThan(expBefore)
    expect(only(events, 'character:stats').experience).toBe(expAfter)
    const room = only(events, 'world:room')
    expect(room.roomId).toBe(ARENA)
    expect(JSON.stringify(room)).not.toContain(VICTIM)
    expect(h.creatureIn(h.arena, VICTIM)).toBeUndefined()
    // 시전자는 응답으로만 받는다 — 전송 stats 없음.
    expect(h.eventsFor(A).filter((e) => e.type === 'character:stats')).toEqual([])
  })

  it('(c) failed는 MP만 줄고 nextCastAt·몬스터 HP·enemies는 그대로다', async () => {
    const h = harness({ arenaCreatures: [monster(VICTIM, '고블린')], seeds: [mage(A, '시전자')] })
    await h.enter(A)
    h.clearSent()
    const s = h.state(A)
    // 전제: MAGE 시드의 spell_fail chance가 100 미만이라 굴림 100은 실패다.
    const chance = spellFailChance(MAGE, s.level, toCaster(s).intBonus)
    expect(chance).not.toBeNull()
    expect(chance ?? 100).toBeLessThan(CAST_FAIL)
    const mpBefore = s.mpCurrent
    const nextCastAtBefore = s.nextCastAt
    const creatureHpBefore = creatureOrThrow(h, VICTIM).hpcur

    combatRngScript.load([CAST_FAIL])
    const events = cast(h, A, castAt('고블린'))
    expect(combatRngScript.remaining()).toBe(0)

    expect(only(events, 'magic:cast')).toMatchObject({ outcome: 'failed' })
    expect(h.state(A).mpCurrent).toBe(mpBefore - SHURTS_OSP.mp)
    expect(h.live(A).mpCurrent).toBe(mpBefore - SHURTS_OSP.mp)
    expect(h.state(A).nextCastAt).toBe(nextCastAtBefore)
    const after = creatureOrThrow(h, VICTIM)
    expect(after.hpcur).toBe(creatureHpBefore)
    expect(after.enemies).toEqual([])
  })

  it('(c) mage-only는 MP만 줄고 nextCastAt·몬스터 HP·enemies는 그대로다', async () => {
    const h = harness({
      arenaCreatures: [monster(VICTIM, '고블린')],
      seeds: [
        player(A, '전사', ARENA, {
          class: FIGHTER,
          mpCurrent: 50,
          spells: setKnown(emptySpellStore(), SICEBL),
        }),
      ],
    })
    await h.enter(A)
    h.clearSent()
    const mpBefore = h.state(A).mpCurrent
    const nextCastAtBefore = h.state(A).nextCastAt
    const creatureHpBefore = creatureOrThrow(h, VICTIM).hpcur

    // 굴림 예산: spell_fail 통과 1 + 피해 주사위 ndice개(주사위 뒤 도술사 차단).
    combatRngScript.load([CAST_OK, ...Array<number>(SICEBL_OSP.ndice).fill(1)])
    const events = cast(h, A, castAt('고블린', '동설주'))
    expect(combatRngScript.remaining()).toBe(0)

    expect(only(events, 'magic:cast')).toMatchObject({ outcome: 'mage-only' })
    expect(h.state(A).mpCurrent).toBe(mpBefore - SICEBL_OSP.mp)
    expect(h.live(A).mpCurrent).toBe(mpBefore - SICEBL_OSP.mp)
    expect(h.state(A).nextCastAt).toBe(nextCastAtBefore)
    const after = creatureOrThrow(h, VICTIM)
    expect(after.hpcur).toBe(creatureHpBefore)
    expect(after.enemies).toEqual([])
  })

  it('(e) instanceId로 같은 이름 두 몬스터 중 두 번째를 지목하면 그 몬스터만 맞는다', async () => {
    const SECOND = `${ARENA}:c1`
    const h = harness({
      arenaCreatures: [monster(VICTIM, '고블린'), monster(SECOND, '고블린')],
      seeds: [mage(A, '시전자')],
    })
    await h.enter(A)
    h.clearSent()
    const firstHpBefore = creatureOrThrow(h, VICTIM).hpcur
    const secondHpBefore = creatureOrThrow(h, SECOND).hpcur

    combatRngScript.load([CAST_OK, SHURTS_MAX])
    const events = cast(h, A, { type: 'progress:cast', spell: '삭풍', instanceId: SECOND })
    expect(combatRngScript.remaining()).toBe(0)

    expect(only(events, 'magic:cast')).toMatchObject({ outcome: 'hit', targetName: '고블린' })
    expect(creatureOrThrow(h, SECOND).hpcur).toBeLessThan(secondHpBefore)
    expect(creatureOrThrow(h, SECOND).enemies).toEqual([A])
    expect(creatureOrThrow(h, VICTIM).hpcur).toBe(firstHpBefore)
    expect(creatureOrThrow(h, VICTIM).enemies).toEqual([])
  })

  it('(d) 다른 플레이어가 먼저 근접으로 때린 몬스터를 주문으로 처치하면 두 사람이 각각 1회 보상받는다', async () => {
    const h = harness({
      arenaCreatures: [monster(VICTIM, '고블린', { experience: 1000 })],
      seeds: [mage(A, '시전자'), player(B, '조력자', ARENA)],
    })
    await h.enter(A)
    await h.enter(B)
    // B의 근접 한 대로는 죽지 않고, 주문 최소 피해(1)로 죽는 HP.
    const meleeDamage = expectedCounterDamage(h.state(B))
    creatureOrThrow(h, VICTIM).hpcur = meleeDamage + 1

    // B 근접 — 굴림 예산 3: 명중·피해·크리.
    combatRngScript.load([...COUNTER_HIT])
    normalizeHandlerEvents(
      createAttackHandler(h.wiring.attackDeps)(
        { type: 'combat:attack', target: '고블린' },
        { accountId: `acct-${B}`, characterId: B },
      ),
    )
    expect(combatRngScript.remaining()).toBe(0)
    expect(creatureOrThrow(h, VICTIM).hpcur).toBe(1)
    expect(creatureOrThrow(h, VICTIM).enemies).toEqual([B])

    const aExpBefore = h.live(A).experience
    const bExpBefore = h.live(B).experience
    // 기대 보상 — 처치 시점 기여자는 [B, A](주문 적대 등록이 뒤에 붙는다), 원장은 B 근접 피해와 A의 오버킬 캡
    // 피해(남은 HP 1)다. 프로덕션 분배 함수로 각자의 몫을 계산해 1회 적립을 정확히 고정한다.
    const victim = creatureOrThrow(h, VICTIM)
    const { awards } = distributeCreatureDeath(
      { ...victim, enemies: [B, A] },
      h.arena,
      new Map([
        [B, meleeDamage],
        [A, victim.hpcur],
      ]),
      {},
    )
    const awardOf = (id: string): number => awards.find((a) => a.playerId === id)?.exp ?? 0
    expect(awardOf(A)).toBeGreaterThan(0)
    expect(awardOf(B)).toBeGreaterThan(0)
    h.clearSent()

    combatRngScript.load([CAST_OK, SHURTS_MAX])
    const events = cast(h, A, castAt('고블린'))
    expect(combatRngScript.remaining()).toBe(0)

    expect(only(events, 'magic:cast')).toMatchObject({ outcome: 'hit', killed: true })
    expect(h.live(A).experience - aExpBefore).toBe(awardOf(A))
    expect(h.live(B).experience - bExpBefore).toBe(awardOf(B))
    // 다른 기여자는 전송 stats 1회, 시전자는 응답 stats 1회·전송 stats 0회.
    const bStats = h.eventsFor(B).filter((e) => e.type === 'character:stats')
    expect(bStats).toHaveLength(1)
    expect(bStats[0]).toMatchObject({ experience: h.live(B).experience })
    expect(events.filter((e) => e.type === 'character:stats')).toHaveLength(1)
    expect(h.eventsFor(A).filter((e) => e.type === 'character:stats')).toEqual([])
    expect(h.creatureIn(h.arena, VICTIM)).toBeUndefined()
  })
})
