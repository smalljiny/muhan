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
import {
  CELL,
  holdTopLeft,
  initialViewport,
  keepInSight,
  MAX_SCALE,
  MIN_SCALE,
  panBy,
  pinch,
  regionMapPicture,
  wheelFactor,
  zoomAt,
  type MapPoint,
  type Viewport,
} from './regionMapGeometry'

const at = (x: number, y: number) => ({ x: x * CELL.x, y: y * CELL.y })
const SCREEN = { width: 60, height: 40 }
type Answer = ReturnType<typeof unlocatedMapEvent>
const initial = (map: Answer, size = SCREEN) => initialViewport(regionMapPicture(map), size)
const centerOf = (map: Answer) => initial(map).center

describe('initialViewport의 가운데', () => {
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

/** 화면의 가운데를 원점으로 한, 지도의 자리가 보이는 곳. */
const shownAt = ({ center, scale }: Viewport, { x, y }: MapPoint) => ({
  x: (x - center.x) * scale,
  y: (y - center.y) * scale,
})
/** 화면의 그곳에 보이는 지도의 자리. */
const mapAt = ({ center, scale }: Viewport, { x, y }: MapPoint) => ({
  x: center.x + x / scale,
  y: center.y + y / scale,
})
const expectNear = (actual: MapPoint, expected: MapPoint) => {
  expect(actual.x).toBeCloseTo(expected.x)
  expect(actual.y).toBeCloseTo(expected.y)
}

describe('initialViewport의 배율', () => {
  const wide = makeMapRoom({ roomId: 9, x: 40, exits: [] })
  const wideMap = (currentRoomId: number) =>
    mapEvent({ rooms: [makeMapRoom({ exits: [] }), wide] }, currentRoomId)

  it('지금 있는 방이 있으면 지역이 넓어도 줄이지 않는다', () => {
    expect(initial(wideMap(SQUARE))).toEqual({ center: at(2, 3), scale: 1 })
  })

  it('지금 있는 방이 없으면 방의 칸까지 모두 보이게 줄인다', () => {
    const viewport = initial(wideMap(7))
    expect(viewport.scale).toBeLessThan(1)
    for (const { x, y } of [at(2, 3), at(40, 3)]) {
      const shown = shownAt(viewport, { x, y })
      expect(Math.abs(shown.x) + 3 * viewport.scale).toBeLessThanOrEqual(SCREEN.width / 2)
      expect(Math.abs(shown.y) + 2 * viewport.scale).toBeLessThanOrEqual(SCREEN.height / 2)
    }
  })

  it('작은 지역을 키우지 않고, 아무리 넓어도 배율의 아래를 지킨다', () => {
    expect(initial(mapEvent({}, 7)).scale).toBe(1)
    expect(initial(wideMap(7), { width: 1, height: 1 }).scale).toBe(MIN_SCALE)
  })

  it('가장 긴 지역도 글자를 키운 휴대폰에 다 들어온다', () => {
    // 가로 9칸, 세로 33칸이고, 폭 390px의 `더 크게`(18px)에서 그림의 높이는 약 430px이다.
    const tall = [
      makeMapRoom({ x: 0, y: 0, exits: [] }),
      makeMapRoom({ roomId: 9, x: 8, y: 32, exits: [] }),
    ]
    const size = { width: 390 / 18, height: 430 / 18 }
    const { scale } = initial(mapEvent({ rooms: tall }, 7), size)
    expect((32 * CELL.y + 4) * scale).toBeLessThanOrEqual(size.height)
  })

  it('화면의 크기를 아직 모르면 줄이지 않는다', () => {
    expect(initial(wideMap(7), { width: 0, height: 0 }).scale).toBe(1)
  })
})

describe('시점 옮기기', () => {
  const viewport: Viewport = { center: { x: 10, y: 20 }, scale: 0.8 }
  const point = { x: 12, y: -7 }

  it('끈 만큼 그림이 움직인다', () => {
    const moved = panBy(viewport, { x: 5, y: -3 })
    const before = shownAt(viewport, { x: 1, y: 2 })
    expectNear(shownAt(moved, { x: 1, y: 2 }), { x: before.x + 5, y: before.y - 3 })
  })

  it.each([1.25, 0.8, 100, 0.001])('%f배로 바꿔도 가리킨 점이 제자리에 있다', (factor) => {
    const zoomed = zoomAt(viewport, factor, point)
    expectNear(mapAt(zoomed, point), mapAt(viewport, point))
    expect(zoomed.scale).toBeLessThanOrEqual(MAX_SCALE)
    expect(zoomed.scale).toBeGreaterThanOrEqual(MIN_SCALE)
  })

  it('두 손가락을 벌리면 그 배로 커지고, 손가락 밑의 자리가 손가락을 따라간다', () => {
    const from = [
      { x: -4, y: 0 },
      { x: 4, y: 0 },
    ] as const
    const to = [
      { x: -5, y: 3 },
      { x: 7, y: 3 },
    ] as const
    const pinched = pinch(viewport, from, to)
    expect(pinched.scale).toBeCloseTo(1.2)
    expectNear(mapAt(pinched, to[0]), mapAt(viewport, from[0]))
    expectNear(mapAt(pinched, to[1]), mapAt(viewport, from[1]))
  })

  it('두 손가락이 한 점에 있어도 배율이 상한 안이다', () => {
    const same = [point, point] as const
    expect(pinch(viewport, same, same)).toEqual(viewport)
    const apart = pinch(viewport, same, [point, { x: 30, y: 0 }])
    expect(apart.scale).toBeLessThanOrEqual(MAX_SCALE)
    expect(Number.isFinite(apart.center.x)).toBe(true)
  })

  it('화면의 크기가 바뀌어도 왼쪽 위를 맞춰 보이던 자리에 둔다', () => {
    const [before, after] = [
      { width: 60, height: 40 },
      { width: 40, height: 30 },
    ]
    const held = holdTopLeft(viewport, before, after)
    expectNear(mapAt(held, { x: -20, y: -15 }), mapAt(viewport, { x: -30, y: -20 }))
  })
})

describe('keepInSight', () => {
  const size = { width: 20, height: 12 }
  const places = [
    { x: 0, y: 0 },
    { x: 90, y: 0 },
  ]
  const view = (x: number, y: number, scale = 1): Viewport => ({ center: { x, y }, scale })

  it('칸 하나라도 다 보이면 그대로 둔다', () => {
    const inside = view(7, -4)
    expect(keepInSight(inside, places, size)).toEqual(inside)
  })

  it.each<[string, Viewport, MapPoint]>([
    ['왼쪽', view(-500, 0), { x: -7, y: 0 }],
    ['오른쪽', view(500, 0), { x: 97, y: 0 }],
    ['아래', view(0, 500), { x: 0, y: 4 }],
    ['방이 없는 가운데', view(40, 0), { x: 7, y: 0 }],
  ])('%s으로 다 나가면 가까운 칸 하나가 보이는 데까지 되돌린다', (_name, out, center) => {
    expect(keepInSight(out, places, size)).toEqual({ center, scale: 1 })
  })

  it('화면이 칸보다 좁으면 칸을 가운데 두고, 그릴 것이 없으면 그대로다', () => {
    expect(keepInSight(view(9, 9), places, { width: 2, height: 2 })).toEqual(view(0, 0))
    expect(keepInSight(view(9, 9), [], size)).toEqual(view(9, 9))
  })
})

describe('wheelFactor', () => {
  const wheel = { deltaY: 100, deltaMode: 0, ctrlKey: false }

  it('위로 굴리면 키우고 아래로 굴리면 줄이며, 같은 만큼 되돌리면 처음 배율이다', () => {
    const down = wheelFactor(wheel)
    expect(down).toBeLessThan(1)
    expect(down * wheelFactor({ ...wheel, deltaY: -100 })).toBeCloseTo(1)
    expect(wheelFactor({ ...wheel, deltaY: 0 })).toBe(1)
  })

  it('줄로 세는 바퀴는 더 크게, 트랙패드로 벌린 것은 더 민감하게 본다', () => {
    const [pixel, line] = [0, 1].map((deltaMode) => wheelFactor({ ...wheel, deltaY: 3, deltaMode }))
    expect(line).toBeLessThan(pixel ?? 0)
    expect(wheelFactor({ ...wheel, deltaY: 3, ctrlKey: true })).toBeLessThan(pixel ?? 0)
  })

  it('한 번에 두 배를 넘지 않는다', () => {
    expect(wheelFactor({ ...wheel, deltaY: 1e6 })).toBe(0.5)
    expect(wheelFactor({ ...wheel, deltaY: -1e6 })).toBe(2)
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
      {
        key: `${SQUARE}-${FOUNTAIN}`,
        kind: 'path',
        from: at(2, 3),
        to: at(2, 2),
        roomIds: [SQUARE, FOUNTAIN],
      },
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
    expect(line).toMatchObject({ kind: 'unknown', from: at(2, 3), roomIds: [SQUARE] })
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
        roomId: SQUARE,
        from: at(2, 3),
      },
      {
        key: `${SQUARE}:3`,
        name: '밑',
        to: null,
        at: at(2, 4),
        roomId: SQUARE,
        from: at(2, 3),
      },
    ])
    expect(lines.filter(({ kind }) => kind.endsWith('Region'))).toEqual([
      {
        key: `${SQUARE}:2`,
        kind: 'toRegion',
        from: at(2, 3),
        to: at(1, 3),
        roomIds: [SQUARE],
      },
      {
        key: `${SQUARE}:3`,
        kind: 'toUnknownRegion',
        from: at(2, 3),
        to: at(2, 4),
        roomIds: [SQUARE],
      },
    ])
  })
})
