import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ItemInstance, RoomNode } from 'shared'
import { loadWorldGraph, DEFAULT_EXIT_INTERVAL_SEC } from './worldGraph.js'

// raw 번들 주입 seam — 기본은 실제 loadWorldFile을 그대로 통과시킨다. keys 참조 공유 검사처럼
// 로더가 받은 raw 객체를 테스트가 직접 쥐어야 할 때만 `injectedRooms`로 반환값을 바꿔 끼운다.
const injected = vi.hoisted((): { rooms: unknown } => ({ rooms: undefined }))
vi.mock('shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('shared')>()
  return {
    ...actual,
    loadWorldFile: <T>(name: string, root?: string): T =>
      injected.rooms !== undefined ? (injected.rooms as T) : actual.loadWorldFile<T>(name, root),
  }
})

afterEach(() => {
  injected.rooms = undefined
})

/** 오라클 struct object의 13개 수치 필드(rooms.json items[] 순서). */
const OBJECT_NUMERIC_FIELDS = [
  'weight',
  'adjustment',
  'shotsmax',
  'shotscur',
  'ndice',
  'sdice',
  'pdice',
  'armor',
  'wearflag',
  'magicpower',
  'magicrealm',
  'special',
  'questnum',
] as const

/**
 * 로더 입력(rooms.json `items[]`·중첩 `contains[]`) 형태의 raw 아이템을 만든다 — 라이브
 * `makeItem`과 별개로 실제 디스크 산출물 shape(13필드 + keys·type·flags)를 그대로 갖춘다.
 */
function rawItem(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: '물건',
    description: '',
    keys: [],
    value: 0,
    type: 0,
    flags: '0000000000000000',
    weight: 0,
    adjustment: 0,
    shotsmax: 0,
    shotscur: 0,
    ndice: 0,
    sdice: 0,
    pdice: 0,
    armor: 0,
    wearflag: 0,
    magicpower: 0,
    magicrealm: 0,
    special: 0,
    questnum: 0,
    contains: [],
    ...overrides,
  }
}

// 아이템 트리를 중첩 contains까지 평탄화한다.
function flattenItems(items: readonly ItemInstance[]): ItemInstance[] {
  return items.flatMap((item) => [item, ...flattenItems(item.contains)])
}

// 인메모리 그래프의 모든 instanceId를 중첩 contains까지 훑어 수집한다.
function collectInstanceIds(items: readonly ItemInstance[]): string[] {
  return items.flatMap((item) => [item.instanceId, ...collectInstanceIds(item.contains)])
}

