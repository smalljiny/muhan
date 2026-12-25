import { describe, expect, it } from 'vitest'

import { describeWho } from './describeWhoEvent'

// 누구 목록 끝의 전쟁 줄(family-war 스펙 §3.4, command5.c:486-491). 사람 수 바로 다음 줄이다.

const PLAYER = {
  name: '홍길동',
  marked: false,
  level: 5,
  class: 2,
  race: 5,
  familyId: null,
  familyName: null,
}
const ALONE = '당신 혼자서 외로이 무한대전을 이용하고 있습니다.'
const TWO = '총 2명의 사용자가 무한대전을 이용하고 있습니다.'
const WAR_LINE = '낭인 패거리와 사악파 패거리가 전쟁중입니다.'

describe.each(['wide', 'compact'] as const)('describeWho 전쟁 줄(%s)', (layout) => {
  const who = (count: number) =>
    ({
      type: 'info:result',
      action: 'who',
      layout,
      players: Array.from({ length: count }, () => PLAYER),
    }) as const
  const war = { first: '낭인', second: '사악파' }

  it.each([
    [1, ALONE],
    [2, TWO],
  ])('%i명이면 사람 수 다음 줄에 전쟁 중인 두 패거리가 나온다', (count, total) => {
    const lines = describeWho({ ...who(count), war }).split('\n')
    expect(lines.slice(-3)).toEqual(['', total, WAR_LINE])
  })

  it('앞의 줄은 전쟁이 없을 때와 같다', () => {
    expect(describeWho({ ...who(2), war })).toBe(`${describeWho(who(2))}\n${WAR_LINE}`)
  })

  it('전쟁이 없으면 사람 수가 마지막 줄이다', () => {
    expect(describeWho(who(2)).split('\n').at(-1)).toBe(TWO)
  })
})
