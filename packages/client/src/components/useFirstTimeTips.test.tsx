// useFirstTimeTips — 새로 온 이벤트만 한 번씩 판정하고 보인 종류를 기억한다(web-client-first-time-tips 스펙 §3.3).
import { renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import type { ServerEvent } from 'shared/protocol'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SERVER_EVENT_SAMPLES as S } from '../test/serverEventSamples.testutil'
import type { LoggedEvent, TipKind } from '../transport/wsClient'
import type { BrowserStorage } from './browserStorage'
import { TIPS } from './firstTimeTips'
import type { ChatStreamChannel } from './streamChannel'
import { useFirstTimeTips } from './useFirstTimeTips'

const KEY = 'muhan:firstTimeTips:seen:v1'
const FIGHT = S['combat:attacked']
const TELL = S['chat:told']
const MAIL = S['mail:waiting']
const ITEM = S['item:got']
const SILENT = S['world:presence']

const at = (seq: number, event: ServerEvent): LoggedEvent => ({ seq, event })
const hiding = (...channels: ChatStreamChannel[]): ReadonlySet<ChatStreamChannel> =>
  new Set(channels)

function fakeStorage(initial: string | null = null) {
  let value = initial
  return {
    getItem: vi.fn((_key: string) => value),
    setItem: vi.fn((_key: string, next: string) => {
      value = next
    }),
  }
}

interface Props {
  readonly events: readonly LoggedEvent[]
  readonly hidden?: ReadonlySet<ChatStreamChannel>
  readonly touch?: boolean
}

const SHOW_ALL = hiding()

function renderTips(initial: Props, storage?: BrowserStorage, wrapper?: typeof StrictMode) {
  const log = vi.fn<(kind: TipKind, text: string) => void>()
  const view = renderHook(
    ({ events, hidden = SHOW_ALL, touch = false }: Props) =>
      useFirstTimeTips({ events, hidden, touch, log }, storage),
    { initialProps: initial, wrapper },
  )
  return { ...view, log, kinds: () => log.mock.calls.map(([kind]) => kind) }
}

// 전역 셋업의 localStorage.clear()보다 먼저 진짜 저장소로 되돌린다.
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('useFirstTimeTips — 판정', () => {
  it('처음 생긴 일의 종류와 글을 적고 저장한다', () => {
    const storage = fakeStorage()
    const { log, rerender } = renderTips({ events: [] }, storage)
    expect(log).not.toHaveBeenCalled()

    rerender({ events: [at(0, SILENT), at(1, FIGHT)] })

    expect(log.mock.calls).toEqual([['fight', TIPS.fight.text]])
    expect(storage.setItem.mock.calls).toEqual([[KEY, '["fight"]']])
  })

  it('같은 종류가 거듭 오거나 한 번에 여러 이벤트가 와도 종류마다 한 번이다', () => {
    const storage = fakeStorage()
    const first = [at(0, ITEM), at(1, FIGHT), at(2, ITEM), at(3, MAIL)]
    const { kinds, rerender } = renderTips({ events: first }, storage)
    expect(kinds()).toEqual(['item', 'fight', 'mail'])
    expect(storage.setItem).toHaveBeenCalledOnce()

    rerender({ events: [...first, at(5, FIGHT), at(6, ITEM)] })
    expect(kinds()).toHaveLength(3)
    expect(storage.setItem).toHaveBeenCalledOnce()
  })

  it('StrictMode에서도 종류마다 한 번이고 한 번만 저장한다', () => {
    const storage = fakeStorage()
    const events = [at(0, FIGHT)]
    const { kinds, rerender } = renderTips({ events }, storage, StrictMode)
    rerender({ events: [...events, at(2, MAIL)] })

    expect(kinds()).toEqual(['fight', 'mail'])
    expect(storage.setItem).toHaveBeenCalledTimes(2)
  })

  it('기록의 앞이 빠져 길이가 그대로여도 새로 온 이벤트를 판정한다', () => {
    const { kinds, rerender } = renderTips(
      { events: [at(0, SILENT), at(1, SILENT)] },
      fakeStorage(),
    )

    rerender({ events: [at(1, SILENT), at(4, MAIL)] })

    expect(kinds()).toEqual(['mail'])
  })

  it('적는 동안 다시 불려도 두 번 적지 않는다', () => {
    const events = [at(0, FIGHT), at(1, MAIL)]
    const kinds: TipKind[] = []
    const view = renderHook(
      ({ items }: { items: readonly LoggedEvent[] }) =>
        useFirstTimeTips(
          {
            events: items,
            hidden: SHOW_ALL,
            touch: false,
            log: (kind) => {
              kinds.push(kind)
              if (kinds.length < 5) view.rerender({ items: [...items] })
            },
          },
          fakeStorage(),
        ),
      { initialProps: { items: [] as readonly LoggedEvent[] } },
    )

    view.rerender({ items: events })

    expect(kinds).toEqual(['fight', 'mail'])
  })

  it('이야기 채널을 끈 동안 온 이야기는 켠 뒤에도 판정하지 않고, 켠 뒤에 온 이야기에서 적는다', () => {
    const storage = fakeStorage()
    const old = [at(0, TELL)]
    const { kinds, rerender } = renderTips({ events: old, hidden: hiding('tell') }, storage)
    rerender({ events: old, hidden: SHOW_ALL })
    expect(kinds()).toEqual([])
    expect(storage.setItem).not.toHaveBeenCalled()

    rerender({ events: [...old, at(1, TELL)], hidden: SHOW_ALL })
    expect(kinds()).toEqual(['tell'])
  })
})

