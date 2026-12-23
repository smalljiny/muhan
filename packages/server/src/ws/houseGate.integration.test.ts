import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Character, ClientCommand, RoomNode, ServerEvent } from 'shared'
import { FIGHTER } from '../combat/constants.js'
import { createHouseDirectory, type HouseDirectory } from '../house/houseDirectory.js'
import { FakeClock } from '../util/clock.testutil.js'
import { MOVE_GATE_CLASS, RONMAR } from '../world/moveGates.js'
import { makeExitTo, roomFlags } from '../world/roomFixtures.testutil.js'
import { buildGameCommandDeps } from './commandRegistryDeps.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'
import { createNoopChannelAdapter } from './noopChannelAdapter.js'
import { createPermissivePermissionAdapter } from './permissivePermissionAdapter.js'
import { createCommandRegistry, dispatch } from './router.js'

/**
 * 묶음에 실은 표 하나를 방향 이동과 `가`가 함께 보는지, 실제 조립과 라우터를 거쳐 고정한다
 * (private-house-invite 스펙 §3.3).
 */

const HALL = 100
const HOUSE = 200
const UNNUMBERED = 201
const HOUSE_ID = 5

const directories: HouseDirectory[] = []
afterEach(() => {
  for (const directory of directories.splice(0)) directory.stop()
})

/** `owner`가 5번 집에 살고 `Guest`가 초대받은 표. */
async function openDirectory(): Promise<HouseDirectory> {
  const at = new Date(Date.UTC(2026, 11, 24))
  const directory = createHouseDirectory({
    loadResidents: () => Promise.resolve([{ characterId: 'owner', houseId: HOUSE_ID, since: at }]),
    loadInvites: () => Promise.resolve([{ houseId: HOUSE_ID, names: ['Guest'], updatedAt: at }]),
    clock: new FakeClock(),
  })
  directories.push(directory)
  await directory.start((error) => {
    throw error
  })
  return directory
}

/** 복도에 캐릭터 하나를 들인 월드. */
async function openWorld(character: Partial<Character>, houseDirectory?: HouseDirectory) {
  const graph = new Map<number, RoomNode>([
    [HALL, makeRoom(HALL, { exits: [makeExitTo('동', HOUSE), makeExitTo('서', UNNUMBERED)] })],
    [HOUSE, makeRoom(HOUSE, { flags: roomFlags(RONMAR), special: HOUSE_ID })],
    [UNNUMBERED, makeRoom(UNNUMBERED, { flags: roomFlags(RONMAR), special: 0 })],
  ])
  const id = character._id ?? 'visitor'
  const { bundle, liveRegistry } = makeBundle(
    graph,
    makeCharacter(id, HALL, { class: FIGHTER, ...character }),
    houseDirectory === undefined ? {} : { houseDirectory },
  )
  const wiring = createLiveWorldWiring(bundle)
  const registry = createCommandRegistry(
    createNoopChannelAdapter({ info: vi.fn() }),
    buildGameCommandDeps(wiring, wiring.liveWorldBinding),
  )
  const { entry } = wiring.liveWorldBinding
  entry.place(await entry.hydrate(id))

  return {
    run: (command: ClientCommand): readonly ServerEvent[] =>
      dispatch(
        registry,
        command,
        { accountId: 'acc-1', characterId: id },
        createPermissivePermissionAdapter(),
      ).events,
    roomId: () => liveRegistry.get(id)?.character.currentRoom,
  }
}

describe.each<[string, (exit: string) => ClientCommand, string]>([
  ['방향 이동', (direction) => ({ type: 'world:move', direction }), '그곳은 사유지입니다'],
  ['가', (exit) => ({ type: 'world:go', exit }), '그곳은 사유지입니다.'],
])('사유지 출입 — %s', (_name, command, refusal) => {
  const arrived = (roomId: number): unknown[] => [
    expect.objectContaining({ type: 'world:room', roomId }) as unknown,
  ]
  const refused = [{ type: 'error', code: 'rule_rejected', message: refusal }]

  it('집주인이 자기 집에 들어간다', async () => {
    const world = await openWorld({ _id: 'owner', name: '주인' }, await openDirectory())

    expect(world.run(command('동'))).toEqual(arrived(HOUSE))
    expect(world.roomId()).toBe(HOUSE)
  })

  it('초대받은 사람이 들어간다. 이름은 대소문자를 가리지 않는다', async () => {
    const world = await openWorld({ name: 'guest' }, await openDirectory())

    expect(world.run(command('동'))).toEqual(arrived(HOUSE))
    expect(world.roomId()).toBe(HOUSE)
  })

  it('다른 사람은 원래 문구로 막히고 제자리에 남는다', async () => {
    const world = await openWorld({ name: '나그네' }, await openDirectory())

    expect(world.run(command('동'))).toEqual(refused)
    expect(world.roomId()).toBe(HALL)
  })

  it('DM은 번호와 명단 없이 들어간다', async () => {
    const world = await openWorld(
      { name: '나그네', class: MOVE_GATE_CLASS.DM },
      await openDirectory(),
    )

    expect(world.run(command('동'))).toEqual(arrived(HOUSE))
  })

  it('번호를 받은 사람은 special이 0인 사유지에서 막히고, 없는 사람은 들어간다', async () => {
    const directory = await openDirectory()
    const owner = await openWorld({ _id: 'owner', name: '주인' }, directory)
    const visitor = await openWorld({ name: '나그네' }, directory)

    expect(owner.run(command('서'))).toEqual(refused)
    expect(visitor.run(command('서'))).toEqual(arrived(UNNUMBERED))
  })

  it('접속한 뒤 바뀐 명단을 다음 이동에서 본다', async () => {
    const directory = await openDirectory()
    const world = await openWorld({ name: '나그네' }, directory)

    expect(world.run(command('동'))).toEqual(refused)
    directory.replaceInvites(HOUSE_ID, ['Guest', '나그네'])
    expect(world.run(command('동'))).toEqual(arrived(HOUSE))
  })

  it('표가 없는 조립은 번호 0과 빈 명단으로 본다', async () => {
    const owner = await openWorld({ _id: 'owner', name: 'Guest' })

    expect(owner.run(command('동'))).toEqual(refused)
    expect(owner.run(command('서'))).toEqual(arrived(UNNUMBERED))
  })
})
