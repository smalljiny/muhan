import { act } from '@testing-library/react'
import { vi } from 'vitest'

export interface FakeViewport {
  /** 폭을 바꾸고, 결과가 달라진 미디어 쿼리의 구독자에게 알린다. */
  resize: (width: number) => void
  /** 주된 입력이 손가락인지를 바꾸고 같은 방법으로 알린다. */
  setCoarse: (coarse: boolean) => void
  /** 지금 남아 있는 구독 수. */
  listenerCount: () => number
}

interface Screen {
  readonly width: number
  readonly coarse: boolean
}

/** 미디어 쿼리의 조건 하나가 이 화면에 맞는지. */
function matchesPart(part: string, { width, coarse }: Screen): boolean {
  if (part === '(pointer: coarse)') return coarse
  const limit = /^\(max-width: (\d+)px\)$/.exec(part)?.[1]
  if (limit === undefined) throw new Error(`흉내 내지 못하는 미디어 쿼리: ${part}`)
  return width <= Number(limit)
}

/**
 * jsdom에 없는 matchMedia를 폭과 주된 입력으로 흉내 낸다. `(max-width: Npx)`와 `(pointer: coarse)`, 둘을 ` and `로 이은
 * 것만 안다. 끝나면 vi.unstubAllGlobals()로 되돌린다.
 */
export function stubViewport(initialWidth: number, { coarse = false } = {}): FakeViewport {
  let current: Screen = { width: initialWidth, coarse }
  const listeners = new Map<() => void, () => boolean>()

  vi.stubGlobal('matchMedia', (query: string) => {
    const parts = query.split(' and ')
    const matches = () => parts.map((part) => matchesPart(part, current)).every(Boolean)
    return {
      get matches() {
        return matches()
      },
      addEventListener: (_type: string, listener: () => void) => listeners.set(listener, matches),
      removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    }
  })

  const change = (next: Partial<Screen>) => {
    const before = [...listeners].map(([listener, matches]) => ({
      listener,
      matches,
      was: matches(),
    }))
    current = { ...current, ...next }
    act(() => {
      for (const { listener, matches, was } of before) if (matches() !== was) listener()
    })
  }

  return {
    resize: (width) => change({ width }),
    setCoarse: (next) => change({ coarse: next }),
    listenerCount: () => listeners.size,
  }
}
