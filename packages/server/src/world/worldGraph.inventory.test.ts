import { describe, it, expect } from 'vitest'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CreatureInstance, ItemInstance, RoomNode } from 'shared'
import { loadWorldGraph } from './worldGraph.js'
import { NO_FLAGS } from './roomFixtures.testutil.js'

// 임시 worldRoot에 rooms.json을 쓰고 콜백에 넘긴 뒤 정리한다(worldGraph.test.ts 선례).
function withFixtureWorld(rooms: unknown, run: (worldRoot: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'muhan-graph-inv-'))
  writeFileSync(join(dir, 'rooms.json'), JSON.stringify(rooms))
  try {
    run(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function rawItem(name: string, contains: unknown[] = []): Record<string, unknown> {
  return {
    name,
    description: '',
    keys: [name],
    type: 5,
    value: 1,
    weight: 1,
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
    flags: NO_FLAGS,
    contains,
  }
}

function rawMonster(name: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name,
    level: 1,
    hpmax: 5,
    mpmax: 0,
    dexterity: 10,
    gold: 0,
    special: 0,
    flags: NO_FLAGS,
    armor: 100,
    thaco: 20,
    ndice: 1,
    sdice: 2,
    pdice: 0,
    spells: '0'.repeat(32),
    class: 0,
    intelligence: 10,
    piety: 10,
    experience: 1,
    alignment: 0,
    keys: [name],
    rom_num: 1,
    ...extra,
  }
}

function rawRoom(id: number, items: unknown[], monsters: unknown[]): Record<string, unknown> {
  return {
    id,
    name: `방${id}`,
    flags: [0, 0, 0, 0, 0, 0, 0, 0],
    exits: [],
    items,
    monsters,
    short_desc: '',
    long_desc: '',
  }
}

// 아이템 트리를 중첩 contains까지 평탄화한다.
function flattenItems(items: readonly ItemInstance[]): ItemInstance[] {
  return items.flatMap((item) => [item, ...flattenItems(item.contains)])
}

function allCreatures(graph: Map<number, RoomNode>): CreatureInstance[] {
  return [...graph.values()].flatMap((room) => room.creatures)
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

describe('loadWorldGraph — embedded 몬스터 소지품(픽스처)', () => {
  const rooms = [
    rawRoom(
      1,
      [rawItem('돌')],
      [rawMonster('도둑', { inventory: [rawItem('주머니', [rawItem('쪽지')])] }), rawMonster('쥐')],
    ),
  ]

  it('소지품을 몬스터 id 기준 id로 중첩까지 싣고, inventory 키가 없으면 빈 배열이다', () => {
    withFixtureWorld(rooms, (root) => {
      const room = loadWorldGraph(root).get(1)
      const [thief, rat] = room?.creatures ?? []
      expect(thief?.inventory[0]?.instanceId).toBe('1:c0:i0')
      expect(thief?.inventory[0]?.name).toBe('주머니')
      expect(thief?.inventory[0]?.contains[0]?.instanceId).toBe('1:c0:i0.0')
      expect(rat?.inventory).toEqual([])
      expect(room?.items[0]?.instanceId).toBe('1:0')
    })
  })

  it('방 아이템·몬스터 소지품 id가 중첩까지 모두 유일하다', () => {
    withFixtureWorld(rooms, (root) => {
      const room = loadWorldGraph(root).get(1)
      const ids = flattenItems([
        ...(room?.items ?? []),
        ...(room?.creatures ?? []).flatMap((c) => c.inventory),
      ]).map((i) => i.instanceId)
      expect(ids).toHaveLength(3)
      expect(new Set(ids).size).toBe(ids.length)
    })
  })
})

describe('loadWorldGraph — 실데이터 embedded 소지품', () => {
  const graph = loadWorldGraph()
  const creatures = allCreatures(graph)

  it('소지품이 있는 몬스터 191마리, 최상위 소지품 379개를 싣는다', () => {
    const holders = creatures.filter((c) => c.inventory.length > 0)
    expect(holders).toHaveLength(191)
    expect(holders.reduce((n, c) => n + c.inventory.length, 0)).toBe(379)
  })

  it('모든 소지품 id가 `${몬스터 id}:i<n>(.<m>)*` 꼴이다(중첩 포함)', () => {
    for (const c of creatures) {
      const pattern = new RegExp(`^${escapeRegExp(c.instanceId)}:i\\d+(\\.\\d+)*$`)
      for (const item of flattenItems(c.inventory)) {
        expect(item.instanceId).toMatch(pattern)
      }
    }
  })

  it('방 아이템과 몬스터 소지품 id가 그래프 전체에서 유일하다(중첩 포함)', () => {
    const ids = flattenItems([
      ...[...graph.values()].flatMap((room) => room.items),
      ...creatures.flatMap((c) => c.inventory),
    ]).map((i) => i.instanceId)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('방 1001의 계석치무가 퀘스트 아이템 타버린 두루마기를 갖는다', () => {
    const room = graph.get(1001)
    const monster = room?.creatures.find((c) => c.name === '계석치무')
    const scroll = monster?.inventory.find((i) => i.name === '타버린 두루마기')
    expect(scroll).toBeDefined()
    expect(scroll?.questnum).toBeGreaterThan(0)
  })
})
