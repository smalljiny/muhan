import { describe, it, expect } from 'vitest'
import type { RoomNode } from 'shared'
import { makeObjectTemplate, makeTemplateIndex } from '../items/objectFixtures.testutil.js'
import { makeBundle, makeCharacter, makeRoom } from './combatWiring.testutil.js'
import { createLiveWorldWiring } from './liveWorldWiring.js'

/**
 * 라이브 월드 묶음의 아이템 템플릿 인덱스(#277 P3) — boot가 넘긴 인스턴스를 wiring 출력에 참조 그대로 싣고,
 * 미지정이면 빈 인덱스다.
 */

function bundleOf() {
  const world = new Map<number, RoomNode>([[7, makeRoom(7)]])
  return makeBundle(world, makeCharacter('char-1', 7)).bundle
}

describe('createLiveWorldWiring — objectTemplates', () => {
  it('묶음의 템플릿 인덱스를 참조 그대로 싣는다', () => {
    const templates = makeTemplateIndex([makeObjectTemplate({ objnum: 10 })])

    const wiring = createLiveWorldWiring({ ...bundleOf(), objectTemplates: templates })

    expect(wiring.objectTemplates).toBe(templates)
  })

  it('미지정이면 빈 인덱스다', () => {
    const wiring = createLiveWorldWiring(bundleOf())

    expect(wiring.objectTemplates.size).toBe(0)
  })
})
