// WsClient 송신 반환값 계약과 게임 명령 송신 메서드 테스트.
// true = 검증 통과 + 브라우저 송신 호출이 예외 없이 끝남(서버 도달 아님). OPEN이 아닌 소켓·송신 예외는 false다.
import { describe, it, expect } from 'vitest'
import { makeHarness, sentFrames } from '../test/wsHarness.testutil.js'

const SOCKET_CONNECTING = 0
const SOCKET_CLOSING = 2
const SOCKET_CLOSED = 3

// connect→fireOpen까지 몰아 송신 가능한 하네스를 돌려준다(FakeSocket readyState 기본값은 OPEN).
function openHarness(): ReturnType<typeof makeHarness> {
  const h = makeHarness()
  h.client.connect()
  h.last().fireOpen()
  return h
}

function lastErrorKind(h: ReturnType<typeof makeHarness>): string | undefined {
  const errors = h.client.getSnapshot().errors
  return errors[errors.length - 1]?.kind
}

describe('WsClient send return contract', () => {
  it.each([
    ['CONNECTING', SOCKET_CONNECTING],
    ['CLOSING', SOCKET_CLOSING],
    ['CLOSED', SOCKET_CLOSED],
  ])('returns false, records not-connected and sends nothing when readyState is %s', (_, state) => {
    const h = openHarness()
    h.last().readyState = state
    const ok = h.client.send({ type: 'progress:train' })
    expect(ok).toBe(false)
    expect(lastErrorKind(h)).toBe('not-connected')
    expect(h.last().sent).toEqual([])
  })

  it('returns false and records a socket error when socket.send throws', () => {
    const h = openHarness()
    h.last().sendError = new Error('boom')
    const ok = h.client.send({ type: 'progress:train' })
    expect(ok).toBe(false)
    expect(lastErrorKind(h)).toBe('socket')
    expect(h.last().sent).toEqual([])
  })

  it('records the thrown message in the socket error', () => {
    const h = openHarness()
    h.last().sendError = new Error('boom')
    h.client.send({ type: 'progress:train' })
    const errors = h.client.getSnapshot().errors
    expect(errors[errors.length - 1]).toEqual({ kind: 'socket', message: 'boom' })
  })

  it('records a generic socket error message when a non-Error value is thrown', () => {
    const h = openHarness()
    h.last().send = () => {
      // Error가 아닌 값이 던져지는 경로를 재현하는 것이 이 테스트의 목적이다.
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw 'not an error object'
    }
    const ok = h.client.send({ type: 'progress:train' })
    expect(ok).toBe(false)
    const errors = h.client.getSnapshot().errors
    expect(errors[errors.length - 1]).toEqual({ kind: 'socket', message: 'socket send failed' })
  })

  it('returns true and sends the frame when the socket is OPEN', () => {
    const h = openHarness()
    const ok = h.client.send({ type: 'progress:train' })
    expect(ok).toBe(true)
    expect(sentFrames(h.last())).toEqual([{ type: 'progress:train' }])
  })

  it('applies the same contract to move on a CLOSING socket', () => {
    const h = openHarness()
    h.last().readyState = SOCKET_CLOSING
    expect(h.client.move('북')).toBe(false)
    expect(lastErrorKind(h)).toBe('not-connected')
    expect(h.last().sent).toEqual([])
  })

  it('applies the same contract to selectCharacter on a CLOSING socket', () => {
    const h = openHarness()
    h.last().readyState = SOCKET_CLOSING
    expect(h.client.selectCharacter('c1')).toBe(false)
    expect(lastErrorKind(h)).toBe('not-connected')
    expect(h.last().sent).toEqual([])
  })
})

