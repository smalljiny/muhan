import { describe, it, expect, vi } from 'vitest'
import type { ClientCommand } from 'shared'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import type { ActorContext } from './actorContext.js'
import type { OptionsHandlerDeps } from './handlers/options.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'

/**
 * 라우터 등록 — 칭호 보기·설정·삭제와 묘사는 설정 명령과 같은 `deps.options` 묶음으로 한 핸들러에 등록된다
 * (title-description-commands D14). 묶음이 없으면 미등록(unknown_type)이다. 핸들러 동작은
 * `handlers/titleDescription.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const actor: ActorContext = { accountId: 'acct-1', characterId: 'char-1' }

function optionsDeps(): OptionsHandlerDeps {
  const liveRegistry = createLiveCharacterRegistry()
  liveRegistry.register({
    character: makeCharacter({ _id: 'char-1', title: '검객' }),
    inventory: [],
  })
  return { liveRegistry, markCharacterDirty: vi.fn() }
}

const SHOW: ClientCommand = { type: 'character:showTitle', id: 't1' }
const SET: ClientCommand = { type: 'character:setTitle', title: '도사', id: 't1' }
const CLEAR: ClientCommand = { type: 'character:clearTitle', id: 't1' }
const DESCRIBE: ClientCommand = {
  type: 'character:setDescription',
  description: '웃으며',
  id: 't1',
}
const COMMANDS = [SHOW, SET, CLEAR, DESCRIBE]

describe('createCommandRegistry — 칭호·칭호삭제·묘사', () => {
  it.each(COMMANDS)('options deps가 없으면 $type은 rejected{unknown_type}이다', (command) => {
    const result = dispatch(createCommandRegistry(channelPort), command, actor, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it.each([
    [SHOW, { type: 'character:title', change: 'current', title: '검객' }, 0],
    [SET, { type: 'character:title', change: 'set', title: '도사' }, 1],
    [CLEAR, { type: 'character:title', change: 'cleared', title: null }, 1],
    [DESCRIBE, { type: 'character:described', description: '웃으며 ' }, 1],
  ] as const)('options deps가 있으면 %o를 디스패치한다', (command, event, marks) => {
    const options = optionsDeps()
    const registry = createCommandRegistry(channelPort, { options })

    const result = dispatch(registry, command, actor, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([expect.objectContaining(event)])
    expect(options.markCharacterDirty).toHaveBeenCalledTimes(marks)
  })

  it('네 타입이 같은 핸들러 인스턴스를 가리킨다', () => {
    const registry = createCommandRegistry(channelPort, { options: optionsDeps() })

    const handlers = COMMANDS.map((command) => registry.get(command.type))

    expect(handlers[0]).toBeTypeOf('function')
    expect(new Set(handlers).size).toBe(1)
  })
})
