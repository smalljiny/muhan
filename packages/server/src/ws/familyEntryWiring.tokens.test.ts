import { describe, expect, it, vi } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import {
  createFakeFamilyStore,
  makeFamily,
  type FakeFamilyStoreOptions,
} from '../family/fakeFamilyStore.testutil.js'
import type { FamilyStore } from '../family/familyStore.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry, type LiveCharacter } from '../world/liveCharacterRegistry.js'
import { withFamilyEntry } from './familyEntryWiring.js'
import { holdOnce, membershipOf } from './handlers/family.testutil.js'
import { settle } from './handlers/mail.testutil.js'
import type { LiveWorldWiring } from './liveWorldWiring.js'
import { createPlacementTokens } from './placementTokens.js'

/**
 * 접속 패거리 정리와 공지가 끝난 뒤 접속 표시가 남지 않는지 본다(family-entry-tokens 스펙 §3.1). 무엇을 정리하고
 * 보내는지는 `familyEntryWiring.test.ts`와 `familyEntryWiring.news.test.ts`가 본다.
 */

const NEWS = ['첫 줄', '둘째 줄']
const SHOWN = { type: 'family:newsShown', lines: NEWS }
const CLEANUP_FAILED = '접속 소속 정리 실패'
const NEWS_FAILED = '접속 패거리 공지 실패'

/** 진짜 레지스트리와 진짜 토큰 표 위의 묶음. 따로 적지 않으면 공지가 있는 패거리 1의 패거리원이다. */
function setup(options: FakeFamilyStoreOptions = {}) {
  const fake = createFakeFamilyStore({
    families: [makeFamily()],
    memberships: [membershipOf('n')],
    news: { 1: NEWS },
    ...options,
  })
  const liveRegistry = createLiveCharacterRegistry()
  const sent: ServerEvent[] = []
  const sendToCharacter = vi.fn((_id: string, event: ServerEvent) => void sent.push(event))
  const markCharacterDirty = vi.fn()
  const logger = { error: vi.fn(), warn: vi.fn() }
  const innerPlace = vi.fn((entry: LiveCharacter): LiveCharacter => {
    const existing = liveRegistry.get(entry.character._id)
    if (existing !== undefined) return existing
    liveRegistry.register(entry)
    return entry
  })
  const wiring = {
    liveWorldBinding: { entry: { place: innerPlace } },
    castDeps: { liveRegistry, markCharacterDirty, logger, sendToCharacter },
    familyStore: fake.store,
  } as unknown as LiveWorldWiring

  const placements = createPlacementTokens()
  const begin = vi.spyOn(placements, 'begin')
  const { entry } = withFamilyEntry(wiring, placements).liveWorldBinding
  return {
    ...fake,
    placements,
    begin,
    innerPlace,
    sent,
    sendToCharacter,
    markCharacterDirty,
    logger,
    enter: (family: Character['family'] = { id: 1 }): void => {
      entry.place({ character: makeCharacter({ _id: 'n', name: '나그네', family }), inventory: [] })
    },
    leave: (): void => {
      liveRegistry.remove('n')
    },
    familyNow: () => liveRegistry.get('n')?.character.family ?? null,
    loggedMessages: () => logger.error.mock.calls.map(([, message]: unknown[]) => message),
  }
}

/** 다음 공지 읽기 하나를 돌려준 함수를 부를 때까지 붙잡는다. */
function holdNews(store: FamilyStore): () => void {
  const original = store.readNews
  let release = (): void => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  vi.spyOn(store, 'readNews').mockImplementationOnce(async (familyId) => {
    const lines = await original(familyId)
    await gate
    return lines
  })
  return release
}

