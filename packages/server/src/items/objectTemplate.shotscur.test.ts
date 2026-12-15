import { describe, it, expect } from 'vitest'
import { loadWorldFile } from 'shared'
import {
  buildObjectTemplateIndex,
  loadObjectTemplates,
  type RawObjectTemplate,
} from './objectTemplate.js'

/**
 * 템플릿 shotscur — 템플릿에서 새 아이템을 만들 때의 초기값으로 raw의 shotscur를 싣는다(스펙 D7).
 */

const RAW: RawObjectTemplate = {
  id: 7,
  name: '보따리',
  description: '',
  keys: ['보따리'],
  value: 10,
  weight: 5,
  type: 8,
  adjustment: 0,
  shotsmax: 9,
  shotscur: 3,
  ndice: 0,
  sdice: 0,
  pdice: 0,
  armor: 0,
  wearflag: 0,
  magicpower: 0,
  magicrealm: 0,
  special: 0,
  questnum: 0,
  flags: '0000000000000000',
}

describe('buildObjectTemplateIndex shotscur', () => {
  it('raw의 shotscur를 그대로 싣는다(shotsmax로 대신하지 않음)', () => {
    const t = buildObjectTemplateIndex([RAW]).get(7)
    expect(t?.shotscur).toBe(3)
  })
})

describe('loadObjectTemplates shotscur (실데이터)', () => {
  const raw = loadWorldFile<RawObjectTemplate[]>('objects.json')
  const rawById = new Map(raw.map((o) => [o.id, o]))
  const templates = [...loadObjectTemplates().values()]

  it('모든 템플릿의 shotscur가 같은 id raw의 shotscur와 같다', () => {
    expect(templates.length).toBeGreaterThan(0)
    for (const t of templates) {
      expect(t.shotscur).toBe(rawById.get(t.objnum)?.shotscur)
    }
  })

  it('shotscur가 shotsmax와 다른 템플릿이 하나 이상 있다', () => {
    expect(templates.some((t) => Number.isInteger(t.shotscur) && t.shotscur !== t.shotsmax)).toBe(
      true,
    )
  })
})
