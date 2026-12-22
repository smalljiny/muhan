import { describe, it, expect } from 'vitest'
import { defaultCreatureRng, fromTemplate } from './creatureFactory.js'
import { buildSpawnTemplateIndex } from './spawn.js'

/**
 * 스폰 템플릿 인덱스의 `talk` 복사(monster-keyword-talk D15) — `talk`는 선택 필드라
 * `buildSpawnTemplateIndex`가 빠뜨려도 컴파일이 통과하고 템플릿 스폰 몬스터가 조용히 빈 문구가 된다.
 * 이 파일이 그 누락을 잡는다(spawn.description.test.ts 선례).
 */

type RawTemplate = Parameters<typeof buildSpawnTemplateIndex>[0][number]

function rawTemplate(over: Partial<RawTemplate> = {}): RawTemplate {
  return {
    id: 1,
    name: '노동자',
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
    spells: '0'.repeat(32),
    class: 0,
    intelligence: 0,
    piety: 0,
    experience: 0,
    alignment: 0,
    flags: '0000000000000000',
    numwander: 1,
    ...over,
  }
}

describe('buildSpawnTemplateIndex — talk 복사', () => {
  it('raw의 talk를 엔트리와 fromTemplate 인스턴스까지 싣는다', () => {
    const index = buildSpawnTemplateIndex([rawTemplate({ talk: '일이 고되구먼.' })])
    expect(index.get(1)?.talk).toBe('일이 고되구먼.')
    expect(fromTemplate(1, 50, 0, defaultCreatureRng, index)?.talk).toBe('일이 고되구먼.')
  })
})
