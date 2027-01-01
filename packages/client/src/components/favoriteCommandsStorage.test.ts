// 자주 쓰는 명령의 저장(favorite-command-buttons 스펙 §3.2).
import { describe, expect, it, vi } from 'vitest'

import { loadFavoriteCommands, saveFavoriteCommands } from './favoriteCommandsStorage'

const ID = 'char-1'
const KEY = 'muhan:favoriteCommands:char-1:v1'

/** 정확한 열쇠로 물을 때만 값을 준다. */
function storageWith(raw: string) {
  return { getItem: vi.fn((key: string) => (key === KEY ? raw : null)) }
}

function load(commands: readonly unknown[]): readonly string[] {
  return loadFavoriteCommands(storageWith(JSON.stringify({ commands })), ID)
}

describe('saveFavoriteCommands', () => {
  it('캐릭터의 열쇠에 {"commands":[…]} 모양으로 쓴다', () => {
    const setItem = vi.fn()
    saveFavoriteCommands({ setItem }, ID, ['북', '늑대 공격'])
    expect(setItem.mock.calls).toEqual([[KEY, '{"commands":["북","늑대 공격"]}']])
  })

  it('setItem이 던져도 예외가 새지 않는다', () => {
    const setItem = vi.fn(() => {
      throw new Error('QuotaExceededError')
    })
    expect(() => saveFavoriteCommands({ setItem }, ID, ['북'])).not.toThrow()
    expect(setItem).toHaveBeenCalledOnce()
  })
})

describe('loadFavoriteCommands', () => {
  it('캐릭터의 열쇠에서 차례대로 읽는다', () => {
    expect(load(['북', '늑대 공격', '남'])).toEqual(['북', '늑대 공격', '남'])
  })

  it('다른 캐릭터의 목록은 읽지 않는다', () => {
    const storage = storageWith('{"commands":["북"]}')
    expect(loadFavoriteCommands(storage, 'char-2')).toEqual([])
    expect(storage.getItem.mock.calls).toEqual([['muhan:favoriteCommands:char-2:v1']])
  })

  it.each<{ name: string; raw: string }>([
    { name: '빈 문자열', raw: '' },
    { name: '깨진 JSON', raw: '{' },
    { name: 'null', raw: 'null' },
    { name: '객체가 아닌 값', raw: '1' },
    { name: '최상위 배열', raw: '["북"]' },
    { name: 'commands 없음', raw: '{}' },
    { name: '문자열인 commands', raw: '{"commands":"북"}' },
    { name: '객체인 commands', raw: '{"commands":{"0":"북"}}' },
  ])('모양이 다르면 빈 목록이다 — $name', ({ raw }) => {
    expect(loadFavoriteCommands(storageWith(raw), ID)).toEqual([])
  })

  it('getItem이 던지면 빈 목록이다', () => {
    const getItem = vi.fn(() => {
      throw new Error('SecurityError')
    })
    expect(loadFavoriteCommands({ getItem }, ID)).toEqual([])
    expect(getItem).toHaveBeenCalledOnce()
  })

  it.each<{ name: string; bad: unknown }>([
    { name: '숫자', bad: 1 },
    { name: 'null', bad: null },
    { name: '배열', bad: ['남'] },
    { name: '빈 글', bad: '' },
    { name: '공백뿐인 글', bad: '  ' },
    { name: '81자', bad: '가'.repeat(81) },
    { name: '겹친 글', bad: '북' },
    { name: '공백을 떼면 겹치는 글', bad: ' 북 ' },
  ])('맞지 않는 항목은 그것만 버린다 — $name', ({ bad }) => {
    expect(load(['북', bad, '동'])).toEqual(['북', '동'])
  })

  it('앞뒤 공백을 떼고 코드 포인트로 80자까지 남긴다', () => {
    const longest = '😀'.repeat(80)
    expect(load(['  늑대 공격 ', ` ${longest} `])).toEqual(['늑대 공격', longest])
  })

  it('6개가 있으면 앞의 5개만 쓴다', () => {
    expect(load(['1', '2', '3', '4', '5', '6'])).toEqual(['1', '2', '3', '4', '5'])
  })

  it('버리는 항목은 5개에 세지 않는다', () => {
    expect(load([1, '', '동', '서', '남', '북', '밑'])).toEqual(['동', '서', '남', '북', '밑'])
  })
})
