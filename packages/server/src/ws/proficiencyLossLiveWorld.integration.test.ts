import { describe, it, expect, vi } from 'vitest'

// 굴림 결정성 — `equipLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { objectSchema, type Character, type ServerEvent } from 'shared'
import { SHARP, WIELD, WIELD_SLOT } from '../items/taxonomy.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { RSUVIV } from '../world/moveGates.js'
import { roomFlags } from '../world/roomFixtures.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import {
  ARENA,
  MISS,
  MONSTER_HIT,
  NO_CRIT,
  PLAYER_HIT,
  REVIVE,
  START_TICK,
  monster,
  only,
  player,
  useTrackedHarness,
  type LiveWorldHarness,
} from './creatureTickLiveWorld.testutil.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch } from './router.js'
import { combatRngScript } from './scriptedCombatRng.testutil.js'

/**
 * 사망 숙련 손실 라이브 통합 테스트(스펙 §3.3) — 실제 조립에서 몬스터에게 죽은 뒤 `정보`와 저장 스냅샷이 줄어든
 * 값을 보이는지, 같은 라운드의 반격 성장이 손실과 겹쳐도 어느 쪽도 사라지지 않는지 본다.
 */

const A = 'char-a'
const KILLER = 'm-killer'
const HP_MAX = 1000

/** 무기 타격의 굴림 다섯: 명중 → 무기 주사위 → 크리 → 불발 → 내구도. */
const WEAPON_HIT = [PLAYER_HIT, 8, NO_CRIT, 50, 2]

const sword = objectSchema.parse(
  makeObjectInstance({
    _id: 'sword-a',
    owner: { type: 'character', id: A },
    name: '장검',
    type: SHARP,
    wearflag: WIELD,
    slot: WIELD_SLOT,
    equipped: true,
    ndice: 1,
    sdice: 10,
    shotscur: 10,
    shotsmax: 10,
  }),
)

const harness = useTrackedHarness()

/** 체력 1인 A와 A를 적으로 둔 몬스터를 실제 조립에 세운다. */
async function buildWorld(
  character: Partial<Character>,
  options: { readonly monsterExp?: number; readonly arenaFlags?: readonly number[] } = {},
): Promise<LiveWorldHarness> {
  const h = harness({
    seeds: [player(A, '갑돌', ARENA, { lastSeenTick: START_TICK, hpCurrent: 1, ...character })],
    arenaCreatures: [
      monster(KILLER, '자객', {
        enemies: [A],
        hpmax: HP_MAX,
        hpcur: HP_MAX,
        experience: options.monsterExp ?? 1000,
      }),
    ],
    inventories: { [A]: [sword] },
    ...(options.arenaFlags !== undefined && { arenaFlags: options.arenaFlags }),
  })
  await h.enter(A)
  h.markDirty.mockClear()
  return h
}

/** 한 라운드를 돌려 A가 죽고 부활했는지, 굴림이 남지 않았는지 확인한다. */
function dieInRound(h: LiveWorldHarness, counterRolls: readonly number[]): void {
  combatRngScript.load([MONSTER_HIT, ...counterRolls])
  h.runCreatureTick()
  expect(combatRngScript.remaining()).toBe(0)
  expect(h.live(A).currentRoom).toBe(REVIVE)
  expect(h.logger.error).not.toHaveBeenCalled()
}

type InfoSheet = Extract<ServerEvent, { type: 'info:result'; action: 'info' }>

/** `정보` 명령이 보여 주는 무기사용능력과 주술 계열. */
function shownProficiency(
  h: LiveWorldHarness,
): Pick<InfoSheet, 'weaponProficiency' | 'realmProficiency'> {
  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(h.wiring, h.wiring.liveWorldBinding),
  )
  const { events } = dispatch(
    registry,
    { type: 'info:query', action: 'info' },
    { accountId: `acct-${A}`, characterId: A },
    createPermissivePermissionAdapter(),
  )
  const event = only(events, 'info:result')
  if (event.action !== 'info') throw new Error(`정보 결과가 아니다: ${event.action}`)
  const { weaponProficiency, realmProficiency } = event
  return { weaponProficiency, realmProficiency }
}

/** 레벨 20, 사망 뒤 경험치 140만 — 스펙 §3.4 표의 셋째 줄이다. */
const SPENT = {
  level: 20,
  experience: 1_500_000,
  weaponProficiency: [500_000, 20_000, 0, 0, 0],
  realm: [0, 0, 3_000_000, 0],
} satisfies Partial<Character>

describe('사망 숙련 손실 — 실제 조립', () => {
  it('몬스터에게 죽으면 정보의 무기사용능력과 주술 계열이 줄고 같은 값이 저장된다', async () => {
    const h = await buildWorld(SPENT)
    expect(shownProficiency(h)).toEqual({
      weaponProficiency: [85, 52, 0, 0, 0],
      realmProficiency: [0, 0, 94, 0],
    })

    dieInRound(h, [MISS])

    expect(shownProficiency(h)).toEqual({
      weaponProficiency: [63, 0, 0, 0, 0],
      realmProficiency: [0, 0, 90, 0],
    })
    const lowered = {
      experience: 1_400_000,
      weaponProficiency: [78_212, 0, 0, 0, 0],
      realm: [0, 0, 1_322_818, 0],
    }
    expect(h.live(A)).toMatchObject(lowered)
    expect(h.lastSaved(A)).toMatchObject(lowered)
    expect(h.state(A).realm).toEqual(lowered.realm)
  })

  it('대련장에서 죽으면 경험치만 줄고 정보의 숙련은 그대로다', async () => {
    const h = await buildWorld(SPENT, { arenaFlags: roomFlags(RSUVIV) })
    const before = shownProficiency(h)

    dieInRound(h, [MISS])

    expect(shownProficiency(h)).toEqual(before)
    expect(h.lastSaved(A)).toMatchObject({ ...SPENT, experience: 1_400_000 })
  })

  it('반격으로 숙련이 오른 라운드에 죽으면 오른 값에서 줄인다', async () => {
    // 사망 뒤 경험치 95000의 한도는 96024다. 시작값 96000은 한도 안이라, 성장이 사라지면 96000이 남고
    // 손실이 성장 전 문서에 적용되면 96000 + 성장량이 남는다. 오른 값에서 줄일 때만 한도 + 9가 된다.
    const h = await buildWorld(
      { level: 7, experience: 100_000, weaponProficiency: [96_000, 0, 0, 0, 0] },
      { monsterExp: 200_000 },
    )

    dieInRound(h, WEAPON_HIT)

    const damage = HP_MAX - (h.creatureIn(h.arena, KILLER)?.hpcur ?? HP_MAX)
    // 성장량은 피해 × 200000 / 1000이라 한 번만 맞혀도 한도를 넘는다.
    expect(damage).toBeGreaterThan(0)
    const lowered = { experience: 95_000, weaponProficiency: [96_033, 0, 0, 0, 0] }
    expect(h.live(A)).toMatchObject(lowered)
    expect(h.lastSaved(A)).toMatchObject(lowered)
  })
})
