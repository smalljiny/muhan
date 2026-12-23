import { describe, expect, it, vi } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import { createFakeFamilyStore, makeFamily } from '../family/fakeFamilyStore.testutil.js'
import type { Family, FamilyMembership } from '../repo/familyRepository.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry, type LiveCharacter } from '../world/liveCharacterRegistry.js'
import { withFamilyEntry } from './familyEntryWiring.js'
import { holdOnce, membershipOf } from './handlers/family.testutil.js'
import { settle } from './handlers/mail.testutil.js'
import { withEntryWirings } from './liveWorldEntryWiring.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'

/**
 * 접속 소속 정리(family-guild-membership 스펙 §3.4, 원본 `player.c:69-82`) — 새 배치 뒤 소속 문서로 캐릭터
 * 거울을 다시 맞춘다. rebind와 이미 끝난 배치의 결과는 적용하지 않는다.
 */

const live = (overrides: Partial<Character> = {}): LiveCharacter => ({
  character: makeCharacter({ _id: 'n', name: '나그네', ...overrides }),
  inventory: [],
})
const MIRRORED = { family: { id: 1 } }

interface SetupOptions {
  readonly families?: readonly Family[]
  readonly memberships?: readonly FamilyMembership[]
  readonly present?: readonly LiveCharacter[]
  readonly withStore?: boolean
}

/** 진짜 레지스트리 위의 가짜 라이브 월드 묶음 — 내부 `place`는 등록한다. */
function setup(options: SetupOptions = {}) {
  const { families = [makeFamily()], memberships = [], present = [], withStore = true } = options
  const fake = createFakeFamilyStore({ families, memberships })
  const liveRegistry = createLiveCharacterRegistry()
  for (const entry of present) liveRegistry.register(entry)
  const sent: { id: string; event: ServerEvent }[] = []
  const markCharacterDirty = vi.fn()
  const logger = { error: vi.fn(), warn: vi.fn() }
  const innerPlace = vi.fn((entry: LiveCharacter) => {
    const existing = liveRegistry.get(entry.character._id)
    if (existing !== undefined) return existing
    liveRegistry.register(entry)
    return entry
  })
  const wiring = {
    liveWorldBinding: {
      entry: { hydrate: vi.fn(), place: innerPlace, release: vi.fn() },
      resolveRoom: vi.fn(),
    },
    lifecyclePort: { onSessionEnd: vi.fn() },
    castDeps: {
      liveRegistry,
      markCharacterDirty,
      logger,
      sendToCharacter: (id: string, event: ServerEvent) => void sent.push({ id, event }),
    },
    ...(withStore ? { familyStore: fake.store } : {}),
  } as unknown as LiveWorldWiring
  const wrapped = withFamilyEntry(wiring)
  return {
    ...fake,
    wiring,
    wrapped,
    liveRegistry,
    markCharacterDirty,
    logger,
    innerPlace,
    sent,
    place: (entry: LiveCharacter) => wrapped.liveWorldBinding.entry.place(entry),
    familyNow: () => liveRegistry.get('n')?.character.family ?? null,
  }
}

