import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'
import { COMMAND_ID_MAX, COMMAND_ORDINAL_MAX, COMMAND_TARGET_MAX } from './payloads.js'

/**
 * 아이템 사용 명령(`item:drink`·`item:read`·`item:zap`·`item:use`) 계약 테스트(#205 스펙 §3.2·§3.3, v28).
 *
 * commands.test.ts가 이미 프로젝트 상한(800줄)을 넘겨 commands.equip.test.ts 선례대로 따로 둔다.
 * 대상 스키마는 같은 `clientCommandSchema`다.
 */
function accepts(command: Record<string, unknown>): boolean {
  return clientCommandSchema.safeParse(command).success
}

const ALL_TYPES = ['item:drink', 'item:read', 'item:zap', 'item:use'] as const
/** 주문 대상 필드를 받는 명령 — 물약(item:drink)은 대상이 없다(스펙 §3.3). */
const TARGETED_TYPES = ['item:read', 'item:zap', 'item:use'] as const

describe('clientCommandSchema (아이템 사용 명령)', () => {
  describe('공통 — 아이템 지목', () => {
    it.each(ALL_TYPES)(
      '%s는 지목을 생략해도 받는다(서버가 1단계 인자 없음 원문으로 거부)',
      (type) => {
        expect(accepts({ type })).toBe(true)
      },
    )

    it.each(ALL_TYPES)('%s는 objectId 지목을 받는다', (type) => {
      expect(accepts({ type, objectId: 'obj-1' })).toBe(true)
    })

    it.each(ALL_TYPES)('%s는 target 지목과 ordinal을 받는다', (type) => {
      expect(accepts({ type, target: '물약' })).toBe(true)
      expect(accepts({ type, target: '물약', ordinal: 2 })).toBe(true)
    })

    it.each(ALL_TYPES)('%s는 objectId와 target을 함께 실으면 거부한다', (type) => {
      expect(accepts({ type, objectId: 'obj-1', target: '물약' })).toBe(false)
    })

    it.each(ALL_TYPES)('%s는 target 없는 ordinal을 거부한다', (type) => {
      expect(accepts({ type, ordinal: 2 })).toBe(false)
      expect(accepts({ type, objectId: 'obj-1', ordinal: 2 })).toBe(false)
    })

    it.each(ALL_TYPES)('%s는 기존 지목 필드의 상한을 그대로 쓴다', (type) => {
      expect(accepts({ type, target: 'a'.repeat(COMMAND_TARGET_MAX + 1) })).toBe(false)
      expect(accepts({ type, target: '' })).toBe(false)
      expect(accepts({ type, target: '물약', ordinal: COMMAND_ORDINAL_MAX + 1 })).toBe(false)
      expect(accepts({ type, target: '물약', ordinal: 0 })).toBe(false)
      expect(accepts({ type, objectId: 'a'.repeat(COMMAND_ID_MAX + 1) })).toBe(false)
      expect(accepts({ type, objectId: '' })).toBe(false)
    })

    it.each(ALL_TYPES)('%s는 문자열 id 상관 키를 받고 문자열 아닌 id를 거부한다', (type) => {
      expect(accepts({ type, objectId: 'obj-1', id: 'c1' })).toBe(true)
      expect(accepts({ type, objectId: 'obj-1', id: 1 })).toBe(false)
    })

    it.each(ALL_TYPES)('%s는 모르는 키를 거부한다 (strict)', (type) => {
      expect(accepts({ type, objectId: 'obj-1', extra: 1 })).toBe(false)
    })
  })

  describe('item:drink — 주문 대상 없음', () => {
    it.each([
      ['castTarget', { castTarget: '고블린' }],
      ['castOrdinal', { castTarget: '고블린', castOrdinal: 2 }],
      ['instanceId', { instanceId: '1:c0' }],
      ['characterId', { characterId: 'char-2' }],
      ['all', { all: true }],
    ])('%s를 strict로 거부한다', (_label, patch) => {
      expect(accepts({ type: 'item:drink', objectId: 'obj-1', ...patch })).toBe(false)
    })
  })

  describe.each(TARGETED_TYPES)('%s — 주문 대상', (type) => {
    const base = { type, objectId: 'obj-1' }

    it.each([
      ['대상 생략', {}],
      ['castTarget', { castTarget: '고블린' }],
      ['castTarget+castOrdinal', { castTarget: '고블린', castOrdinal: 2 }],
      ['instanceId', { instanceId: '1:c0' }],
      ['characterId', { characterId: 'char-2' }],
    ])('%s를 받는다', (_label, patch) => {
      expect(accepts({ ...base, ...patch })).toBe(true)
    })

    it('아이템 이름 지목과 주문 대상 이름 지목을 함께 받는다(접두로 갈린다, R8)', () => {
      expect(
        accepts({ type, target: '두루마리', ordinal: 2, castTarget: '고블린', castOrdinal: 3 }),
      ).toBe(true)
    })

    it.each([
      ['castTarget+instanceId', { castTarget: '고블린', instanceId: '1:c0' }],
      ['castTarget+characterId', { castTarget: '고블린', characterId: 'char-2' }],
      ['instanceId+characterId', { instanceId: '1:c0', characterId: 'char-2' }],
      ['셋 다', { castTarget: '고블린', instanceId: '1:c0', characterId: 'char-2' }],
    ])('주문 대상 둘 이상(%s)을 거부한다', (_label, patch) => {
      expect(accepts({ ...base, ...patch })).toBe(false)
    })

    it('castTarget 없는 castOrdinal을 거부한다', () => {
      expect(accepts({ ...base, castOrdinal: 2 })).toBe(false)
      expect(accepts({ ...base, instanceId: '1:c0', castOrdinal: 2 })).toBe(false)
    })

    it('주문 대상 필드의 상한을 기존 지목 필드와 같게 쓴다', () => {
      expect(accepts({ ...base, castTarget: 'a'.repeat(COMMAND_TARGET_MAX + 1) })).toBe(false)
      expect(accepts({ ...base, castTarget: '고블린', castOrdinal: 0 })).toBe(false)
      expect(accepts({ ...base, instanceId: 'a'.repeat(COMMAND_ID_MAX + 1) })).toBe(false)
      expect(accepts({ ...base, characterId: '' })).toBe(false)
    })
  })

  describe.each(['item:read', 'item:zap'])('%s — all 없음', (type) => {
    it('all을 strict로 거부한다', () => {
      expect(accepts({ type, all: true })).toBe(false)
    })
  })

  describe('item:use — 사용 모두', () => {
    it('all 단독을 받는다', () => {
      expect(accepts({ type: 'item:use', all: true })).toBe(true)
    })

    it('all은 상관 키 id와 함께 받는다', () => {
      expect(accepts({ type: 'item:use', all: true, id: 'c1' })).toBe(true)
    })

    it.each([
      ['objectId', { objectId: 'obj-1' }],
      ['target', { target: '막대' }],
      ['target+ordinal', { target: '막대', ordinal: 2 }],
      ['castTarget', { castTarget: '고블린' }],
      ['instanceId', { instanceId: '1:c0' }],
      ['characterId', { characterId: 'char-2' }],
    ])('all과 %s를 함께 실으면 거부한다', (_label, patch) => {
      expect(accepts({ type: 'item:use', all: true, ...patch })).toBe(false)
    })

    it('all은 true 리터럴만 받는다', () => {
      expect(accepts({ type: 'item:use', all: false })).toBe(false)
    })
  })
})
