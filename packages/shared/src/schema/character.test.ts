import { describe, it, expect } from 'vitest'
// 배럴을 통해 임포트 — 다섯 스키마 파일 + 배럴 전체를 커버리지에 태운다.
import {
  characterSchema,
  CHARACTER_NAME_MAX,
  ALIGNMENT_MIN,
  ALIGNMENT_MAX,
  type Character,
} from './index.js'
import { validCharacter } from './character.testutil.js'

// 유효한 캐릭터 문서 하나를 만든 뒤 케이스별로 변형한다.
// 이 파일의 바탕 문서는 schemaVersion 1이다.
const SCHEMA_V1 = { schemaVersion: 1 }

describe('characterSchema', () => {
  it('유효한 문서를 통과시킨다', () => {
    const result = characterSchema.safeParse(validCharacter(SCHEMA_V1))
    expect(result.success).toBe(true)
  })

  it('name이 빈 문자열이면 거부한다', () => {
    const result = characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), name: '' })
    expect(result.success).toBe(false)
  })

  it('name이 40자면 통과하고 41자면 거부한다 (CHARACTER_NAME_MAX 상한)', () => {
    expect(
      characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), name: '가'.repeat(40) }).success,
    ).toBe(true)
    expect(
      characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), name: '가'.repeat(41) }).success,
    ).toBe(false)
  })

  it('CHARACTER_NAME_MAX를 스키마 배럴로 노출한다 (값 40)', () => {
    expect(CHARACTER_NAME_MAX).toBe(40)
  })

  it('stats가 5-length 튜플이 아니면 거부한다', () => {
    const four = characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), stats: [1, 2, 3, 4] })
    expect(four.success).toBe(false)
    const six = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      stats: [1, 2, 3, 4, 5, 6],
    })
    expect(six.success).toBe(false)
  })

  it('stats 원소가 정수가 아니면 거부한다', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      stats: [1, 2, 3, 4, 1.5],
    })
    expect(result.success).toBe(false)
  })

  it('gold가 음수이면 거부한다', () => {
    const result = characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), gold: -1 })
    expect(result.success).toBe(false)
  })

  it('class·race가 정수가 아니면 거부한다', () => {
    expect(characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), class: 1.2 }).success).toBe(
      false,
    )
    expect(characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), race: 'human' }).success).toBe(
      false,
    )
  })

  it('schemaVersion이 없으면 거부한다 (필수)', () => {
    const doc = validCharacter(SCHEMA_V1) as Partial<Character>
    delete doc.schemaVersion
    expect(characterSchema.safeParse(doc).success).toBe(false)
  })

  it('_id가 없으면 거부한다 (필수)', () => {
    const doc = validCharacter(SCHEMA_V1) as Partial<Character>
    delete doc._id
    expect(characterSchema.safeParse(doc).success).toBe(false)
  })

  it('권한 인벤토리 배열 필드를 담으면 거부한다 (strict — 조용한 strip 없이 드리프트를 에러로)', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      inventory: ['obj-1', 'obj-2'],
    })
    expect(result.success).toBe(false)
  })

  it('자격증명 필드를 담으면 거부한다 (strict)', () => {
    expect(
      characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), password: 'secret' }).success,
    ).toBe(false)
  })

  it('accountId가 없으면 거부한다 (필수 FK)', () => {
    const doc = validCharacter(SCHEMA_V1) as Partial<Character>
    delete doc.accountId
    expect(characterSchema.safeParse(doc).success).toBe(false)
  })

  it('accountId·status를 담은 문서를 통과시킨다', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      accountId: 'acc-42',
      status: 'active',
    })
    expect(result.success).toBe(true)
  })

  it('status를 생략하면 active로 기본값을 채운다', () => {
    const doc = validCharacter(SCHEMA_V1) as Partial<Character>
    delete doc.status
    const result = characterSchema.safeParse(doc)
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.status).toBe('active')
  })

  it('deletedAt은 선택 필드다 (soft-delete)', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      status: 'deleted',
      deletedAt: new Date('2026-07-16T00:00:00Z'),
    })
    expect(result.success).toBe(true)
  })

  it('gender·weapon은 선택 필드다 (생략해도 통과 — 기존 픽스처 불변)', () => {
    const doc = validCharacter(SCHEMA_V1) as Partial<Character>
    expect('gender' in doc).toBe(false)
    expect('weapon' in doc).toBe(false)
    const result = characterSchema.safeParse(doc)
    expect(result.success).toBe(true)
  })

  it('alignment가 없으면 거부한다 (required로 올림 — 학습 게이트·전투가 값을 요구)', () => {
    // 픽스처는 alignment: 1을 담으므로, 제거해야 required로 올린 효과가 드러난다.
    const doc = validCharacter(SCHEMA_V1) as Partial<Character>
    delete doc.alignment
    expect(characterSchema.safeParse(doc).success).toBe(false)
  })

  it('alignment=0(원본 생성 중립값)을 통과시킨다', () => {
    const result = characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), alignment: 0 })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.alignment).toBe(0)
  })

  it('ALIGNMENT_MIN·ALIGNMENT_MAX는 원본 클램프 경계 -1000·1000이다 (creature.c:305-309)', () => {
    expect(ALIGNMENT_MIN).toBe(-1000)
    expect(ALIGNMENT_MAX).toBe(1000)
  })

  it('alignment 경계값 -1000·1000을 통과시킨다', () => {
    for (const boundary of [ALIGNMENT_MIN, ALIGNMENT_MAX]) {
      expect(
        characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), alignment: boundary }).success,
      ).toBe(true)
    }
  })

  it('alignment 범위 밖(-1001·1001)과 비정수(1.5)를 거부한다', () => {
    for (const invalid of [-1001, 1001, 1.5]) {
      expect(
        characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), alignment: invalid }).success,
      ).toBe(false)
    }
  })

  it('gender·weapon·alignment 정수를 담은 문서를 통과시킨다 (생성 선택 저장)', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      gender: 1,
      weapon: 2,
      alignment: 2,
    })
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.gender).toBe(1)
      expect(result.data.weapon).toBe(2)
      expect(result.data.alignment).toBe(2)
    }
  })

  it('gender가 정수가 아니면 거부한다', () => {
    expect(characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), gender: 1.5 }).success).toBe(
      false,
    )
  })

  it('hpCurrent·mpCurrent·level이 없으면 거부한다 (전투 필수 영속 필드)', () => {
    // D3 차이: gender/weapon/alignment는 선택이지만 이 3필드는 전투가 값을 요구해 required다.
    const base = validCharacter(SCHEMA_V1) as Partial<Character>
    delete base.hpCurrent
    delete base.mpCurrent
    delete base.level
    expect(characterSchema.safeParse(base).success).toBe(false)
  })

  it('level이 1 미만이면 거부한다', () => {
    expect(characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), level: 0 }).success).toBe(
      false,
    )
  })

  it('hpCurrent가 음수이면 거부한다', () => {
    expect(characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), hpCurrent: -1 }).success).toBe(
      false,
    )
  })

  it('experience가 없으면 거부한다 (레벨링 필수 영속 필드)', () => {
    // level/hpCurrent/mpCurrent와 동렬 — v2 문서는 load 직전 backfillCharacterV3가 올린다.
    const doc = validCharacter(SCHEMA_V1) as Partial<Character>
    delete doc.experience
    expect(characterSchema.safeParse(doc).success).toBe(false)
  })

  it('experience가 음수이면 거부한다', () => {
    expect(
      characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), experience: -1 }).success,
    ).toBe(false)
  })

  it('experience가 정수가 아니면 거부한다', () => {
    expect(
      characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), experience: 1.5 }).success,
    ).toBe(false)
  })

  it('statusEffects를 생략해도 통과한다 (선택 필드 — 기존 픽스처 불변)', () => {
    const doc = validCharacter(SCHEMA_V1) as Partial<Character>
    expect('statusEffects' in doc).toBe(false)
    const result = characterSchema.safeParse(doc)
    expect(result.success).toBe(true)
    // .optional()이 .default({})가 아님을 런타임에서 고정한다 — default였다면 파싱 후 {}가 주입된다.
    if (result.success) expect(result.data.statusEffects).toBeUndefined()
  })

  it('poison·disease·blind를 담은 statusEffects 문서를 통과시킨다 (절대-틱 만료)', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      statusEffects: {
        poison: { until: 120, interval: 6 },
        disease: { until: 300, interval: 12 },
        blind: { until: 50 },
      },
    })
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.statusEffects?.poison).toEqual({ until: 120, interval: 6 })
      expect(result.data.statusEffects?.blind).toEqual({ until: 50 })
    }
  })

  it('statusEffects의 각 효과는 선택적이다 (poison만 담아도 통과)', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      statusEffects: { poison: { until: 60, interval: 6 } },
    })
    expect(result.success).toBe(true)
  })

  it('blind만 담은 statusEffects를 통과시킨다 (until만 요구)', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      statusEffects: { blind: { until: 5 } },
    })
    expect(result.success).toBe(true)
  })

  it('blind에 interval을 담으면 거부한다 (strictObject — until만 허용)', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      statusEffects: { blind: { until: 5, interval: 3 } },
    })
    expect(result.success).toBe(false)
  })

  it('poison의 until이 음수이면 거부한다', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      statusEffects: { poison: { until: -1, interval: 6 } },
    })
    expect(result.success).toBe(false)
  })

  it('poison에 interval이 없으면 거부한다 (until+interval 요구)', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      statusEffects: { poison: { until: 60 } },
    })
    expect(result.success).toBe(false)
  })

  it('silence·fear를 담은 statusEffects 문서를 통과시킨다 (절대-틱 만료, until만)', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      statusEffects: { silence: { until: 100 }, fear: { until: 100 } },
    })
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.statusEffects?.silence).toEqual({ until: 100 })
      expect(result.data.statusEffects?.fear).toEqual({ until: 100 })
    }
  })

  // 두 신규 효과는 계약이 동일하다(개별 선택 + until-only strictObject) — 키별 복제 대신
  // 테이블로 고정한다(debuffEffects.test.ts의 fear/silence it.each 선례).
  it.each(['silence', 'fear'] as const)(
    '%s는 개별 선택이며 until만 갖는다 (음수·없음·미정의 키 거부)',
    (key) => {
      const parse = (effect: unknown): boolean =>
        characterSchema.safeParse({
          ...validCharacter(SCHEMA_V1),
          statusEffects: { [key]: effect },
        }).success
      expect(parse({ until: 100 })).toBe(true)
      expect(parse({ until: -1 })).toBe(false)
      expect(parse({})).toBe(false)
      // strictObject 보존 — blind 선례대로 간격을 갖지 않는다.
      expect(parse({ until: 100, interval: 6 })).toBe(false)
    },
  )

  it('silence·fear를 생략한 기존 v5 형태 문서의 parse 결과가 불변이다 (회귀)', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      statusEffects: {
        poison: { until: 120, interval: 6 },
        disease: { until: 300, interval: 12 },
        blind: { until: 50 },
      },
    })
    expect(result.success).toBe(true)
    // 전체 객체 동등성 — silence·fear 키가 주입되지 않고 기존 3필드가 그대로임을 고정한다.
    // toEqual은 undefined 값 프로퍼티를 무시하므로 `silence: undefined` 주입을 놓친다 —
    // toStrictEqual이라야 키 미주입(.default 오도입 포함)을 실제로 강제한다.
    if (result.success) {
      expect(result.data.statusEffects).toStrictEqual({
        poison: { until: 120, interval: 6 },
        disease: { until: 300, interval: 12 },
        blind: { until: 50 },
      })
    }
  })

  it('spells가 없으면 거부한다 (지식 비트마스크 필수 영속 필드)', () => {
    // D1 차이: hpCurrent/experience와 동렬 — v4 문서는 load 직전 backfillCharacterV5가 올린다.
    const doc = validCharacter(SCHEMA_V1) as Partial<Character>
    delete doc.spells
    expect(characterSchema.safeParse(doc).success).toBe(false)
  })

  it('spells가 16-length 배열이 아니면 거부한다 (uint8[16]=128비트)', () => {
    expect(
      characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), spells: new Array(15).fill(0) })
        .success,
    ).toBe(false)
    expect(
      characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), spells: new Array(17).fill(0) })
        .success,
    ).toBe(false)
  })

  it('spells 원소가 정수가 아니면 거부한다', () => {
    const bad = new Array<number>(16).fill(0)
    bad[0] = 1.5
    expect(characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), spells: bad }).success).toBe(
      false,
    )
  })

  it('spells 원소가 uint8 범위(0–255)를 벗어나면 거부한다 (부호확장 knows 우회 차단)', () => {
    const neg = new Array<number>(16).fill(0)
    neg[0] = -1
    expect(characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), spells: neg }).success).toBe(
      false,
    )
    const over = new Array<number>(16).fill(0)
    over[0] = 256
    expect(characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), spells: over }).success).toBe(
      false,
    )
  })

  it('realm이 없으면 거부한다 (realm 누적경험치 필수 영속 필드)', () => {
    const doc = validCharacter(SCHEMA_V1) as Partial<Character>
    delete doc.realm
    expect(characterSchema.safeParse(doc).success).toBe(false)
  })

  it('realm이 4-length 튜플이 아니면 거부한다', () => {
    expect(
      characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), realm: [0, 0, 0] }).success,
    ).toBe(false)
    expect(
      characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), realm: [0, 0, 0, 0, 0] }).success,
    ).toBe(false)
  })

  it('realm 원소가 정수가 아니면 거부한다', () => {
    expect(
      characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), realm: [0, 1.5, 0, 0] }).success,
    ).toBe(false)
  })

  it('realm 원소가 음수이면 거부한다 (누적경험치는 비음수)', () => {
    expect(
      characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), realm: [0, -1, 0, 0] }).success,
    ).toBe(false)
  })

  it('buffs를 생략해도 통과한다 (선택 필드 — 기존 픽스처 불변)', () => {
    const doc = validCharacter(SCHEMA_V1) as Partial<Character>
    expect('buffs' in doc).toBe(false)
    const result = characterSchema.safeParse(doc)
    expect(result.success).toBe(true)
    // .optional()이 .default({})가 아님을 런타임에서 고정한다.
    if (result.success) expect(result.data.buffs).toBeUndefined()
  })

  it('주문번호별 {until} 엔트리를 담은 buffs 문서를 통과시킨다 (절대-틱 만료)', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      buffs: { '4': { until: 120 }, '22': { until: 300 } },
    })
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.buffs?.['4']).toEqual({ until: 120 })
    }
  })

  it('buffs가 카탈로그 밖 주문번호 키를 담으면 거부한다 (strictObject — 드리프트를 에러로)', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      buffs: { '999': { until: 5 } },
    })
    expect(result.success).toBe(false)
  })

  it('buffs 엔트리에 interval을 담으면 거부한다 (strictObject — until만 허용)', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      buffs: { '4': { until: 5, interval: 3 } },
    })
    expect(result.success).toBe(false)
  })

  it('buffs 엔트리의 until이 음수이면 거부한다', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      buffs: { '4': { until: -1 } },
    })
    expect(result.success).toBe(false)
  })
})

