import { PROTOCOL_VERSION, type ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { connectedHarness, sentFrames } from '../test/wsHarness.testutil'

// 한 번에 만드는 명령과 이름을 거부한 까닭(character-create-screen 스펙 §3.4).

const REQUEST = {
  name: '한별',
  gender: 2,
  class: 4,
  race: 5,
  stats: [12, 10, 12, 10, 10],
  weapon: 2,
  alignment: 1,
} as const
const TAKEN: ServerEvent = { type: 'session:nameRejected', reason: 'taken' }
const HELLO: ServerEvent = { type: 'system:hello', protocolVersion: PROTOCOL_VERSION }
const PROMPT: ServerEvent = {
  type: 'session:prompt',
  promptId: 'session:select-character',
  kind: 'selectCharacter',
}

function selectingHarness() {
  const { client, last } = connectedHarness()
  const select = () => {
    last().emit(HELLO)
    last().emit({ type: 'session:characterList', characters: [] })
    last().emit(PROMPT)
  }
  select()
  const session = () => client.getSnapshot().session
  const create = () => client.createCharacter({ ...REQUEST, stats: [...REQUEST.stats] })
  return { client, last, session, create, select }
}

describe('WsClient 만들기', () => {
  it('고른 것을 한 명령으로 보내고 답을 기다린다', () => {
    const { last, session, create } = selectingHarness()

    expect(create()).toBe(true)

    expect(sentFrames(last())).toContainEqual({ type: 'session:createCharacter', ...REQUEST })
    expect(session().awaitingReply).toBe(true)
  })

  it('이름을 거부하면 그만 기다리고, 같은 까닭이어도 거부마다 새 값이다', () => {
    const { last, session, create } = selectingHarness()
    expect(session().nameRejection).toBeNull()
    create()

    last().emit(TAKEN)
    const first = session().nameRejection
    last().emit(TAKEN)

    expect(session().awaitingReply).toBe(false)
    expect(first).toEqual({ reason: 'taken' })
    expect(session().nameRejection).toEqual(first)
    expect(session().nameRejection).not.toBe(first)
  })

  it('다시 보내면 앞의 까닭을 지우고, 보내지 못했으면 남긴다', () => {
    const { last, session, create } = selectingHarness()
    create()
    last().emit(TAKEN)
    last().readyState = 0
    expect(create()).toBe(false)
    expect(session().nameRejection).toEqual({ reason: 'taken' })

    last().readyState = 1
    create()

    expect(session().nameRejection).toBeNull()
  })

  it.each(['session:entered', 'session:resumed'] as const)(
    '%s 뒤에는 까닭이 없고, 늦게 온 까닭도 두지 않는다',
    (type) => {
      const { last, session, create } = selectingHarness()
      create()
      last().emit(TAKEN)

      last().emit({ type, characterId: 'c1' })
      expect(session().nameRejection).toBeNull()

      last().emit(TAKEN)
      expect(session().nameRejection).toBeNull()
    },
  )

  it('다시 연결해도 까닭은 남는다', () => {
    const { client, last, session, create, select } = selectingHarness()
    create()
    last().emit(TAKEN)

    client.reconnect()
    select()

    expect(session().nameRejection).toEqual({ reason: 'taken' })
  })
})
