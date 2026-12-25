import { describe, it, expect } from 'vitest'
import { clientCommandSchema } from './commands.js'

/**
 * 아이템 명령(`item:get` `all` 확장·`item:drop`·`item:dropGold`·`item:put`·`item:take`) 계약 테스트.
 *
 * commands.test.ts가 이미 프로젝트 상한(800줄)을 넘겨 별도 파일로 둔다(commands.options.test.ts 선례).
 * 대상 스키마는 같은 `clientCommandSchema`다.
 */
function accepts(command: Record<string, unknown>): boolean {
  return clientCommandSchema.safeParse(command).success
}

/** 물건 지목 3형태 — 버리기·넣기가 공유한다. 넣기는 컨테이너 필드를 덧붙인다. */
const ITEM_FORMS: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
  ['objectId', { objectId: 'obj-1' }],
  ['target', { target: '검' }],
  ['target+ordinal', { target: '검', ordinal: 2 }],
  ['all', { all: true }],
  ['all+target', { all: true, target: '검' }],
]

/** 컨테이너 지목 3형태 — 넣기·꺼내기가 공유한다. */
const CONTAINER_FORMS: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
  ['containerObjectId', { containerObjectId: 'bag-1' }],
  ['containerInstanceId', { containerInstanceId: 'room-1:0' }],
  ['containerTarget', { containerTarget: '자루' }],
  ['containerTarget+containerOrdinal', { containerTarget: '자루', containerOrdinal: 2 }],
]

