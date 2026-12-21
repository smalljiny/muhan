import { describe, it, expect } from 'vitest'
import {
  clientCommandSchema,
  serverEventSchema,
  forgeOpenCommandSchema,
  forgeMakeCommandSchema,
  forgeComposingEventSchema,
  forgeMadeEventSchema,
  forgeObservedEventSchema,
} from '../index.js'

/**
 * 대장간 명령·이벤트의 와이어(smithy-forge-commands Story 1, 스펙 §3.2). 선택지 범위·이름 규칙·strict·
 * 필수 필드와 판별 유니온 등록을 함께 본다.
 */

const parsesOpen = (value: unknown) => forgeOpenCommandSchema.safeParse(value).success
const parsesMake = (value: unknown) => forgeMakeCommandSchema.safeParse(value).success
const parsesComposing = (value: unknown) => forgeComposingEventSchema.safeParse(value).success
const parsesMade = (value: unknown) => forgeMadeEventSchema.safeParse(value).success
const parsesObserved = (value: unknown) => forgeObservedEventSchema.safeParse(value).success

const ACTOR = { characterId: 'c1', name: '철수' }
const MAKE = {
  type: 'forge:make',
  variant: 'newforge',
  kind: 2,
  material: 3,
  temper: 5,
  name: '용검',
} as const

describe('forgeOpenCommandSchema — 대화 시작', () => {
  it.each(['forge', 'newforge'])('variant %s를 받는다', (variant) => {
    expect(parsesOpen({ type: 'forge:open', variant })).toBe(true)
  })

  it('알 수 없는 variant·빠진 variant를 거부한다', () => {
    expect(parsesOpen({ type: 'forge:open', variant: 'smith' })).toBe(false)
    expect(parsesOpen({ type: 'forge:open' })).toBe(false)
  })

  it('상관 키 id를 선택으로 받는다', () => {
    expect(parsesOpen({ type: 'forge:open', variant: 'forge', id: 'f1' })).toBe(true)
  })

  it('알 수 없는 키를 거부한다(인자 없음)', () => {
    expect(parsesOpen({ type: 'forge:open', variant: 'forge', target: '검' })).toBe(false)
  })
})

describe('forgeMakeCommandSchema — 확정', () => {
  it('네 답과 id를 받는다', () => {
    expect(parsesMake(MAKE)).toBe(true)
    expect(parsesMake({ ...MAKE, id: 'f2' })).toBe(true)
  })

  it.each([
    ['kind', 1, 5, 0, 6],
    ['material', 1, 3, 0, 4],
    ['temper', 1, 5, 0, 6],
  ] as const)('%s는 %i..%i만 받고 %i·%i를 거부한다', (field, min, max, below, above) => {
    expect(parsesMake({ ...MAKE, [field]: min })).toBe(true)
    expect(parsesMake({ ...MAKE, [field]: max })).toBe(true)
    expect(parsesMake({ ...MAKE, [field]: below })).toBe(false)
    expect(parsesMake({ ...MAKE, [field]: above })).toBe(false)
    expect(parsesMake({ ...MAKE, [field]: 1.5 })).toBe(false)
  })

  it('이름 규칙을 어긴 이름을 거부한다 — 괄호·2바이트·21바이트', () => {
    expect(parsesMake({ ...MAKE, name: '용(검)' })).toBe(false)
    expect(parsesMake({ ...MAKE, name: '가' })).toBe(false)
    expect(parsesMake({ ...MAKE, name: 'a'.repeat(21) })).toBe(false)
  })

  it('경계 폭 3·20 이름을 받는다', () => {
    expect(parsesMake({ ...MAKE, name: 'abc' })).toBe(true)
    expect(parsesMake({ ...MAKE, name: '가'.repeat(10) })).toBe(true)
  })

  it.each(['용검\u0007', '용\u200B검', '용검\u202E'])(
    '금지 문자가 든 이름 %j를 거부한다',
    (name) => {
      expect(parsesMake({ ...MAKE, name })).toBe(false)
    },
  )

  it('필드가 빠지면 거부한다', () => {
    const { name: _name, ...withoutName } = MAKE
    expect(parsesMake(withoutName)).toBe(false)
  })

  it('알 수 없는 키를 거부한다', () => {
    expect(parsesMake({ ...MAKE, gold: 100 })).toBe(false)
  })
})

describe('forge 이벤트', () => {
  it('forge:composing은 variant·classBarred를 받는다', () => {
    expect(parsesComposing({ type: 'forge:composing', variant: 'forge', classBarred: true })).toBe(
      true,
    )
    expect(parsesComposing({ type: 'forge:composing', variant: 'forge' })).toBe(false)
    expect(
      parsesComposing({ type: 'forge:composing', variant: 'forge', classBarred: false, id: 'x' }),
    ).toBe(false)
  })

  it('forge:made는 필드가 없다', () => {
    expect(parsesMade({ type: 'forge:made' })).toBe(true)
    expect(parsesMade({ type: 'forge:made', itemName: '용검' })).toBe(false)
  })

  it('forge:observed의 actor는 occupantRefShape strict다', () => {
    expect(parsesObserved({ type: 'forge:observed', actor: ACTOR })).toBe(true)
    expect(parsesObserved({ type: 'forge:observed', actor: { ...ACTOR, name: '' } })).toBe(false)
    expect(parsesObserved({ type: 'forge:observed', actor: { ...ACTOR, kind: 'player' } })).toBe(
      false,
    )
    expect(parsesObserved({ type: 'forge:observed' })).toBe(false)
  })
})

describe('판별 유니온 등록', () => {
  it.each([{ type: 'forge:open', variant: 'forge', id: 'f1' }, MAKE])(
    'clientCommandSchema가 $type 명령을 받아 같은 값으로 돌려준다',
    (command) => {
      const result = clientCommandSchema.safeParse(command)
      expect(result.success).toBe(true)
      expect(result.data).toEqual(command)
    },
  )

  it('clientCommandSchema가 괄호 이름의 forge:make를 거부한다', () => {
    expect(clientCommandSchema.safeParse({ ...MAKE, name: '(용검)' }).success).toBe(false)
  })

  it.each([
    { type: 'forge:composing', variant: 'newforge', classBarred: false },
    { type: 'forge:made' },
    { type: 'forge:observed', actor: ACTOR },
  ])('serverEventSchema가 $type 이벤트를 받아 같은 값으로 돌려준다', (event) => {
    const result = serverEventSchema.safeParse(event)
    expect(result.success).toBe(true)
    expect(result.data).toEqual(event)
  })
})
