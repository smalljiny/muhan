import { describe, it, expect } from 'vitest'
import {
  SOCIAL_ACTION_VERBS,
  SOCIAL_ACTION_GROUP,
  TARGETED_GROUPS,
  NO_MODIFIER_GROUPS,
  NEVER_TARGET_GROUPS,
  socialActionSchema,
} from '../index.js'

/**
 * 감정표현 동사 표(social-actions-and-world-notices 스펙 D1). 원본 global.c:251의 `보아`와
 * :390-428의 39개를 원본 순서대로 고정한다. 기대값은 표를 import하지 않고 리터럴로 적는다.
 */

const EXPECTED_VERBS = [
  '보아',
  '감정표현',
  '노려봐',
  '끄덕',
  '응',
  '아니',
  '감',
  '감사',
  '미소',
  '청혼',
  '떨어',
  '해',
  '하품',
  '웃어',
  '미안',
  '악수',
  '하이파이브',
  '박수',
  '흡연',
  '담배',
  '절',
  '찔러',
  '춤',
  '노래',
  '울어',
  '달래',
  '당황',
  '생각',
  '부끄러',
  '놀려',
  '설레',
  '잘가',
  '바이',
  '안녕',
  '뽀뽀',
  '윙크',
  '구걸',
  '구박',
  '안아',
  '껴안아',
]

const ALIASES: Record<string, string> = {
  응: '끄덕',
  감사: '감',
  담배: '흡연',
  잘가: '바이',
  껴안아: '안아',
}

describe('SOCIAL_ACTION_VERBS', () => {
  it('원본 순서의 40개 동사를 담는다', () => {
    expect(SOCIAL_ACTION_VERBS).toEqual(EXPECTED_VERBS)
    expect(SOCIAL_ACTION_VERBS).toHaveLength(40)
  })
})

describe('SOCIAL_ACTION_GROUP', () => {
  it('모든 동사가 갈래를 가지며 갈래 값은 35개다', () => {
    for (const verb of EXPECTED_VERBS) {
      expect(SOCIAL_ACTION_GROUP).toHaveProperty(verb)
    }
    expect(Object.keys(SOCIAL_ACTION_GROUP)).toHaveLength(40)
    expect(new Set(Object.values(SOCIAL_ACTION_GROUP)).size).toBe(35)
  })

  it('별칭 다섯 쌍은 정규 동사 갈래로 묶인다', () => {
    const group = SOCIAL_ACTION_GROUP as Record<string, string>
    expect(group['응']).toBe('끄덕')
    expect(group['감사']).toBe('감')
    expect(group['담배']).toBe('흡연')
    expect(group['잘가']).toBe('바이')
    expect(group['껴안아']).toBe('안아')
  })

  it('별칭이 아닌 35개 동사는 자기 자신이 갈래다', () => {
    const group = SOCIAL_ACTION_GROUP as Record<string, string>
    const canonical = EXPECTED_VERBS.filter((verb) => !(verb in ALIASES))
    expect(canonical).toHaveLength(35)
    for (const verb of canonical) {
      expect(group[verb]).toBe(verb)
    }
  })
})

describe('대상·부사 갈래 집합', () => {
  it('TARGETED_GROUPS는 32개이고 감정표현·생각·부끄러를 담지 않는다', () => {
    const targeted = TARGETED_GROUPS as ReadonlySet<string>
    expect(targeted.size).toBe(32)
    expect(targeted.has('감정표현')).toBe(false)
    expect(targeted.has('생각')).toBe(false)
    expect(targeted.has('부끄러')).toBe(false)
  })

  it('TARGETED_GROUPS는 별칭이 아닌 갈래 이름만 담는다', () => {
    const groups = new Set<string>(Object.values(SOCIAL_ACTION_GROUP))
    for (const group of TARGETED_GROUPS) {
      expect(groups.has(group)).toBe(true)
    }
  })

  it('NO_MODIFIER_GROUPS는 감정표현 하나다', () => {
    expect([...NO_MODIFIER_GROUPS]).toEqual(['감정표현'])
  })

  it('NEVER_TARGET_GROUPS는 생각 하나다', () => {
    expect([...NEVER_TARGET_GROUPS]).toEqual(['생각'])
  })
})

describe('socialActionSchema', () => {
  it('40개 동사를 모두 통과한다', () => {
    for (const verb of EXPECTED_VERBS) {
      expect(socialActionSchema.safeParse(verb).success).toBe(true)
    }
  })

  it.each(['춤춰', '', 'emote'])('목록 밖 값 %j를 거부한다', (value) => {
    expect(socialActionSchema.safeParse(value).success).toBe(false)
  })
})
