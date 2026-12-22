import type { ItemInstance } from 'shared'
import { describe, it, expect } from 'vitest'
import { F_ISSET, MTRADE } from '../world/hexFlags.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { craftForgedItem, FORGE_TEMPLATE_BASE } from './forge.js'
import { instantiateObjectTemplate, loadObjectTemplates } from './objectTemplate.js'
import { findTradeSlot } from './trade.js'

/**
 * 교환 실데이터 가드 — 대장간은 무기 이름을 플레이어가 정하고 별칭이 빈 템플릿(900~904)을 쓴다. 별칭이 빈
 * 원하는 아이템(지룡의 이빨·용사의 증표)과 이름을 맞춘 위조품으로 보상을 받을 수 없어야 한다. 방과
 * 몬스터 소지품의 정품은 템플릿과 종류가 다를 수 있어(방 3419 쓰레기통과 방 3511 천룡의 용의 팔찌) 놓인 값
 * 그대로 일치해야 한다.
 */

const templates = loadObjectTemplates()
const rooms = [...loadWorldGraph().values()]
const traders = rooms
  .flatMap((room) => room.creatures)
  .filter((creature) => F_ISSET(creature.flags, MTRADE))
const wantedNumbers = [
  ...new Set(traders.flatMap(({ carry = [] }) => carry.slice(0, 5).filter((n) => n > 0))),
]

/** 아이템을 내용물까지 재귀로 펼친다. */
function flatten(items: readonly ItemInstance[]): ItemInstance[] {
  return items.flatMap((item) => [item, ...flatten(item.contains)])
}

/** 방 바닥과 몬스터 소지품에 놓인 모든 아이템. */
const placedItems = flatten(
  rooms.flatMap((room) => [
    ...room.items,
    ...room.creatures.flatMap((creature) => creature.inventory),
  ]),
)

describe('교환 — 실데이터', () => {
  it('배치된 교역 몬스터가 원하는 아이템은 모두 템플릿이 있다', () => {
    expect(wantedNumbers.length).toBeGreaterThan(0)
    expect(wantedNumbers.filter((objnum) => !templates.has(objnum))).toEqual([])
  })

  it('원하는 아이템의 정품은 자기 칸과 일치한다', () => {
    for (const objnum of wantedNumbers) {
      const template = templates.get(objnum)
      if (template === undefined) throw new Error(`템플릿 없음 ${objnum}`)
      expect(findTradeSlot([objnum], template, templates)).toBe(0)
    }
  })

  it('방과 몬스터 소지품에 놓인 원하는 아이템은 종류가 템플릿과 달라도 자기 칸과 일치한다', () => {
    const genuine = wantedNumbers.flatMap((objnum) => {
      const template = templates.get(objnum)
      return placedItems
        .filter((i) => i.name === template?.name && i.keys[0] === template.keys[0])
        .map((item) => ({ objnum, item, sameType: item.type === template?.type }))
    })
    expect(genuine.filter((g) => !g.sameType).map((g) => g.item.name)).toEqual(
      Array.from({ length: 4 }, () => '용의 팔찌'),
    )
    expect(genuine.filter((g) => findTradeSlot([g.objnum], g.item, templates) !== 0)).toEqual([])
  })

  it('대장간에서 원하는 아이템과 같은 이름으로 만든 무기는 그 칸과 일치하지 않는다', () => {
    for (const kind of [0, 1, 2, 3, 4]) {
      const blank = templates.get(FORGE_TEMPLATE_BASE + kind)
      if (blank === undefined) throw new Error(`대장간 템플릿 없음 ${kind}`)
      for (const objnum of wantedNumbers) {
        const name = templates.get(objnum)?.name ?? ''
        const item = instantiateObjectTemplate(blank, 'forged')
        const forged = craftForgedItem(item, 'forge', { material: 1, temper: 1 }, name)
        expect(findTradeSlot([objnum], forged, templates)).toBeUndefined()
      }
    }
  })
})