describe('withFamilyEntry — 소속 정리가 끝나면 항목을 지운다', () => {
  it.each<[string, FakeFamilyStoreOptions]>([
    ['무소속', { memberships: [] }],
    ['신청자', { memberships: [membershipOf('n', 'applicant')] }],
    ['해체된 패거리의 패거리원', { families: [makeFamily({ dissolved: true })] }],
  ])('패거리원이 아님: %s', async (_name, options) => {
    const s = setup(options)
    s.enter()
    expect(s.calls.map(({ method }) => method)).toEqual(['findMembership'])
    expect(s.placements.size()).toBe(1)
    await settle()

    expect(s.familyNow()).toBeNull()
    expect(s.sent).toEqual([])
    expect(s.store.tracker.unverifiedIds()).toEqual([])
    expect(s.placements.size()).toBe(0)
  })

  it('정리가 실패함', async () => {
    const s = setup()
    vi.spyOn(s.store, 'findMembership').mockRejectedValueOnce(new Error('db down'))
    s.enter()
    expect(s.placements.size()).toBe(1)
    await settle()

    expect(s.loggedMessages()).toEqual([CLEANUP_FAILED])
    expect(s.store.tracker.unverifiedIds()).toEqual(['n'])
    expect(s.placements.size()).toBe(0)
  })

  it('정리가 실패하고 오류 기록도 던짐', async () => {
    const s = setup()
    vi.spyOn(s.store, 'findMembership').mockRejectedValueOnce(new Error('db down'))
    s.logger.error.mockImplementation(() => {
      throw new Error('log boom')
    })
    s.enter()
    expect(s.placements.size()).toBe(1)
    await settle()

    expect(s.logger.error).toHaveBeenCalledTimes(1)
    expect(s.placements.size()).toBe(0)
  })

  it('정리 중에 나감', async () => {
    const s = setup()
    const release = holdOnce(s.store, 'getFamily')
    s.enter()
    await settle()
    s.leave()
    expect(s.placements.size()).toBe(1)
    release()
    await settle()

    expect(s.sent).toEqual([])
    expect(s.logger.error).not.toHaveBeenCalled()
    expect(s.placements.size()).toBe(0)
  })
})

describe('withFamilyEntry — 패거리원은 공지까지 끝나야 항목을 지운다', () => {
  it('공지를 읽는 동안 항목이 남고, 보낸 뒤 없어진다', async () => {
    const s = setup()
    const release = holdNews(s.store)
    s.enter(null)
    await settle()
    // 소속 정리는 이미 끝났다.
    expect(s.familyNow()).toEqual({ id: 1 })
    expect(s.store.tracker.unverifiedIds()).toEqual([])
    expect(s.placements.size()).toBe(1)
    release()
    await settle()

    expect(s.sent).toEqual([SHOWN])
    expect(s.placements.size()).toBe(0)
  })

  it('보낼 공지가 없음', async () => {
    const s = setup({ news: {} })
    s.enter()
    expect(s.placements.size()).toBe(1)
    await settle()

    expect(s.sent).toEqual([])
    expect(s.placements.size()).toBe(0)
  })

  it('공지 읽기가 거부됨', async () => {
    const s = setup()
    vi.spyOn(s.store, 'readNews').mockRejectedValueOnce(new Error('db down'))
    s.enter()
    expect(s.placements.size()).toBe(1)
    await settle()

    expect(s.loggedMessages()).toEqual([NEWS_FAILED])
    expect(s.placements.size()).toBe(0)
  })

  it('공지 보내기가 던짐', async () => {
    const s = setup()
    s.sendToCharacter.mockImplementationOnce(() => {
      throw new Error('send boom')
    })
    s.enter()
    expect(s.placements.size()).toBe(1)
    await settle()

    expect(s.sendToCharacter).toHaveBeenCalledTimes(1)
    expect(s.loggedMessages()).toEqual([NEWS_FAILED])
    expect(s.placements.size()).toBe(0)
  })
})

