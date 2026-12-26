import { describe, expect, it } from 'vitest'
import type { ServerEvent } from 'shared'

import { connectedHarness, sentFrames } from '../test/wsHarness.testutil'

// 캐릭터를 고르고 지우는 명령의 답을 기다리는지(character-create-screen 스펙 §3.4).

const ERROR = { type: 'error', code: 'rule_rejected', message: '안 됩니다.' } as const

function awaitingHarness() {
  const { client, last } = connectedHarness()
  const awaiting = () => client.getSnapshot().session.awaitingReply
  return { client, last, awaiting }
}

describe('WsClient 답 기다리기', () => {
  it('deleteCharacter는 확인하는 글을 다듬지 않고 보낸다', () => {
    const { client, last } = awaitingHarness()

    expect(client.deleteCharacter('c1', '찐짜로 ')).toBe(true)

    expect(sentFrames(last())).toContainEqual({
      type: 'session:deleteCharacter',
      characterId: 'c1',
      confirm: '찐짜로 ',
    })
  })

  it('처음에는 기다리지 않고, 들어가기와 삭제와 대답을 보내면 기다린다', () => {
    const { client, last, awaiting } = awaitingHarness()
    expect(awaiting()).toBe(false)

    for (const send of [
      () => client.selectCharacter('c1'),
      () => client.deleteCharacter('c1', '찐짜로'),
      () => client.replyPrompt('session:select-character', 'create'),
    ]) {
      send()
      expect(awaiting()).toBe(true)
      last().emit(ERROR)
      expect(awaiting()).toBe(false)
    }
  })

  it('보내지 못했으면 기다리지 않는다', () => {
    const { client, last, awaiting } = awaitingHarness()
    last().readyState = 0

    expect(client.deleteCharacter('c1', '찐짜로')).toBe(false)

    expect(awaiting()).toBe(false)
  })

  it.each<ServerEvent>([
    { type: 'session:characterList', characters: [] },
    { type: 'session:prompt', promptId: 'create:name', kind: 'createField' },
    { type: 'session:entered', characterId: 'c1' },
    { type: 'session:resumed', characterId: 'c1' },
    ERROR,
    { ...ERROR, correlationId: 'other' },
  ])('$type을(를) 받으면 그만 기다린다', (event) => {
    const { client, last, awaiting } = awaitingHarness()
    client.selectCharacter('c1')

    last().emit(event)

    expect(awaiting()).toBe(false)
  })

  it('답이 아닌 이벤트로는 계속 기다린다', () => {
    const { client, last, awaiting } = awaitingHarness()
    client.selectCharacter('c1')

    last().emit({ type: 'debug:echo:result', text: '퐁' })

    expect(awaiting()).toBe(true)
  })

  it('연결이 끊기거나 스스로 끊으면 그만 기다린다', () => {
    const { client, last, awaiting } = awaitingHarness()
    client.selectCharacter('c1')
    last().close()
    expect(awaiting()).toBe(false)

    client.connect()
    client.selectCharacter('c1')
    client.reconnect()
    expect(awaiting()).toBe(false)
  })
})
