import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'

/**
 * 착용 명령(`item:wear`·`item:remove`·`item:wield`·`item:hold`·`equipment:list`) 계약 테스트.
 *
 * commands.test.ts가 이미 프로젝트 상한(800줄)을 넘겨 commands.item.test.ts 선례대로 따로 둔다.
 * 대상 스키마는 같은 `clientCommandSchema`다(스펙 §3.2).
 */
function accepts(command: Record<string, unknown>): boolean {
  return clientCommandSchema.safeParse(command).success
}

const ALL_TYPES = ['item:wear', 'item:remove', 'item:wield', 'item:hold', 'equipment:list'] as const

/** 명령마다 지목 형태 하나를 채운 최소 유효 명령 — id 수용·strict 거부 공통 케이스가 쓴다. */
const MINIMAL: Record<(typeof ALL_TYPES)[number], Record<string, unknown>> = {
  'item:wear': { type: 'item:wear', objectId: 'obj-1' },
  'item:remove': { type: 'item:remove', objectId: 'obj-1' },
  'item:wield': { type: 'item:wield', objectId: 'obj-1' },
  'item:hold': { type: 'item:hold', objectId: 'obj-1' },
  'equipment:list': { type: 'equipment:list' },
}

describe('clientCommandSchema (착용 명령)', () => {
  describe('공통', () => {
    it.each(ALL_TYPES)('%s는 문자열 id 상관 키를 받는다', (type) => {
      expect(accepts({ ...MINIMAL[type], id: 'c1' })).toBe(true)
    })

    it.each(ALL_TYPES)('%s는 빈 문자열 id도 받는다', (type) => {
      expect(accepts({ ...MINIMAL[type], id: '' })).toBe(true)
    })

    it.each(ALL_TYPES)('%s는 id 없이도 통과한다', (type) => {
      expect(accepts(MINIMAL[type])).toBe(true)
    })

    it.each(ALL_TYPES)('%s는 문자열이 아닌 id를 거부한다', (type) => {
      expect(accepts({ ...MINIMAL[type], id: 1 })).toBe(false)
    })

    it.each(ALL_TYPES)('%s는 모르는 키를 거부한다 (strict)', (type) => {
      expect(accepts({ ...MINIMAL[type], extra: 1 })).toBe(false)
    })
  })

  describe.each(['item:wear', 'item:remove'])('%s', (type) => {
    const base = { type }

    it.each([
      ['objectId', { objectId: 'obj-1' }],
      ['target', { target: '갑옷' }],
      ['target+ordinal', { target: '갑옷', ordinal: 2 }],
      ['all', { all: true }],
    ])('%s 형태를 통과시킨다', (_label, form) => {
      expect(accepts({ ...base, ...form })).toBe(true)
    })

    it('all을 그대로 싣는다', () => {
      expect(clientCommandSchema.parse({ ...base, all: true, id: 'c1' })).toEqual({
        ...base,
        all: true,
        id: 'c1',
      })
    })

    it.each([
      ['all+target (모든X 필터 없음, D10)', { all: true, target: '갑옷' }],
      ['all+ordinal', { all: true, ordinal: 1 }],
      ['objectId+ordinal', { objectId: 'obj-1', ordinal: 1 }],
      ['objectId+target', { objectId: 'obj-1', target: '갑옷' }],
      ['objectId+all', { objectId: 'obj-1', all: true }],
      ['ordinal만', { ordinal: 1 }],
      ['all false', { all: false }],
      ['아무 지목 없음', {}],
      ['빈 objectId', { objectId: '' }],
      ['빈 target', { target: '' }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(accepts({ ...base, ...patch })).toBe(false)
    })
  })

  describe.each(['item:wield', 'item:hold'])('%s', (type) => {
    const base = { type }

    it.each([
      ['objectId', { objectId: 'obj-1' }],
      ['target', { target: '장검' }],
      ['target+ordinal', { target: '장검', ordinal: 2 }],
    ])('%s 형태를 통과시킨다', (_label, form) => {
      expect(accepts({ ...base, ...form })).toBe(true)
    })

    it.each([
      ['all (all 키 없음)', { all: true }],
      ['all+target', { all: true, target: '장검' }],
      ['objectId+target', { objectId: 'obj-1', target: '장검' }],
      ['objectId+ordinal', { objectId: 'obj-1', ordinal: 1 }],
      ['ordinal만', { ordinal: 1 }],
      ['아무 지목 없음', {}],
    ])('%s를 거부한다', (_label, patch) => {
      expect(accepts({ ...base, ...patch })).toBe(false)
    })
  })

  describe('equipment:list', () => {
    it('{type, id?}만 받는다', () => {
      expect(clientCommandSchema.parse({ type: 'equipment:list', id: 'c1' })).toEqual({
        type: 'equipment:list',
        id: 'c1',
      })
    })

    it.each([
      ['target', { target: '갑옷' }],
      ['objectId', { objectId: 'obj-1' }],
      ['all', { all: true }],
    ])('%s 필드를 거부한다', (_label, patch) => {
      expect(accepts({ type: 'equipment:list', ...patch })).toBe(false)
    })
  })
})
