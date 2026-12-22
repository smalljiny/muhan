import { describe, expect, it, vi } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import {
  createFakeFamilyStore,
  makeFamily,
  type FakeFamilyStoreOptions,
} from '../family/fakeFamilyStore.testutil.js'
import type { FamilyStore } from '../family/familyStore.js'
import type { FamilyMembership } from '../repo/familyRepository.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry, type LiveCharacter } from '../world/liveCharacterRegistry.js'
import { withFamilyEntry } from './familyEntryWiring.js'
import { membershipOf } from './handlers/family.testutil.js'
import { settle } from './handlers/mail.testutil.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'

/**
 * 접속 패거리 공지(family-talk-news 스펙 §3.3·D10, 원본 `player.c:234-241`) — 새 배치의 소속 정리가 끝난
 * 패거리원에게 한 번 보낸다. 읽는 사이 나가거나 패거리를 떠난 사람에게는 보내지 않는다.
 */

const live = (overrides: Partial<Character> = {}): LiveCharacter => ({
  character: makeCharacter({ _id: 'n', name: '나그네', family: { id: 1 }, ...overrides }),
  inventory: [],
})
const NEWS = { 1: ['첫 줄', '', '셋째 줄'], 2: ['남의 공지'] }
const SHOWN = { id: 'n', event: { type: 'family:newsShown', lines: NEWS[1] } }
const CLEANUP_FAILED = '접속 소속 정리 실패'
const NEWS_FAILED = '접속 패거리 공지 실패'

interface SetupOptions extends FakeFamilyStoreOptions {
  readonly present?: readonly LiveCharacter[]
}

/** 진짜 레지스트리 위의 가짜 라이브 월드 묶음. 따로 적지 않으면 공지가 있는 패거리 1의 패거리원이다. */
function setup({ present = [], ...options }: SetupOptions = {}) {
  const fake = createFakeFamilyStore({
    families: [makeFamily(), makeFamily({ id: 2, name: '무영', bossName: '나래' })],
    memberships: [membershipOf('n')],
    news: NEWS,
    ...options,
  })
  const liveRegistry = createLiveCharacterRegistry()
  for (const entry of present) liveRegistry.register(entry)
  const sent: { id: string; event: ServerEvent }[] = []
  const sendToCharacter = vi.fn((id: string, event: ServerEvent) => void sent.push({ id, event }))
  const logger = { error: vi.fn(), warn: vi.fn() }
  const innerPlace = (entry: LiveCharacter): LiveCharacter => {
    const existing = liveRegistry.get(entry.character._id)
    if (existing !== undefined) return existing
    liveRegistry.register(entry)
    return entry
  }
  const wiring = {
    liveWorldBinding: { entry: { place: innerPlace } },
    castDeps: { liveRegistry, markCharacterDirty: vi.fn(), logger, sendToCharacter },
    familyStore: fake.store,
  } as unknown as LiveWorldWiring
  const { entry } = withFamilyEntry(wiring).liveWorldBinding
  return {
    ...fake,
    liveRegistry,
    sent,
    sendToCharacter,
    logger,
    place: (newcomer: LiveCharacter) => entry.place(newcomer),
    newsReads: () => fake.calls.filter(({ method }) => method === 'readNews'),
  }
}

/** 첫 공지 읽기를 붙잡는다. `release`는 읽은 값이 돌아가고 그 뒤 처리까지 끝난 다음에 풀린다. */
function holdNews(store: FamilyStore) {
  const original = store.readNews
  let open = (): void => undefined
  const gate = new Promise<void>((resolve) => (open = resolve))
  const spy = vi.spyOn(store, 'readNews').mockImplementationOnce(async (familyId) => {
    const lines = await original(familyId)
    await gate
    return lines
  })
  return async (): Promise<void> => {
    open()
    expect(await spy.mock.results[0]?.value).toEqual(NEWS[1])
    await settle()
  }
}

