// WsClient.holdNotice — 성공 이벤트로 지우지 않는 로컬 알림의 수명(queue-full-notice 스펙 §3.1).
// 표의 줄마다 이 알림과 보통의 일시 오류를 함께 본다.
import { PROTOCOL_VERSION } from 'shared'
import { describe, expect, it, vi } from 'vitest'

import { SERVER_EVENT_SAMPLES, SERVER_EVENT_TYPES } from '../test/serverEventSamples.testutil.js'
import { connectedHarness } from '../test/wsHarness.testutil.js'
import { clearsTransientErrorOn } from './errorLifetime.js'

const NOTICE = '기다리는 명령이 너무 많습니다.'
const REJECTION = '그런 물건이 없습니다.'

type Harness = ReturnType<typeof connectedHarness>

const lastError = (h: Harness) => h.client.getSnapshot().session.lastError

function heldHarness(): Harness {
  const h = connectedHarness()
  h.client.holdNotice(NOTICE)
  expect(lastError(h)).toMatchObject({ code: 'rule_rejected', message: NOTICE })
  return h
}

function rejectedHarness(): Harness {
  const h = connectedHarness()
  h.last().emit({ type: 'error', code: 'rule_rejected', message: REJECTION })
  expect(lastError(h)).toEqual({ code: 'rule_rejected', message: REJECTION })
  return h
}

const ENTRY_TYPES = ['session:entered', 'session:resumed'] as const
const isEntryType = (type: string) => ENTRY_TYPES.some((entry) => entry === type)

/** 보통의 일시 오류를 지우는 이벤트 가운데 세션에 새로 들어간 것을 뺀 전부. */
const SUCCESS_TYPES = SERVER_EVENT_TYPES.filter(
  (type) => clearsTransientErrorOn(SERVER_EVENT_SAMPLES[type]) && !isEntryType(type),
)

describe('성공 이벤트', () => {
  it('대상 이벤트에 방 이동·버리기 성공·이름 거부가 들어 있다', () => {
    expect(SUCCESS_TYPES).toEqual(
      expect.arrayContaining(['world:room', 'item:dropped', 'session:nameRejected']),
    )
  })

  it.each(SUCCESS_TYPES)('%s: 알림은 남고 보통의 오류는 지워진다', (type) => {
    const held = heldHarness()
    const rejected = rejectedHarness()

    held.last().emit(SERVER_EVENT_SAMPLES[type])
    rejected.last().emit(SERVER_EVENT_SAMPLES[type])

    const { events, mapState } = held.client.getSnapshot()
    // 지역 지도는 로그에 적지 않는다.
    if (type === 'map:result') expect(mapState.map).not.toBeNull()
    else expect(events.at(-1)?.event.type).toBe(type)
    expect(lastError(held)?.message).toBe(NOTICE)
    expect(lastError(rejected)).toBeNull()
  })
})

describe('닫기', () => {
  it.each([
    ['알림', heldHarness],
    ['보통의 오류', rejectedHarness],
  ])('%s: 지운다', (_name, make) => {
    const h = make()
    h.client.dismissError()
    expect(lastError(h)).toBeNull()
  })
})

