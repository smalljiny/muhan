import { PROTOCOL_VERSION, type ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { connectedHarness } from '../test/wsHarness.testutil.js'

/** 선택 화면은 캐릭터 목록만으로 열린다. */

const HELLO: ServerEvent = { type: 'system:hello', protocolVersion: PROTOCOL_VERSION }
const LIST: ServerEvent = { type: 'session:characterList', characters: [] }
const REJECTED: ServerEvent = { type: 'error', code: 'rule_rejected', message: '거부' }

function harness() {
  const h = connectedHarness()
  const session = () => h.client.getSnapshot().session
  /** 끊고 다시 이어 협상을 시작한다. */
  const reconnect = () => {
    h.client.reconnect()
    h.last().fireOpen()
    h.last().emit(HELLO)
  }
  h.last().emit(HELLO)
  return { ...h, session, reconnect }
}

describe('선택 단계', () => {
  it('목록을 받으면 선택 단계다', () => {
    const t = harness()

    t.last().emit(LIST)

    expect(t.session().phase).toBe('selecting')
  })

  it.each(['session:entered', 'session:resumed'] as const)(
    '%s 뒤에 다시 연결해 목록을 받으면 선택 단계다',
    (type) => {
      const t = harness()
      t.last().emit({ type, characterId: 'c1' })

      t.reconnect()
      t.last().emit(LIST)

      expect(t.session().phase).toBe('selecting')
    },
  )

  it.each([
    ['session:entered', 'entered'],
    ['session:resumed', 'resumed'],
  ] as const)('%s로 게임에 들어간 뒤의 목록은 단계를 바꾸지 않는다', (type, phase) => {
    const t = harness()
    t.last().emit({ type, characterId: 'c1' })

    t.last().emit(LIST)

    expect(t.session().phase).toBe(phase)
  })
})

describe('선택 단계를 열 때의 오류', () => {
  it('앞 연결에 남은 일시 오류를 지운다', () => {
    const t = harness()
    t.last().emit(LIST)
    t.last().emit(REJECTED)

    t.reconnect()
    expect(t.session().lastError).not.toBeNull()
    t.last().emit(LIST)

    expect(t.session().lastError).toBeNull()
  })

  it('이미 선택 단계면 지우지 않는다', () => {
    const t = harness()
    t.last().emit(LIST)
    t.last().emit(REJECTED)

    t.last().emit(LIST)

    expect(t.session().lastError).toEqual({ code: 'rule_rejected', message: '거부' })
  })
})
