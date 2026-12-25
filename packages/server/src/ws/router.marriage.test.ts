import { describe, expect, it } from 'vitest'
import { MARRIAGE_TEXT, type ClientCommand, type RoomNode } from 'shared'
import type { ChannelPort } from './channelPort.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { setupMail } from './handlers/mail.testutil.js'
import { BRIDE, BRIDE_NAME, GROOM, rejected, setupMarriage } from './handlers/marriage.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import type { PermissionPort } from './permissionPort.js'
import { createCommandRegistry, dispatch } from './router.js'

/**
 * 라우터 등록 — 결혼 묶음(`deps.marriage`)이 있을 때만 결혼 명령이 등록된다. 묶음은 우편 저장소가 있을 때만
 * 실린다(D11). 핸들러 동작은 `handlers/marriage*.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }
const ACTOR = { accountId: 'acct-1', characterId: GROOM }
const MARRY: ClientCommand = { type: 'marriage:marry', target: BRIDE_NAME, id: 'm1' }

describe('createCommandRegistry — marriage:*', () => {
  it.each([
    ['deps가 없으면', undefined],
    ['묶음이 없으면', {}],
    ['묶음이 undefined면', { marriage: undefined }],
  ])('%s marriage:marry는 unknown_type이다', (_, deps) => {
    const registry = createCommandRegistry(channelPort, deps)

    const result = dispatch(registry, MARRY, ACTOR, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it('묶음이 있으면 결혼 핸들러에 닿는다', () => {
    const { deps, ledger } = setupMarriage()
    const registry = createCommandRegistry(channelPort, { marriage: deps })

    expect(dispatch(registry, MARRY, ACTOR, permission)).toEqual({
      outcome: 'handled',
      events: [{ type: 'marriage:result', result: { kind: 'proposed', name: BRIDE_NAME } }],
    })
    expect(ledger.proposalOf(GROOM)).toBe(BRIDE)
  })

  it('세 핸들러가 원장 하나를 나눈다 — 이혼이 청혼을 취소하면 다시 청혼할 수 있다', () => {
    const { deps, ledger } = setupMarriage()
    const registry = createCommandRegistry(channelPort, { marriage: deps })
    const send = (command: ClientCommand) => dispatch(registry, command, ACTOR, permission).events
    const proposed = [{ type: 'marriage:result', result: { kind: 'proposed', name: BRIDE_NAME } }]

    expect(send(MARRY)).toEqual(proposed)
    expect(send({ type: 'marriage:say', text: '안녕', id: 'm1' })).toEqual(
      rejected(MARRIAGE_TEXT.notMarried),
    )
    expect(send({ type: 'marriage:divorce' })).toEqual([
      { type: 'marriage:result', result: { kind: 'proposalCancelled' } },
    ])
    expect(ledger.proposalOf(GROOM)).toBeUndefined()
    expect(send(MARRY)).toEqual(proposed)
  })
})

describe('buildGameCommandDeps — marriage', () => {
  function build(overrides: Parameters<typeof makeBundle>[2] = {}) {
    const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
    const character = makeCharacter(GROOM, 7)
    const { bundle, liveRegistry } = makeBundle(world, character, overrides)
    liveRegistry.register({ character, inventory: [] })
    const wiring = createLiveWorldWiring(bundle)
    return { wiring, deps: buildGameCommandDeps(wiring, wiring.liveWorldBinding) }
  }

  it('우편 저장소가 없으면 marriage가 undefined다', () => {
    expect(build().deps?.marriage).toBeUndefined()
  })

  it('우편 저장소가 있으면 전투 레지스트리와 저장소를 실어 명령이 핸들러에 닿는다', () => {
    const mailStore = setupMail().store
    const { wiring, deps } = build({ mailStore })

    expect(deps?.marriage?.characterNames).toBe(mailStore)
    expect(deps?.marriage?.combatRegistry).toBe(wiring.combatRegistry)
    const registry = createCommandRegistry(channelPort, deps)
    expect(dispatch(registry, MARRY, ACTOR, permission)).toEqual({
      outcome: 'handled',
      events: rejected(MARRIAGE_TEXT.notWeddingHall),
    })
  })
})