describe('WsClient game command methods', () => {
  it('attack sends combat:attack with the instanceId', () => {
    const h = openHarness()
    expect(h.client.attack('64:c0')).toBe(true)
    expect(sentFrames(h.last())).toEqual([{ type: 'combat:attack', instanceId: '64:c0' }])
  })

  it('getItem sends item:get with the instanceId', () => {
    const h = openHarness()
    expect(h.client.getItem('64:i1')).toBe(true)
    expect(sentFrames(h.last())).toEqual([{ type: 'item:get', instanceId: '64:i1' }])
  })

  it('dropItem sends item:drop with the objectId', () => {
    const h = openHarness()
    expect(h.client.dropItem('obj-1')).toBe(true)
    expect(sentFrames(h.last())).toEqual([{ type: 'item:drop', objectId: 'obj-1' }])
  })

  it('returns false from dropItem when the socket is not connected', () => {
    const h = openHarness()
    h.last().readyState = SOCKET_CLOSED
    expect(h.client.dropItem('obj-1')).toBe(false)
    expect(lastErrorKind(h)).toBe('not-connected')
    expect(h.last().sent).toEqual([])
  })

  it('cast with a self target sends progress:cast without any target field', () => {
    const h = openHarness()
    expect(h.client.cast('회복', { kind: 'self' })).toBe(true)
    expect(sentFrames(h.last())).toEqual([{ type: 'progress:cast', spell: '회복' }])
  })

  it('cast with a creature target sends the instanceId', () => {
    const h = openHarness()
    expect(h.client.cast('화염', { kind: 'creature', instanceId: '64:c0' })).toBe(true)
    expect(sentFrames(h.last())).toEqual([
      { type: 'progress:cast', spell: '화염', instanceId: '64:c0' },
    ])
  })

  it('cast with a player target sends the characterId', () => {
    const h = openHarness()
    expect(h.client.cast('회복', { kind: 'player', characterId: 'c2' })).toBe(true)
    expect(sentFrames(h.last())).toEqual([
      { type: 'progress:cast', spell: '회복', characterId: 'c2' },
    ])
  })

  it('blocks cast with an empty spell at send validation', () => {
    const h = openHarness()
    expect(h.client.cast('', { kind: 'self' })).toBe(false)
    expect(lastErrorKind(h)).toBe('send-validation')
    expect(h.last().sent).toEqual([])
  })

  it('train sends progress:train', () => {
    const h = openHarness()
    expect(h.client.train()).toBe(true)
    expect(sentFrames(h.last())).toEqual([{ type: 'progress:train' }])
  })

  it('listInventory sends inventory:list', () => {
    const h = openHarness()
    expect(h.client.listInventory()).toBe(true)
    expect(sentFrames(h.last())).toEqual([{ type: 'inventory:list' }])
  })

  it('flee sends combat:flee', () => {
    const h = openHarness()
    expect(h.client.flee()).toBe(true)
    expect(sentFrames(h.last())).toEqual([{ type: 'combat:flee' }])
  })

  it('hide sends world:hide with no arguments', () => {
    const h = openHarness()
    expect(h.client.hide()).toBe(true)
    expect(sentFrames(h.last())).toEqual([{ type: 'world:hide' }])
  })

  it('upDmg sends combat:upDmg with no arguments', () => {
    const h = openHarness()
    expect(h.client.upDmg()).toBe(true)
    expect(sentFrames(h.last())).toEqual([{ type: 'combat:upDmg' }])
  })

  it('setOption sends character:setOption with the value', () => {
    const h = openHarness()
    expect(h.client.setOption('wimpy', 30)).toBe(true)
    expect(sentFrames(h.last())).toEqual([
      { type: 'character:setOption', option: 'wimpy', value: 30 },
    ])
  })

  it('setOption omits the value key when no value is given', () => {
    const h = openHarness()
    expect(h.client.setOption('wimpy')).toBe(true)
    const frames = sentFrames(h.last())
    expect(frames).toEqual([{ type: 'character:setOption', option: 'wimpy' }])
    expect(Object.hasOwn(frames[0] as object, 'value')).toBe(false)
  })

  it('clearOption sends character:clearOption', () => {
    const h = openHarness()
    expect(h.client.clearOption('wimpy')).toBe(true)
    expect(sentFrames(h.last())).toEqual([{ type: 'character:clearOption', option: 'wimpy' }])
  })

  it('returns false from setOption and clearOption when the socket is not connected', () => {
    const h = openHarness()
    h.last().readyState = SOCKET_CLOSED
    expect(h.client.setOption('wimpy', 30)).toBe(false)
    expect(h.client.clearOption('wimpy')).toBe(false)
    expect(lastErrorKind(h)).toBe('not-connected')
    expect(h.last().sent).toEqual([])
  })

  it('say sends chat:message on the say channel', () => {
    const h = openHarness()
    expect(h.client.say('안녕')).toBe(true)
    expect(sentFrames(h.last())).toEqual([{ type: 'chat:message', channel: 'say', text: '안녕' }])
  })

  it('blocks an empty say at send validation', () => {
    const h = openHarness()
    expect(h.client.say('')).toBe(false)
    expect(lastErrorKind(h)).toBe('send-validation')
    expect(h.last().sent).toEqual([])
  })

  it('returns false from a command method when the socket is CLOSING', () => {
    const h = openHarness()
    h.last().readyState = SOCKET_CLOSING
    expect(h.client.attack('64:c0')).toBe(false)
    expect(lastErrorKind(h)).toBe('not-connected')
    expect(h.last().sent).toEqual([])
  })

  it('does not add new keys to the snapshot after sending commands', () => {
    const h = openHarness()
    const before = Object.keys(h.client.getSnapshot()).sort()
    h.client.attack('64:c0')
    h.client.say('안녕')
    expect(Object.keys(h.client.getSnapshot()).sort()).toEqual(before)
  })
})
