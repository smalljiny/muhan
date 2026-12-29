import { describe, expect, it } from 'vitest'

import { compassOf, exitKeys, exitLayout } from './exitLayout'

/** 가는 곳을 모두 모르는 출구의 배치. */
const unknown = (exits: readonly string[]) =>
  exitLayout(
    exits,
    exits.map(() => null),
  )
const placesOf = (exits: readonly string[]) =>
  unknown(exits).spots.map(({ name, at }) => [name, at === 'floor' ? 'floor' : [at.row, at.column]])

describe('compassOf', () => {
  it.each([
    ['북서', -1, -1],
    ['북', 0, -1],
    ['북동', 1, -1],
    ['서', -1, 0],
    ['동', 1, 0],
    ['남서', -1, 1],
    ['남', 0, 1],
    ['남동', 1, 1],
  ])('%s은 (%i, %i)다', (name, x, y) => {
    expect(compassOf(name)).toEqual({ x, y })
  })

  it.each(['위', '밑', '문', '북쪽', ''])('방위가 아닌 이름 `%s`에는 방향이 없다', (name) => {
    expect(compassOf(name)).toBeUndefined()
  })
})

describe('exitLayout', () => {
  it('받은 순서와 상관없이 읽는 차례로 돌려주고, 자리는 방향으로 정한다', () => {
    const exits = ['밑', '남동', '남', '남서', '동', '서', '위', '북동', '북', '북서']

    expect(placesOf(exits)).toEqual([
      ['북서', [0, 0]],
      ['북', [0, 1]],
      ['북동', [0, 2]],
      ['위', 'floor'],
      ['서', [1, 0]],
      ['동', [1, 2]],
      ['남서', [2, 0]],
      ['남', [2, 1]],
      ['남동', [2, 2]],
      ['밑', 'floor'],
    ])
    expect(unknown(exits)).toMatchObject({ rowCount: 3, hereRow: 1, others: [] })
  })

  it.each([
    ['북쪽만 있으면 아래 줄이 없다', ['북동'], 2, 1, [['북동', [0, 2]]]],
    ['남쪽만 있으면 위 줄이 없다', ['남'], 2, 0, [['남', [1, 1]]]],
    ['동서만 있으면 가운데 줄뿐이다', ['서'], 1, 0, [['서', [0, 0]]]],
    ['방향 출구가 없으면 가운데 줄 하나만 남는다', ['휴게실', '위'], 1, 0, [['위', 'floor']]],
    ['출구가 없어도 가운데 줄은 남는다', [], 1, 0, []],
  ])('출구가 없는 줄은 접는다: %s', (_name, exits, rowCount, hereRow, places) => {
    expect(unknown(exits)).toMatchObject({ rowCount, hereRow })
    expect(placesOf(exits)).toEqual(places)
  })

  it('방향이 아닌 출구는 가는 곳과 함께 받은 순서대로 따로 돌려준다', () => {
    const { spots, others } = exitLayout(
      ['휴게실', '서', '나가는길', '북쪽'],
      ['쉼터', '분수대', null, ''],
    )

    expect(others).toEqual([
      { name: '휴게실', place: '쉼터' },
      { name: '나가는길', place: null },
      { name: '북쪽', place: '' },
    ])
    expect(spots).toEqual([{ name: '서', place: '분수대', at: { row: 0, column: 0 } }])
  })

  it('같은 방향이 두 번 오면 두 번째는 그 밖의 출구이고 가는 곳이 서로 바뀌지 않는다', () => {
    const { spots, others } = exitLayout(['북', '위', '북', '위'], ['분수대', null, '성문', '지붕'])

    expect(spots.map(({ name, place }) => [name, place])).toEqual([
      ['북', '분수대'],
      ['위', null],
    ])
    expect(others).toEqual([
      { name: '북', place: '성문' },
      { name: '위', place: '지붕' },
    ])
  })
})

describe('exitKeys', () => {
  it('순서가 달라도 같은 출구의 키가 같고, 이름이 겹치면 키가 갈린다', () => {
    expect(exitKeys(['동', '북'])).toEqual(['동:0', '북:0'])
    expect(exitKeys(['북', '동'])).toEqual(['북:0', '동:0'])
    expect(exitKeys(['문', '문'])).toEqual(['문:0', '문:1'])
  })
})
