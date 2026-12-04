import type { ServerEvent } from 'shared'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import { notifyContributors } from './notifyContributors.js'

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
    notifyContributors(deps, ['actor', 'a'], 'actor')
    expect(deps.sendToCharacter).toHaveBeenCalledTimes(1)
    expect(deps.sendToCharacter).toHaveBeenCalledWith(
      'a',
      characterStatsEvent(deps.liveRegistry.get('a')!.character),
    )
  })

  it('미등록 id는 건너뛴다', () => {
    const deps = setup()
    notifyContributors(deps, ['ghost', 'b'], 'actor')
    expect(deps.sendToCharacter).toHaveBeenCalledTimes(1)
    expect(deps.sendToCharacter.mock.calls[0]?.[0]).toBe('b')
    expect(deps.sendToCharacter).not.toHaveBeenCalledWith('ghost', expect.anything())
  })

  it('수령자당 character:stats를 1회씩 보낸다', () => {
    const deps = setup()
    notifyContributors(deps, ['a', 'b'], 'actor')
    expect(deps.sendToCharacter).toHaveBeenCalledTimes(2)
    expect(deps.sendToCharacter.mock.calls.map((c) => c[0])).toEqual(['a', 'b'])
    for (const call of deps.sendToCharacter.mock.calls) {
      expect(call[1].type).toBe('character:stats')
    }
  })
})
