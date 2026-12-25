import { resolveHpMax, resolveMpMax, type ServerEvent } from 'shared'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import { notifyContributors } from './notifyContributors.js'

/** 통지 시점 틱 — `character:stats` 유효 최대치 판정 기준. */
const NOW = 5000

function setup() {
  const liveRegistry = createLiveCharacterRegistry()
  const sendToCharacter = vi.fn<(characterId: string, event: ServerEvent) => void>()
  for (const id of ['actor', 'a', 'b']) {
    liveRegistry.register({ character: makeCharacter({ _id: id }), inventory: [] })
  }
  return { liveRegistry, sendToCharacter }
}

describe('notifyContributors', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('actor 본인은 제외하고 나머지 수령자에게만 보낸다', () => {
    const deps = setup()
    notifyContributors(deps, { awardedIds: ['actor', 'a'], quests: [] }, 'actor', NOW)
    expect(deps.sendToCharacter).toHaveBeenCalledTimes(1)
    expect(deps.sendToCharacter).toHaveBeenCalledWith(
      'a',
      characterStatsEvent(deps.liveRegistry.get('a')!.character, NOW),
    )
  })

  it('미등록 id는 건너뛴다', () => {
    const deps = setup()
    notifyContributors(deps, { awardedIds: ['ghost', 'b'], quests: [] }, 'actor', NOW)
    expect(deps.sendToCharacter).toHaveBeenCalledTimes(1)
    expect(deps.sendToCharacter.mock.calls[0]?.[0]).toBe('b')
    expect(deps.sendToCharacter).not.toHaveBeenCalledWith('ghost', expect.anything())
  })

  it('수령자당 character:stats를 1회씩 보낸다', () => {
    const deps = setup()
    notifyContributors(deps, { awardedIds: ['a', 'b'], quests: [] }, 'actor', NOW)
    expect(deps.sendToCharacter).toHaveBeenCalledTimes(2)
    expect(deps.sendToCharacter.mock.calls.map((c) => c[0])).toEqual(['a', 'b'])
    for (const call of deps.sendToCharacter.mock.calls) {
      expect(call[1].type).toBe('character:stats')
    }
  })

  it('통지 시점 now로 활성 잠력격발 유효 최대치(+100)를 싣는다', () => {
    const deps = setup()
    const base = makeCharacter({ _id: 'a', upDmg: { until: NOW, readyAt: NOW + 1080 } })
    deps.liveRegistry.register({ character: base, inventory: [] })

    notifyContributors(deps, { awardedIds: ['a'], quests: [] }, 'actor', NOW)

    const event = deps.sendToCharacter.mock.calls[0]?.[1]
    expect(event).toEqual(characterStatsEvent(base, NOW))
    expect(event).toMatchObject({
      hpMax: resolveHpMax(base) + 100,
      mpMax: resolveMpMax(base) + 100,
    })
  })

  it('임무를 받은 사람에게만 스탯 바로 뒤에 임무 이벤트를 보낸다', () => {
    const deps = setup()
    const quests = [{ characterId: 'a', outcome: { kind: 'completed', experience: 500 } } as const]

    notifyContributors(deps, { awardedIds: ['actor', 'a', 'b'], quests }, 'actor', NOW)

    expect(deps.sendToCharacter.mock.calls.map(([id, event]) => [id, event.type])).toEqual([
      ['a', 'character:stats'],
      ['a', 'quest:completed'],
      ['b', 'character:stats'],
    ])
    expect(deps.sendToCharacter.mock.calls[1]?.[1]).toEqual({
      type: 'quest:completed',
      source: 'kill',
      experience: 500,
    })
  })

  it('행위자가 받은 임무는 보내지 않는다(응답이 싣는다)', () => {
    const deps = setup()
    const quests = [{ characterId: 'actor', outcome: { kind: 'alreadyCompleted' } } as const]

    notifyContributors(deps, { awardedIds: ['actor', 'a'], quests }, 'actor', NOW)

    expect(deps.sendToCharacter.mock.calls.map(([id, event]) => [id, event.type])).toEqual([
      ['a', 'character:stats'],
    ])
  })
})
