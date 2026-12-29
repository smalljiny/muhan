import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadWorldFile } from 'shared'
import { describe, expect, it } from 'vitest'
import { loadWorldMap, type WorldMap } from './worldMap.js'

// map.json 하나만 든 임시 worldRoot에서 배치를 읽는다.
function loadFixture(content: unknown): WorldMap {
  const dir = mkdtempSync(join(tmpdir(), 'muhan-world-map-'))
  try {
    writeFileSync(join(dir, 'map.json'), JSON.stringify(content))
    return loadWorldMap(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const region = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 0,
  name: '광장',
  initiallyVisible: true,
  rooms: [{ id: 1, x: 0, y: -1 }],
  exitMarkers: [{ room: 1, exit: '북', to: 2, x: 0, y: -2 }],
  ...overrides,
})

const otherRegion = (overrides: Record<string, unknown> = {}): Record<string, unknown> =>
  region({
    id: 1,
    name: '숲',
    initiallyVisible: false,
    rooms: [{ id: 2, x: 3, y: 4 }],
    exitMarkers: [],
    ...overrides,
  })

describe('loadWorldMap — 커밋된 map.json', () => {
  const map = loadWorldMap()

  it('306개 지역을 읽고 121방이 처음부터 보인다', () => {
    expect(map.regions.size).toBe(306)
    expect(map.initiallyVisibleRoomIds.size).toBe(121)
    expect(map.initiallyVisibleRoomIds.has(1001)).toBe(true)
    expect(map.initiallyVisibleRoomIds.has(200)).toBe(false)
  })

  it('rooms.json의 모든 방을 지역과 자리로 찾는다', () => {
    const roomIds = loadWorldFile<{ id: number }[]>('rooms.json').map((room) => room.id)
    expect(map.placeByRoomId.size).toBe(roomIds.length)
    expect(roomIds.filter((roomId) => !map.placeByRoomId.has(roomId))).toEqual([])
  })

  it('1001번 방의 지역은 상가 1층이다', () => {
    const place = map.placeByRoomId.get(1001)
    expect(map.regions.get(place?.regionId ?? -1)?.name).toBe('상가 1층')
  })
})

describe('loadWorldMap — 색인', () => {
  it('방에서 지역과 자리를, 지역에서 방과 출구 표를 찾는다', () => {
    const map = loadFixture({ regions: [region(), otherRegion()] })
    expect(map.placeByRoomId.get(1)).toEqual({ regionId: 0, x: 0, y: -1 })
    expect(map.placeByRoomId.get(2)).toEqual({ regionId: 1, x: 3, y: 4 })
    expect(map.placeByRoomId.get(3)).toBeUndefined()
    expect(map.regions.get(0)).toEqual(region())
    expect([...map.initiallyVisibleRoomIds]).toEqual([1])
  })
})

describe('loadWorldMap — 틀린 파일', () => {
  it.each<[string, unknown, RegExp]>([
    ['regions 없음', {}, /map\.json[\s\S]*regions/],
    ['지역 없음', { regions: [] }, /map\.json[\s\S]*regions/],
    ['이름 없음', { regions: [region({ name: undefined })] }, /regions\[0\]\.name/],
    ['방 없는 지역', { regions: [region({ rooms: [] })] }, /regions\[0\]\.rooms/],
    [
      '정수가 아닌 자리',
      { regions: [region({ rooms: [{ id: 1, x: 0.5, y: 0 }] })] },
      /regions\[0\]\.rooms\[0\]\.x/,
    ],
    [
      '상한 밖의 방 번호',
      { regions: [region({ rooms: [{ id: 9001, x: 0, y: 0 }] })] },
      /regions\[0\]\.rooms\[0\]\.id/,
    ],
    ['모르는 필드', { regions: [region({ extra: 1 })] }, /extra/],
    ['겹치는 지역 번호', { regions: [region(), otherRegion({ id: 0 })] }, /지역 번호.*겹.*0/],
    [
      '두 지역에 놓인 방',
      { regions: [region(), otherRegion({ rooms: [{ id: 1, x: 0, y: 0 }] })] },
      /방.*겹.*1/,
    ],
    [
      '다른 지역의 방을 가리키는 출구 표',
      {
        regions: [
          region(),
          otherRegion({ exitMarkers: [{ room: 1, exit: '남', to: 1, x: 3, y: 5 }] }),
        ],
      },
      /출구 표.*1번 방.*남/,
    ],
    [
      '자기 지역의 방으로 가는 출구 표',
      { regions: [region({ exitMarkers: [{ room: 1, exit: '북', to: 1, x: 0, y: -2 }] })] },
      /출구 표.*1번 방.*북.*같은 지역.*1번 방/,
    ],
    ['없는 방으로 가는 출구 표', { regions: [region()] }, /출구 표.*1번 방.*북.*2번 방/],
  ])('%s: 까닭을 담은 오류로 실패한다', (_label, content, reason) => {
    expect(() => loadFixture(content)).toThrow(reason)
  })

  it('파일이 없으면 실패한다', () => {
    expect(() => loadWorldMap(join(tmpdir(), 'muhan-no-such-world'))).toThrow(/map\.json/)
  })
})