describe('characterSchema dailyUses (v7)', () => {
  it('dailyUses가 없으면 거부한다 (required)', () => {
    const doc = validCharacter(SCHEMA_V1) as Partial<Character>
    delete doc.dailyUses
    expect(characterSchema.safeParse(doc).success).toBe(false)
  })

  it('정상 dailyUses 문서를 통과시킨다', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      dailyUses: { fullHeal: { cur: 3, lastReset: 1_765_000_000 } },
    })
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.dailyUses.fullHeal).toEqual({ cur: 3, lastReset: 1_765_000_000 })
    }
  })

  it('fullHeal 밖의 키를 담으면 거부한다 (strictObject)', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      dailyUses: { fullHeal: { cur: 10, lastReset: 0 }, teleport: { cur: 1, lastReset: 0 } },
    })
    expect(result.success).toBe(false)
  })

  it('fullHeal이 없으면 거부한다', () => {
    const result = characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), dailyUses: {} })
    expect(result.success).toBe(false)
  })

  it('카운터에 max 같은 미정의 키를 담으면 거부한다 (max 미저장)', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      dailyUses: { fullHeal: { cur: 10, lastReset: 0, max: 10 } },
    })
    expect(result.success).toBe(false)
  })

  it('cur가 음수이면 거부한다', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      dailyUses: { fullHeal: { cur: -1, lastReset: 0 } },
    })
    expect(result.success).toBe(false)
  })

  it('lastReset이 정수가 아니면 거부한다', () => {
    const result = characterSchema.safeParse({
      ...validCharacter(SCHEMA_V1),
      dailyUses: { fullHeal: { cur: 10, lastReset: 1.5 } },
    })
    expect(result.success).toBe(false)
  })
})