describe('withFamilyEntry — 끝나기 전에 나갔다 다시 들어옴', () => {
  /** 두 접속이 모두 같은 단계에 붙잡힌 상태. 다음 붙잡기는 앞 접속이 제 몫을 쓴 뒤에 건다. */
  async function reentered(hold: (store: FamilyStore) => () => void) {
    const s = setup()
    const releaseOld = hold(s.store)
    s.enter()
    await settle()
    s.leave()
    const releaseNew = hold(s.store)
    s.enter()
    await settle()
    expect(s.begin).toHaveBeenCalledTimes(2)
    expect(s.sent).toEqual([])
    expect(s.placements.size()).toBe(1)
    return { ...s, releaseOld, releaseNew }
  }

  describe.each<[string, (store: FamilyStore) => () => void]>([
    ['소속 정리', (store) => holdOnce(store, 'getFamily')],
    ['공지 읽기', holdNews],
  ])('%s 중', (_stage, hold) => {
    it('앞 접속이 먼저 끝나면 새 접속의 항목이 남고, 새 접속이 공지를 한 번 보낸 뒤 없어진다', async () => {
      const s = await reentered(hold)
      s.releaseOld()
      await settle()
      expect(s.sent).toEqual([])
      expect(s.placements.size()).toBe(1)

      s.releaseNew()
      await settle()
      expect(s.sent).toEqual([SHOWN])
      expect(s.placements.size()).toBe(0)
    })

    it('새 접속이 먼저 끝나면 공지를 한 번 보내고, 앞 접속은 다시 보내지 않는다', async () => {
      const s = await reentered(hold)
      s.releaseNew()
      await settle()
      expect(s.sent).toEqual([SHOWN])
      expect(s.placements.size()).toBe(0)

      s.releaseOld()
      await settle()
      expect(s.sent).toEqual([SHOWN])
      expect(s.placements.size()).toBe(0)
    })
  })

  it('새 접속의 일이 끝나 항목이 없어진 뒤 풀린 앞 접속의 정리는 거울도 공지도 건드리지 않는다', async () => {
    const s = setup()
    const releaseOld = holdOnce(s.store, 'getFamily')
    s.enter(null)
    await settle()
    s.leave()
    // 앞 접속은 패거리원으로 읽었고 새 접속은 무소속이다. 운영 CLI처럼 저장소 밖에서 지워 소속 판이 오르지
    // 않으므로, 앞 접속의 결과를 막는 것은 접속 표시뿐이다.
    s.memberships.delete('n')
    s.enter(null)
    await settle()
    expect(s.begin).toHaveBeenCalledTimes(2)
    expect(s.placements.size()).toBe(0)

    releaseOld()
    await settle()
    expect(s.store.tracker.revisionOf('n')).toBe(0)
    expect(s.familyNow()).toBeNull()
    expect(s.markCharacterDirty).not.toHaveBeenCalled()
    expect(s.sent).toEqual([])
    expect(s.placements.size()).toBe(0)
  })

  it('항목이 없어진 뒤 또 들어와도 오래 걸린 첫 접속은 그 접속의 몫으로 보내지 않는다', async () => {
    const s = await reentered(holdNews)
    s.releaseNew()
    await settle()
    s.leave()
    const releaseLast = holdNews(s.store)
    s.enter()
    await settle()

    s.releaseOld()
    await settle()
    expect(s.sent).toEqual([SHOWN])
    expect(s.placements.size()).toBe(1)

    releaseLast()
    await settle()
    expect(s.sent).toEqual([SHOWN, SHOWN])
    expect(s.placements.size()).toBe(0)
  })
})

describe('withFamilyEntry — 항목을 만들지 않는 배치', () => {
  it('내부 place가 던지면 항목은 생기지 않고 미확인 표시는 남는다', () => {
    const s = setup()
    s.innerPlace.mockImplementation(() => {
      throw new Error('place boom')
    })

    expect(() => s.enter()).toThrow('place boom')
    expect(s.begin).not.toHaveBeenCalled()
    expect(s.placements.size()).toBe(0)
    expect(s.store.tracker.unverifiedIds()).toEqual(['n'])
  })

  it('정리 중의 재연결은 토큰을 새로 만들지 않는다', async () => {
    const s = setup()
    s.enter()
    s.enter()
    expect(s.begin).toHaveBeenCalledTimes(1)
    await settle()

    expect(s.sent).toEqual([SHOWN])
    expect(s.placements.size()).toBe(0)
  })
})
