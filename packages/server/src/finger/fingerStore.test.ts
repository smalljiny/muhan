import { describe, it, expect, vi } from 'vitest'
import { createFingerStore, type FingerProfile } from './fingerStore.js'

/** createFingerStore — 프로필은 캐릭터 저장소로, 최근 편지 시각은 우편 저장소로 넘긴다. */
describe('createFingerStore', () => {
  function setup() {
    const characters = {
      findFingerProfileByName: vi.fn<(name: string) => Promise<FingerProfile | null>>(),
    }
    const mails = { latestSentAt: vi.fn<(recipientId: string) => Promise<number | null>>() }
    return { characters, mails, store: createFingerStore(characters, mails) }
  }

  it('findProfileByName은 이름을 넘기고 결과를 그대로 돌려준다', async () => {
    const { characters, mails, store } = setup()
    const profile: FingerProfile = { _id: 'c1', name: 'Kim', class: 4, race: 2, lastSeenAtMs: 9 }
    characters.findFingerProfileByName.mockResolvedValueOnce(profile).mockResolvedValueOnce(null)

    expect(await store.findProfileByName('kim')).toBe(profile)
    expect(await store.findProfileByName('none')).toBeNull()
    expect(characters.findFingerProfileByName.mock.calls).toEqual([['kim'], ['none']])
    expect(mails.latestSentAt).not.toHaveBeenCalled()
  })

  it('latestMailAt은 받는 사람 id를 넘기고 결과를 그대로 돌려준다', async () => {
    const { characters, mails, store } = setup()
    mails.latestSentAt.mockResolvedValueOnce(0).mockResolvedValueOnce(null)

    expect(await store.latestMailAt('c1')).toBe(0)
    expect(await store.latestMailAt('c2')).toBeNull()
    expect(mails.latestSentAt.mock.calls).toEqual([['c1'], ['c2']])
    expect(characters.findFingerProfileByName).not.toHaveBeenCalled()
  })

  it('저장소 reject를 그대로 전파한다', async () => {
    const { characters, mails, store } = setup()
    const boom = new Error('db down')
    characters.findFingerProfileByName.mockRejectedValue(boom)
    mails.latestSentAt.mockRejectedValue(boom)

    await expect(store.findProfileByName('kim')).rejects.toBe(boom)
    await expect(store.latestMailAt('c1')).rejects.toBe(boom)
  })
})