// 컴파일 타임 가드 — Character 추론 타입에 accountId 키가 있고 inventory/자격증명 키가 없음을 tsc가 강제한다.
type _NoInventory = 'inventory' extends keyof Character ? never : true
type _HasAccountId = 'accountId' extends keyof Character ? true : never
type _NoPassword = 'password' extends keyof Character ? never : true
const _noInventory: _NoInventory = true
const _hasAccountId: _HasAccountId = true
const _noPassword: _NoPassword = true
void _noInventory
void _hasAccountId
void _noPassword

describe('characterSchema 성격 플래그', () => {
  const PERSONALITY_KEYS = ['hidden', 'dmInvisible', 'chaos', 'wimpy', 'family'] as const

  it('5필드가 없는 문서를 통과시키고 파싱 결과에 5개 키를 만들지 않는다 (.default 없음)', () => {
    const result = characterSchema.safeParse(validCharacter(SCHEMA_V1))
    expect(result.success).toBe(true)
    if (result.success) {
      for (const key of PERSONALITY_KEYS) expect(key in result.data).toBe(false)
    }
  })

  it('켜짐 값을 그대로 왕복한다', () => {
    const on = {
      hidden: { until: 0 },
      dmInvisible: true,
      chaos: true,
      wimpy: { threshold: 2 },
      family: { id: 1 },
    }
    const result = characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), ...on })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data).toMatchObject(on)
  })

  it('꺼짐 값(null/false)을 그대로 왕복한다 (D3 — 끄기는 명시 대입)', () => {
    const off = { hidden: null, dmInvisible: false, chaos: false, wimpy: null, family: null }
    const result = characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), ...off })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data).toMatchObject(off)
  })

  it.each([
    ['hidden.until -1', { hidden: { until: -1 } }],
    ['hidden.until 1.5', { hidden: { until: 1.5 } }],
    ['wimpy.threshold 1', { wimpy: { threshold: 1 } }],
    ['wimpy.threshold 2.5', { wimpy: { threshold: 2.5 } }],
    ['family.id 0', { family: { id: 0 } }],
    ['family.id 1.5', { family: { id: 1.5 } }],
    ['dmInvisible 1', { dmInvisible: 1 }],
    ["dmInvisible 'true'", { dmInvisible: 'true' }],
    ['chaos 1', { chaos: 1 }],
    ["chaos 'true'", { chaos: 'true' }],
  ])('범위·타입 밖 값을 거부한다: %s', (_label, patch) => {
    expect(characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), ...patch }).success).toBe(
      false,
    )
  })

  it.each([
    ['hidden 미정의 키', { hidden: { until: 5, extra: 1 } }],
    ['wimpy 빈 객체', { wimpy: {} }],
    ['family 미정의 키', { family: { id: 1, name: 'x' } }],
  ])('strictObject 형태 위반을 거부한다: %s', (_label, patch) => {
    expect(characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), ...patch }).success).toBe(
      false,
    )
  })
})