describe('withFamilyEntry 접속 공지', () => {
  it('패거리원에게 공지를 한 번 보낸다', async () => {
    const s = setup()
    s.place(live())
    expect(s.sent).toEqual([])
    await settle()

    expect(s.sent).toEqual([SHOWN])
    expect(s.logger.error).not.toHaveBeenCalled()
  })

  it('접속 정리로 거울이 켜진 사람도 받는다', async () => {
    const s = setup()
    s.place(live({ family: null }))
    await settle()

    expect(s.sent).toEqual([SHOWN])
  })

  it('금지 문자가 든 저장 줄은 지워서 보낸다', async () => {
    const s = setup({ news: { 1: ['가\u202E나'] } })
    s.place(live())
    await settle()

    expect(s.sent).toEqual([{ id: 'n', event: { type: 'family:newsShown', lines: ['가나'] } }])
  })

  it('자기 패거리의 공지가 없으면 보내지 않는다', async () => {
    const s = setup({ news: { 2: NEWS[2] } })
    s.place(live())
    await settle()

    expect(s.newsReads()).toEqual([{ method: 'readNews', args: [1] }])
    expect(s.sent).toEqual([])
  })

  it.each<[string, SetupOptions, Partial<Character>]>([
    ['신청자', { memberships: [membershipOf('n', 'applicant')] }, { family: null }],
    ['무소속', { memberships: [] }, { family: null }],
    ['접속 사이 추방된 사람', { memberships: [] }, {}],
    ['접속 사이 해체된 패거리원', { families: [makeFamily({ dissolved: true })] }, {}],
    ['재연결한 패거리원', { present: [live()] }, {}],
  ])('%s의 배치는 공지를 읽지 않는다', async (_name, options, character) => {
    const s = setup(options)
    s.place(live(character))
    await settle()

    expect(s.newsReads()).toEqual([])
    expect(s.sent).toEqual([])
  })

  it('읽는 동안 나가면 보내지 않는다', async () => {
    const s = setup()
    const release = holdNews(s.store)
    s.place(live())
    await settle()
    s.liveRegistry.remove('n')
    await release()

    expect(s.sent).toEqual([])
    expect(s.logger.error).not.toHaveBeenCalled()
  })

  it('읽는 동안 다시 배치되면 새 배치만 한 번 보낸다', async () => {
    const s = setup()
    const release = holdNews(s.store)
    s.place(live())
    await settle()
    s.liveRegistry.remove('n')
    s.place(live())
    await settle()
    expect(s.sent).toEqual([SHOWN])
    await release()

    expect(s.newsReads()).toHaveLength(2)
    expect(s.sent).toEqual([SHOWN])
  })

  it.each([
    ['추방되면', null],
    ['다른 패거리로 옮기면', { id: 2 }],
  ])('읽는 동안 %s 보내지 않는다', async (_name, family) => {
    const s = setup()
    const release = holdNews(s.store)
    s.place(live())
    await settle()
    s.liveRegistry.register(live({ family }))
    await release()

    expect(s.sent).toEqual([])
  })

  // 거울이 이미 꺼져 있으면 추방·허가 되돌리기가 거울에 흔적을 남기지 않는다(null → null).
  it.each<[string, FamilyMembership[]]>([
    ['추방되면', []],
    ['허가가 되돌려지면', [membershipOf('n', 'applicant')]],
  ])('거울이 꺼진 채 접속해 정리하는 동안 %s 거울도 공지도 없다', async (_name, rows) => {
    const s = setup()
    const original = s.store.getFamily
    let open = (): void => undefined
    const gate = new Promise<void>((resolve) => (open = resolve))
    vi.spyOn(s.store, 'getFamily').mockImplementationOnce(async (id) => {
      await gate
      return original(id)
    })
    s.place(live({ family: null }))
    await settle()
    s.memberships.delete('n')
    for (const row of rows) s.memberships.set(row.characterId, row)
    open()
    await settle()

    expect(s.liveRegistry.get('n')?.character.family).toBeNull()
    expect(s.newsReads()).toEqual([])
    expect(s.sent).toEqual([])
  })

  it('소속 행이 없는 틈에 읽었어도 탈퇴가 되돌려지면 거울이 켜진 채 공지를 받는다', async () => {
    const s = setup({ memberships: [] })
    const original = s.store.findMembership
    vi.spyOn(s.store, 'findMembership').mockImplementationOnce(async (characterId) => {
      const row = await original(characterId)
      s.memberships.set('n', membershipOf('n'))
      return row
    })
    s.place(live())
    await settle()

    expect(s.liveRegistry.get('n')?.character.family).toEqual({ id: 1 })
    expect(s.sent).toEqual([SHOWN])
  })

  it('공지를 읽지 못하면 공지 실패만 한 번 기록하고 배치는 그대로다', async () => {
    const s = setup()
    const err = new Error('db down')
    vi.spyOn(s.store, 'readNews').mockRejectedValueOnce(err)
    const newcomer = live()

    expect(s.place(newcomer)).toBe(newcomer)
    await settle()

    expect(s.liveRegistry.get('n')).toBe(newcomer)
    expect(s.sent).toEqual([])
    expect(s.logger.error.mock.calls).toEqual([[{ err, characterId: 'n' }, NEWS_FAILED]])
  })

  it('송신이 던져도 공지 실패만 한 번 기록하고 본문을 싣지 않는다', async () => {
    const s = setup()
    const err = new Error('send boom')
    s.sendToCharacter.mockImplementationOnce(() => {
      throw err
    })
    s.place(live())
    await settle()

    expect(s.logger.error.mock.calls).toEqual([[{ err, characterId: 'n' }, NEWS_FAILED]])
  })

  it('소속 정리가 실패하면 정리 실패만 한 번 기록하고 공지를 읽지 않는다', async () => {
    const s = setup()
    const err = new Error('db down')
    vi.spyOn(s.store, 'findMembership').mockRejectedValueOnce(err)
    s.place(live())
    await settle()

    expect(s.logger.error.mock.calls).toEqual([[{ err, characterId: 'n' }, CLEANUP_FAILED]])
    expect(s.newsReads()).toEqual([])
  })
})
