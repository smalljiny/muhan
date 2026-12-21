import { describe, it, expect } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import { buildGameCommandDeps, type CommandDepsWiring } from './commandRegistryDeps.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { ACTOR } from './handlers/itemHandler.testutil.js'
import { REMEMBER, RENAME, setupRenameRemember } from './handlers/renameRemember.testutil.js'

/**
 * 라우터 등록 — 명명·기억 묶음(`deps.renameRemember`)이 주입되면 `item:rename`·`item:remember`가 한 핸들러로
 * 디스패치된다. 묶음이 없으면 둘 다 미등록(unknown_type)으로 남는다. 부팅 조립(`buildGameCommandDeps`)은 아이템
 * 명령 묶음의 인스턴스를 참조 그대로 싣는다. 핸들러 동작은 `handlers/renameRemember*.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

// 기억 대상은 빈 돌(`초인`·`돌` 둘 다 키)이다 — 기본 방이 광장이 아니므로 기억된다.
const REMEMBER_BLANK = { ...REMEMBER, target: '돌' }

describe('createCommandRegistry — item:rename·item:remember', () => {
  it('renameRemember deps가 있으면 item:rename을 등록한다', () => {
    const registry = createCommandRegistry(channelPort, {
      renameRemember: setupRenameRemember().deps,
    })

    const result = dispatch(registry, RENAME, ACTOR, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events.map((e) => e.type)).toEqual(['inventory:updated', 'item:renamed'])
  })

  it('renameRemember deps가 있으면 item:remember를 같은 핸들러로 등록한다', () => {
    const registry = createCommandRegistry(channelPort, {
      renameRemember: setupRenameRemember().deps,
    })

    const result = dispatch(registry, REMEMBER_BLANK, ACTOR, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events.map((e) => e.type)).toEqual(['inventory:updated', 'item:remembered'])
  })

  it('빈 이름 명명은 handled이고 응답 이벤트가 없다', () => {
    const registry = createCommandRegistry(channelPort, {
      renameRemember: setupRenameRemember().deps,
    })

    const result = dispatch(registry, { ...RENAME, name: '' }, ACTOR, permission)

    expect(result).toMatchObject({ outcome: 'handled', events: [] })
  })

  it.each([RENAME, REMEMBER_BLANK])('없으면 $type은 unknown_type이다', (command) => {
    const result = dispatch(createCommandRegistry(channelPort), command, ACTOR, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})

// 핸들러 deps는 조립 함수가 참조만 옮기므로 식별 가능한 표지 객체로 충분하다(`commandRegistryDeps.test.ts` 선례).
const wiring = {
  liveWorldBinding: { resolveCharacterName: () => '묶음이름' },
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
    resolveRoomCreature: () => undefined,
    resolveActorFlags: () => '',
  },
  getDeps: { tag: 'get' },
  itemDeps: {
    tag: 'item',
    liveRegistry: { tag: 'itemLive' },
    resolveRoom: () => undefined,
    now: () => 0,
    logger: { error: () => {} },
    resolveCharacterName: () => '아이템이름',
    resolveActorFlags: () => '',
    sendToRoom: () => {},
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

describe('buildGameCommandDeps — renameRemember', () => {
  it('아이템 명령 묶음의 인스턴스를 참조 그대로 싣는다', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)
    const { itemDeps } = wiring

    expect(deps?.renameRemember).toBeDefined()
    expect(deps?.renameRemember?.liveRegistry).toBe(itemDeps.liveRegistry)
    expect(deps?.renameRemember?.markObjectDirty).toBe(itemDeps.markObjectDirty)
    expect(deps?.renameRemember?.sendToRoom).toBe(itemDeps.sendToRoom)
    expect(deps?.renameRemember?.resolveRoom).toBe(itemDeps.resolveRoom)
  })
})
