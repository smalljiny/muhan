import { describe, it, expect, vi } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { actor, makePotion, makeScroll, setupItemUse } from './handlers/itemUse.testutil.js'

/**
 * 라우터 등록 — 아이템 사용 묶음(`deps.itemUse`)이 주입되면 `item:drink`·`item:read`가 마셔·읽어 핸들러로
 * 디스패치된다. 묶음이 없으면 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/itemUseDrink*.test.ts`·
 * `handlers/itemUseRead.test.ts`가 고정한다.
 */

vi.mock('../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

describe('createCommandRegistry — item:drink', () => {
  it('deps.itemUse가 있으면 item:drink를 마셔 핸들러로 디스패치한다', () => {
    const h = setupItemUse({ inventory: [makePotion()] })
    const registry = createCommandRegistry(channelPort, { itemUse: h.itemDeps })

    const result = dispatch(
      registry,
      { type: 'item:drink', objectId: 'pot-1', id: 'c1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('handled')
    expect(result.events.map((e) => e.type)).toContain('item:consumed')
  })

  it('deps.itemUse가 없으면 item:drink는 미등록이다', () => {
    const result = dispatch(
      createCommandRegistry(channelPort),
      { type: 'item:drink', objectId: 'pot-1', id: 'c1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})

describe('createCommandRegistry — item:read', () => {
  it('deps.itemUse가 있으면 item:read를 읽어 핸들러로 디스패치한다', () => {
    const h = setupItemUse({ inventory: [makeScroll()] })
    const registry = createCommandRegistry(channelPort, { itemUse: h.itemDeps })

    const result = dispatch(
      registry,
      { type: 'item:read', objectId: 'scr-1', id: 'c1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('handled')
    expect(result.events.map((e) => e.type)).toContain('item:consumed')
  })

  it('deps.itemUse가 없으면 item:read는 미등록이다', () => {
    const result = dispatch(
      createCommandRegistry(channelPort),
      { type: 'item:read', objectId: 'scr-1', id: 'c1' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
