import { act } from '@testing-library/react'
import { vi } from 'vitest'

type VisibleArea = Pick<VisualViewport, 'width' | 'height' | 'offsetTop' | 'scale'>

class FakeVisualViewport extends EventTarget {
  width = 390
  height: number
  offsetTop = 0
  scale = 1
  /** 지금 듣고 있는 이벤트의 이름과 함수의 짝. */
  listeners: readonly (readonly [string, unknown])[] = []

  constructor(height: number) {
    super()
    this.height = height
  }

  override addEventListener(...args: Parameters<EventTarget['addEventListener']>): void {
    this.listeners = [...this.listeners, [args[0], args[1]]]
    super.addEventListener(...args)
  }

  override removeEventListener(...args: Parameters<EventTarget['removeEventListener']>): void {
    this.listeners = this.listeners.filter(
      ([type, listener]) => type !== args[0] || listener !== args[1],
    )
    super.removeEventListener(...args)
  }
}

export interface FakeVisibleViewport {
  /** 보이는 자리를 바꾸고 알린다. 적지 않은 값은 그대로 둔다. */
  change: (area: Partial<VisibleArea>, type?: 'resize' | 'scroll') => void
  /** 지금 듣고 있는 이벤트의 이름. */
  listening: () => readonly string[]
}

/** jsdom에 없는 visualViewport를 흉내 낸다. 처음에는 레이아웃 전체가 보인다. 끝나면 vi.unstubAllGlobals()로 되돌린다. */
export function stubVisualViewport(layoutHeight: number): FakeVisibleViewport {
  const viewport = new FakeVisualViewport(layoutHeight)
  vi.stubGlobal('visualViewport', viewport)
  vi.stubGlobal('innerHeight', layoutHeight)

  return {
    change: (area, type = 'resize') => {
      Object.assign(viewport, area)
      act(() => {
        viewport.dispatchEvent(new Event(type))
      })
    },
    listening: () => viewport.listeners.map(([type]) => type),
  }
}
