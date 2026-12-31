import { describe, expect, it } from 'vitest'
import { serverEventSchema } from './events.js'

/** 몬스터의 경험치 흡수(#396) 와이어 계약 — `combat:round`의 `expDrained`와 `combat:drainObserved`. */

const MELEE = {
  kind: 'melee',
  hit: true,
  damage: 30,
  critical: false,
  fumble: false,
  expDrained: null,
}

function round(received: unknown) {
  return {
    type: 'combat:round',
    creatureInstanceId: '3001:c7',
    creatureName: '이시스',
    received,
    counter: null,
    monsterDied: false,
    youDied: false,
  }
}

const accepts = (event: unknown): boolean => serverEventSchema.safeParse(event).success

describe('combat:round received의 expDrained', () => {
  it.each([null, 0, 1, 200])('melee에서 %s을 받는다', (expDrained) => {
    const event = round({ ...MELEE, expDrained })
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it.each([-1, 1.5, '200', undefined])('melee에서 %s을 거부한다', (expDrained) => {
    expect(accepts(round({ ...MELEE, expDrained }))).toBe(false)
  })

  it('melee에서 빠지면 거부한다', () => {
    const { expDrained: _expDrained, ...withoutDrain } = MELEE
    expect(accepts(round(withoutDrain))).toBe(false)
  })

  it('cast와 counter에는 없는 필드다', () => {
    expect(accepts(round({ kind: 'cast', damage: 9 }))).toBe(true)
    expect(accepts(round({ kind: 'cast', damage: 9, expDrained: null }))).toBe(false)

    const counter = {
      hit: true,
      damage: 5,
      critical: false,
      fumble: false,
      targetHealth: { cells: 8, tier: 'yellow' },
    }
    expect(accepts({ ...round(MELEE), counter })).toBe(true)
    expect(accepts({ ...round(MELEE), counter: { ...counter, expDrained: null } })).toBe(false)
  })
})

describe('combat:drainObserved', () => {
  const EVENT = {
    type: 'combat:drainObserved',
    creature: { instanceId: '3001:c7', name: '이시스' },
    target: { characterId: 'char-1', name: '홍길동' },
  }

  it('몬스터와 표적을 담으면 통과한다', () => {
    expect(serverEventSchema.parse(EVENT)).toEqual(EVENT)
  })

  it.each([
    ['creature.instanceId 빈 문자열', { creature: { instanceId: '', name: '이시스' } }],
    ['creature.name 빈 문자열', { creature: { instanceId: '3001:c7', name: '' } }],
    ['target.characterId 빈 문자열', { target: { characterId: '', name: '홍길동' } }],
    ['target.name 빈 문자열', { target: { characterId: 'char-1', name: '' } }],
    ['creature 누락', { creature: undefined }],
    ['target 누락', { target: undefined }],
    ['creature에 여분 필드', { creature: { ...EVENT.creature, extra: 1 } }],
    ['target에 여분 필드', { target: { ...EVENT.target, extra: 1 } }],
    // 원본도 방에는 양을 알리지 않는다.
    ['잃은 양 동승', { expDrained: 200 }],
    ['correlationId 동승', { correlationId: 'c1' }],
  ])('%s이면 거부한다', (_label, patch) => {
    expect(accepts({ ...EVENT, ...patch })).toBe(false)
  })
})
