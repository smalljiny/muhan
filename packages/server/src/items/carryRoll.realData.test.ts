import { describe, it, expect } from 'vitest'
import { COMMAND_ID_MAX, type ItemInstance } from 'shared'
import { loadSpawnTemplates, type SpawnTemplate } from '../world/spawn.js'
import type { WorldMrand } from '../world/worldRng.js'
import { createCarryRoller } from './carryRoll.js'
import { loadObjectTemplates } from './objectTemplate.js'
import { toOwnedObject } from './toOwnedObject.js'

/**
 * 소지품 굴림 실데이터 가드 — 기준 데이터(`creatures.json`의 `carry` × `objects.json`)에서 나올 수 있는
 * 소지품이 모두 줍기 변환(`toOwnedObject`, objectSchema)을 통과하는지 고정한다. 어긋나면 떨어진 물건이
 * 주워지지 않는데, 줍기는 throw 없이 거부만 하므로 데이터나 변환기가 바뀔 때 이 테스트가 먼저 깨져야 한다.
 */

const OBJECT_ID = '65a1b2c3d4e5f60718293a4b'
// 런타임 스폰 id보다 넉넉히 긴 몬스터 id — 소지품 접미를 붙여도 상한 안에 드는지 본다.
const CREATURE_ID = '99999:c9999999999'

const objectTemplates = loadObjectTemplates()
const spawnTemplates = [...loadSpawnTemplates()]

/** 빈칸이 아닌 (몬스터 번호, 템플릿, 슬롯, 아이템 번호) 전부. */
const filledSlots = spawnTemplates.flatMap(([id, template]) =>
  (template.carry ?? []).flatMap((objnum, slot) =>
    objnum === 0 ? [] : [{ id, template, slot, objnum }],
  ),
)

/** 1회 시도로 `slot`을 뽑고, 그 뒤 인챈트·값 굴림은 `pick`이 정하는 mrand. */
function mrandForSlot(slot: number, pick: WorldMrand): WorldMrand {
  const head = [1, slot]
  return (min, max) => head.shift() ?? pick(min, max)
}

function rollSlotOf(template: SpawnTemplate, slot: number, pick: WorldMrand): ItemInstance[] {
  return createCarryRoller(
    objectTemplates,
    mrandForSlot(slot, pick),
  )({
    carry: template.carry ?? [],
    creatureFlags: template.flags,
    creatureInstanceId: CREATURE_ID,
    valueMode: 'jitter',
  })
}

describe('소지품 굴림 — 실데이터', () => {
  it('모든 템플릿의 carry는 0 이상 정수 10칸이다', () => {
    expect(filledSlots.length).toBeGreaterThan(0)
    const malformed = spawnTemplates.filter(
      ([, t]) => t.carry?.length !== 10 || !t.carry.every((n) => Number.isInteger(n) && n >= 0),
    )
    expect(malformed.map(([id]) => id)).toEqual([])
  })

  it.each<[string, WorldMrand]>([
    ['최솟값', (min) => min],
    ['최댓값', (_min, max) => max],
  ])(
    '굴림이 %s이어도 나온 소지품은 모두 소유 문서로 바뀌고 id가 상한 안에 든다',
    (_label, pick) => {
      const rolled = filledSlots.map((s) => ({
        ...s,
        items: rollSlotOf(s.template, s.slot, pick),
      }))

      // 빈손은 아이템 템플릿이 없는 번호뿐이다.
      const wrongCount = rolled.filter(
        (r) => r.items.length !== (objectTemplates.has(r.objnum) ? 1 : 0),
      )
      expect(wrongCount.map((r) => [r.id, r.objnum])).toEqual([])
      expect(rolled.some((r) => r.items.length === 1)).toBe(true)

      const rejected = rolled.filter((r) =>
        r.items.some(
          (item) =>
            !toOwnedObject(item, 'char-1', OBJECT_ID).ok || item.instanceId.length > COMMAND_ID_MAX,
        ),
      )
      expect(rejected.map((r) => [r.id, r.objnum])).toEqual([])
    },
  )
})
