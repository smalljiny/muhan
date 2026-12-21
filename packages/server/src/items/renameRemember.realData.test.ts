import type { ItemInstance } from 'shared'
import { describe, it, expect } from 'vitest'
import { F_ISSET } from '../world/hexFlags.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { loadObjectTemplates } from './objectTemplate.js'
import { OCNAME, ONAMED, PLAZA_ROOM_ID, STONE_BLANK_VALUE, rememberRoom } from './renameRemember.js'

/**
 * 명명·기억 실데이터 가드 — 기준 월드에서 명명할 수 있는 템플릿, 빈 돌 템플릿, 광장,
 * 보관함에 놓인 기억된 돌을 고정한다. 현재 방 이름과 일치하는 돌은 `rememberRoom`이 만드는
 * 값과 같아야 하고, 방 이름이 바뀐 옛 새김은 형식만 본다.
 */

const templates = [...loadObjectTemplates().values()]
const graph = loadWorldGraph()

/** 방 바닥 물건을 내용물까지 재귀로 펼친다. */
function flatten(items: readonly ItemInstance[]): ItemInstance[] {
  return items.flatMap((item) => [item, ...flatten(item.contains)])
}

const REMEMBERED_SUFFIX = '의 광경이 어른거립니다.'
const rememberedStones = [...graph.values()]
  .flatMap((room) => flatten(room.items))
  .filter(
    (item) => item.value !== STONE_BLANK_VALUE && item.description.endsWith(REMEMBERED_SUFFIX),
  )
/** 새긴 방 이름이 현재 방 이름과 같은 돌 — rememberRoom과 그대로 대조할 수 있다. */
const currentStones = rememberedStones.filter(
  (stone) => stone.keys[1] === graph.get(stone.value)?.name,
)

describe('명명 — 실데이터', () => {
  it('OCNAME 템플릿은 정확히 14개다', () => {
    const ids = templates
      .filter((t) => F_ISSET(t.flags, OCNAME))
      .map((t) => t.objnum)
      .sort((a, b) => a - b)
    expect(ids).toEqual([531, 599, 600, 850, 905, 906, 907, 908, 909, 910, 911, 912, 913, 914])
  })

  it('ONAMED 템플릿은 없다', () => {
    expect(templates.filter((t) => F_ISSET(t.flags, ONAMED))).toEqual([])
  })
})

describe('기억 — 실데이터', () => {
  it('value 1001 템플릿은 640 초인의 돌 하나다', () => {
    const blanks = templates.filter((t) => t.value === STONE_BLANK_VALUE)
    expect(blanks.map((t) => t.objnum)).toEqual([640])
    expect(blanks[0]?.keys).toEqual(['초인', '돌'])
  })

  it('방 1001은 광장이다', () => {
    expect(graph.get(PLAZA_ROOM_ID)?.name).toBe('광장')
  })

  it('보관함의 기억된 돌은 6개다', () => {
    expect(rememberedStones).toHaveLength(6)
    expect(rememberedStones.every((s) => s.keys[0] === '초인')).toBe(true)
  })

  it('현재 방 이름과 일치하는 돌은 5개다 — 3630·8102·3173 ×3', () => {
    expect(currentStones).toHaveLength(5)
    expect(currentStones.map((s) => s.value).sort((a, b) => a - b)).toEqual([
      3173, 3173, 3173, 3630, 8102,
    ])
  })

  it.each(currentStones.map((s) => [s.value, s] as const))(
    '방 %i을 기억한 돌은 rememberRoom 결과와 같다',
    (roomId, stone) => {
      const blank = templates.find((t) => t.value === STONE_BLANK_VALUE)
      const room = graph.get(roomId)
      if (blank === undefined || room === undefined) throw new Error('빈 돌 템플릿 또는 방 없음')
      const { value, description, keys } = rememberRoom(blank, room)
      expect(stone).toMatchObject({ value, description, keys })
    },
  )

  // 신발장의 2527 돌은 '은 행'을 새겼지만 현재 방 2527 이름은 '선희방'으로 바뀌었다.
  // 방 이름이 바뀌기 전에 새긴 옛 새김이라 rememberRoom 대조 대신 새김 형식만 본다.
  it('2527 돌은 옛 새김 은 행의 형식을 따른다', () => {
    const stale = rememberedStones.filter((s) => !currentStones.includes(s))
    expect(stale).toHaveLength(1)
    const stone = stale[0]
    expect(graph.get(2527)?.name).toBe('선희방')
    expect(stone?.value).toBe(2527)
    expect(stone?.keys[1]).toBe('은 행')
    expect(stone?.description).toBe(`${stone?.keys[1]}${REMEMBERED_SUFFIX}`)
  })
})
