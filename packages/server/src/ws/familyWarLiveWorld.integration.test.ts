import { describe, expect, it, vi } from 'vitest'
import type { Character, ServerEvent } from 'shared'

// 굴림 결정성 — `pvpLiveWorld.integration.test.ts`와 같은 문서화된 예외(defaultCombatRng export만 교체).
vi.mock('../combat/dice.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../combat/dice.js')>()
  const { combatRngScript } = await import('./scriptedCombatRng.testutil.js')
  return { ...actual, defaultCombatRng: combatRngScript.rng }
})

import { makeFamily } from '../family/fakeFamilyStore.testutil.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { WIELD_SLOT } from '../items/taxonomy.js'
import { DEFAULT_REVIVE_ROOM } from '../progression/death.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { COUNTER_HIT } from './creatureTickLiveWorld.testutil.js'
import { OUTSIDE, useFamilyLiveWorld, type FamilyPerson } from './familyLiveWorld.testutil.js'
import type { Joined } from './followLiveWorld.testutil.js'
import { nextOfType } from './mongoSocketHarness.testutil.js'
import { combatRngScript } from './scriptedCombatRng.testutil.js'
import { waitFor } from './wsTestClient.testutil.js'

/**
 * 패거리 전쟁의 처음과 끝(family-war 스펙 §3.2, §3.3) — 실 소켓과 실 저장소 위에서 선포 → 수락 → 공격 → 두목의
 * 죽음 → 종전을 잇는다. 시계가 멈춰 있어 한 사람은 한 번만 공격한다. 모두 선하고 체력이 1이다.
 */

const BOSS: FamilyPerson = { id: 'war-boss', name: '가람', member: true }
const MATE: FamilyPerson = { id: 'war-mate', name: '마루', member: true }
const FOE_BOSS: FamilyPerson = { id: 'war-foe-boss', name: '나래' }
const FOE: FamilyPerson = { id: 'war-foe', name: '노을' }
const PROFICIENCY: Character['weaponProficiency'] = [50_000, 0, 0, 0, 0]
const GOOD = '당신은 선하다는걸 아세요.'

type Notice = Extract<ServerEvent, { type: 'chat:notice' }>['notice']

async function noticeOf({ reader }: Joined, kind: Notice['kind']): Promise<Notice> {
  for (;;) {
    const { notice } = await nextOfType(reader, 'chat:notice')
    if (notice.kind === kind) return notice
  }
}

const send = ({ client }: Joined, command: object): void => client.send(JSON.stringify(command))
const attack = (by: Joined, target: FamilyPerson): void =>
  send(by, { type: 'combat:attack', target: target.name })

describe('패거리 전쟁 — 실 소켓', () => {
  const start = useFamilyLiveWorld('muhan_family_war_test', [BOSS, MATE, FOE_BOSS, FOE], {
    hpCurrent: 1,
    weaponProficiency: PROFICIENCY,
  })

  it('선포하고 받아들이면 상대를 치고, 두목이 죽으면 다시 선악 거부로 돌아간다', async () => {
    const { h, families, enter, characterOf } = await start()
    h.worldGraph.set(DEFAULT_REVIVE_ROOM, makeRoom({ roomId: DEFAULT_REVIVE_ROOM }))
    await families.putFamily(makeFamily({ id: 2, name: '사악', bossName: FOE_BOSS.name }))
    for (const { id } of [FOE_BOSS, FOE]) {
      await families.restoreMember(id, 2, new Date(Date.UTC(2026, 0, 1)))
    }
    const boss = await enter(BOSS)
    const mate = await enter(MATE)
    const foeBoss = await enter(FOE_BOSS)
    const foe = await enter(FOE)
    await waitFor(() => [FOE_BOSS, FOE].every((who) => characterOf(who)?.family?.id === 2))
    const live = h.liveRegistry.get(FOE_BOSS.id)
    if (live === undefined) throw new Error('라이브 엔트리 없음')
    const blade = makeObjectInstance({
      _id: 'war-blade',
      name: '장검',
      owner: { type: 'character', id: FOE_BOSS.id },
      equipped: true,
      slot: WIELD_SLOT,
    })
    h.liveRegistry.register({ ...live, inventory: [blade] })

    attack(foe, BOSS)
    expect(await nextOfType(foe.reader, 'error')).toMatchObject({ message: GOOD })

    send(boss, { type: 'family:war', target: '사악' })
    expect(await noticeOf(foeBoss, 'warDeclared')).toEqual({
      kind: 'warDeclared',
      family: '낭인',
      target: '사악',
    })
    send(foeBoss, { type: 'family:war', target: '낭인' })
    expect(await noticeOf(boss, 'warAccepted')).toEqual({ kind: 'warAccepted', family: '사악' })

    combatRngScript.load(COUNTER_HIT)
    attack(boss, FOE_BOSS)
    expect(await nextOfType(boss.reader, 'combat:pvpAttacked')).toMatchObject({ died: true })
    for (const who of [boss, mate, foeBoss, foe]) {
      expect(await noticeOf(who, 'died')).toMatchObject({ name: FOE_BOSS.name })
      expect((await nextOfType(who.reader, 'chat:notice')).notice).toEqual({
        kind: 'warLost',
        family: '사악',
      })
    }
    // 종전보다 앞서 판정하므로 그 죽음에도 숙련과 장비가 남는다.
    expect(characterOf(FOE_BOSS)).toMatchObject({
      currentRoom: DEFAULT_REVIVE_ROOM,
      weaponProficiency: PROFICIENCY,
    })
    expect(h.liveRegistry.get(FOE_BOSS.id)?.inventory).toEqual([blade])
    expect(h.worldGraph.get(OUTSIDE)?.items).toEqual([])

    attack(mate, FOE)
    expect(await nextOfType(mate.reader, 'error')).toMatchObject({ message: GOOD })
  })
})
