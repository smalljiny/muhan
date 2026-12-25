import { describe, it, expect } from 'vitest'
import { buildSpawnTemplateIndex, loadSpawnTemplates } from './spawn.js'
import { fromTemplate, defaultCreatureRng } from './creatureFactory.js'

/**
 * 스폰 템플릿 인덱스의 `description` 복사(info-look-target D5) — `description`은 선택 필드라
 * `buildSpawnTemplateIndex`가 빠뜨려도 컴파일이 통과하고 템플릿 스폰 몬스터가 조용히 빈 묘사가 된다.
 * 이 파일이 그 누락을 잡는다(spawn.carry.test.ts 선례).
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

describe('buildSpawnTemplateIndex — description 복사', () => {
  it('raw의 description을 엔트리에 싣는다', () => {
    const raw = rawTemplate({ description: '억세보이는 노동자가 서있습니다.' })
    expect(buildSpawnTemplateIndex([raw]).get(1)?.description).toBe(
      '억세보이는 노동자가 서있습니다.',
    )
  })
})

describe('loadSpawnTemplates — creatures.json description', () => {
  it('기준 데이터 노동자 템플릿의 묘사가 fromTemplate 인스턴스까지 전달된다', () => {
    const templates = loadSpawnTemplates()
    const entry = [...templates.entries()].find(([, t]) => t.name === '노동자')
    expect(entry).toBeDefined()
    const [id] = entry ?? [-1]
    const creature = fromTemplate(id, 50, 0, defaultCreatureRng, templates)
    expect(creature?.description).toBe('억세보이는 노동자가 서있습니다.')
  })
})
