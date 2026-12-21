import { describe, it, expect } from 'vitest'
import type { ClientCommand } from 'shared'
import { RANGER } from '../combat/constants.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { dispatch, createCommandRegistry } from './router.js'
import { buildGameCommandDeps, type CommandDepsWiring } from './commandRegistryDeps.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { createHideCooldowns } from './hideCooldowns.js'
import type { SearchTrackHandlerDeps } from './searchTrackDeps.js'

/**
 * 라우터 등록 — 탐색 기술 묶음(`deps.searchTrack`)이 주입되면 `world:search`·`world:track`이 각 핸들러로
 * 디스패치되고, 없으면 미등록(unknown_type)이다. `buildGameCommandDeps`는 시전 deps로 묶음을 조립한다.
 * 핸들러 동작은 `handlers/search.test.ts`·`handlers/track.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const actor = { accountId: 'a', characterId: 'char-1' }

const commands: readonly ClientCommand[] = [
  { type: 'world:search', id: 'x1' },
  { type: 'world:track', id: 'x1' },
]

/** 포졸 한 명만 있는 방, 흔적 '서', 굴림 1 — 두 명령 모두 본인 결과까지 간다. */
function searchTrackDeps(): SearchTrackHandlerDeps {
  const liveRegistry = createLiveCharacterRegistry()
  liveRegistry.register({
    character: makeCharacter({ _id: 'char-1', name: '포도대장', class: RANGER }),
    inventory: [],
  })
  const room = makeRoom({ occupants: new Set(['char-1']), track: '서' })
  return {
    liveRegistry,
    resolveRoom: () => room,
    now: () => 1000,
    rng: () => 1,
    releaseStealth: () => undefined,
    sendToRoom: () => {},
    resolveCharacterName: () => '포도대장',
    resolveActorFlags: () => '',
    logger: { error: () => {} },
    searchCooldowns: createHideCooldowns(),
    trackCooldowns: createHideCooldowns(),
  }
}

describe('createCommandRegistry — world:search·world:track', () => {
  it.each(commands)('searchTrack deps가 없으면 $type은 unknown_type이다', (command) => {
    const result = dispatch(createCommandRegistry(channelPort), command, actor, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it('searchTrack deps가 있으면 world:search를 검색 핸들러로 디스패치한다', () => {
    const registry = createCommandRegistry(channelPort, { searchTrack: searchTrackDeps() })

    const result = dispatch(registry, { type: 'world:search', id: 'x1' }, actor, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([{ type: 'world:searched', finds: [] }])
  })

  it('searchTrack deps가 있으면 world:track을 추적 핸들러로 디스패치한다', () => {
    const registry = createCommandRegistry(channelPort, { searchTrack: searchTrackDeps() })

    const result = dispatch(registry, { type: 'world:track', id: 'x1' }, actor, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([{ type: 'world:tracked', outcome: 'found', direction: '서' }])
  })
})

// 조립 함수는 참조만 옮기므로 식별 가능한 표지 객체로 충분하다(router.board.test.ts 선례).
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
      sendToCharacter: () => {},
      sendToRoom: () => {},
      logger: { error: () => {} },
      resolveRoomCreature: () => undefined,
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

describe('buildGameCommandDeps — searchTrack', () => {
  it('시전 deps의 굴림·은신 해제를 같은 참조로 싣고 대기 저장소 두 개를 따로 만든다', () => {
    const wiring = wiringOf()

    const deps = buildGameCommandDeps(wiring, undefined)

    expect(deps?.searchTrack).toBeDefined()
    expect(deps?.searchTrack?.rng).toBe(wiring.castDeps.rng)
    expect(deps?.searchTrack?.releaseStealth).toBe(wiring.castDeps.releaseStealth)
    expect(deps?.searchTrack?.liveRegistry).toBe(wiring.castDeps.liveRegistry)
    expect(deps?.searchTrack?.searchCooldowns).not.toBe(deps?.searchTrack?.trackCooldowns)
  })
})