describe('characterSchema familyRecall (PFRTUN 패거리 귀환)', () => {
  it('키가 없는 문서를 통과시키고 파싱 결과에 키를 만들지 않는다 (backfill·.default 없음)', () => {
    const result = characterSchema.safeParse(validCharacter(SCHEMA_V1))
    expect(result.success).toBe(true)
    if (result.success) expect('familyRecall' in result.data).toBe(false)
  })

  it.each([true, false])('familyRecall %s를 그대로 왕복한다', (familyRecall) => {
    const result = characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), familyRecall })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.familyRecall).toBe(familyRecall)
  })

  it.each([
    ["문자열 'yes'", 'yes'],
    ['숫자 1', 1],
  ])('boolean이 아닌 값을 거부한다: %s', (_label, familyRecall) => {
    expect(characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), familyRecall }).success).toBe(
      false,
    )
  })
})

describe('characterSchema 수신 거부 noTells·noBroadcast·noCheer (PIGNOR·PNOBRD·PNOBR2)', () => {
  const fields = ['noTells', 'noBroadcast', 'noCheer'] as const

  it.each(fields)('%s 키가 없는 문서를 통과시키고 키를 만들지 않는다 (D11)', (field) => {
    const result = characterSchema.safeParse(validCharacter(SCHEMA_V1))
    expect(result.success).toBe(true)
    if (result.success) expect(field in result.data).toBe(false)
  })

  it.each(fields.flatMap((field) => [true, false].map((on) => [field, on] as const)))(
    '%s %s를 그대로 왕복한다',
    (field, on) => {
      const result = characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), [field]: on })
      expect(result.success).toBe(true)
      if (result.success) expect(result.data[field]).toBe(on)
    },
  )

  it.each(fields.flatMap((field) => ['yes', 1].map((value) => [field, value] as const)))(
    '%s에 boolean이 아닌 값 %s를 거부한다',
    (field, value) => {
      expect(
        characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), [field]: value }).success,
      ).toBe(false)
    },
  )
})

