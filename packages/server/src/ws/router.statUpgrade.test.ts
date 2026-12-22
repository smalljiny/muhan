import { describe, it, expect, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import { defaultCombatRng } from '../combat/dice.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import type { ChannelPort } from './channelPort.js'
import { buildGameCommandDeps, type CommandDepsWiring } from './commandRegistryDeps.js'
import type { CastHandlerDeps } from './handlers/combatHandlerDeps.js'
import { ACTOR_ID, actor, setup, upgradeCommand } from './handlers/statUpgrade.testutil.js'
import type { TrainHandlerDeps } from './handlers/train.js'
import type { PermissionPort } from './permissionPort.js'
import { createCommandRegistry, dispatch } from './router.js'
import { assembleStatUpgradeDeps } from './statUpgradeDeps.js'

/**
 * 라우터 등록 — 향상 묶음(`deps.statUpgrade`)이 있을 때만 `progress:statUpgrade`가 등록된다. 조립은 수련 deps를
 * 참조 그대로 싣고 전 서버 공지 송신기와 부팅 전투 RNG를 더한다(D13).
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

describe('createCommandRegistry — progress:statUpgrade', () => {
  it('statUpgrade deps가 있으면 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { statUpgrade: setup().deps })

    const result = dispatch(registry, upgradeCommand('hp'), actor, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events.map((event) => event.type)).toEqual([
      'chat:notice',
      'progress:statUpgraded',
      'character:stats',
    ])
  })

  it.each([
    ['묶음이 없으면', undefined],
    ['수련 deps만 있으면', { train: setup().deps }],
  ])('%s unknown_type이다', (_name, deps) => {
    const registry = createCommandRegistry(channelPort, deps)

    const result = dispatch(registry, upgradeCommand('hp'), actor, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })
})

/** 접속자 둘(본인·다른 사람)과 송신 spy가 있는 시전 deps 부분집합. */
function castDepsWithTwo() {
  const send = vi.fn<(characterId: string, event: ServerEvent) => void>()
  const list = () =>
    [ACTOR_ID, 'char-2'].map((id) => ({ character: makeCharacter({ _id: id }), inventory: [] }))
  const castDeps = {
    liveRegistry: { list },
    sendToCharacter: send,
    logger: { error: vi.fn() },
  } as unknown as CastHandlerDeps
  return { castDeps, send }
}

describe('assembleStatUpgradeDeps', () => {
  it('수련 deps의 참조를 그대로 싣고 mrand는 부팅 전투 RNG다', () => {
    const trainDeps: TrainHandlerDeps = setup({ withAnnounce: false }).deps

    const deps = assembleStatUpgradeDeps(trainDeps, castDepsWithTwo().castDeps)

    expect(deps).toEqual({
      ...trainDeps,
      announce: expect.any(Function) as unknown,
      mrand: defaultCombatRng,
    })
    expect(deps.liveRegistry).toBe(trainDeps.liveRegistry)
    expect(deps.combatRegistry).toBe(trainDeps.combatRegistry)
    expect(deps.mrand).toBe(defaultCombatRng)
  })

  it('공지는 본인을 뺀 접속자에게만 간다', () => {
    const { castDeps, send } = castDepsWithTwo()
    const deps = assembleStatUpgradeDeps(setup().deps, castDeps)
    const notice = {
      type: 'chat:notice',
      notice: { kind: 'statUpgrade', name: '철수' },
    } as const

    deps.announce?.(notice, ACTOR_ID)

    expect(send.mock.calls).toEqual([['char-2', notice]])
  })
})

describe('buildGameCommandDeps — statUpgrade', () => {
  it('라이브 월드 묶음이 없으면 statUpgrade도 없다', () => {
    const liveWorld = { resolveCharacterName: () => '이름' }

    expect(buildGameCommandDeps(undefined, liveWorld)?.statUpgrade).toBeUndefined()
  })

  it('묶음이 있으면 수련 deps로 조립한다', () => {
    const trainDeps = setup().deps
    // 조립 함수는 참조만 옮기므로 읽는 필드만 채운다(`router.classChange.test.ts` 선례).
    const wiring = {
      liveWorldBinding: { resolveCharacterName: () => '이름' },
      moveDeps: { tryMoveDeps: { resolveRoom: () => undefined, currentHour: () => 13 } },
      trainDeps,
      attackDeps: {},
      castDeps: { liveRegistry: {}, resolveRoomCreature: () => undefined },
      itemDeps: {},
      upDmgDeps: {},
      resolveRoomById: () => undefined,
      objectTemplates: new Map(),
    } as unknown as CommandDepsWiring

    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)

    expect(deps?.statUpgrade?.liveRegistry).toBe(trainDeps.liveRegistry)
    expect(deps?.statUpgrade?.mrand).toBe(defaultCombatRng)
  })
})
