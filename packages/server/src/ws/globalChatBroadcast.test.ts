import { describe, expect, it, vi } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { broadcastGlobalChat, type GlobalChatEvent } from './globalChatBroadcast.js'

/**
 * 전역 채널 fan-out(스펙 §3.4 8, D2·D8) — 라이브 접속자 전원에게 수신 필터(잡담 `noBroadcast`, 환호 `noCheer`)를
 * 적용해 보낸다. 발화자도 필터를 통과하면 받는다. 화자 이름은 가리지 않는다. 수신자 하나의 송신 예외는 로그
 * 1건 뒤 다음 수신자로 잇는다.
 */

const SPEAKER = 'char-speaker'

function setup(characters: readonly Character[], failOn?: string) {
  const liveRegistry = createLiveCharacterRegistry()
  for (const character of characters) liveRegistry.register({ character, inventory: [] })
  const received: string[] = []
  const sendToCharacter = vi.fn((characterId: string, _event: ServerEvent) => {
    if (characterId === failOn) throw new Error('socket boom')
    received.push(characterId)
  })
  const logger = { error: vi.fn() }
  return { deps: { liveRegistry, sendToCharacter, logger }, received, sendToCharacter, logger }
}

const said = (channel: GlobalChatEvent['channel']): GlobalChatEvent => ({
  type: 'chat:said',
  channel,
  speakerCharacterId: SPEAKER,
  speakerName: '말하미',
  text: '안녕',
})

const ch = (id: string, over: Partial<Character> = {}) => makeCharacter({ _id: id, ...over })

describe('broadcastGlobalChat', () => {
  it('잡담은 noBroadcast 캐릭터를 빼고 발화자 포함 나머지 전원에게 보낸다', () => {
    const { deps, received } = setup([
      ch(SPEAKER),
      ch('char-b'),
      ch('char-deaf', { noBroadcast: true }),
      ch('char-nocheer', { noCheer: true }),
    ])
    broadcastGlobalChat(deps, said('broadcast'))
    expect(received).toEqual([SPEAKER, 'char-b', 'char-nocheer'])
  })

  it('환호는 noCheer 캐릭터를 빼고 noBroadcast는 영향이 없다', () => {
    const { deps, received } = setup([
      ch(SPEAKER),
      ch('char-deaf', { noBroadcast: true }),
      ch('char-nocheer', { noCheer: true }),
    ])
    broadcastGlobalChat(deps, said('cheer'))
    expect(received).toEqual([SPEAKER, 'char-deaf'])
  })

  it('noBroadcast인 발화자 본인은 자기 잡담을 받지 않는다', () => {
    const { deps, received } = setup([ch(SPEAKER, { noBroadcast: true }), ch('char-b')])
    broadcastGlobalChat(deps, said('broadcast'))
    expect(received).toEqual(['char-b'])
  })

  it('수신자 하나의 송신이 던지면 logger.error 1회 뒤 나머지 수신자는 받는다', () => {
    const { deps, received, logger } = setup(
      [ch('char-a'), ch('char-boom'), ch('char-c')],
      'char-boom',
    )
    expect(() => broadcastGlobalChat(deps, said('broadcast'))).not.toThrow()
    expect(received).toEqual(['char-a', 'char-c'])
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error.mock.calls[0]?.[0]).toMatchObject({ characterId: 'char-boom' })
  })

  it('로거마저 던져도 fan-out은 끝까지 간다', () => {
    const { deps, received, logger } = setup([ch('char-boom'), ch('char-c')], 'char-boom')
    logger.error.mockImplementation(() => {
      throw new Error('log boom')
    })
    expect(() => broadcastGlobalChat(deps, said('broadcast'))).not.toThrow()
    expect(received).toEqual(['char-c'])
  })

  it('화자 이름을 가리지 않는다 — 모든 수신자가 같은 이벤트(이름 그대로)를 받는다', () => {
    const { deps, sendToCharacter } = setup([ch(SPEAKER), ch('char-b'), ch('char-c')])
    const event = said('broadcast')
    broadcastGlobalChat(deps, event)
    expect(sendToCharacter.mock.calls.map(([, e]) => e)).toEqual([event, event, event])
    for (const [, e] of sendToCharacter.mock.calls) {
      expect(e).toMatchObject({ speakerCharacterId: SPEAKER, speakerName: '말하미' })
    }
  })
})