describe('characterSchema upDmg (PUPDMG 잠력격발)', () => {
  it('키가 없는 문서를 통과시키고 파싱 결과에 키를 만들지 않는다 (backfill·.default 없음)', () => {
    const result = characterSchema.safeParse(validCharacter(SCHEMA_V1))
    expect(result.success).toBe(true)
    if (result.success) expect('upDmg' in result.data).toBe(false)
  })

  it.each([
    ['null', null],
    ['꺼짐 {until: null, readyAt: 0}', { until: null, readyAt: 0 }],
    ['켜짐 {until: 1120, readyAt: 2200}', { until: 1120, readyAt: 2200 }],
  ])('값을 그대로 왕복한다: %s', (_label, upDmg) => {
    const result = characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), upDmg })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.upDmg).toEqual(upDmg)
  })

  it.each([
    ['until -1', { until: -1, readyAt: 0 }],
    ['until 1.5', { until: 1.5, readyAt: 0 }],
    ['readyAt -1', { until: null, readyAt: -1 }],
    ['readyAt 1.5', { until: null, readyAt: 1.5 }],
    ['readyAt 누락', { until: 10 }],
    ['readyAt null', { until: 10, readyAt: null }],
    ['until 누락', { readyAt: 10 }],
    ['미정의 키', { until: 10, readyAt: 20, extra: 1 }],
  ])('범위·형태 밖 값을 거부한다: %s', (_label, upDmg) => {
    expect(characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), upDmg }).success).toBe(false)
  })
})

