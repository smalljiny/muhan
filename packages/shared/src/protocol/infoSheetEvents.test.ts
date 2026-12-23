import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import { serverEventSchema } from './events.js'
import { activeEffectSchema, healthResultSchema, infoSheetResultSchema } from './infoSheetEvents.js'

/**
 * 건강(health)·정보(info) 와이어 계약 테스트(status-health-info-commands 스펙 §3.2).
 *
 * 명령은 `info:query`의 strict variant 둘이고 인자를 읽지 않아 상관 키 id만 싣는다. 결과는
 * `info:result`의 action 판별 결과 둘이며 서버는 값만, 문구는 클라이언트가 그린다.
 */
function acceptsCommand(command: Record<string, unknown>): boolean {
  return clientCommandSchema.safeParse(command).success
}

const health = {
  type: 'info:result',
  action: 'health',
  name: '무한',
  level: 1,
  class: 1,
  markers: { hidden: false, poisoned: false, charmed: false, silenced: false, diseased: false },
  hpCurrent: 0,
  hpMax: 0,
  mpCurrent: 0,
  mpMax: 0,
  defense: 100,
  expLabel: 'goal',
  expValue: 0,
  gold: 0,
  description: '',
}

const info = {
  type: 'info:result',
  action: 'info',
  name: '무한',
  level: 1,
  class: 1,
  race: 1,
  chaos: false,
  alignmentBand: 'neutral',
  stats: [10, 10, 10, 10, 10],
  hpCurrent: 0,
  hpMax: 0,
  mpCurrent: 0,
  mpMax: 0,
  experience: 0,
  expRemaining: 0,
  gold: 0,
  defense: 100,
  weight: 0,
  itemCount: 0,
  weaponProficiency: [0, 0, 0, 0, 0],
  realmProficiency: [0, 0, 0, 0],
  spells: [],
  effects: [],
  questProgress: 0,
  playedSeconds: 0,
}

const ORIGINAL_EFFECT_ORDER = [
  'bless',
  'light',
  'protect',
  'invisible',
  'detectInvisible',
  'detectMagic',
  'levitate',
  'resistFire',
  'fly',
  'resistMagic',
  'knowAlignment',
  'resistCold',
  'breatheWater',
  'earthShield',
]

describe('clientCommandSchema (info:query health·info)', () => {
  it.each([
    { type: 'info:query', action: 'health' },
    { type: 'info:query', action: 'health', id: 'q1' },
    { type: 'info:query', action: 'info' },
    { type: 'info:query', action: 'info', id: 'q2' },
  ])('인자 없는 명령을 받는다: %o', (command) => {
    expect(acceptsCommand(command)).toBe(true)
  })

  it.each([
    ['health', 'target', '오크'],
    ['health', 'ordinal', 2],
    ['health', 'long', true],
    ['info', 'target', '오크'],
    ['info', 'ordinal', 2],
    ['info', 'long', true],
  ])('%s는 알 수 없는 키 %s를 거부한다(strict)', (action, key, value) => {
    expect(acceptsCommand({ type: 'info:query', action, [key]: value })).toBe(false)
  })
})

describe('activeEffectSchema', () => {
  it('원본 순서(command4.c:355-368) 14개 키를 그대로 둔다', () => {
    expect(activeEffectSchema.options).toEqual(ORIGINAL_EFFECT_ORDER)
  })
})

describe('healthResultSchema', () => {
  it('최소형을 받는다', () => {
    expect(healthResultSchema.safeParse(health).success).toBe(true)
  })

  it('향상치(advance) 라벨과 상태 표지를 받는다', () => {
    const event = {
      ...health,
      expLabel: 'advance',
      markers: { hidden: true, poisoned: true, charmed: true, silenced: true, diseased: true },
    }
    expect(healthResultSchema.safeParse(event).success).toBe(true)
  })

  it.each([
    ['hpCurrent', -1],
    ['gold', -1],
    ['expValue', -1],
    ['expLabel', 'remaining'],
    ['level', 0],
    ['name', ''],
  ])('%s 값 %o를 거부한다', (key, value) => {
    expect(healthResultSchema.safeParse({ ...health, [key]: value }).success).toBe(false)
  })

  it('알 수 없는 키를 거부한다(strict)', () => {
    expect(healthResultSchema.safeParse({ ...health, correlationId: 'q1' }).success).toBe(false)
  })

  it('상태 표지가 빠지면 거부한다', () => {
    const markers = { hidden: false, poisoned: false, charmed: false, silenced: false }
    expect(healthResultSchema.safeParse({ ...health, markers }).success).toBe(false)
  })
})

describe('infoSheetResultSchema', () => {
  it('최소형을 받는다', () => {
    expect(infoSheetResultSchema.safeParse(info).success).toBe(true)
  })

  it('주문 이름 56개와 효과 14개를 받는다', () => {
    const event = {
      ...info,
      spells: Array.from({ length: 56 }, (_, index) => `주문${index}`),
      effects: ORIGINAL_EFFECT_ORDER,
    }
    expect(infoSheetResultSchema.safeParse(event).success).toBe(true)
  })

  it.each([
    ['hpCurrent', -1],
    ['gold', -1],
    ['alignmentBand', 'chaotic'],
    ['stats', [10, 10, 10, 10]],
    ['stats', [10, 10, 10, 10, 10, 10]],
    ['weaponProficiency', [0, 0, 0, 0]],
    ['weaponProficiency', [0, 0, 0, 0, 0, 0]],
    ['weaponProficiency', [0, 0, 0, 0, -1]],
    ['realmProficiency', [0, 0, 0]],
    ['realmProficiency', [0, 0, 0, 0, 0]],
    ['effects', ['haste']],
    ['spells', ['']],
  ])('%s 값 %o를 거부한다', (key, value) => {
    expect(infoSheetResultSchema.safeParse({ ...info, [key]: value }).success).toBe(false)
  })

  it('효과 15개를 거부한다', () => {
    const effects = [...ORIGINAL_EFFECT_ORDER, 'bless']
    expect(infoSheetResultSchema.safeParse({ ...info, effects }).success).toBe(false)
  })

  it('주문 이름 57개를 거부한다', () => {
    const spells = Array.from({ length: 57 }, (_, index) => `주문${index}`)
    expect(infoSheetResultSchema.safeParse({ ...info, spells }).success).toBe(false)
  })
})

describe('serverEventSchema (info:result health·info)', () => {
  it.each([
    ['health', health],
    ['info', info],
  ])('%s 결과 최소형이 info:result 유니온을 통과한다', (_action, event) => {
    expect(serverEventSchema.safeParse(event).success).toBe(true)
  })
})
