import { describe, it, expect, vi } from 'vitest'
import { buildSpawnTemplateIndex, loadSpawnTemplates } from './spawn.js'
import { fromTemplate, defaultCreatureRng, type CarryRoller } from './creatureFactory.js'

/**
 * 스폰 템플릿 인덱스의 `carry` 복사 — `carry`는 선택 필드라 `buildSpawnTemplateIndex`가 빠뜨려도
 * 컴파일이 통과하고 몬스터가 조용히 빈손이 된다. 이 파일이 그 누락을 잡는다.
 */

type RawTemplate = Parameters<typeof buildSpawnTemplateIndex>[0][number]

function rawTemplate(over: Partial<RawTemplate> = {}): RawTemplate {
  return {
    id: 123,
    name: '고정몹',
    level: 4,
    hpmax: 20,
    mpmax: 0,
    dexterity: 14,
    gold: 100,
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
    experience: 300,
    alignment: 250,
    flags: '0000000000000000',
    numwander: 1,
    ...over,
  }
}

describe('buildSpawnTemplateIndex — carry 복사', () => {
  it('raw의 carry를 같은 값의 새 배열로 싣는다', () => {
    const raw = rawTemplate({ carry: [500, 0, 0, 0, 0, 0, 0, 0, 0, 7] })
    const entry = buildSpawnTemplateIndex([raw]).get(123)
    expect(entry?.carry).toEqual([500, 0, 0, 0, 0, 0, 0, 0, 0, 7])
    expect(entry?.carry).not.toBe(raw.carry)
  })

  it('raw에 carry가 없으면 엔트리에 carry 키를 두지 않는다', () => {
    const entry = buildSpawnTemplateIndex([rawTemplate()]).get(123)
    expect(entry).toBeDefined()
    expect(entry?.carry).toBeUndefined()
    expect(entry !== undefined && 'carry' in entry).toBe(false)
  })
})

describe('loadSpawnTemplates — creatures.json carry', () => {
  it('모든 엔트리가 길이 10 carry를 갖고, 빈칸 아닌 엔트리 389·슬롯 2,623이다', () => {
    const templates = [...loadSpawnTemplates().values()]
    expect(templates).toHaveLength(674)
    expect(templates.every((t) => t.carry?.length === 10)).toBe(true)
    const filled = templates.filter((t) => (t.carry ?? []).some((n) => n !== 0))
    expect(filled).toHaveLength(389)
    const slots = templates.reduce(
      (sum, t) => sum + (t.carry ?? []).filter((n) => n !== 0).length,
      0,
    )
    expect(slots).toBe(2623)
  })

  it('실데이터 템플릿의 carry가 fromTemplate을 거쳐 굴림기 입력으로 전달된다', () => {
    const templates = loadSpawnTemplates()
    const roller = vi.fn<CarryRoller>(() => [])
    fromTemplate(0, 50, 0, defaultCreatureRng, templates, { roller, valueMode: 'fixed' })
    expect(roller).toHaveBeenCalledTimes(1)
    expect(roller.mock.calls[0]?.[0].carry).toEqual(templates.get(0)?.carry)
    expect(roller.mock.calls[0]?.[0].valueMode).toBe('fixed')
  })
})