describe('characterSchema selfBuffs (직업 자기 강화 기술)', () => {
  it('키가 없는 문서를 통과시키고 파싱 결과에 키를 만들지 않는다 (backfill·.default 없음)', () => {
    const result = characterSchema.safeParse(validCharacter(SCHEMA_V1))
    expect(result.success).toBe(true)
    if (result.success) expect('selfBuffs' in result.data).toBe(false)
  })

  it.each([
    ['빈 객체 {}', {}],
    ['켜짐 haste {until: 10, readyAt: 20}', { haste: { until: 10, readyAt: 20 } }],
    ['꺼짐 pray {until: null, readyAt: 0}', { pray: { until: null, readyAt: 0 } }],
    [
      '다섯 키 모두',
      {
        haste: { until: 10, readyAt: 20 },
        pray: { until: null, readyAt: 30 },
        power: { until: 40, readyAt: 50 },
        accurate: { until: null, readyAt: 0 },
        meditate: { until: 60, readyAt: 70 },
      },
    ],
  ])('값을 그대로 왕복한다: %s', (_label, selfBuffs) => {
    const result = characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), selfBuffs })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.selfBuffs).toEqual(selfBuffs)
  })

  it.each([
    ['모르는 키 upDmg', { upDmg: { until: 10, readyAt: 20 } }],
    ['엔트리의 추가 필드', { haste: { until: 10, readyAt: 20, extra: 1 } }],
    ['readyAt -1', { haste: { until: null, readyAt: -1 } }],
    ['until -1', { haste: { until: -1, readyAt: 0 } }],
    ['until 1.5', { haste: { until: 1.5, readyAt: 0 } }],
    ['readyAt 누락', { haste: { until: 10 } }],
  ])('범위·형태 밖 값을 거부한다: %s', (_label, selfBuffs) => {
    expect(characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), selfBuffs }).success).toBe(
      false,
    )
  })
})

