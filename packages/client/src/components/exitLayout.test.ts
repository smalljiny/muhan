import { describe, expect, it } from 'vitest'

import { exitKeys, exitLayout } from './exitLayout'

const namesOf = (exits: readonly string[]) =>
  exitLayout(exits).cells.map((cell) => (cell.kind === 'blank' ? '' : cell.name))
const openOf = (exits: readonly string[]) =>
  exitLayout(exits).cells.flatMap((cell) => (cell.kind === 'exit' ? [cell.name] : []))

describe('exitLayout', () => {
  it('여덟 방위와 위·밑을 4열 3행 자리에 둔다', () => {
    expect(namesOf([])).toEqual([
      ...['북서', '북', '북동', '위'],
      ...['서', '', '동', ''],
      ...['남서', '남', '남동', '밑'],
    ])
  })

  it('받은 순서와 상관없이 갈 수 있는 방위만 출구로 표시한다', () => {
    expect(openOf(['밑', '동', '북'])).toEqual(['북', '동', '밑'])
    expect(exitLayout(['밑', '동', '북']).others).toEqual([])
  })

  it('방위가 아닌 출구는 받은 순서대로 따로 돌려준다', () => {
    const layout = exitLayout(['휴게실', '서', '나가는길', '북쪽'])

    expect(layout.others).toEqual(['휴게실', '나가는길', '북쪽'])
    expect(openOf(['휴게실', '서', '나가는길'])).toEqual(['서'])
  })

  it('같은 방위가 또 오면 나머지를 그 밖의 출구로 남긴다', () => {
    expect(openOf(['북', '북'])).toEqual(['북'])
    expect(exitLayout(['북', '북']).others).toEqual(['북'])
  })
})

describe('exitKeys', () => {
  it('순서가 달라도 같은 출구의 키가 같고, 이름이 겹치면 키가 갈린다', () => {
    expect(exitKeys(['동', '북'])).toEqual(['동:0', '북:0'])
    expect(exitKeys(['북', '동'])).toEqual(['북:0', '동:0'])
    expect(exitKeys(['문', '문'])).toEqual(['문:0', '문:1'])
  })
})
