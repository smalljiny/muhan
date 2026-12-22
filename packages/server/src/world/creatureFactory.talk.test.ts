import { describe, it, expect } from 'vitest'
import {
  defaultCreatureRng,
  fromEmbedded,
  fromTemplate,
  type CreatureSource,
} from './creatureFactory.js'

/** 기본 대화 문구 `talk` 복사(monster-keyword-talk D15) — 방 내장·템플릿 두 경로 모두. */

function source(over: Partial<CreatureSource> = {}): CreatureSource {
  return {
    name: '행인',
    level: 1,
    hpmax: 10,
    mpmax: 0,
    dexterity: 10,
    gold: 0,
    special: 0,
    armor: 0,
    thaco: 0,
    ndice: 0,
    sdice: 0,
    pdice: 0,
    flags: '0000000000000000',
    spells: '0'.repeat(32),
    class: 0,
    intelligence: 0,
    piety: 0,
    ...over,
  }
}

const viaEmbedded = (src: CreatureSource) => fromEmbedded(src, 50, 0)
const viaTemplate = (src: CreatureSource) =>
  fromTemplate(7, 50, 0, defaultCreatureRng, new Map([[7, src]]))

describe.each([
  ['fromEmbedded', viaEmbedded],
  ['fromTemplate', viaTemplate],
])('%s — talk 복사', (_name, build) => {
  it('소스의 기본 대화 문구를 그대로 싣는다', () => {
    expect(build(source({ talk: '좋은 날씨군요.' }))?.talk).toBe('좋은 날씨군요.')
  })

  it('소스에 없거나 비어 있으면 빈 문자열이다', () => {
    expect(build(source())?.talk).toBe('')
    expect(build(source({ talk: '' }))?.talk).toBe('')
  })
})
