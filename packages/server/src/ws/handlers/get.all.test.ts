import { describe, it, expect, vi } from 'vitest'
import type { ClientCommand, ItemInstance, RoomNode } from 'shared'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeItem, makeRoom } from '../../world/roomFixtures.testutil.js'
import type { SendToRoom } from '../roomBroadcast.js'
import { buildGameCommandDeps, type CommandDepsWiring } from '../commandRegistryDeps.js'
import { createNoopChannelAdapter } from '../noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from '../permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch, normalizeHandlerEvents } from '../router.js'
import { createGetHandler, type GetHandlerDeps } from './get.js'

/**
 * item:get `all` 지목과 아이템 새 명령의 서버 수용 상태.
 *
 * - `all` 지목은 스키마를 통과하지만 `모두` 줍기는 아직 처리하지 않으므로 핸들러가 지목 해석 전에
 *   rule_rejected("아직 지원하지 않는 명령입니다.")로 끊는다. 상태·은신은 그대로다.
 * - item:drop·item:dropGold·item:put·item:take는 등록된 핸들러가 처리한다.
 *
 * get.test.ts(960줄)에 더하지 않고 파일을 나눴다. 픽스처는 이 파일 안에 작게 다시 만든다.
 */

const ACTOR = { accountId: 'acc-1', characterId: 'char-1' }
const UNSUPPORTED_MESSAGE = '아직 지원하지 않는 명령입니다.'

function makeSword(): ItemInstance {
  return { ...makeItem('i-sword', '장검'), type: 1, weight: 10, value: 200 }
}

function setup() {
  const registry = createLiveCharacterRegistry()
  registry.register({
    character: makeCharacter({ _id: ACTOR.characterId, name: '무한도사', gold: 100 }),
    inventory: [],
  })
  const sword = makeSword()
  const room: RoomNode = makeRoom({
    items: [sword],
    occupants: new Set([ACTOR.characterId, 'char-2']),
  })
  const sendToRoom = vi.fn<SendToRoom>()
  const deps: GetHandlerDeps = {
    liveRegistry: registry,
    resolveRoom: () => room,
    now: () => 100,
    markCharacterDirty: vi.fn(),
    markObjectDirty: vi.fn(),
    newObjectId: () => '650000000000000000000001',
    resolveCharacterName: () => '무한도사',
    resolveActorFlags: () => '',
    sendToRoom,
    releaseStealth: vi.fn(),
    logger: { error: vi.fn() },
  }
  return { deps, registry, room, sword }
}

describe('createGetHandler — all 지목 임시 거부', () => {
  it.each<[string, ClientCommand]>([
    ['all', { type: 'item:get', all: true, id: 'c1' }],
    ['all+target 이름 필터', { type: 'item:get', all: true, target: '장검', id: 'c1' }],
  ])('%s는 rule_rejected로 끊고 상태·은신을 바꾸지 않는다', (_label, command) => {
    const { deps, registry, room, sword } = setup()

    const events = normalizeHandlerEvents(createGetHandler(deps)(command, ACTOR))

    expect(events).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: UNSUPPORTED_MESSAGE,
        correlationId: 'c1',
      },
    ])
    expect(room.items).toEqual([sword])
    expect(registry.get(ACTOR.characterId)?.inventory).toEqual([])
    expect(deps.releaseStealth).not.toHaveBeenCalled()
    expect(deps.markObjectDirty).not.toHaveBeenCalled()
    expect(deps.markCharacterDirty).not.toHaveBeenCalled()
    expect(deps.sendToRoom).not.toHaveBeenCalled()
  })
})

describe('새 명령 등록', () => {
  // getDeps·itemDeps만 실 deps이고 나머지 핸들러 deps는 이 테스트가 부르지 않으므로 표지 객체로 둔다
  // (commandRegistryDeps.test.ts 선례). itemDeps는 줍기 deps에 툼스톤 마킹을 더한 묶음이다.
  function buildRegistry() {
    const { deps } = setup()
    const wiring = {
      liveWorldBinding: { resolveCharacterName: () => '무한도사' },
      moveDeps: { tag: 'move' },
      trainDeps: { tag: 'train' },
      studyDeps: { tag: 'study' },
      attackDeps: { tag: 'attack' },
      castDeps: { tag: 'cast' },
      getDeps: deps,
      itemDeps: { ...deps, markObjectDeleted: vi.fn() },
      inventoryDeps: { tag: 'inventory' },
      fleeDeps: { tag: 'flee' },
      hideDeps: { tag: 'hide' },
      upDmgDeps: { tag: 'upDmg' },
      optionsDeps: { tag: 'options' },
      releaseStealth: () => undefined,
    } as unknown as CommandDepsWiring
    return createCommandRegistry(
      createNoopChannelAdapter({ info: vi.fn() }),
      buildGameCommandDeps(wiring, wiring.liveWorldBinding),
    )
  }

  // 네 명령마다 `handled` 단언을 따로 둔다 — 핸들러가 실행돼 결과 이벤트나 핸들러 `error`를 돌려준다.
  function dispatchCommand(command: Record<string, unknown>) {
    return dispatch(buildRegistry(), command, ACTOR, createPermissivePermissionAdapter())
  }

  it('item:drop 명령은 등록된 핸들러가 처리한다', () => {
    const result = dispatchCommand({ type: 'item:drop', objectId: 'obj-1', id: 'c1' })

    expect(result.outcome).toBe('handled')
  })

  it('item:dropGold 명령은 등록된 핸들러가 처리한다', () => {
    const result = dispatchCommand({ type: 'item:dropGold', amount: 10, id: 'c1' })

    expect(result.outcome).toBe('handled')
  })

  it('item:put 명령은 등록된 핸들러가 처리한다', () => {
    const result = dispatchCommand({
      type: 'item:put',
      objectId: 'obj-1',
      containerTarget: '자루',
      id: 'c1',
    })

    expect(result.outcome).toBe('handled')
  })

  it('item:take 명령은 등록된 핸들러가 처리한다', () => {
    const result = dispatchCommand({
      type: 'item:take',
      target: '검',
      containerTarget: '자루',
      id: 'c1',
    })

    expect(result.outcome).toBe('handled')
    // 컨테이너가 없어 핸들러의 게임 규칙 거부가 돌아온다(라우터 거부가 아니다).
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
  })

  it('item:get all은 등록된 핸들러가 rule_rejected로 끊는다', () => {
    const result = dispatch(
      buildRegistry(),
      { type: 'item:get', all: true, id: 'c1' },
      ACTOR,
      createPermissivePermissionAdapter(),
    )

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      { type: 'error', code: 'rule_rejected', message: UNSUPPORTED_MESSAGE, correlationId: 'c1' },
    ])
  })
})
