// useFavoriteCommands — 캐릭터마다 든 목록의 복원·넣기·빼기·저장(favorite-command-buttons 스펙 §3.2).
import { act, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useFavoriteCommands } from './useFavoriteCommands'

const A = 'char-a'
const B = 'char-b'

const keyOf = (id: string): string => `muhan:favoriteCommands:${id}:v1`
const stored = (...commands: string[]): string => JSON.stringify({ commands })

/** 쓴 값을 되돌려주는 저장소. */
function fakeStorage(initial: Readonly<Record<string, readonly string[]>> = {}) {
  const values = new Map(
    Object.entries(initial).map(([id, commands]) => [keyOf(id), stored(...commands)]),
  )
  return {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      values.set(key, value)
    }),
    /** 두 캐릭터의 저장값. */
    both: () => [values.get(keyOf(A)) ?? null, values.get(keyOf(B)) ?? null],
  }
}

function renderFavorites(storage: ReturnType<typeof fakeStorage>, id: string | null = A) {
  return renderHook(
    ({ characterId }: { characterId: string | null }) => useFavoriteCommands(characterId, storage),
    { initialProps: { characterId: id } },
  )
}

// 막은 localStorage를 전역 셋업의 clear()보다 먼저 되돌린다.
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('useFavoriteCommands — 넣고 빼기', () => {
  it('저장된 목록으로 시작하고 마운트만으로는 쓰지 않는다', () => {
    const storage = fakeStorage({ [A]: ['북', '남'] })
    const { result, rerender } = renderFavorites(storage)
    rerender({ characterId: A })

    expect(result.current.commands).toEqual(['북', '남'])
    expect(storage.getItem).toHaveBeenCalledTimes(1)
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('앞뒤 공백을 떼어 끝에 넣고 저장한다', () => {
    const storage = fakeStorage({ [A]: ['북'] })
    const { result } = renderFavorites(storage)

    act(() => result.current.add(' 늑대 공격 '))

    expect(result.current.commands).toEqual(['북', '늑대 공격'])
    expect(storage.setItem.mock.calls).toEqual([[keyOf(A), stored('북', '늑대 공격')]])
  })

  it('그 명령만 빼고 저장한다', () => {
    const storage = fakeStorage({ [A]: ['동', '서', '남'] })
    const { result } = renderFavorites(storage)

    act(() => result.current.remove('서'))

    expect(result.current.commands).toEqual(['동', '남'])
    expect(storage.setItem.mock.calls).toEqual([[keyOf(A), stored('동', '남')]])
  })

  it('없는 명령을 빼면 쓰지 않는다', () => {
    const storage = fakeStorage({ [A]: ['동'] })
    const { result } = renderFavorites(storage)

    act(() => result.current.remove('서'))

    expect(result.current.commands).toEqual(['동'])
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('5개가 차면 넣지 않고, 하나를 빼면 다시 넣는다', () => {
    const storage = fakeStorage({ [A]: ['1', '2', '3', '4'] })
    const { result } = renderFavorites(storage)

    act(() => result.current.add('5'))
    act(() => result.current.add('6'))
    expect(result.current.commands).toEqual(['1', '2', '3', '4', '5'])
    expect(storage.setItem).toHaveBeenCalledTimes(1)

    act(() => result.current.remove('1'))
    act(() => result.current.add('6'))
    expect(result.current.commands).toEqual(['2', '3', '4', '5', '6'])
  })

  it.each([
    { name: '겹친 글', text: '북' },
    { name: '공백을 떼면 겹치는 글', text: ' 북 ' },
    { name: '빈 글', text: '  ' },
    { name: '81자', text: '가'.repeat(81) },
  ])('넣을 수 없는 글은 넣지도 쓰지도 않는다 — $name', ({ text }) => {
    const storage = fakeStorage({ [A]: ['북'] })
    const { result } = renderFavorites(storage)

    act(() => result.current.add(text))

    expect(result.current.commands).toEqual(['북'])
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('한 번에 이어 넣고 빼도 앞의 것을 잃지 않는다', () => {
    const storage = fakeStorage({ [A]: ['동'] })
    const { result } = renderFavorites(storage)

    act(() => {
      result.current.add('서')
      result.current.add('남')
      result.current.remove('동')
    })

    expect(result.current.commands).toEqual(['서', '남'])
    expect(storage.both()).toEqual([stored('서', '남'), null])
  })

  it('StrictMode에서도 한 번 넣으면 한 번만 쓴다', () => {
    const storage = fakeStorage()
    const { result } = renderHook(() => useFavoriteCommands(A, storage), { wrapper: StrictMode })
    expect(storage.setItem).not.toHaveBeenCalled()

    act(() => result.current.add('북'))

    expect(result.current.commands).toEqual(['북'])
    expect(storage.setItem).toHaveBeenCalledTimes(1)
  })
})

describe('useFavoriteCommands — 캐릭터', () => {
  it('바뀌면 첫 렌더부터 그 캐릭터의 목록을 주고 어느 열쇠에도 쓰지 않는다', () => {
    const storage = fakeStorage({ [A]: ['북'], [B]: ['남'] })
    const seen: unknown[] = []
    const { rerender } = renderHook(
      ({ id }) => {
        const { commands } = useFavoriteCommands(id, storage)
        seen.push([id, commands])
      },
      { initialProps: { id: A } },
    )
    rerender({ id: B })

    expect(seen).toEqual([
      [A, ['북']],
      [B, ['남']],
    ])
    expect(storage.setItem).not.toHaveBeenCalled()
    expect(storage.both()).toEqual([stored('북'), stored('남')])
  })

  it('바뀐 바로 뒤에 넣어도 앞 캐릭터의 목록이 섞이지 않는다', () => {
    const storage = fakeStorage({ [A]: ['북'] })
    const { result, rerender } = renderFavorites(storage)
    act(() => result.current.add('동'))

    rerender({ characterId: B })
    act(() => result.current.add('남'))

    expect(result.current.commands).toEqual(['남'])
    expect(storage.both()).toEqual([stored('북', '동'), stored('남')])
  })

  it('앞 캐릭터로 그린 때의 add와 remove는 나중에 불러도 앞 캐릭터의 목록만 바꾼다', () => {
    const storage = fakeStorage({ [A]: ['북', '서'], [B]: ['남', '서'] })
    const { result, rerender } = renderFavorites(storage)
    const old = result.current

    rerender({ characterId: B })
    act(() => {
      result.current.add('밑')
      old.add('동')
      old.remove('서')
    })

    expect(result.current.commands).toEqual(['남', '서', '밑'])
    expect(storage.both()).toEqual([stored('북', '동'), stored('남', '서', '밑')])

    rerender({ characterId: A })
    expect(result.current.commands).toEqual(['북', '동'])
  })

  it('캐릭터를 모르면 빈 목록이고 넣고 빼도 쓰지 않는다', () => {
    const storage = fakeStorage({ [A]: ['북'] })
    const { result, rerender } = renderFavorites(storage, null)

    act(() => {
      result.current.add('남')
      result.current.remove('북')
    })
    expect(result.current.commands).toEqual([])
    expect(storage.setItem).not.toHaveBeenCalled()

    rerender({ characterId: A })
    expect(result.current.commands).toEqual(['북'])
    expect(storage.both()).toEqual([stored('북'), null])
  })
})

describe('useFavoriteCommands — 저장하지 못할 때', () => {
  it('setItem이 던져도 넣은 것이 캐릭터를 오간 뒤에도 메모리에 남는다', () => {
    const storage = fakeStorage()
    storage.setItem.mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    const { result, rerender } = renderFavorites(storage)

    act(() => result.current.add('북'))
    expect(result.current.commands).toEqual(['북'])

    rerender({ characterId: B })
    expect(result.current.commands).toEqual([])
    rerender({ characterId: A })
    expect(result.current.commands).toEqual(['북'])
  })

  it('getItem이 던져도 넣은 것이 메모리에 남는다', () => {
    const storage = fakeStorage()
    storage.getItem.mockImplementation(() => {
      throw new Error('SecurityError')
    })
    const { result } = renderFavorites(storage)

    act(() => result.current.add('북'))

    expect(result.current.commands).toEqual(['북'])
  })

  it('localStorage가 없으면 메모리로만 돈다', () => {
    vi.stubGlobal('localStorage', undefined)
    const { result } = renderHook(() => useFavoriteCommands(A))

    act(() => result.current.add('북'))
    act(() => result.current.add('남'))
    act(() => result.current.remove('북'))

    expect(result.current.commands).toEqual(['남'])
  })

  it('저장소를 주지 않으면 localStorage에 저장하고 다시 마운트하면 복원한다', () => {
    const first = renderHook(() => useFavoriteCommands(A))
    act(() => first.result.current.add('북'))
    first.unmount()

    expect(window.localStorage.getItem(keyOf(A))).toBe(stored('북'))
    expect(renderHook(() => useFavoriteCommands(A)).result.current.commands).toEqual(['북'])
  })
})