describe('withFamilyEntry', () => {
  it('패거리 저장소가 없으면 같은 참조를 돌려준다', () => {
    const s = setup({ withStore: false })

    expect(s.wrapped).toBe(s.wiring)
  })

  it('place 밖 필드는 같은 참조로 둔다', () => {
    const { wiring, wrapped } = setup()
    const { entry } = wiring.liveWorldBinding

    expect(wrapped.liveWorldBinding.entry.hydrate).toBe(entry.hydrate)
    expect(wrapped.liveWorldBinding.entry.release).toBe(entry.release)
    expect(wrapped.liveWorldBinding.resolveRoom).toBe(wiring.liveWorldBinding.resolveRoom)
    expect(wrapped.lifecyclePort).toBe(wiring.lifecyclePort)
    expect(wrapped.castDeps).toBe(wiring.castDeps)
  })

  it('추방돼 소속 행이 없으면 배치 뒤 거울을 끄고 한 번 마킹한다', async () => {
    const s = setup()
    const newcomer = live(MIRRORED)

    expect(s.place(newcomer)).toBe(newcomer)
    expect(s.familyNow()).toEqual({ id: 1 })
    await settle()

    expect(s.familyNow()).toBeNull()
    expect(s.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(s.markCharacterDirty).toHaveBeenCalledWith('n', s.liveRegistry.get('n')?.character)
  })

  it('해체된 패거리면 거울을 끄고 소속 행을 지운다', async () => {
    const s = setup({
      families: [makeFamily({ dissolved: true })],
      memberships: [membershipOf('n')],
    })
    s.place(live(MIRRORED))
    await settle()

    expect(s.familyNow()).toBeNull()
    expect(s.memberships.size).toBe(0)
  })

  it('운영자가 넣은 두목 행이 있으면 거울을 켠다', async () => {
    const s = setup({
      families: [makeFamily({ bossName: '나그네' })],
      memberships: [membershipOf('n')],
    })
    s.place(live())
    await settle()

    expect(s.familyNow()).toEqual({ id: 1 })
  })

  it('이미 있던 캐릭터의 배치(rebind)는 저장소를 읽지 않는다', async () => {
    const s = setup({ present: [live(MIRRORED)] })
    s.place(live())
    await settle()

    expect(s.calls).toEqual([])
    expect(s.familyNow()).toEqual({ id: 1 })
  })

  it('읽는 동안 나가면 적용하지 않는다', async () => {
    const s = setup()
    s.place(live(MIRRORED))
    s.liveRegistry.remove('n')
    await settle()

    expect(s.liveRegistry.has('n')).toBe(false)
    expect(s.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('읽는 동안 다시 배치되면 옛 배치의 결과를 적용하지 않는다', async () => {
    const s = setup({ memberships: [membershipOf('n')] })
    const release = holdOnce(s.store, 'getFamily')
    s.place(live())
    await settle()
    s.liveRegistry.remove('n')
    // 그 사이 추방돼 새 배치의 정리는 거울을 끈 채로 둔다.
    s.memberships.delete('n')
    s.place(live())
    await settle()
    release()
    await settle()

    expect(s.familyNow()).toBeNull()
    expect(s.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('해체 문서를 읽는 동안 다시 배치되면 옛 배치는 그 사이 생긴 소속 행을 지우지 않는다', async () => {
    const s = setup({
      families: [makeFamily({ dissolved: true })],
      memberships: [membershipOf('n')],
    })
    const release = holdOnce(s.store, 'getFamily')
    s.place(live(MIRRORED))
    await settle()
    s.liveRegistry.remove('n')
    // 그 사이 같은 번호로 새 패거리가 생기고 다시 가입했다.
    const rejoined = membershipOf('n', 'member', 1, 2)
    s.families.set(1, makeFamily({ name: '새벽' }))
    s.memberships.set('n', rejoined)
    s.place(live(MIRRORED))
    await settle()
    release()
    await settle()

    expect(s.memberships.get('n')).toEqual(rejoined)
    expect(s.familyNow()).toEqual({ id: 1 })
  })

  it('조회가 실패하면 로그 1건만 남기고 배치는 그대로다', async () => {
    const s = setup()
    const err = new Error('db down')
    vi.spyOn(s.store, 'findMembership').mockRejectedValueOnce(err)
    const newcomer = live(MIRRORED)

    expect(s.place(newcomer)).toBe(newcomer)
    await settle()

    expect(s.liveRegistry.get('n')).toBe(newcomer)
    expect(s.logger.error).toHaveBeenCalledTimes(1)
    expect(s.logger.error).toHaveBeenCalledWith({ err, characterId: 'n' }, expect.any(String))
  })

  it('내부 place가 던지면 그대로 전파하고 읽지 않는다', () => {
    const s = setup()
    s.innerPlace.mockImplementation(() => {
      throw new Error('place boom')
    })

    expect(() => s.place(live())).toThrow('place boom')
    expect(s.calls).toEqual([])
  })
})

describe('withEntryWirings 조립', () => {
  it('입장 공지를 배치 안에서 보낸 뒤 소속을 정리한다', async () => {
    const watcher: LiveCharacter = {
      character: makeCharacter({ _id: 'w', name: '파수꾼' }),
      inventory: [],
    }
    const s = setup({ present: [watcher] })
    withEntryWirings(s.wiring).liveWorldBinding.entry.place(live(MIRRORED))

    expect(s.sent).toMatchObject([{ id: 'w', event: { type: 'chat:notice' } }])
    expect(s.familyNow()).toEqual({ id: 1 })
    await settle()
    expect(s.sent).toHaveLength(1)
    expect(s.familyNow()).toBeNull()
  })
})
