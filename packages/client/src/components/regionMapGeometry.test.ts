import type { MapExit } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import {
  FOUNTAIN,
  FOUNTAIN_ROOM,
  makeMapRoom,
  mapEvent,
  SQUARE,
  unknownExit,
  unlocatedMapEvent,
} from '../test/mapFixtures.testutil'
import { CELL, initialCenter, regionMapPicture } from './regionMapGeometry'

const at = (x: number, y: number) => ({ x: x * CELL.x, y: y * CELL.y })
const centerOf = (map: ReturnType<typeof unlocatedMapEvent>) => initialCenter(regionMapPicture(map))

describe('initialCenter', () => {
  it('지금 있는 방이 가운데 온다', () => {
    expect(centerOf(mapEvent())).toEqual(at(2, 3))
    expect(centerOf(mapEvent({}, FOUNTAIN))).toEqual(at(2, 2))
  })

  it('지금 있는 방을 모르거나 이 지역에 없으면 방과 출구 표를 모두 담은 자리의 가운데다', () => {
    // 방은 (2, 2)와 (2, 3), 표는 (1, 3)과 (2, 4)에 있다.
    expect(centerOf(unlocatedMapEvent())).toEqual(at(1.5, 3))
    expect(centerOf(mapEvent({}, 9))).toEqual(at(1.5, 3))
  })

  it('그릴 것이 없으면 원점이다', () => {
    expect(centerOf(mapEvent({ rooms: [] }))).toEqual({ x: 0, y: 0 })
  })
})

describe('regionMapPicture', () => {
  it('방을 배치의 자리에 놓고 지금 있는 방을 표시한다', () => {
    const { rooms } = regionMapPicture(mapEvent())
    expect(rooms).toEqual([
      { roomId: SQUARE, name: '광장', at: at(2, 3), here: true },
      { roomId: FOUNTAIN, name: '분수대', at: at(2, 2), here: false },
    ])
  })

  it('서로 오가는 두 방은 선 하나로 잇는다', () => {
    const { lines } = regionMapPicture(mapEvent())
    expect(lines.filter(({ kind }) => kind === 'path')).toEqual([
      { key: `${SQUARE}-${FOUNTAIN}`, kind: 'path', from: at(2, 3), to: at(2, 2) },
    ])
  })

  it.each<[string, string, string]>([
    ['이름과 그림의 방향이 같으면', '북', 'path'],
    ['이름과 그림의 방향이 다르면', '동', 'loosePath'],
    ['방위가 없는 이름이면', '문', 'loosePath'],
  ])('%s %s 출구의 선은 %s다', (_name, name, kind) => {
    const square = makeMapRoom({ exits: [{ kind: 'room', name, roomId: FOUNTAIN }] })
    const fountain = { ...FOUNTAIN_ROOM, exits: [] }
    const { lines } = regionMapPicture(mapEvent({ rooms: [square, fountain] }))
    expect(lines.map((line) => line.kind)).toEqual([kind])
  })

  it('한쪽 출구만 방향이 맞아도 맞는 선이고, 멀리 늘인 선도 맞는 선이다', () => {
    const square = makeMapRoom({ exits: [{ kind: 'room', name: '문', roomId: FOUNTAIN }] })
    const { lines } = regionMapPicture(mapEvent({ rooms: [square, { ...FOUNTAIN_ROOM, y: 0 }] }))
    expect(lines.map((line) => line.kind)).toEqual(['path'])
  })

  it('제자리로 돌아오는 출구와 답에 없는 방으로 가는 출구는 잇지 않는다', () => {
    const exits: MapExit[] = [
      { kind: 'room', name: '북', roomId: SQUARE },
      { kind: 'room', name: '남', roomId: 9 },
    ]
    expect(regionMapPicture(mapEvent({ rooms: [makeMapRoom({ exits })] })).lines).toEqual([])
  })

  it.each([
    ['북서', -1, -1],
    ['북', 0, -1],
    ['북동', 1, -1],
    ['서', -1, 0],
    ['동', 1, 0],
    ['남서', -1, 1],
    ['남', 0, 1],
    ['남동', 1, 1],
  ])('모르는 %s 출구의 짧은 선은 그 방향으로 난다', (name, dx, dy) => {
    const room = makeMapRoom({ exits: [unknownExit(name)] })
    const { lines } = regionMapPicture(mapEvent({ rooms: [room] }))
    const [line] = lines
    if (line === undefined) throw new Error('선이 없다')
    expect(line).toMatchObject({ kind: 'unknown', from: at(2, 3) })
    // 옆 칸까지의 반을 넘지 않아, 옆 칸에서 마주 난 선의 물음표와 겹치지 않는다.
    const reach = { x: (line.to.x - line.from.x) / CELL.x, y: (line.to.y - line.from.y) / CELL.y }
    expect([Math.sign(reach.x), Math.sign(reach.y)]).toEqual([dx, dy])
    expect(Math.max(Math.abs(reach.x), Math.abs(reach.y))).toBeLessThan(0.5)
  })

  it.each(['위', '밑', '문'])('방위가 없는 모르는 출구 `%s`는 그리지 않는다', (name) => {
    const room = makeMapRoom({ exits: [unknownExit(name)] })
    const { lines } = regionMapPicture(mapEvent({ rooms: [room] }))
    expect(lines).toEqual([])
  })

  it('다른 지역으로 가는 출구는 제자리에 표를 놓고 방과 잇는다', () => {
    const { markers, lines } = regionMapPicture(mapEvent())
    expect(markers).toEqual([
      {
        key: `${SQUARE}:2`,
        name: '서',
        to: { id: 6, name: '마을 거리' },
        at: at(1, 3),
        from: at(2, 3),
      },
      { key: `${SQUARE}:3`, name: '밑', to: null, at: at(2, 4), from: at(2, 3) },
    ])
    expect(lines.filter(({ kind }) => kind.endsWith('Region'))).toEqual([
      { key: `${SQUARE}:2`, kind: 'toRegion', from: at(2, 3), to: at(1, 3) },
      { key: `${SQUARE}:3`, kind: 'toUnknownRegion', from: at(2, 3), to: at(2, 4) },
    ])
  })
})
