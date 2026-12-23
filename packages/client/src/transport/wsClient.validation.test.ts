// WsClient 송수신 검증 — 송신 프레임 검증, sendEcho, 수신 프레임 검증.
import { describe, it, expect } from 'vitest'
import { makeHarness, sentFrames } from '../test/wsHarness.testutil.js'

describe('WsClient send validation', () => {
  it('sends a valid ClientCommand', () => {
    const { client, last } = makeHarness()
    client.connect()
    last().fireOpen()
    const ok = client.send({ type: 'session:selectCharacter', characterId: 'c1' })
    expect(ok).toBe(true)
    expect(sentFrames(last())).toContainEqual({
      type: 'session:selectCharacter',
      characterId: 'c1',
    })
  })

  it('blocks an invalid ClientCommand before sending and records an error', () => {
    const { client, last } = makeHarness()
    client.connect()
    last().fireOpen()
    // characterId min(1) 위반 — 빈 문자열
    const ok = client.send({ type: 'session:selectCharacter', characterId: '' })
    expect(ok).toBe(false)
    expect(last().sent).toHaveLength(0)
    expect(client.getSnapshot().errors.some((e) => e.kind === 'send-validation')).toBe(true)
  })
})

describe('WsClient sendEcho', () => {
  it('assembles and sends a debug:echo command', () => {
    const { client, last } = makeHarness()
    client.connect()
    last().fireOpen()
    expect(client.sendEcho('hello')).toBe(true)
    expect(sentFrames(last())).toContainEqual({ type: 'debug:echo', text: 'hello' })
  })

  it('blocks an empty echo (freeText min 1) and records an error', () => {
    const { client, last } = makeHarness()
    client.connect()
    last().fireOpen()
    expect(client.sendEcho('')).toBe(false)
    expect(last().sent).toHaveLength(0)
    expect(client.getSnapshot().errors.some((e) => e.kind === 'send-validation')).toBe(true)
  })
})

describe('WsClient receive validation', () => {
  it('records valid ServerEvents into the event stream', () => {
    const { client, last } = makeHarness()
    client.connect()
    last().fireOpen()
    last().emit({ type: 'debug:echo:result', text: 'pong' })
    expect(client.getSnapshot().events.map((e) => e.event)).toContainEqual({
      type: 'debug:echo:result',
      text: 'pong',
    })
  })

  it('rejects an invalid ServerEvent and records a receive-validation error', () => {
    const { client, last } = makeHarness()
    client.connect()
    last().fireOpen()
    last().emitRaw(JSON.stringify({ type: 'not:a:real:event', foo: 1 }))
    expect(client.getSnapshot().errors.some((e) => e.kind === 'receive-validation')).toBe(true)
    expect(client.getSnapshot().events).toHaveLength(0)
  })

  it('records a parse error on non-JSON frames', () => {
    const { client, last } = makeHarness()
    client.connect()
    last().fireOpen()
    last().emitRaw('}{ not json')
    expect(client.getSnapshot().errors.some((e) => e.kind === 'parse')).toBe(true)
  })

  it('records a parse error on non-string frame data', () => {
    const { client, last } = makeHarness()
    client.connect()
    last().fireOpen()
    last().emitRaw(42)
    expect(client.getSnapshot().errors.some((e) => e.kind === 'parse')).toBe(true)
  })
})
