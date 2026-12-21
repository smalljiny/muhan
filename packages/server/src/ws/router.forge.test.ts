import { describe, it, expect } from 'vitest'
import { FORGE_TEXT } from 'shared'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { makeCommand, openCommand, rejected, setupForge } from './handlers/forge.testutil.js'
import { ACTOR } from './handlers/itemHandler.testutil.js'

/**
 * 라우터 등록 — 대장간 명령 묶음(`deps.forge`)이 주입되면 `forge:open`·`forge:make`가 대장간 핸들러로
 * 디스패치된다. 묶음이 없으면 둘 다 미등록(unknown_type)으로 남는다. 핸들러 동작은 `handlers/forge*.test.ts`가
 * 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

// 기본 방 611(대장간)이라 open은 쓰기 허락, make는 기본 금화 100이라 외상 거부 — 핸들러에 닿았는지만 본다.
const OPEN = openCommand('newforge')
const MAKE = makeCommand()

describe('createCommandRegistry — forge:open·forge:make', () => {
  it('forge deps가 있으면 forge:open을 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { forge: setupForge().deps })

    const result = dispatch(registry, OPEN, ACTOR, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([
      { type: 'forge:composing', variant: 'newforge', classBarred: false },
    ])
  })

  it('forge deps가 있으면 forge:make를 같은 핸들러로 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { forge: setupForge().deps })

    const result = dispatch(registry, MAKE, ACTOR, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual(rejected(FORGE_TEXT.noGold))
  })

  it.each([OPEN, MAKE])('없으면 $type은 unknown_type이다', (command) => {
    const result = dispatch(createCommandRegistry(channelPort), command, ACTOR, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})
