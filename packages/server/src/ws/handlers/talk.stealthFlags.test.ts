import { afterEach, describe, expect, it, vi } from 'vitest'
import { SPELL_NO, type Character } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { F_ISSET, PHIDDN } from '../../world/hexFlags.js'
import type { ReleaseStealth } from '../stealthRelease.js'
import { ACTOR_ID, NOW, OBSERVER_ID } from './itemHandler.testutil.js'
import { ask, heardBy, observed, replied, said, setupTalk } from './talk.testutil.js'

/**
 * talk:ask 핸들러 — 은신 해제 뒤 행위자 플래그 재합성(monster-talk-cast 스펙 D14). 실제 합성 함수를 spy로 감싸
 * 어떤 문서로 몇 번 합성했는지 본다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const compose = vi.mocked(composeCharacterFlags)
const HIDDEN: Partial<Character> = { hidden: { until: NOW + 1000 } }

/** 숨은 행위자가 사회 행동 키워드로 묻는다. `releaseStealth`를 주면 해제 헬퍼를 바꿔 끼운다. */
function askHidden(releaseStealth?: ReleaseStealth) {
  const h = setupTalk({ character: HIDDEN })
  const before = h.registry.get(ACTOR_ID)
  const now = vi.fn(() => NOW)
  compose.mockClear()
  const events = h.fire(
    ask('사랑'),
    releaseStealth === undefined ? { now } : { now, releaseStealth },
  )
  return { ...h, before, now, events }
}

/** n번째 합성 결과에 은신 비트가 있는지. */
function hiddenBits(): boolean[] {
  return compose.mock.results.map(({ value }) => F_ISSET(String(value), PHIDDN))
}

describe('createTalkHandler — 은신 해제 뒤 플래그 재합성', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('해제된 엔트리를 받으면 그 문서로 한 번 더 합성하고 은신 비트가 없다', () => {
    const h = askHidden()
    const released = h.registry.get(ACTOR_ID)

    expect(released?.character.hidden).toBeNull()
    expect(compose).toHaveBeenCalledTimes(2)
    expect(compose.mock.calls[0]?.[0]).toBe(h.before?.character)
    expect(compose.mock.calls[1]?.[0]).toBe(released?.character)
    expect(compose.mock.calls.map(([, now]) => now)).toEqual([NOW, NOW])
    expect(hiddenBits()).toEqual([true, false])
  })

  it('releaseStealth가 undefined면 처음 합성한 플래그를 그대로 쓴다', () => {
    const h = askHidden(() => undefined)

    expect(compose).toHaveBeenCalledTimes(1)
    expect(compose.mock.calls[0]?.[0]).toBe(h.before?.character)
  })

  it('숨지 않은 행위자는 해제 헬퍼가 같은 엔트리를 돌려주므로 한 번만 합성한다', () => {
    const h = setupTalk()
    compose.mockClear()
    h.fire(ask('사랑'))

    expect(compose).toHaveBeenCalledTimes(1)
  })

  it('이후 판정은 다시 합성한 플래그를 본다 — 해제된 문서가 투명이면 대상을 못 본다', () => {
    const h = setupTalk({ character: HIDDEN })
    const live = h.registry.get(ACTOR_ID)
    if (live === undefined) throw new Error('행위자 라이브 엔트리가 없다')
    const buffs = { [String(SPELL_NO.SINVIS)]: { until: NOW + 100 } }
    const invisible = { ...live, character: { ...live.character, hidden: null, buffs } }

    expect(h.fire(ask('사랑'), { releaseStealth: () => invisible })).toMatchObject([
      { action: { kind: 'social', perspective: 'observer' } },
    ])
  })

  it.each<{ name: string; releaseStealth?: ReleaseStealth }>([
    { name: '해제된 엔트리' },
    { name: 'undefined', releaseStealth: () => undefined },
  ])('$name — 시각은 한 번만 읽고 사회 행동 응답이 그대로다', ({ releaseStealth }) => {
    const h = askHidden(releaseStealth)

    expect(h.now).toHaveBeenCalledTimes(1)
    expect(h.events).toEqual([
      replied(said('사랑'), { kind: 'social', verb: '뽀뽀', perspective: 'target' }),
    ])
    expect(heardBy(h, OBSERVER_ID)).toEqual([
      observed('사랑', said('사랑'), { kind: 'social', verb: '뽀뽀', targeted: true }),
    ])
  })
})
