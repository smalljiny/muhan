import { describe, it, expect } from 'vitest'
import { F_ISSET, MTRADE } from '../world/hexFlags.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { craftForgedItem, FORGE_TEMPLATE_BASE } from './forge.js'
import { instantiateObjectTemplate, loadObjectTemplates } from './objectTemplate.js'
import { findTradeSlot } from './trade.js'

/**
 * 교환 실데이터 가드 — 대장간은 무기 이름을 플레이어가 정하고 별칭이 빈 템플릿(900~904)을 쓴다. 별칭이 빈
 * 원하는 아이템(지룡의 이빨·용사의 증표)과 이름을 맞춘 위조품으로 보상을 받을 수 없어야 한다.
 */

const templates = loadObjectTemplates()
const traders = [...loadWorldGraph().values()]
  .flatMap((room) => room.creatures)
  .filter((creature) => F_ISSET(creature.flags, MTRADE))
const wantedNumbers = [
  ...new Set(traders.flatMap(({ carry = [] }) => carry.slice(0, 5).filter((n) => n > 0))),
]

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

  it('대장간에서 원하는 아이템과 같은 이름으로 만든 무기는 어느 칸과도 일치하지 않는다', () => {
    for (const kind of [0, 1, 2, 3, 4]) {
      const blank = templates.get(FORGE_TEMPLATE_BASE + kind)
      if (blank === undefined) throw new Error(`대장간 템플릿 없음 ${kind}`)
      for (const objnum of wantedNumbers) {
        const name = templates.get(objnum)?.name ?? ''
        const item = instantiateObjectTemplate(blank, 'forged')
        const forged = craftForgedItem(item, 'forge', { material: 1, temper: 1 }, name)
        expect(findTradeSlot(wantedNumbers.slice(0, 5), forged, templates)).toBeUndefined()
        expect(findTradeSlot([objnum], forged, templates)).toBeUndefined()
      }
    }
  })
})
