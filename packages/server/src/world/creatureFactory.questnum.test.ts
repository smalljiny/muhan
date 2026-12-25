import { describe, it, expect } from 'vitest'
import {
  defaultCreatureRng,
  fromEmbedded,
  fromTemplate,
  type CreatureSource,
} from './creatureFactory.js'

/** 임무 번호 `questnum` 복사(monster-kill-quests 스펙 §3.1) — 방 내장·템플릿 두 경로 모두. */

function source(over: Partial<CreatureSource> = {}): CreatureSource {
  return {
    name: '임무 몬스터',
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
])('%s — questnum 복사', (_name, build) => {
  it.each([0, 1, 13])('소스의 임무 번호 %i을 그대로 싣는다', (questnum) => {
    expect(build(source({ questnum }))?.questnum).toBe(questnum)
  })

  it('소스에 없으면 0(임무 없음)이다', () => {
    expect(build(source())?.questnum).toBe(0)
  })
})
