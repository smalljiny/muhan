import { describe, it, expect } from 'vitest'
import { serverEventSchema } from './events.js'
import { characterSchema } from '../schema/character.js'

/**
 * 스탯 스냅샷 `character:stats`의 와이어 계약. events.test.ts가 프로젝트 상한(800줄)을 넘지 않게
 * events.combat.test.ts 선례대로 따로 둔다.
 */
describe('character:stats', () => {
  /** 스탯 스냅샷 통지의 최소 유효 payload. 각 케이스가 필요한 필드만 덮어쓴다. */
  const validStats = {
    type: 'character:stats',
    hpCurrent: 12,
    hpMax: 30,
    mpCurrent: 4,
    mpMax: 10,
    experience: 250,
    level: 3,
    stats: [10, 11, 12, 13, 14],
    gold: 537,
    class: 4,
    name: '나래',
    title: '용사',
  }

  it('모든 필드가 채워지면 통과한다', () => {
    const parsed = serverEventSchema.safeParse(validStats)
    expect(parsed.success).toBe(true)
    if (parsed.success && parsed.data.type === 'character:stats') {
      expect(parsed.data.hpCurrent).toBe(12)
      expect(parsed.data.hpMax).toBe(30)
      expect(parsed.data.mpCurrent).toBe(4)
      expect(parsed.data.mpMax).toBe(10)
      expect(parsed.data.experience).toBe(250)
      expect(parsed.data.level).toBe(3)
      expect(parsed.data.stats).toEqual([10, 11, 12, 13, 14])
      expect(parsed.data.gold).toBe(537)
      expect(parsed.data.class).toBe(4)
      expect(parsed.data.name).toBe('나래')
      expect(parsed.data.title).toBe('용사')
    }
  })

  it('경계값은 통과한다 (자원 0, level 1, gold 0)', () => {
    const boundary = {
      ...validStats,
      hpCurrent: 0,
      mpCurrent: 0,
      hpMax: 0,
      mpMax: 0,
      experience: 0,
      level: 1,
      gold: 0,
    }
    expect(serverEventSchema.safeParse(boundary).success).toBe(true)
  })

  // 거부 케이스는 형식이 같아 표로 묶는다(progress:trained 선례). 하한은 characterSchema를 미러한다.
  it.each([
    ['level 0', { level: 0 }],
    ['experience -1', { experience: -1 }],
    ['hpCurrent -1', { hpCurrent: -1 }],
    ['hpMax -1', { hpMax: -1 }],
    ['mpCurrent -1', { mpCurrent: -1 }],
    ['mpMax -1', { mpMax: -1 }],
    ['level 비정수', { level: 1.5 }],
    ['gold -1', { gold: -1 }],
    ['gold 비정수', { gold: 1.5 }],
    ['class 비정수', { class: 4.5 }],
    ['class 문자열', { class: '4' }],
    ['name 빈 문자열', { name: '' }],
    ['name null', { name: null }],
    ['title 빈 문자열', { title: '' }],
    ['title 공백뿐', { title: '  ' }],
    ['title 78바이트 초과', { title: `${'가'.repeat(39)}a` }],
    ['stats 4원소', { stats: [1, 2, 3, 4] }],
    ['stats 6원소', { stats: [1, 2, 3, 4, 5, 6] }],
    ['stats 원소 비정수', { stats: [1, 2, 3, 4, 1.5] }],
    // 상태 이벤트라 상관 키를 싣지 않는다(progress:trained 선례) — strict가 막는다.
    ['correlationId 동승', { correlationId: 'c1' }],
    ['알 수 없는 키', { extra: true }],
  ])('%s이면 거부한다', (_label, patch) => {
    expect(serverEventSchema.safeParse({ ...validStats, ...patch }).success).toBe(false)
  })

  it.each([
    ['고르지 않음(null)', null],
    ['색 표지가 든 글', '{빨}용사'],
    ['78바이트 글', '가'.repeat(39)],
  ])('title이 %s이면 받은 그대로 통과한다', (_label, title) => {
    const parsed = serverEventSchema.safeParse({ ...validStats, title })
    expect(parsed.success).toBe(true)
    expect(parsed.data).toMatchObject({ title })
  })

  it('필수 필드가 빠지면 거부한다', () => {
    const { mpMax: _mpMax, ...withoutMpMax } = validStats
    expect(serverEventSchema.safeParse(withoutMpMax).success).toBe(false)
    const { gold: _gold, ...withoutGold } = validStats
    expect(serverEventSchema.safeParse(withoutGold).success).toBe(false)
    const { stats: _stats, ...withoutStats } = validStats
    expect(serverEventSchema.safeParse(withoutStats).success).toBe(false)
    const { class: _class, ...withoutClass } = validStats
    expect(serverEventSchema.safeParse(withoutClass).success).toBe(false)
    const { name: _name, ...withoutName } = validStats
    expect(serverEventSchema.safeParse(withoutName).success).toBe(false)
    const { title: _title, ...withoutTitle } = validStats
    expect(serverEventSchema.safeParse(withoutTitle).success).toBe(false)
  })

  /**
   * 영속 스키마와의 하한 드리프트 차단 — `progress:studied`의 spells 테스트와 같은 관용구다.
   * 와이어 하한은 `characterSchema`의 대응 필드를 미러한다고 주석이 약속하는데, 리터럴 0을
   * 리터럴 0과 대조하는 테스트는 그 약속을 지키지 못한다. 같은 입력을 양쪽에 통과시켜
   * accept/reject가 일치하는지 본다.
   *
   * `gold`·`class`도 같은 약속(`characterSchema` 미러)을 하므로 대상에 포함한다. `class`는 하한이 없다.
   *
   * `hpMax`·`mpMax`는 대상이 아니다 — `characterSchema`에 대응 필드가 없고(compute-on-read),
   * 미러할 출처가 없어 자원 하한 0만 두기 때문이다.
   */
  it.each(['hpCurrent', 'mpCurrent', 'experience', 'level', 'gold', 'class'] as const)(
    '%s 하한이 characterSchema와 일치한다 (드리프트 차단)',
    (field) => {
      const persisted = characterSchema.shape[field]
      for (const value of [-1, 0, 1, 2]) {
        const wireAccepts = serverEventSchema.safeParse({ ...validStats, [field]: value }).success
        expect(wireAccepts).toBe(persisted.safeParse(value).success)
      }
    },
  )

  /** 능력치 튜플 형태 드리프트 차단 — spells 테스트와 같은 관용구로 `characterSchema.stats`와 대조한다. */
  it('stats 형태가 characterSchema.stats와 일치한다 (드리프트 차단)', () => {
    const statsField = characterSchema.shape.stats
    const cases: readonly number[][] = [
      [1, 2, 3, 4],
      [1, 2, 3, 4, 5],
      [1, 2, 3, 4, 5, 6],
      [1, 2, 3, 4, 1.5],
      [0, 0, 0, 0, 0],
      [-1, 1, 2, 3, 4],
    ]

    for (const stats of cases) {
      const wireAccepts = serverEventSchema.safeParse({ ...validStats, stats }).success
      expect(wireAccepts).toBe(statsField.safeParse(stats).success)
    }
  })
})
