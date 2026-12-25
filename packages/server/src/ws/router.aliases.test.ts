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
 * 라우터 등록 — 줄임말 세 명령은 설정 명령과 같은 `deps.options` 묶음으로 등록된다(command-aliases D20).
 * 묶음이 없으면 미등록(unknown_type)이다. 핸들러 동작은 `handlers/aliases.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const actor: ActorContext = { accountId: 'acct-1', characterId: 'char-1' }

function optionsDeps(): OptionsHandlerDeps {
  const liveRegistry = createLiveCharacterRegistry()
  liveRegistry.register({
    character: makeCharacter({ _id: 'char-1', aliases: [{ name: 'ㄱ', body: '북' }] }),
    inventory: [],
  })
  return { liveRegistry, markCharacterDirty: vi.fn() }
}

const COMMANDS: ClientCommand[] = [
  { type: 'alias:list', purpose: 'show', id: 'a1' },
  { type: 'alias:define', name: 'ㅂ', body: '$1 버려', id: 'a1' },
  { type: 'alias:delete', name: 'ㄱ', id: 'a1' },
]

describe('createCommandRegistry — alias:list·alias:define·alias:delete', () => {
  it.each(COMMANDS)('options deps가 없으면 %o는 rejected{unknown_type}이다', (command) => {
    const result = dispatch(createCommandRegistry(channelPort), command, actor, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it.each([
    [COMMANDS[0], 'list', [{ name: 'ㄱ', body: '북' }], 0],
    [
      COMMANDS[1],
      'set',
      [
        { name: 'ㄱ', body: '북' },
        { name: 'ㅂ', body: '$1 버려' },
      ],
      1,
    ],
    [COMMANDS[2], 'deleted', [], 1],
  ] as const)(
    'options deps가 있으면 %o를 줄임말 핸들러로 디스패치한다',
    (command, reason, entries, marks) => {
      const options = optionsDeps()

      const result = dispatch(
        createCommandRegistry(channelPort, { options }),
        command,
        actor,
        permission,
      )

      expect(result.outcome).toBe('handled')
      expect(result.events).toEqual([{ type: 'alias:table', reason, entries }])
      expect(options.markCharacterDirty).toHaveBeenCalledTimes(marks)
    },
  )

  it('이름 15바이트 정의는 스키마 단계 rejected{bad_payload}이고 correlationId를 반향한다', () => {
    const options = optionsDeps()

    const result = dispatch(
      createCommandRegistry(channelPort, { options }),
      { type: 'alias:define', name: 'abcdefghijklmno', body: '북', id: 'x' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({
      type: 'error',
      code: 'bad_payload',
      correlationId: 'x',
    })
    expect(options.markCharacterDirty).not.toHaveBeenCalled()
  })
})
