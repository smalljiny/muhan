import { expect, vi, type Mock } from 'vitest'
import { serverEventSchema, type ServerEvent } from 'shared'
import { createHouseDirectory, type HouseDirectory } from '../../house/houseDirectory.js'
import type { HouseInviteStore, HouseResident } from '../../repo/houseRepository.js'
import { FakeClock } from '../../util/clock.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import { RONMAR } from '../../world/moveGates.js'
import { makeRoom, roomFlags } from '../../world/roomFixtures.testutil.js'
import { assembleHouseDeps, type HouseHandlerDeps } from '../houseDeps.js'
import { createHouseInviteHandler } from './houseInvite.js'
import { settle } from './mail.testutil.js'

/**
 * 초대 핸들러 테스트 공용 하네스(test-only) — 실 라이브 레지스트리·실 집 표·실 레인에 가짜 저장소와 송신기를 쓴다.
 * 묶음은 프로덕션 `assembleHouseDeps`로 만든다.
 */

export const HOUSE_ID = 5
export const OTHER_HOUSE_ID = 6
/** 5번 집의 두 주인, 6번 집의 주인, 번호 없는 사람. */
export const OWNER = 'owner'
export const SPOUSE = 'spouse'
export const NEIGHBOR = 'neighbor'
export const GUEST = 'guest'
export const GUEST_NAME = '가람'

const NAMES: Readonly<Record<string, string>> = {
  [OWNER]: '주인',
  [SPOUSE]: '안주인',
  [NEIGHBOR]: '이웃',
  [GUEST]: GUEST_NAME,
}
const AT = new Date(Date.UTC(2026, 11, 24))

const ROOMS = {
  home: makeRoom({ roomId: 200, flags: roomFlags(RONMAR), special: HOUSE_ID }),
  otherHome: makeRoom({ roomId: 201, flags: roomFlags(RONMAR), special: OTHER_HOUSE_ID }),
  hall: makeRoom({ roomId: 100 }),
}

export interface HouseHarness {
  readonly deps: HouseHandlerDeps
  readonly directory: HouseDirectory
  readonly registry: LiveCharacterRegistry
  readonly saveInvites: Mock<HouseInviteStore['saveInvites']>
  readonly logger: { readonly error: Mock }
  readonly invite: (target: string, characterId?: string, id?: string) => unknown
  readonly moveTo: (characterId: string, room: keyof typeof ROOMS) => void
  /** 운영 CLI가 바꾼 거주자를 주기 읽기로 반영한다. */
  readonly reassign: (characterId: string, houseId: number | null) => Promise<void>
  /** 다음 저장 한 번을 붙잡고, 끝내거나 실패시키는 함수를 돌려준다. */
  readonly holdSave: () => { readonly release: () => void; readonly fail: (err: Error) => void }
  /** 보낸 이벤트 전부(스키마 검증 포함), 받은 사람과 함께. */
  readonly sent: () => ReadonlyArray<readonly [string, ServerEvent]>
}

export async function setupHouse(
  invites: Readonly<Record<number, readonly string[]>> = {},
): Promise<HouseHarness> {
  const registry = createLiveCharacterRegistry()
  for (const [id, name] of Object.entries(NAMES)) {
    registry.register({ character: makeCharacter({ _id: id, name }), inventory: [] })
  }
  const places = new Map<string, keyof typeof ROOMS>()
  let residents: readonly HouseResident[] = [
    { characterId: OWNER, houseId: HOUSE_ID, since: AT },
    { characterId: SPOUSE, houseId: HOUSE_ID, since: AT },
    { characterId: NEIGHBOR, houseId: OTHER_HOUSE_ID, since: AT },
  ]
  const clock = new FakeClock()
  const directory = createHouseDirectory({
    loadResidents: () => Promise.resolve(residents),
    loadInvites: () =>
      Promise.resolve(
        Object.entries(invites).map(([houseId, names]) => ({
          houseId: Number(houseId),
          names,
          updatedAt: AT,
        })),
      ),
    clock,
  })
  await directory.start((error) => {
    throw error
  })

  const saveInvites = vi.fn<HouseInviteStore['saveInvites']>(() => Promise.resolve())
  const sendToCharacter = vi.fn<HouseHandlerDeps['sendToCharacter']>()
  const logger = { error: vi.fn() }
  const deps = assembleHouseDeps(
    {
      liveRegistry: registry,
      resolveRoom: (id) => ROOMS[places.get(id) ?? 'home'],
      sendToCharacter,
      logger,
    },
    directory,
    { saveInvites },
  )
  if (deps === undefined) throw new Error('초대 묶음이 없다')
  const handler = createHouseInviteHandler(deps)

  return {
    deps,
    directory,
    registry,
    saveInvites,
    logger,
    invite: (target, characterId = OWNER, id = 'm1') =>
      handler({ type: 'house:invite', target, id }, { accountId: 'acc-1', characterId }),
    moveTo: (characterId, room) => {
      places.set(characterId, room)
    },
    reassign: async (characterId, houseId) => {
      const others = residents.filter((resident) => resident.characterId !== characterId)
      residents = houseId === null ? others : [...others, { characterId, houseId, since: AT }]
      clock.tick()
      await settle()
    },
    holdSave: () => {
      let release = (): void => undefined
      let fail = (_err: Error): void => undefined
      const saved = new Promise<void>((resolve, reject) => {
        release = resolve
        fail = reject
      })
      saveInvites.mockImplementationOnce(() => saved)
      return { release, fail }
    },
    sent: () => {
      const calls = sendToCharacter.mock.calls
      for (const [, event] of calls) expect(serverEventSchema.safeParse(event).success).toBe(true)
      return calls
    },
  }
}

export const changed = (name: string, change: 'first' | 'added' | 'removed'): ServerEvent => ({
  type: 'house:inviteChanged',
  name,
  change,
})