describe('useFirstTimeTips — 터치 배치', () => {
  it('터치 배치의 글을 적는다', () => {
    const { log } = renderTips({ events: [at(0, FIGHT), at(1, MAIL)], touch: true }, fakeStorage())

    expect(log.mock.calls).toEqual([
      ['fight', TIPS.fight.touchText],
      ['mail', TIPS.mail.touchText],
    ])
  })

  it('배치만 바뀌면 더 적지 않고, 그 뒤에 처음 생긴 일은 바뀐 배치의 글로 적는다', () => {
    const old = [at(0, FIGHT)]
    const { log, rerender } = renderTips({ events: old, touch: true }, fakeStorage())
    const first = ['fight', TIPS.fight.touchText]
    expect(log.mock.calls).toEqual([first])

    rerender({ events: old, touch: false })
    expect(log.mock.calls).toEqual([first])

    rerender({ events: [...old, at(2, MAIL)], touch: false })
    expect(log.mock.calls).toEqual([first, ['mail', TIPS.mail.text]])
  })
})

describe('useFirstTimeTips — 기억', () => {
  it('저장된 종류는 적지 않고, 새로 생긴 종류가 없으면 저장소를 다시 읽지 않는다', () => {
    const storage = fakeStorage('["fight"]')
    const { kinds, rerender } = renderTips({ events: [at(0, FIGHT)] }, storage)
    rerender({ events: [at(0, FIGHT), at(1, FIGHT)] })

    expect(kinds()).toEqual([])
    expect(storage.getItem).toHaveBeenCalledOnce()
  })

  it('다른 창이 먼저 적은 종류를 지우지 않는다', () => {
    const storage = fakeStorage()
    const { rerender } = renderTips({ events: [] }, storage)
    storage.setItem(KEY, '["mail"]')

    rerender({ events: [at(0, FIGHT)] })

    expect(storage.setItem).toHaveBeenLastCalledWith(KEY, '["mail","fight"]')
  })

  it('시작한 뒤 다른 창이 보인 종류는 적지 않고 나머지만 적는다', () => {
    const storage = fakeStorage()
    const { kinds, rerender } = renderTips({ events: [] }, storage)
    storage.setItem(KEY, '["mail"]')

    rerender({ events: [at(0, FIGHT), at(1, MAIL)] })

    expect(kinds()).toEqual(['fight'])
  })

  it('온 종류를 모두 다른 창이 보였으면 적지도 저장하지도 않는다', () => {
    const storage = fakeStorage()
    const { kinds, rerender } = renderTips({ events: [] }, storage)
    storage.setItem(KEY, '["fight","mail"]')
    storage.setItem.mockClear()

    rerender({ events: [at(0, FIGHT), at(1, MAIL)] })

    expect(kinds()).toEqual([])
    expect(storage.setItem).not.toHaveBeenCalled()

    // 적은 것이 없어도 기억한다.
    storage.setItem(KEY, '[]')
    rerender({ events: [at(0, FIGHT), at(1, MAIL), at(2, FIGHT)] })
    expect(kinds()).toEqual([])
  })

  it('다른 창이 보인 종류는 저장소에서 사라져도 기억한다', () => {
    const storage = fakeStorage()
    const { kinds, rerender } = renderTips({ events: [] }, storage)
    storage.setItem(KEY, '["mail","item"]')
    rerender({ events: [at(0, FIGHT)] })
    storage.setItem(KEY, '[]')

    rerender({ events: [at(0, FIGHT), at(2, ITEM)] })

    expect(kinds()).toEqual(['fight'])
  })

  it('저장소를 주입하지 않으면 localStorage에 남아 다시 마운트해도 적지 않는다', () => {
    const first = renderTips({ events: [at(0, FIGHT)] })
    expect(first.kinds()).toEqual(['fight'])
    first.unmount()

    expect(localStorage.getItem(KEY)).toBe('["fight"]')
    expect(renderTips({ events: [at(0, FIGHT), at(1, MAIL)] }).kinds()).toEqual(['mail'])
  })

  it('읽기와 쓰기가 던져도 한 번만 적는다', () => {
    const denied = () => {
      throw new DOMException('denied', 'SecurityError')
    }
    const { kinds, rerender } = renderTips(
      { events: [at(0, FIGHT)] },
      { getItem: denied, setItem: denied },
    )
    rerender({ events: [at(0, FIGHT), at(1, FIGHT)] })

    expect(kinds()).toEqual(['fight'])
  })

  it.each([
    [
      '접근이 던지면',
      () => {
        vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
          throw new DOMException('denied', 'SecurityError')
        })
      },
    ],
    ['없으면', () => vi.stubGlobal('localStorage', undefined)],
  ])('localStorage %s 메모리로만 기억한다', (_name, breakStorage) => {
    breakStorage()
    const { kinds, rerender } = renderTips({ events: [at(0, FIGHT)] })
    rerender({ events: [at(0, FIGHT), at(1, FIGHT)] })

    expect(kinds()).toEqual(['fight'])
  })
})
