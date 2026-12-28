import { describe, expect, it } from 'vitest'
import type { MapRoom } from 'shared/protocol'

import {
  FOUNTAIN,
  FOUNTAIN_ROOM,
  makeMapRoom,
  SQUARE,
  STREET_REGION,
  unknownExit,
} from '../test/mapFixtures.testutil'
import { roomSentences } from './regionMapText'

const toFountain = { kind: 'room', name: '북', roomId: FOUNTAIN } as const
const textOf = (room: MapRoom, here = false, fountain = FOUNTAIN_ROOM) =>
  roomSentences(room, [room, fountain], here).join(' ')

describe('roomSentences', () => {
  it('방 이름, 지금 있는 방인지, 출구와 가는 곳을 문장으로 적는다', () => {
    const room = makeMapRoom({ exits: [toFountain, unknownExit('동')] })
    expect(textOf(room, true)).toBe('광장, 지금 있는 방. 북: 분수대. 동: 안 가 본 곳.')
    expect(textOf(room)).toBe('광장. 북: 분수대. 동: 안 가 본 곳.')
  })

  it('다른 지역으로 가는 출구는 이름 뒤에 `지역`을 붙이고, 모르면 `안 가 본 곳`이다', () => {
    const room = makeMapRoom({
      exits: [
        { kind: 'region', name: '서', x: 1, y: 3, to: STREET_REGION },
        { kind: 'region', name: '밑', x: 2, y: 4, to: null },
      ],
    })
    expect(textOf(room)).toBe('광장. 서: 마을 거리 지역. 밑: 안 가 본 곳.')
  })

  it('방과 이름이 같은 다른 지역으로 가는 출구는 그 방으로 돌아오는 출구와 다르게 읽힌다', () => {
    const name = '귀신나무 뿌리 동굴'
    const room = makeMapRoom({
      name,
      exits: [
        { kind: 'region', name: '동', x: 3, y: 3, to: { id: 7, name } },
        { kind: 'room', name: '서', roomId: SQUARE },
      ],
    })
    expect(textOf(room)).toBe(`${name}. 동: ${name} 지역. 서: ${name}.`)
  })

  // 모두 map.json에 있는 이름이다.
  it.each([
    ['이름 없는 지역', '이름 없는 지역.'],
    ['이름 없는 지역 (2)', '이름 없는 지역 (2).'],
    ['여긴 꽃의 정원입니다.', '여긴 꽃의 정원입니다. 지역.'],
  ])(
    '이미 `지역`인 이름에는 겹쳐 붙이지 않고, 문장 부호로 끝나는 이름에는 붙인다: %j',
    (name, expected) => {
      const room = makeMapRoom({
        exits: [{ kind: 'region', name: '동', x: 3, y: 3, to: { id: 7, name } }],
      })
      expect(textOf(room)).toBe(`광장. 동: ${expected}`)
    },
  )

  it('방위가 없는 모르는 출구와 이름이 같은 출구도 빠짐없이 적는다', () => {
    const room = makeMapRoom({ exits: [unknownExit('문'), unknownExit('문')] })
    expect(textOf(room)).toBe('광장. 문: 안 가 본 곳. 문: 안 가 본 곳.')
  })

  it.each(['', '   '])('이름이 빈 방(%j)은 `이름 없는 곳`이다', (name) => {
    const room = makeMapRoom({ name, exits: [toFountain] })
    expect(textOf(room, true, { ...FOUNTAIN_ROOM, name })).toBe(
      '이름 없는 곳, 지금 있는 방. 북: 이름 없는 곳.',
    )
  })

  it('출구가 없으면 없다고 적는다', () => {
    expect(textOf(makeMapRoom({ exits: [] }))).toBe('광장. 나갈 곳이 없다.')
  })

  // 모두 rooms.json에 있는 이름이다.
  it.each([
    ['본관 2층     ', '본관 2층, 지금 있는 방. 북: 본관 2층.'],
    ['K.E.Y 창고', 'K.E.Y 창고, 지금 있는 방. 북: K.E.Y 창고.'],
    ['여긴 꽃의 정원입니다.', '여긴 꽃의 정원입니다. 지금 있는 방. 북: 여긴 꽃의 정원입니다.'],
    ['걸렸다... !!', '걸렸다... !! 지금 있는 방. 북: 걸렸다... !!'],
  ])('이름의 끝 공백과 겹치는 문장 부호는 적지 않는다: %j', (name, expected) => {
    const room = makeMapRoom({ name, exits: [toFountain] })
    expect(textOf(room, true, { ...FOUNTAIN_ROOM, name })).toBe(expected)
  })
})
