import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClientCommand } from 'shared'
import { createHouseDirectory } from '../house/houseDirectory.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { assembleHouseDeps } from './houseDeps.js'
import { createLiveWorldWiring, type LiveWorldWiringBundle } from './liveWorldWiring.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch } from './router.js'

/** 초대 명령 의존 묶음과 등록 — 표와 명단 저장소가 모두 있어야 등록한다(private-house-invite 스펙 §3.4). */

const CHAR = 'char-1'
const directory = createHouseDirectory({
  loadResidents: () => Promise.resolve([]),
  loadInvites: () => Promise.resolve([]),
})
const store = { saveInvites: vi.fn(() => Promise.resolve()) }

afterEach(() => {
  vi.clearAllMocks()
})

async function openWorld(overrides: Partial<LiveWorldWiringBundle>) {
  const { bundle } = makeBundle(new Map([[7, makeRoom(7)]]), makeCharacter(CHAR, 7), overrides)
  const wiring = createLiveWorldWiring(bundle)
  const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)
  const { entry } = wiring.liveWorldBinding
  entry.place(await entry.hydrate(CHAR))
  const registry = createCommandRegistry(createNoopChannelAdapter({ info: vi.fn() }), deps)
  const command: ClientCommand = { type: 'house:invite', target: '', id: 'h1' }
  const run = () =>
    dispatch(
      registry,
      command,
      { accountId: 'acc-1', characterId: CHAR },
      createPermissivePermissionAdapter(),
    ).events
  return { wiring, deps, run }
}

describe('초대 명령 묶음', () => {
  it.each<[string, Partial<LiveWorldWiringBundle>]>([
    ['둘 다 없다', {}],
    ['표가 없다', { houseInviteStore: store }],
    ['명단 저장소가 없다', { houseDirectory: directory }],
  ])('%s — 등록하지 않아 unknown_type이다', async (_name, overrides) => {
    const { deps, run } = await openWorld(overrides)

    expect(deps?.house).toBeUndefined()
    expect(run()).toMatchObject([{ type: 'error', code: 'unknown_type' }])
  })

  it('둘 다 있으면 등록하고, 게이트가 보는 것과 같은 표를 쓴다', async () => {
    const { wiring, deps, run } = await openWorld({
      houseDirectory: directory,
      houseInviteStore: store,
    })

    expect(run()).toMatchObject([{ code: 'rule_rejected', correlationId: 'h1' }])
    expect(deps?.house?.directory).toBe(directory)
    expect(wiring.moveDeps.houseDirectory).toBe(directory)
    expect(deps?.house?.store).toBe(store)
  })

  it('시전 deps를 참조 그대로 싣고, 레인의 예상 밖 오류는 번호만 남긴다', async () => {
    const { wiring } = await openWorld({})
    const error = vi.fn()
    const deps = assembleHouseDeps({ ...wiring.castDeps, logger: { error } }, directory, store)
    const err = new Error('lane boom')

    deps?.lane.submit('5', () => {
      throw err
    })

    expect(deps?.liveRegistry).toBe(wiring.castDeps.liveRegistry)
    expect(deps?.resolveRoom).toBe(wiring.castDeps.resolveRoom)
    expect(deps?.sendToCharacter).toBe(wiring.castDeps.sendToCharacter)
    expect(error.mock.calls).toEqual([[{ err, houseId: '5' }, expect.any(String)]])
  })
})
