import { act } from '@testing-library/react'
import { vi } from 'vitest'

export interface FakeViewport {
  /** 폭을 바꾸고, 결과가 달라진 미디어 쿼리의 구독자에게 알린다. */
  resize: (width: number) => void
  /** 지금 남아 있는 구독 수. */
  listenerCount: () => number
}

/** jsdom에 없는 matchMedia를 폭으로 흉내 낸다. `(max-width: Npx)`만 안다. 끝나면 vi.unstubAllGlobals()로 되돌린다. */
export function stubViewport(initialWidth: number): FakeViewport {
  let width = initialWidth
  const listeners = new Map<() => void, () => boolean>()

  vi.stubGlobal('matchMedia', (query: string) => {
    const limit = /^\(max-width: (\d+)px\)$/.exec(query)?.[1]
    if (limit === undefined) throw new Error(`흉내 내지 못하는 미디어 쿼리: ${query}`)
    const matches = () => width <= Number(limit)
    return {
      get matches() {
        return matches()
      },
      addEventListener: (_type: string, listener: () => void) => listeners.set(listener, matches),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    }
  })

  return {
    resize: (next) => {
      const before = [...listeners].map(([listener, matches]) => ({
        listener,
        matches,
        was: matches(),
      }))
      width = next
      act(() => {
        for (const { listener, matches, was } of before) if (matches() !== was) listener()
      })
    },
    listenerCount: () => listeners.size,
  }
}