describe('대기열이 새 줄을 받음(clearHeldNotice)', () => {
  it('알림을 지우고 통지한다', () => {
    const h = heldHarness()
    const listener = vi.fn()
    h.client.subscribe(listener)
    h.client.clearHeldNotice()
    expect(lastError(h)).toBeNull()
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it.each(['rule_rejected', 'unauthorized', null] as const)(
    '걸린 오류가 %s이면 그대로 두고 통지하지 않는다',
    (code) => {
      const h = connectedHarness()
      if (code !== null) h.last().emit({ type: 'error', code, message: REJECTION })
      const before = h.client.getSnapshot()
      const listener = vi.fn()
      h.client.subscribe(listener)
      h.client.clearHeldNotice()
      expect(h.client.getSnapshot()).toBe(before)
      expect(listener).not.toHaveBeenCalled()
    },
  )
})

describe('새 오류', () => {
  const NEW_ERRORS: readonly [string, (h: Harness) => void][] = [
    [
      '서버 거부',
      (h) => h.last().emit({ type: 'error', code: 'rule_rejected', message: '새 거부' }),
    ],
    ['로컬 거부', (h) => h.client.rejectLocally('새 거부')],
  ]

  it.each(NEW_ERRORS)('%s: 알림도 보통의 오류도 새 오류로 바뀐다', (_name, raise) => {
    for (const h of [heldHarness(), rejectedHarness()]) {
      raise(h)
      expect(lastError(h)).toEqual({ code: 'rule_rejected', message: '새 거부' })
    }
  })

  it.each(NEW_ERRORS)('%s로 바뀐 뒤에는 새 줄로 남고 성공 이벤트로 지워진다', (_name, raise) => {
    const h = heldHarness()
    raise(h)
    h.client.clearHeldNotice()
    expect(lastError(h)?.message).toBe('새 거부')
    h.last().emit(SERVER_EVENT_SAMPLES['item:dropped'])
    expect(lastError(h)).toBeNull()
  })
})

describe('또 넘침', () => {
  it.each([
    ['알림이 걸려 있으면 같은 알림이 남는다', heldHarness],
    ['보통의 오류는 알림으로 바뀐다', rejectedHarness],
  ])('%s', (_name, make) => {
    const h = make()
    h.client.holdNotice(NOTICE)
    expect(lastError(h)).toMatchObject({ code: 'rule_rejected', message: NOTICE })
    h.last().emit(SERVER_EVENT_SAMPLES['item:dropped'])
    expect(lastError(h)?.message).toBe(NOTICE)
  })
})

describe('권한 오류가 걸려 있을 때', () => {
  it.each(['unauthorized', 'forbidden'] as const)(
    '%s: 알림으로도 보통의 오류로도 덮이지 않는다',
    (code) => {
      const h = connectedHarness()
      h.last().emit({ type: 'error', code, message: '권한 없음' })
      h.client.holdNotice(NOTICE)
      expect(lastError(h)).toEqual({ code, message: '권한 없음' })
      h.client.rejectLocally(REJECTION)
      expect(lastError(h)).toEqual({ code, message: '권한 없음' })
    },
  )
})

describe('세션에 새로 들어감', () => {
  it.each(ENTRY_TYPES)('%s: 알림도 보통의 오류도 지운다', (type) => {
    for (const h of [heldHarness(), rejectedHarness()]) {
      h.last().emit(SERVER_EVENT_SAMPLES[type])
      expect(lastError(h)).toBeNull()
    }
  })

  // 연결을 끊었다 다시 이어 캐릭터를 고르는 화면까지 간다.
  function reconnectToSelect(h: Harness): void {
    h.client.reconnect()
    expect(h.created).toHaveLength(2)
    h.last().fireOpen()
    h.last().emit({ type: 'system:hello', protocolVersion: PROTOCOL_VERSION })
    h.last().emit({ type: 'session:characterList', characters: [] })
    expect(h.client.getSnapshot().session.phase).toBe('selecting')
  }

  it.each(ENTRY_TYPES)('다시 연결하면 알림은 선택 화면에 남고 %s로 지워진다', (type) => {
    const h = heldHarness()
    reconnectToSelect(h)
    expect(lastError(h)?.message).toBe(NOTICE)
    h.last().emit(SERVER_EVENT_SAMPLES[type])
    expect(lastError(h)).toBeNull()
  })

  it('다시 연결하면 보통의 오류는 선택 화면이 열릴 때 지워진다', () => {
    const h = rejectedHarness()
    reconnectToSelect(h)
    expect(lastError(h)).toBeNull()
  })

  it('다시 연결한 뒤 캐릭터를 고르는 동안에도 알림을 닫을 수 있다', () => {
    const h = heldHarness()
    reconnectToSelect(h)
    expect(lastError(h)?.message).toBe(NOTICE)
    h.client.dismissError()
    expect(lastError(h)).toBeNull()
  })
})
