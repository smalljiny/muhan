import { describe, it, expect } from 'vitest'
import type { ClientCommand } from 'shared'
import { dispatch, createCommandRegistry } from './router.js'
import { buildGameCommandDeps, type CommandDepsWiring } from './commandRegistryDeps.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import {
  ACTOR_CONTEXT,
  CREATURE_NAME,
  makeDrunk,
  setupPeekSteal,
} from './handlers/peekSteal.testutil.js'

/**
 * 라우터 등록 — 도둑 기술 묶음(`deps.peekSteal`)이 주입되면 `world:peek`·`world:steal`이 각 핸들러로
 * 디스패치되고, 없으면 미등록(unknown_type)이다. `buildGameCommandDeps`는 시전·아이템 명령 deps로 묶음을 조립한다.
 * 핸들러 동작은 `handlers/peek.test.ts`·`handlers/steal.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

const peek: ClientCommand = { type: 'world:peek', target: CREATURE_NAME, id: 'x1' }
const steal: ClientCommand = {
  type: 'world:steal',
  target: '소주',
  victim: CREATURE_NAME,
  id: 'x1',
}
const commands: readonly ClientCommand[] = [peek, steal]

describe('createCommandRegistry — world:peek·world:steal', () => {
  it.each(commands)('peekSteal deps가 없으면 $type은 unknown_type이다', (command) => {
    const result = dispatch(createCommandRegistry(channelPort), command, ACTOR_CONTEXT, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it('peekSteal deps가 있으면 world:peek를 엿봐 핸들러로 디스패치한다', () => {
    const h = setupPeekSteal({ creatures: [makeDrunk()], rolls: [1, 1] })
    const registry = createCommandRegistry(channelPort, { peekSteal: h.deps })

    const result = dispatch(registry, peek, ACTOR_CONTEXT, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      { type: 'world:peeked', outcome: 'seen', targetMale: true, items: ['소주'] },
    ])
  })

  it('peekSteal deps가 있으면 world:steal을 훔쳐 핸들러로 디스패치한다', () => {
    const h = setupPeekSteal({ creatures: [makeDrunk()], rolls: [1] })
    const registry = createCommandRegistry(channelPort, { peekSteal: h.deps })

    const result = dispatch(registry, steal, ACTOR_CONTEXT, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events[0]).toEqual({
      type: 'world:stole',
      outcome: 'stolen',
      victimKind: 'creature',
      itemName: '소주',
    })
    expect(result.events[1]).toMatchObject({ type: 'inventory:added' })
    expect(h.markObjectDirty).toHaveBeenCalledTimes(1)
  })
})

// 조립 함수는 참조만 옮기므로 식별 가능한 표지 객체로 충분하다(router.searchTrack.test.ts 선례).
function wiringOf(): CommandDepsWiring {
  return {
    liveWorldBinding: { resolveCharacterName: () => '이름' },
    moveDeps: {
      tag: 'move',
      tryMoveDeps: { tag: 'tryMove', resolveRoom: () => undefined, currentHour: () => 13 },
    },
    trainDeps: { tag: 'train' },
    studyDeps: { tag: 'study' },
    attackDeps: { tag: 'attack' },
    castDeps: {
      tag: 'cast',
      liveRegistry: { tag: 'live' },
      resolveRoom: () => undefined,
      now: () => 1000,
      rng: () => 1,
      releaseStealth: () => undefined,
      releaseInvisibility: () => false,
      sendToCharacter: () => {},
      sendToRoom: () => {},
      logger: { error: () => {} },
      resolveRoomCreature: () => undefined,
      resolveRoomPlayer: () => undefined,
      resolveActorFlags: () => '',
      resolveCharacterName: () => '이름',
    },
    getDeps: { tag: 'get' },
    itemDeps: {
      tag: 'item',
      markObjectDirty: () => {},
      markObjectDeleted: () => {},
      markCharacterDirty: () => {},
      markCharacterDirtyRelocating: () => {},
      newObjectId: () => 'new-id',
      resolveSightTraits: () => ({ race: 0, charClass: 0, hasLight: true }),
      resolveKnownRoom: () => undefined,
      currentHour: () => 12,
    },
    inventoryDeps: { tag: 'inventory' },
    fleeDeps: { tag: 'flee' },
    hideDeps: { tag: 'hide' },
    upDmgDeps: { tag: 'upDmg' },
    optionsDeps: { tag: 'options' },
    releaseStealth: () => undefined,
    readCooldowns: { tag: 'readCooldowns' },
    pickCooldowns: { tag: 'pickCooldowns' },
    resolveRoomById: () => undefined,
    objectTemplates: new Map(),
  } as unknown as CommandDepsWiring
}

describe('buildGameCommandDeps — peekSteal', () => {
  it('시전·아이템 명령 deps를 같은 참조로 싣고 대기 저장소 두 개를 따로 만든다', () => {
    const wiring = wiringOf()

    const deps = buildGameCommandDeps(wiring, undefined)

    expect(deps?.peekSteal).toBeDefined()
    expect(deps?.peekSteal?.rng).toBe(wiring.castDeps.rng)
    expect(deps?.peekSteal?.liveRegistry).toBe(wiring.castDeps.liveRegistry)
    expect(deps?.peekSteal?.releaseInvisibility).toBe(wiring.castDeps.releaseInvisibility)
    expect(deps?.peekSteal?.markObjectDirty).toBe(wiring.itemDeps.markObjectDirty)
    expect(deps?.peekSteal?.newObjectId).toBe(wiring.itemDeps.newObjectId)
    expect(deps?.peekSteal?.peekCooldowns).not.toBe(deps?.peekSteal?.stealCooldowns)
  })
})
