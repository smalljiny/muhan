import { render } from '@testing-library/react'
import { useLayoutEffect, useSyncExternalStore } from 'react'
import type { AliasEntry, ServerEvent } from 'shared/protocol'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LoggedEvent } from '../transport/wsClient'
import { ALIAS_SEGMENT_INTERVAL_MS } from './commandQueue'
import { useCommandQueue } from './useCommandQueue'
import { useComposer } from './useComposer'

// 쓰기 시작과 줄임말 타이머의 경합(mail-sender-cap 계획 Story 3, 스펙 §3.3) — 허락이 화면에 반영된 직후
// 타이머가 먼저 돌아도 남은 조각이 명령으로 나가지 않는지 실제 실행 결과로 본다.
//
// 관찰 지점: 허락이 담긴 커밋의 layout effect가 예약한 microtask다. 그 커밋과 layout 단계가 부른 동기 렌더는
// 이미 끝났고, React가 다음 매크로태스크로 미룬 렌더는 아직이다. 브라우저 타이머가 끼어들 수 있는 가장 이른
// 때와 같다. act()는 미룬 일까지 흘려보내 이 틈을 없애므로 이벤트를 넣을 때 쓰지 않는다.

const ALIASES: readonly AliasEntry[] = [{ name: 'ㅅ', body: '하나;둘;셋' }]
const UNRELATED: ServerEvent = { type: 'mail:sent' }

// 가짜 시계를 켜기 전에 잡아 둔 실제 타이머 — React가 미룬 일을 흘려보낼 때 쓴다.
const realSetTimeout = globalThis.setTimeout

/** WsClient처럼 이벤트 로그를 새 배열로 바꾸고 구독자에게 알리는 작은 저장소. */
function createEventStore() {
  let events: readonly LoggedEvent[] = []
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => events,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    push: (event: ServerEvent) => {
      events = [...events, { seq: events.length, event }]
      listeners.forEach((listener) => listener())
    },
  }
}

function setup() {
  const log = createEventStore()
  const run = vi.fn<(line: string) => void>()
  const ignore = () => {}
  const ran = () => run.mock.calls.map((call) => call[0])
  let submit: (line: string) => void = ignore
  let onEventsCommit: () => void = ignore

  // App.tsx와 같은 순서와 방식으로 두 훅을 잇는다.
  function Host() {
    const events = useSyncExternalStore(log.subscribe, log.getSnapshot)
    const composer = useComposer({ events, resetKey: 'ready', send: ignore, notice: ignore })
    const submitLine = useCommandQueue({
      aliases: ALIASES,
      active: !composer.active,
      onAccept: ignore,
      onFull: ignore,
      run,
    })
    useLayoutEffect(() => {
      submit = submitLine
    }, [submitLine])
    useLayoutEffect(() => {
      onEventsCommit()
    }, [events])
    return <output>{composer.active ? '쓰는 중' : '명령'}</output>
  }

  const { container } = render(<Host />)

  /** 이벤트를 넣고, 그것이 담긴 커밋 직후의 틈에서 조각 타이머를 돌린 뒤 그때의 화면과 실행 목록을 돌려준다. */
  const pushAndFireTimerInGap = async (event: ServerEvent) => {
    const gap = new Promise<{ screen: string | null; ran: string[] }>((resolve) => {
      onEventsCommit = () => {
        onEventsCommit = ignore
        queueMicrotask(() => {
          const screen = container.textContent
          vi.advanceTimersByTime(ALIAS_SEGMENT_INTERVAL_MS)
          resolve({ screen, ran: ran() })
        })
      }
    })
    log.push(event)
    return gap
  }

  /** React가 미룬 렌더와 effect를 흘려보내고 남은 조각 타이머를 모두 돌린다. */
  const settle = async () => {
    await new Promise((resolve) => realSetTimeout(resolve, 20))
    vi.advanceTimersByTime(ALIAS_SEGMENT_INTERVAL_MS * 5)
  }

  return { ran, submit: (line: string) => submit(line), pushAndFireTimerInGap, settle, container }
}

const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
let previousActEnvironment: boolean | undefined

beforeEach(() => {
  previousActEnvironment = actEnvironment.IS_REACT_ACT_ENVIRONMENT
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = false
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(() => {
  vi.useRealTimers()
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment
})

describe('useComposer + useCommandQueue — 쓰기 시작과 줄임말 타이머의 경합', () => {
  it.each<{ name: string; grant: ServerEvent }>([
    { name: 'mail:composing', grant: { type: 'mail:composing', recipient: '철수' } },
    { name: 'board:composing', grant: { type: 'board:composing' } },
  ])('$name 커밋 직후 타이머가 돌아도 남은 조각을 실행하지 않는다', async ({ grant }) => {
    const { ran, submit, pushAndFireTimerInGap, settle, container } = setup()
    submit('ㅅ')
    expect(ran()).toEqual(['하나'])
    expect(vi.getTimerCount()).toBe(1)

    const gap = await pushAndFireTimerInGap(grant)

    expect(gap).toEqual({ screen: '쓰는 중', ran: ['하나'] })
    await settle()
    expect(container).toHaveTextContent('쓰는 중')
    expect(ran()).toEqual(['하나'])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('허락이 아닌 이벤트의 커밋 직후에는 타이머가 다음 조각을 실행한다', async () => {
    const { ran, submit, pushAndFireTimerInGap, settle, container } = setup()
    submit('ㅅ')

    const gap = await pushAndFireTimerInGap(UNRELATED)

    expect(gap).toEqual({ screen: '명령', ran: ['하나', '둘'] })
    await settle()
    expect(container).toHaveTextContent('명령')
    expect(ran()).toEqual(['하나', '둘', '셋'])
  })

  it('이벤트가 오지 않으면 남은 조각을 모두 실행한다', async () => {
    const { ran, submit, settle } = setup()
    submit('ㅅ')

    await settle()

    expect(ran()).toEqual(['하나', '둘', '셋'])
  })
})
