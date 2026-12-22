// 끈 채널 목록 저장 테스트(chat-channel-stream-filter 스펙 §3.4·§3.9).
import fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'

import { loadHiddenChannels, saveHiddenChannels } from './channelFilterStorage'
import { CHAT_STREAM_CHANNELS, type ChatStreamChannel } from './streamChannel'

const KEY = 'muhan:eventLog:hiddenChannels:v1'
const CHANNEL_IDS = CHAT_STREAM_CHANNELS.map(({ id }) => id)

/** Map으로 흉내 낸 저장소. initial을 주면 저장 키에 그 문자열이 들어 있다. */
function fakeStorage(initial?: string) {
  const values = new Map<string, string>(initial === undefined ? [] : [[KEY, initial]])
  return {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      values.set(key, value)
    }),
  }
}

describe('saveHiddenChannels', () => {
  it('끈 채널만 {"hidden":[…]} 형식으로 Set 순회 순서대로 쓴다', () => {
    const storage = fakeStorage()
    saveHiddenChannels(storage, new Set<ChatStreamChannel>(['cheer', 'broadcast']))
    expect(storage.setItem.mock.calls).toEqual([[KEY, '{"hidden":["cheer","broadcast"]}']])
  })

  it('setItem이 던져도 예외가 새지 않는다', () => {
    const setItem = vi.fn(() => {
      throw new Error('QuotaExceededError')
    })
    expect(() => saveHiddenChannels({ setItem }, new Set(['say']))).not.toThrow()
    expect(setItem).toHaveBeenCalledOnce()
  })
})

describe('loadHiddenChannels', () => {
  it.each<{ name: string; hidden: ChatStreamChannel[] }>([
    { name: '일부', hidden: ['broadcast', 'cheer'] },
    { name: '없음', hidden: [] },
    { name: '전부', hidden: CHANNEL_IDS },
  ])('저장한 끈 채널을 그대로 읽는다 — $name', ({ hidden }) => {
    const storage = fakeStorage()
    saveHiddenChannels(storage, new Set(hidden))
    expect([...loadHiddenChannels(storage)]).toEqual(hidden)
  })

  it.each<{ name: string; raw: string | undefined }>([
    { name: '키 없음', raw: undefined },
    { name: '빈 문자열', raw: '' },
    { name: '깨진 JSON', raw: '{' },
    { name: '문자열 "null"', raw: 'null' },
    { name: '객체가 아닌 값', raw: '1' },
    { name: '최상위 배열', raw: '["say"]' },
    { name: 'hidden 없음', raw: '{}' },
    { name: '배열이 아닌 hidden', raw: '{"hidden":"x"}' },
    { name: '문자열이 아닌 요소', raw: '{"hidden":[1]}' },
    { name: '문자열과 다른 타입이 섞인 요소', raw: '{"hidden":["say",1]}' },
  ])('정의에 맞지 않는 값은 빈 집합이다 — $name', ({ raw }) => {
    expect(loadHiddenChannels(fakeStorage(raw))).toEqual(new Set())
  })

  it('getItem이 던지면 빈 집합이다', () => {
    const getItem = () => {
      throw new Error('SecurityError')
    }
    expect(loadHiddenChannels({ getItem })).toEqual(new Set())
  })

  it('알 수 없는 채널 이름은 버리고 중복은 하나로 줄인다', () => {
    // 'game'은 채널이지만 끌 수 없으므로 알 수 없는 이름과 똑같이 버린다.
    const storage = fakeStorage('{"hidden":["say","gang","game","say","tell"]}')
    expect([...loadHiddenChannels(storage)]).toEqual(['say', 'tell'])
  })

  it('어떤 문자열이 들어 있어도 던지지 않고 알려진 채널의 부분집합을 돌려준다', () => {
    // 임의 문자열은 거의 파싱에서 걸리므로 형식이 맞는 값도 섞어 채널 거르기까지 닿게 한다.
    const wellFormed = fc
      .array(fc.oneof(fc.string(), fc.constantFrom(...CHANNEL_IDS)))
      .map((hidden) => JSON.stringify({ hidden }))
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.json(), wellFormed), (raw) => {
        const loaded = [...loadHiddenChannels(fakeStorage(raw))]
        expect(CHANNEL_IDS).toEqual(expect.arrayContaining(loaded))
      }),
    )
  })
})
