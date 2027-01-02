import { describe, expect, it } from 'vitest'
import type { ClientCommand, RoomNode } from 'shared'
import { createFakeFamilyStore, makeFamily } from '../family/fakeFamilyStore.testutil.js'
import { FEMALE, MALE } from '../items/flags.js'
import { roomFlags } from '../world/roomFixtures.testutil.js'
import { RMARRI } from '../world/roomFlags.js'
import type { ChannelPort } from './channelPort.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { membershipOf } from './handlers/family.testutil.js'
import { connectionOf } from './handlers/follow.testutil.js'
import { settle, setupMail } from './handlers/mail.testutil.js'
import { rejected, secondsForAge } from './handlers/marriage.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import type { PermissionPort } from './permissionPort.js'
import { createCommandRegistry, dispatch } from './router.js'

/**
 * 전체 공지의 대기시간을 선전포고와 결혼이 나눠 쓰는지 프로덕션 조립(`createLiveWorldWiring` →
 * `buildGameCommandDeps` → `createCommandRegistry`)으로 확인한다(world-notice-cooldown 스펙 G1). 명령마다의
 * 대기시간은 `handlers/familyWar.test.ts`와 `handlers/marriage*.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

const HALL = 7
const ADULT = { playedSeconds: secondsForAge(30) }
const BOSS = makeCharacter('boss', HALL, { name: '견우', gender: MALE, ...ADULT })
const BRIDE = makeCharacter('bride', HALL, { name: '직녀', gender: FEMALE, ...ADULT })
const RIVAL = makeCharacter('rival', HALL, { name: '나래' })

/** 예식장에 낭인의 두목과 신부, 사악의 두목이 접속해 있다. */
function setup() {
  let clock = 100
  const people = [BOSS, BRIDE, RIVAL]
  const { store } = createFakeFamilyStore({
    characters: people,
    families: [
      makeFamily({ id: 1, name: '낭인', bossName: BOSS.name }),
      makeFamily({ id: 2, name: '사악', bossName: RIVAL.name }),
    ],
    memberships: [membershipOf(BOSS._id, 'member', 1), membershipOf(RIVAL._id, 'member', 2)],
  })
  const hall = makeRoom(HALL, { flags: roomFlags(RMARRI) })
  const { bundle, liveRegistry } = makeBundle(new Map<number, RoomNode>([[HALL, hall]]), BOSS, {
    familyStore: store,
    mailStore: setupMail().store,
    now: () => clock,
  })
  for (const character of people) liveRegistry.register({ character, inventory: [] })
  const wiring = createLiveWorldWiring(bundle)
  const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding, undefined, connectionOf)
  const registry = createCommandRegistry(channelPort, deps)
  return {
    deps,
    war: store.war,
    advance: (seconds: number): void => void (clock += seconds),
    send: (characterId: string, command: ClientCommand) =>
      dispatch(registry, command, { accountId: 'acct-1', characterId }, permission).events,
    spouseOf: (id: string) => liveRegistry.get(id)?.character.spouseName,
  }
}

describe('전체 공지의 대기시간 — 선전포고와 결혼의 공유', () => {
  it('두 묶음이 표 하나를 싣는다', () => {
    const { deps } = setup()

    expect(deps?.family?.noticeCooldown).toBeDefined()
    expect(deps?.marriage?.noticeCooldown).toBe(deps?.family?.noticeCooldown)
  })

  it('선포한 두목은 60초가 지나야 성혼을 받는다', async () => {
    const h = setup()
    const accept: ClientCommand = { type: 'marriage:marry', target: BRIDE.name, id: 'm1' }
    h.send(BRIDE._id, { type: 'marriage:marry', target: BOSS.name })
    h.send(BOSS._id, { type: 'family:war', target: '사악' })
    await settle()
    expect(h.war.current()).toMatchObject({ kind: 'declared' })

    expect(h.send(BOSS._id, accept)).toEqual(rejected('60초동안 기다리세요.'))
    expect([h.spouseOf(BOSS._id), h.spouseOf(BRIDE._id)]).toEqual([undefined, undefined])

    h.advance(60)
    expect(h.send(BOSS._id, accept)).toContainEqual({
      type: 'marriage:result',
      result: { kind: 'accepted', name: BRIDE.name },
    })
    expect([h.spouseOf(BOSS._id), h.spouseOf(BRIDE._id)]).toEqual([BRIDE.name, BOSS.name])
  })
})
