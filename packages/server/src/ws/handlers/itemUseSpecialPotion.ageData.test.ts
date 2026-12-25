import { describe, it, expect } from 'vitest'
import { loadObjectTemplates } from '../../items/objectTemplate.js'
import { POTION } from '../../items/taxonomy.js'
import { F_ISSET, OSPECI } from '../../world/hexFlags.js'

/**
 * 나이 물약 실데이터 가드(magic1.c:542-545·551-553) — 주안과는 pdice 1(하루 감소), 노안과는 pdice 3(하루 증가)인
 * OSPECI 물약이다. 데이터가 바뀌어 다른 pdice를 가리키면 이 테스트가 먼저 깨져야 한다.
 */
const templates = loadObjectTemplates()

describe('나이 물약 — 실데이터', () => {
  it.each([
    [558, '주안과', 1],
    [950, '노안과', 3],
  ])('%i번 %s는 pdice %i인 특수 물약이다', (objnum, name, pdice) => {
    const template = templates.get(objnum)
    expect(template).toEqual(expect.objectContaining({ name, pdice, type: POTION }))
    expect(F_ISSET(template?.flags ?? '', OSPECI)).toBe(true)
  })
})
