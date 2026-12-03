import { describe, it, expect, vi } from 'vitest'
import { serverEventSchema, type Character, type ObjectInstance } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import type { ActorContext } from '../actorContext.js'
import type { ChannelPort } from '../channelPort.js'
import { createCommandRegistry } from '../router.js'
import { createInventoryHandler, type InventoryHandlerDeps } from './inventory.js'

/**
 * inventory:list 핸들러 스펙(spec §3.5·D12·D14) — 라이브 인벤 전체를 `inventory:snapshot{reason:'list'}`
 * 하나로 돌려주고, PBLIND면 오라클 문구로 거부한다.
 */

/** 현재 틱(고정). 실명 만료 판정 기준이 이 값이다. */
const NOW = 50

const actor: ActorContext = { accountId: 'acct-1', characterId: 'char-1' }

function makeDeps(options: { character?: Character; inventory?: readonly ObjectInstance[] }) {
  const registry = createLiveCharacterRegistry()
  if (options.character !== undefined) {
    registry.register({ character: options.character, inventory: options.inventory ?? [] })
  }
  const now = vi.fn(() => NOW)
  const deps: InventoryHandlerDeps = { liveRegistry: registry, now }
  return { deps, now }
}

describe('createInventoryHandler', () => {
  it('라이브 인벤 전체(착용품 포함)를 inventory:snapshot{reason:list} 1개로 순서대로 돌려준다', () => {
    const inventory = [
      makeObjectInstance({ _id: 'obj-1', name: '장검', equipped: true, slot: 3 }),
      makeObjectInstance({ _id: 'obj-2', name: '단검' }),
    ]
    const { deps } = makeDeps({ character: makeCharacter(), inventory })

    const result = createInventoryHandler(deps)({ type: 'inventory:list', id: 'c-1' }, actor)

    expect(result).toEqual([
      {
        type: 'inventory:snapshot',
        reason: 'list',
        items: [
          { id: 'obj-1', name: '장검', equipped: true, slot: 3 },
          { id: 'obj-2', name: '단검', equipped: false, slot: null },
        ],
      },
    ])
    expect(serverEventSchema.safeParse((result as readonly unknown[])[0]).success).toBe(true)
  })

  it('빈 인벤은 items: []인 스냅샷을 돌려준다', () => {
    const { deps } = makeDeps({ character: makeCharacter() })

    const result = createInventoryHandler(deps)({ type: 'inventory:list' }, actor)

    expect(result).toEqual([{ type: 'inventory:snapshot', reason: 'list', items: [] }])
  })

  it('PBLIND면 rule_rejected로 오라클 문구를 내고 correlationId를 반향한다(D12)', () => {
    const character = makeCharacter({ statusEffects: { blind: { until: NOW + 10 } } })
    const { deps } = makeDeps({ character, inventory: [makeObjectInstance()] })

    const result = createInventoryHandler(deps)({ type: 'inventory:list', id: 'c-2' }, actor)

    expect(result).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '당신은 눈이 멀어서 아무것도 볼 수가 없습니다!',
      correlationId: 'c-2',
    })
  })

  it('실명이 만료됐으면(until < now) 거부하지 않는다', () => {
    const character = makeCharacter({ statusEffects: { blind: { until: NOW - 1 } } })
    const { deps } = makeDeps({ character })

    const result = createInventoryHandler(deps)({ type: 'inventory:list' }, actor)

    expect(result).toEqual([{ type: 'inventory:snapshot', reason: 'list', items: [] }])
  })

  it('라이브 미등록 actor는 error{internal}을 낸다', () => {
    const { deps } = makeDeps({})

    const result = createInventoryHandler(deps)({ type: 'inventory:list', id: 'c-3' }, actor)

    expect(result).toMatchObject({ type: 'error', code: 'internal', correlationId: 'c-3' })
  })

  it('다른 type 명령에는 undefined를 돌려준다(defensive narrow)', () => {
    const { deps } = makeDeps({ character: makeCharacter() })

    const result = createInventoryHandler(deps)({ type: 'debug:echo', text: 'x' }, actor)

    expect(result).toBeUndefined()
  })
})

describe('createCommandRegistry — inventory:list 등록', () => {
  const channelPort: ChannelPort = { deliver: () => {} }

  it('inventory deps가 있으면 inventory:list를 등록한다', () => {
    const { deps } = makeDeps({ character: makeCharacter() })
    const registry = createCommandRegistry(channelPort, { inventory: deps })

    expect(registry.has('inventory:list')).toBe(true)
  })

  it('inventory deps가 없으면 inventory:list는 미등록이다', () => {
    const registry = createCommandRegistry(channelPort)

    expect(registry.has('inventory:list')).toBe(false)
  })
})
