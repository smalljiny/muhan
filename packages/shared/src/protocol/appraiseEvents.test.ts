import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import { serverEventSchema } from './events.js'
import { appraiseResultSchema, appraiseTraitSchema } from './appraiseEvents.js'

/**
 * 감정(appraise) 와이어 계약 테스트(item-burn-appraise 스펙 §3.2). 원본 info_obj(command3.c:958-1045).
 *
 * 명령은 `info:query{action:'appraise'}` — 빈 target을 허용하고 서버가 원문으로 거부한다. 결과는
 * `info:result{action:'appraise'}`이며 서버는 값만, 문구는 클라이언트가 원본 줄 형식으로 그린다.
 */
function acceptsCommand(command: Record<string, unknown>): boolean {
  return clientCommandSchema.safeParse(command).success
}

const ORIGINAL_TRAIT_ORDER = ['noMage', 'goodOnly', 'evilOnly', 'enchanted', 'noMale', 'noFemale']

const DICE = { sdice: 2, ndice: 6, pdice: 1, adjustment: 0 }

const weapon = {
  type: 'info:result',
  action: 'appraise',
  item: '장검',
  shotscur: 10,
  category: 'weapon',
  weaponClass: 'thrust',
  dice: DICE,
  armor: null,
  traits: [],
}

const armor = {
  ...weapon,
  item: '갑옷',
  category: 'armor',
  weaponClass: null,
  dice: null,
  armor: 5,
}

const potion = { ...armor, item: '물약', category: 'potion', armor: null }

describe('clientCommandSchema (info:query appraise)', () => {
  it.each([
    { type: 'info:query', action: 'appraise', target: '' },
    { type: 'info:query', action: 'appraise', target: '장검' },
    { type: 'info:query', action: 'appraise', target: '장검', ordinal: 2, id: 'q1' },
    { type: 'info:query', action: 'appraise', target: 'a'.repeat(32) },
    { type: 'info:query', action: 'appraise', target: '장검', ordinal: 99 },
  ])('받는다: %o', (command) => {
    expect(acceptsCommand(command)).toBe(true)
  })

  it.each([
    ['target 33자', { target: 'a'.repeat(33) }],
    ['ordinal 0', { target: '장검', ordinal: 0 }],
    ['ordinal 100', { target: '장검', ordinal: 100 }],
    ['target 없음', {}],
    ['알 수 없는 키', { target: '장검', long: true }],
  ])('%s를 거부한다', (_label, fields) => {
    expect(acceptsCommand({ type: 'info:query', action: 'appraise', ...fields })).toBe(false)
  })
})

describe('appraiseTraitSchema', () => {
  it('원본 strcat 순서(command3.c:1029-1034) 6개 키를 그대로 둔다', () => {
    expect(appraiseTraitSchema.options).toEqual(ORIGINAL_TRAIT_ORDER)
  })
})

describe('appraiseResultSchema', () => {
  it.each([
    ['무기', weapon],
    ['방어구', armor],
    ['약', potion],
    ['none', { ...potion, category: 'none' }],
    ['방어구 방어력 0', { ...armor, armor: 0 }],
    ['방어구 방어력 음수', { ...armor, armor: -5 }],
    ['음수 보정 무기', { ...weapon, dice: { ...DICE, adjustment: -3 } }],
  ])('%s 결과를 받는다', (_label, event) => {
    expect(appraiseResultSchema.safeParse(event).success).toBe(true)
  })

  it.each(['potion', 'scroll', 'wand', 'container', 'key', 'light', 'misc', 'none'])(
    '그 밖 종류 %s를 받는다',
    (category) => {
      expect(appraiseResultSchema.safeParse({ ...potion, category }).success).toBe(true)
    },
  )

  it.each(['sharp', 'thrust', 'blunt', 'pole', 'missile'])(
    '무기 종류 %s를 받는다',
    (weaponClass) => {
      expect(appraiseResultSchema.safeParse({ ...weapon, weaponClass }).success).toBe(true)
    },
  )

  it('serverEventSchema가 감정 결과를 받는다', () => {
    expect(serverEventSchema.safeParse(weapon).success).toBe(true)
    expect(serverEventSchema.safeParse(armor).success).toBe(true)
  })

  it.each([
    ['weaponClass', { ...armor, weaponClass: 'sharp' }],
    ['dice', { ...armor, dice: DICE }],
    ['weaponClass', { ...potion, weaponClass: 'sharp' }],
    ['dice', { ...potion, dice: DICE }],
  ])('weapon이 아닌데 %s가 non-null이면 거부한다', (_key, event) => {
    expect(appraiseResultSchema.safeParse(event).success).toBe(false)
  })

  it.each([
    ['weaponClass', { ...weapon, weaponClass: null }],
    ['dice', { ...weapon, dice: null }],
  ])('weapon인데 %s가 null이면 거부한다', (_key, event) => {
    expect(appraiseResultSchema.safeParse(event).success).toBe(false)
  })

  it.each([
    ['armor인데 null', { ...armor, armor: null }],
    ['weapon인데 non-null', { ...weapon, armor: 5 }],
    ['potion인데 non-null', { ...potion, armor: 5 }],
  ])('armor 값이 %s이면 거부한다', (_label, event) => {
    expect(appraiseResultSchema.safeParse(event).success).toBe(false)
  })

  it('특성 여섯 개를 원본 순서대로 받는다', () => {
    const event = { ...armor, traits: ORIGINAL_TRAIT_ORDER }
    expect(appraiseResultSchema.safeParse(event).success).toBe(true)
  })

  it.each([
    ['중복', ['goodOnly', 'goodOnly']],
    ['역순', ['evilOnly', 'goodOnly']],
    ['7개', [...ORIGINAL_TRAIT_ORDER, 'noMage']],
    ['알 수 없는 특성', ['cursed']],
  ])('특성 %s를 거부한다', (_label, traits) => {
    expect(appraiseResultSchema.safeParse({ ...armor, traits }).success).toBe(false)
  })

  it.each([
    ['item 빈 문자열', { ...weapon, item: '' }],
    ['shotscur 실수', { ...weapon, shotscur: 1.5 }],
    ['알 수 없는 category', { ...weapon, category: 'money' }],
    ['알 수 없는 키', { ...weapon, correlationId: 'q1' }],
    ['dice 알 수 없는 키', { ...weapon, dice: { ...DICE, extra: 1 } }],
  ])('%s를 거부한다', (_label, event) => {
    expect(appraiseResultSchema.safeParse(event).success).toBe(false)
  })
})