describe('characterSchema trapPrepare (PPREPA 경계)', () => {
  it('키가 없는 문서를 통과시키고 파싱 결과에 키를 만들지 않는다 (backfill·.default 없음)', () => {
    const result = characterSchema.safeParse(validCharacter(SCHEMA_V1))
    expect(result.success).toBe(true)
    if (result.success) expect('trapPrepare' in result.data).toBe(false)
  })

  it.each([
    ['null', null],
    ['꺼짐 {active: false, readyAt: 0}', { active: false, readyAt: 0 }],
    ['켜짐 {active: true, readyAt: 1015}', { active: true, readyAt: 1015 }],
  ])('값을 그대로 왕복한다: %s', (_label, trapPrepare) => {
    const result = characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), trapPrepare })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.trapPrepare).toEqual(trapPrepare)
  })

  it.each([
    ['readyAt -1', { active: true, readyAt: -1 }],
    ['readyAt 1.5', { active: true, readyAt: 1.5 }],
    ['readyAt 누락', { active: true }],
    ['active 누락', { readyAt: 10 }],
    ['active 숫자', { active: 1, readyAt: 10 }],
    ['미정의 키', { active: true, readyAt: 10, extra: 1 }],
  ])('범위·형태 밖 값을 거부한다: %s', (_label, trapPrepare) => {
    expect(characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), trapPrepare }).success).toBe(
      false,
    )
  })
})

describe('characterSchema lastSeenTick', () => {
  it('필드가 없는 기존 문서를 통과시키고 키를 만들지 않는다 (.default 없음 — G5·D8)', () => {
    const result = characterSchema.safeParse(validCharacter(SCHEMA_V1))
    expect(result.success).toBe(true)
    if (result.success) expect('lastSeenTick' in result.data).toBe(false)
  })

  it.each([0, 1_765_000_000])('0 이상 정수를 그대로 왕복한다: %d', (tick) => {
    const result = characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), lastSeenTick: tick })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.lastSeenTick).toBe(tick)
  })

  it.each([
    ['음수 -1', -1],
    ['소수 1.5', 1.5],
    ["문자열 '1'", '1'],
  ])('범위·타입 밖 값을 거부한다: %s', (_label, tick) => {
    expect(
      characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), lastSeenTick: tick }).success,
    ).toBe(false)
  })
})

describe('characterSchema exploredRooms', () => {
  const parse = (exploredRooms: unknown) =>
    characterSchema.safeParse({ ...validCharacter(SCHEMA_V1), exploredRooms })

  it('필드가 없는 기존 문서를 통과시키고 키를 만들지 않는다', () => {
    const result = characterSchema.safeParse(validCharacter(SCHEMA_V1))
    expect(result.success).toBe(true)
    if (result.success) expect('exploredRooms' in result.data).toBe(false)
  })

  it.each([
    ['빈 기록', ''],
    ['한 바이트', 'AQ=='],
    ['최대 1,504자', 'A'.repeat(1504)],
  ])('base64 문자열을 그대로 왕복한다: %s', (_label, exploredRooms) => {
    expect(parse(exploredRooms).data?.exploredRooms).toBe(exploredRooms)
  })

  it.each([
    ['1,508자(올바른 base64)', 'A'.repeat(1508)],
    ['base64 밖의 글자', '가나다라'],
    ['base64url 글자', 'ab-_'],
    ['채움 문자가 빠진 길이', 'AQ'],
    ['숫자', 1],
    ['null', null],
  ])('거부한다: %s', (_label, exploredRooms) => {
    expect(parse(exploredRooms).success).toBe(false)
  })
})