// 2방 fixture worldRoot를 만들어 콜백에 넘기고, 종료 시 정리한다.
// 결정적 단위 테스트용: 실제 데이터에 의존하지 않고 매핑·재귀·dangling을 검증한다.
function withFixtureWorld(rooms: unknown, run: (worldRoot: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'muhan-graph-'))
  writeFileSync(join(dir, 'rooms.json'), JSON.stringify(rooms))
  try {
    run(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('loadWorldGraph — 실제 번들', () => {
  it('기준 방 2341개를 Map으로 로드한다', () => {
    const graph = loadWorldGraph()
    expect(graph.size).toBe(2341)
  })

  it('출구 엣지를 {name,targetRoomId,flags,key,ltime:0,interval:기본값}으로 매핑하고 노드로 연결한다', () => {
    const graph = loadWorldGraph()
    const room50 = graph.get(50)
    expect(room50).toBeDefined()
    if (!room50) return

    const east = room50.exits.find((e) => e.name === '동')
    expect(east).toEqual({
      name: '동',
      targetRoomId: 69,
      flags: [0, 0, 0, 0],
      key: 0,
      ltime: 0,
      interval: DEFAULT_EXIT_INTERVAL_SEC,
    })

    // 하나 이상의 출구가 Map의 실존 노드로 해석된다(엣지가 연결됨).
    const resolvable = room50.exits.filter((e) => graph.has(e.targetRoomId))
    expect(resolvable.length).toBeGreaterThan(0)
  })

  it('바닥 아이템을 고유 instanceId를 가진 ItemInstance로 만든다', () => {
    const graph = loadWorldGraph()
    const room50 = graph.get(50)
    expect(room50).toBeDefined()
    if (!room50) return

    const pouch = room50.items.find((i) => i.name === '숨겨진 돈주머니')
    expect(pouch).toBeDefined()
    expect(pouch?.instanceId).toBeTruthy()
    expect(pouch?.value).toBe(2000)
    // D8: scavenge 제외 판정용 object flags(hex string) 전파. 돈주머니는 0300(OPERMT|OHIDDN).
    expect(pouch?.flags).toBe('0300000000000000')
    // Story 4: 별칭 keys를 rooms.json items[]에서 전파한다.
    expect(pouch?.keys).toEqual(['돈주머니', '숨겨진'])
    // G1: 원본 OBJ.type을 전파한다. 돈주머니는 MONEY(10) — 금화 줍기 게이트가 이 값을 읽는다.
    expect(pouch?.type).toBe(10)
  })

  it('컨테이너 중첩 contains[]의 별칭 keys도 전파한다(방1079 사물함)', () => {
    const graph = loadWorldGraph()
    const locker = graph.get(1079)?.items.find((i) => i.name === '사물함')
    expect(locker?.keys).toEqual(['사물함'])
    const axe = locker?.contains.find((i) => i.name === '나무꾼 도끼')
    expect(axe).toBeDefined()
    expect(axe?.keys).toEqual(['도끼', '나무꾼'])
  })

  it('그래프 전체에서 instanceId가 유일하다(중첩 contains 포함)', () => {
    const graph = loadWorldGraph()
    const allIds: string[] = []
    for (const node of graph.values()) allIds.push(...collectInstanceIds(node.items))
    expect(new Set(allIds).size).toBe(allIds.length)
  })

  it('모든 방 아이템(중첩 포함)이 13개 수치 필드·keys 배열·정수 type을 싣는다', () => {
    const graph = loadWorldGraph()
    const items = [...graph.values()].flatMap((node) => flattenItems(node.items))
    expect(items.length).toBeGreaterThan(0)
    const broken = items.filter(
      (item) =>
        !Array.isArray(item.keys) ||
        !Number.isInteger(item.type) ||
        OBJECT_NUMERIC_FIELDS.some((field) => !Number.isInteger(item[field])),
    )
    expect(broken.map((item) => item.instanceId)).toEqual([])
  })

  it('방 레벨 제한(lolevel·hilevel)을 싣는다 — 기준 데이터 lolevel>0 37곳·hilevel>0 2곳(#199 G1)', () => {
    const rooms = [...loadWorldGraph().values()]
    const unfilled = rooms.filter(
      (r) => typeof r.lolevel !== 'number' || typeof r.hilevel !== 'number',
    )
    expect(unfilled.map((r) => r.roomId)).toEqual([])
    expect(rooms.filter((r) => (r.lolevel ?? 0) > 0)).toHaveLength(37)
    const hi = rooms.filter((r) => (r.hilevel ?? 0) > 0)
    expect(hi).toHaveLength(2)
    expect(new Set(hi.map((r) => r.hilevel))).toEqual(new Set([20, 100]))
  })

  it('방 함정 번호(trap)를 싣는다 — 3601은 49, 1001은 0, 기준 데이터 비0 방 32곳(경계 D7)', () => {
    const graph = loadWorldGraph()
    expect(graph.get(3601)?.trap).toBe(49)
    expect(graph.get(1001)?.trap).toBe(0)
    const rooms = [...graph.values()]
    expect(rooms.filter((r) => typeof r.trap !== 'number').map((r) => r.roomId)).toEqual([])
    expect(rooms.filter((r) => (r.trap ?? 0) !== 0)).toHaveLength(32)
  })

  it('RoomNode는 라이브 필드 + 스폰 필드만 갖고 raw monsters 필드는 새지 않는다(스코프 가드)', () => {
    const graph = loadWorldGraph()
    const room50 = graph.get(50)
    expect(room50).toBeDefined()
    if (!room50) return

    // raw `monsters`/`perm_mon`는 creatures/permMon 인메모리 필드로 매핑되고 raw 키는 새지 않는다.
    expect(Object.keys(room50).sort()).toEqual(
      [
        'creatures',
        'exits',
        'flags',
        'hilevel',
        'items',
        'lolevel',
        'longDesc',
        'name',
        'occupants',
        'permMon',
        'random',
        'roomId',
        'shortDesc',
        'special',
        'traffic',
        'trap',
        'track',
      ].sort(),
    )
    const pouch = room50.items.find((i) => i.name === '숨겨진 돈주머니')
    // 원본 type·use_output은 싣고 objnum 같은 템플릿 링크는 새지 않았다.
    expect(Object.keys(pouch ?? {}).sort()).toEqual(
      [
        'contains',
        'description',
        'flags',
        'instanceId',
        'keys',
        'name',
        'type',
        'use_output',
        'value',
        ...OBJECT_NUMERIC_FIELDS,
      ].sort(),
    )
  })

  it('방 embedded 몬스터를 creatures[] 인스턴스로 생성한다(템플릿 재인스턴스화 아님, 방135 좀도둑 2마리)', () => {
    const graph = loadWorldGraph()
    const room135 = graph.get(135)
    expect(room135).toBeDefined()
    if (!room135) return

    expect(room135.creatures.length).toBe(2)
    const thief = room135.creatures[0]
    expect(thief).toBeDefined()
    if (!thief) return
    // embedded 인라인 데이터로 인스턴스 생성 → templateId=null(템플릿 링크 재구성 아님).
    expect(thief.templateId).toBeNull()
    expect(thief.name).toBe('좀도둑')
    // 빌더 커스터마이즈 스탯(템플릿 123과 다른 embedded 값)이 그대로 실린다.
    expect(thief.hpmax).toBe(7)
    expect(thief.level).toBe(4)
    expect(thief.dexterity).toBe(14)
    expect(thief.gold).toBe(80)
    expect(thief.flags).toBe('0112000000000000')
    expect(thief.instanceId).toBe('135:c0')
    // D6: rooms.json monsters[]의 전투 스탯이 인스턴스 생성 시점에 인스턴스로 옮겨진다(RawMonster → materialize).
    expect(thief.armor).toBe(90)
    expect(thief.thaco).toBe(17)
    expect(thief.ndice).toBe(1)
    expect(thief.sdice).toBe(5)
    expect(thief.pdice).toBe(0)
    // Story 4: 별칭 keys도 같은 경로로 방 노드 creatures[]까지 도달한다.
    expect(thief.keys).toEqual(['좀도둑'])
  })

  it('rooms.json 번들의 스폰 필드를 RoomNode에 싣는다(방135 traffic·random·permMon)', () => {
    const graph = loadWorldGraph()
    const room135 = graph.get(135)
    expect(room135).toBeDefined()
    if (!room135) return

    expect(room135.traffic).toBe(10)
    expect(room135.random).toEqual([13, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(room135.permMon.length).toBe(10)
    expect(room135.permMon[0]).toEqual({ interval: 100, ltime: 871640363, misc: 123 })
  })
})

describe('loadWorldGraph — fixture worldRoot 오버라이드', () => {
  const fixtureRooms = [
    {
      id: 1,
      name: '방A',
      flags: [0, 0, 0, 0, 0, 0, 0, 0],
      exits: [
        { name: '북', room: 2, flags: [0, 0, 0, 0], key: 0 }, // 실존 노드로 연결
        { name: '남', room: 9999, flags: [0, 0, 0, 0], key: 7 }, // dangling — 유지되어야 함
      ],
      monsters: [],
      items: [
        rawItem({
          name: '상자',
          description: '나무 상자',
          value: 10,
          contains: [rawItem({ name: '금화', description: '반짝인다', value: 5 })],
        }),
      ],
      short_desc: 'A단문',
      long_desc: 'A장문',
    },
    {
      id: 2,
      name: '방B',
      flags: [0, 0, 0, 0, 0, 0, 0, 0],
      exits: [],
      monsters: [],
      items: [],
      short_desc: 'B단문',
      long_desc: 'B장문',
    },
  ]

  it('worldRoot 오버라이드로 격리된 번들을 로드한다', () => {
    withFixtureWorld(fixtureRooms, (root) => {
      const graph = loadWorldGraph(root)
      expect(graph.size).toBe(2)
      const a: RoomNode | undefined = graph.get(1)
      expect(a?.shortDesc).toBe('A단문')
      expect(a?.longDesc).toBe('A장문')
    })
  })

  it('raw에 lolevel·hilevel 키가 없는 방은 두 값을 0(제한 없음)으로 싣는다', () => {
    withFixtureWorld(fixtureRooms, (root) => {
      const a = loadWorldGraph(root).get(1)
      expect(a?.lolevel).toBe(0)
      expect(a?.hilevel).toBe(0)
    })
  })

  it('raw에 special 키가 없는 방은 special을 0으로 싣는다', () => {
    withFixtureWorld(fixtureRooms, (root) => {
      expect(loadWorldGraph(root).get(1)?.special).toBe(0)
    })
  })

  it('raw에 trap 키가 없는 방은 trap을 0으로 싣는다', () => {
    withFixtureWorld(fixtureRooms, (root) => {
      expect(loadWorldGraph(root).get(1)?.trap).toBe(0)
    })
  })

  it('raw special 값을 방 노드에 그대로 싣는다(패거리 전용·결혼 게이트 입력)', () => {
    const rooms = [{ ...fixtureRooms[1], special: 7 }]
    withFixtureWorld(rooms, (root) => {
      expect(loadWorldGraph(root).get(2)?.special).toBe(7)
    })
  })

  it('dangling 출구를 드롭하지 않고 targetRoomId를 그대로 유지한다', () => {
    withFixtureWorld(fixtureRooms, (root) => {
      const graph = loadWorldGraph(root)
      const a = graph.get(1)
      expect(a?.exits.length).toBe(2)
      const dangling = a?.exits.find((e) => e.name === '남')
      expect(dangling?.targetRoomId).toBe(9999)
      expect(dangling?.key).toBe(7)
      expect(graph.has(9999)).toBe(false)
    })
  })

  it('컨테이너의 중첩 아이템도 재귀적으로 고유 instanceId를 부여한다', () => {
    withFixtureWorld(fixtureRooms, (root) => {
      const graph = loadWorldGraph(root)
      const a = graph.get(1)
      const box = a?.items.find((i) => i.name === '상자')
      expect(box?.contains.length).toBe(1)
      const coin = box?.contains[0]
      expect(coin?.name).toBe('금화')
      expect(coin?.instanceId).toBeTruthy()
      // 중첩 아이템 id가 부모와 구별된다.
      expect(coin?.instanceId).not.toBe(box?.instanceId)
    })
  })

  it('raw keys를 새 배열로 복사한다(참조 공유 없음 — 중첩 포함)', () => {
    const childKeys = ['금화', '동전']
    const parentKeys = ['상자']
    const rooms = [
      {
        id: 7,
        name: '방G',
        flags: [0, 0, 0, 0, 0, 0, 0, 0],
        exits: [],
        items: [
          rawItem({
            name: '상자',
            keys: parentKeys,
            contains: [rawItem({ name: '금화', keys: childKeys })],
          }),
        ],
        short_desc: 'G단문',
        long_desc: 'G장문',
      },
    ]
    injected.rooms = rooms
    const box = loadWorldGraph().get(7)?.items[0]
    expect(box?.keys).toEqual(['상자'])
    expect(box?.keys).not.toBe(parentKeys)
    expect(box?.contains[0]?.keys).toEqual(['금화', '동전'])
    expect(box?.contains[0]?.keys).not.toBe(childKeys)
  })

  it('raw 아이템의 13개 수치 필드를 그대로 복사한다(중첩 contains 포함)', () => {
    const numeric = (base: number): Record<string, number> =>
      Object.fromEntries(OBJECT_NUMERIC_FIELDS.map((field, i) => [field, base + i]))
    const raw = [
      {
        id: 8,
        name: '방H',
        flags: [0, 0, 0, 0, 0, 0, 0, 0],
        exits: [],
        items: [
          rawItem({
            name: '갑옷함',
            ...numeric(100),
            contains: [rawItem({ name: '갑옷', ...numeric(200), armor: -3 })],
          }),
        ],
        short_desc: 'H단문',
        long_desc: 'H장문',
      },
    ]
    withFixtureWorld(raw, (root) => {
      const box = loadWorldGraph(root).get(8)?.items[0]
      expect(box).toMatchObject(numeric(100))
      expect(box?.contains[0]).toMatchObject({ ...numeric(200), armor: -3 })
    })
  })

  it('raw 아이템의 type을 중첩 contains 자식까지 복사한다', () => {
    const raw = [
      {
        id: 3,
        name: '방C',
        flags: [0, 0, 0, 0, 0, 0, 0, 0],
        exits: [],
        items: [
          rawItem({
            name: '주머니',
            description: '가죽 주머니',
            value: 1,
            type: 7,
            contains: [rawItem({ name: '금화', description: '반짝인다', value: 5, type: 10 })],
          }),
        ],
        short_desc: 'C단문',
        long_desc: 'C장문',
      },
    ]
    withFixtureWorld(raw, (root) => {
      const bag = loadWorldGraph(root).get(3)?.items[0]
      expect(bag?.type).toBe(7)
      expect(bag?.contains[0]?.type).toBe(10)
    })
  })

  it('라이브 필드를 초기화한다 — occupants 빈 Set, flags 복사 배열', () => {
    const rawFlags = [1, 2, 3, 4, 5, 6, 7, 8]
    const raw = [
      {
        id: 1,
        name: '방A',
        flags: rawFlags,
        exits: [],
        monsters: [],
        items: [],
        short_desc: 'A단문',
        long_desc: 'A장문',
      },
    ]
    withFixtureWorld(raw, (root) => {
      const graph = loadWorldGraph(root)
      const a = graph.get(1)
      expect(a?.occupants).toBeInstanceOf(Set)
      expect(a?.occupants.size).toBe(0)
      // flags는 값이 보존되되 raw 배열과 동일 참조가 아니다(복사).
      expect(a?.flags).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
      // 부팅 시 flags 배열은 새로 복사되므로 원본과 값은 같아도 별개 인스턴스다.
      expect(a?.flags === rawFlags).toBe(false)
    })
  })
})