describe('clientCommandSchema (아이템 명령)', () => {
  describe('item:get', () => {
    const base = { type: 'item:get' }

    it.each([
      ['all', { all: true }],
      ['all+target 이름 필터', { all: true, target: '검' }],
      ['instanceId (회귀)', { instanceId: 'room-1:0' }],
      ['target (회귀)', { target: '검' }],
      ['target+ordinal (회귀)', { target: '검', ordinal: 2 }],
      ['id 상관 키', { all: true, id: 'c1' }],
    ])('%s를 통과시킨다', (_label, patch) => {
      expect(accepts({ ...base, ...patch })).toBe(true)
    })

    it('all을 그대로 싣는다', () => {
      expect(clientCommandSchema.parse({ ...base, all: true, target: '검' })).toEqual({
        ...base,
        all: true,
        target: '검',
      })
    })

    it.each([
      ['all+ordinal+target', { all: true, ordinal: 1, target: '검' }],
      ['all+instanceId', { all: true, instanceId: 'room-1:0' }],
      ['all false', { all: false }],
      ['all+ordinal', { all: true, ordinal: 1 }],
      ['아무 지목 없음', {}],
      ['target+instanceId (회귀)', { target: '검', instanceId: 'room-1:0' }],
      ['ordinal만 (회귀)', { ordinal: 1 }],
      ['미지 필드', { all: true, extra: 1 }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(accepts({ ...base, ...patch })).toBe(false)
    })
  })

  describe('item:drop', () => {
    const base = { type: 'item:drop' }

    it.each(ITEM_FORMS)('%s 형태를 통과시킨다', (_label, form) => {
      expect(accepts({ ...base, ...form })).toBe(true)
    })

    it('id 상관 키를 허용한다', () => {
      expect(accepts({ ...base, objectId: 'obj-1', id: 'c1' })).toBe(true)
    })

    it.each([
      ['objectId+target', { objectId: 'obj-1', target: '검' }],
      ['objectId+all', { objectId: 'obj-1', all: true }],
      ['objectId+target+all', { objectId: 'obj-1', target: '검', all: true }],
      ['아무것도 없음', {}],
      ['ordinal만', { ordinal: 1 }],
      ['objectId+ordinal', { objectId: 'obj-1', ordinal: 1 }],
      ['all+ordinal', { all: true, ordinal: 1 }],
      ['all+target+ordinal', { all: true, target: '검', ordinal: 1 }],
      ['all false', { all: false }],
      ['objectId 빈 문자열', { objectId: '' }],
      ['instanceId (바닥 id 지목 없음)', { instanceId: 'room-1:0' }],
      ['미지 필드', { objectId: 'obj-1', extra: 1 }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(accepts({ ...base, ...patch })).toBe(false)
    })
  })

  describe('item:dropGold', () => {
    const base = { type: 'item:dropGold' }

    it.each([1, Number.MAX_SAFE_INTEGER])('amount %d를 통과시킨다', (amount) => {
      expect(accepts({ ...base, amount })).toBe(true)
    })

    it('id 상관 키를 허용한다', () => {
      expect(accepts({ ...base, amount: 10, id: 'c1' })).toBe(true)
    })

    it.each([0, -1, 1.5, '10', Number.MAX_SAFE_INTEGER + 1])('amount %s를 거부한다', (amount) => {
      expect(accepts({ ...base, amount })).toBe(false)
    })

    it('amount 누락을 거부한다', () => {
      expect(accepts(base)).toBe(false)
    })

    it('미지 필드를 거부한다', () => {
      expect(accepts({ ...base, amount: 1, target: '냥' })).toBe(false)
    })
  })

  describe('item:put', () => {
    const base = { type: 'item:put' }

    describe.each(ITEM_FORMS)('물건 %s', (_itemLabel, itemForm) => {
      it.each(CONTAINER_FORMS)('컨테이너 %s 조합을 통과시킨다', (_containerLabel, containerForm) => {
        expect(accepts({ ...base, ...itemForm, ...containerForm })).toBe(true)
      })
    })

    it('id 상관 키를 허용한다', () => {
      expect(accepts({ ...base, objectId: 'obj-1', containerTarget: '자루', id: 'c1' })).toBe(true)
    })

    it.each([
      ['컨테이너 0개', { objectId: 'obj-1' }],
      [
        '컨테이너 2개 (소지품 id+바닥 id)',
        { objectId: 'obj-1', containerObjectId: 'bag-1', containerInstanceId: 'room-1:0' },
      ],
      [
        '컨테이너 2개 (소지품 id+이름)',
        { objectId: 'obj-1', containerObjectId: 'bag-1', containerTarget: '자루' },
      ],
      ['containerOrdinal만', { objectId: 'obj-1', containerOrdinal: 1 }],
      [
        'containerOrdinal+containerObjectId',
        { objectId: 'obj-1', containerObjectId: 'bag-1', containerOrdinal: 1 },
      ],
      ['물건 0개', { containerTarget: '자루' }],
      ['물건 2개', { objectId: 'obj-1', target: '검', containerTarget: '자루' }],
      ['물건 all+ordinal', { all: true, ordinal: 1, containerTarget: '자루' }],
      ['containerTarget 빈 문자열', { objectId: 'obj-1', containerTarget: '' }],
      ['미지 필드', { objectId: 'obj-1', containerTarget: '자루', extra: 1 }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(accepts({ ...base, ...patch })).toBe(false)
    })
  })

  describe('item:take', () => {
    const base = { type: 'item:take' }
    const TAKE_ITEM_FORMS: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
      ['target', { target: '검' }],
      ['target+ordinal', { target: '검', ordinal: 2 }],
      ['all', { all: true }],
      ['all+target', { all: true, target: '검' }],
    ]

    describe.each(TAKE_ITEM_FORMS)('물건 %s', (_itemLabel, itemForm) => {
      it.each(CONTAINER_FORMS)('컨테이너 %s 조합을 통과시킨다', (_containerLabel, containerForm) => {
        expect(accepts({ ...base, ...itemForm, ...containerForm })).toBe(true)
      })
    })

    it('id 상관 키를 허용한다', () => {
      expect(accepts({ ...base, all: true, containerTarget: '자루', id: 'c1' })).toBe(true)
    })

    it.each([
      ['물건 objectId (strict)', { objectId: 'obj-1', containerTarget: '자루' }],
      ['all+ordinal', { all: true, ordinal: 1, containerTarget: '자루' }],
      ['all+target+ordinal', { all: true, target: '검', ordinal: 1, containerTarget: '자루' }],
      ['물건 없음', { containerTarget: '자루' }],
      ['ordinal만', { ordinal: 1, containerTarget: '자루' }],
      ['컨테이너 0개', { target: '검' }],
      [
        '컨테이너 2개',
        { target: '검', containerObjectId: 'bag-1', containerInstanceId: 'room-1:0' },
      ],
      ['containerOrdinal만', { target: '검', containerOrdinal: 1 }],
      ['미지 필드', { target: '검', containerTarget: '자루', extra: 1 }],
    ])('%s를 거부한다', (_label, patch) => {
      expect(accepts({ ...base, ...patch })).toBe(false)
    })
  })
})
