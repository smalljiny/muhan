import { describe, it, expect } from 'vitest'
import type { ClientCommand } from 'shared'
import { dispatch, createCommandRegistry } from './router.js'
import { buildGameCommandDeps, type CommandDepsWiring } from './commandRegistryDeps.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import type { MailStore } from '../mail/mailStore.js'
import { actor, ruleError, setupMail } from './handlers/mail.testutil.js'

/**
 * 라우터 등록 — 우편 명령 묶음(`deps.mail`)이 주입되면 네 우편 명령이 우편 핸들러로 디스패치되고, 없으면
 * 미등록(unknown_type)이다. `buildGameCommandDeps`는 묶음에 `mailStore`가 있을 때만 `mail`을 싣는다(D8).
 * 핸들러 동작은 `handlers/mail.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

const commands: readonly ClientCommand[] = [
  { type: 'mail:compose', recipient: 'kim', id: 'm1' },
  { type: 'mail:send', recipient: 'kim', lines: ['안녕'], id: 'm1' },
  { type: 'mail:read', id: 'm1' },
  { type: 'mail:delete', id: 'm1' },
]

describe('createCommandRegistry — mail:*', () => {
  it.each(commands)('mail deps가 없으면 $type은 unknown_type이다', (command) => {
    const result = dispatch(createCommandRegistry(channelPort), command, actor, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it.each(commands)('mail deps가 있으면 $type을 우편 핸들러로 디스패치한다', (command) => {
    const registry = createCommandRegistry(channelPort, {
      mail: setupMail({ postOffice: false }).deps,
    })

    const result = dispatch(registry, command, actor, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toHaveLength(1)
    expect(result.events[0]).toMatchObject({
      type: 'error',
      code: 'rule_rejected',
      correlationId: 'm1',
    })
  })

  it('80바이트 줄의 mail:send는 bad_payload다', () => {
    const registry = createCommandRegistry(channelPort, { mail: setupMail().deps })

    const result = dispatch(
      registry,
      { type: 'mail:send', recipient: 'a', lines: ['a'.repeat(80)], id: 'x' },
      actor,
      permission,
    )

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({
      type: 'error',
      code: 'bad_payload',
      correlationId: 'x',
    })
  })

  it('우체국 밖 읽기는 원문 거부를 반환한다', () => {
    const registry = createCommandRegistry(channelPort, {
      mail: setupMail({ postOffice: false }).deps,
    })

    const result = dispatch(registry, { type: 'mail:read', id: 'm1' }, actor, permission)

    expect(result.events).toEqual([ruleError('이곳은 우체국이 아닙니다.')])
  })
})

// 핸들러 deps는 조립 함수가 참조만 옮기므로 식별 가능한 표지 객체로 충분하다(commandRegistryDeps.test.ts 선례).
function wiringOf(mailStore?: MailStore): CommandDepsWiring {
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
      sendToCharacter: () => {},
      logger: { error: () => {} },
      resolveRoomCreature: () => undefined,
      resolveActorFlags: () => '',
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
    ...(mailStore === undefined ? {} : { mailStore }),
  } as unknown as CommandDepsWiring
}

describe('buildGameCommandDeps — mail', () => {
  it('묶음에 mailStore가 없으면 mail이 undefined다', () => {
    const deps = buildGameCommandDeps(wiringOf(), undefined)

    expect(deps?.mail).toBeUndefined()
  })

  it('묶음에 mailStore가 있으면 그 저장소와 시전 deps로 mail을 싣는다', () => {
    const store = setupMail().store
    const wiring = wiringOf(store)

    const deps = buildGameCommandDeps(wiring, undefined)

    expect(deps?.mail).toBeDefined()
    expect(deps?.mail?.store).toBe(store)
    expect(deps?.mail?.liveRegistry).toBe(wiring.castDeps.liveRegistry)
    expect(deps?.mail?.sendToCharacter).toBe(wiring.castDeps.sendToCharacter)
    expect(deps?.mail?.nowDate()).toBeInstanceOf(Date)
  })
})
