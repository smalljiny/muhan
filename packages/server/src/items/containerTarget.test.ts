import { describe, it, expect } from 'vitest'
import type { ObjectInstance } from 'shared'
import { OCONTN, OHIDDN, OINVIS, PDINVI } from '../world/hexFlags.js'
import { flagsHex, makeItem, makeRoom, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import {
  resolveContainer,
  toContainerSelector,
  type ContainerInput,
  type ContainerSelector,
} from './containerTarget.js'

/**
 * 컨테이너 탐색 — 오라클 `drop` 2인자 분기(command2.c:1352-1370)의 탐색 순서를 고정한다.
 * 이름 지목은 미착용 소지품(`find_obj(first_obj)`) → 방 바닥(`find_obj(rom_ptr->first_obj)`) → 착용 슬롯
 * (`ready[]`) 순이고, 단계마다 서수를 0부터 다시 센다(각 단계가 별도 `match` 카운터).
 */

const BAG = flagsHex(OCONTN)

function carriedBag(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return makeObjectInstance({
    _id: 'obj-bag',
    name: '자루',
    keys: ['자루'],
    flags: BAG,
    ...overrides,
  })
}

function wornBag(overrides: Partial<ObjectInstance> = {}): ObjectInstance {
  return carriedBag({ _id: 'obj-worn', equipped: true, slot: 3, ...overrides })
}

const BY_NAME: ContainerSelector = { kind: 'name', query: '자루' }

function input(overrides: Partial<ContainerInput> = {}): ContainerInput {
  return {
    inventory: [],
    room: makeRoom(),
    selector: BY_NAME,
    observerFlags: NO_FLAGS,
    ...overrides,
  }
}

describe('resolveContainer — 이름 지목 탐색 순서(command2.c:1352-1370)', () => {
  it('미착용 소지품에서 찾으면 location carried', () => {
    const bag = carriedBag()
    expect(resolveContainer(input({ inventory: [bag] }))).toEqual({
      location: 'carried',
      container: bag,
    })
  })

  it('소지품에 없으면 방 바닥에서 찾는다(location floor, room.items 원소 참조)', () => {
    const floor = makeItem('i-bag', '자루', BAG)
    const room = makeRoom({ items: [floor] })
    const found = resolveContainer(input({ room }))
    expect(found).toEqual({ location: 'floor', container: floor })
    expect(found?.container).toBe(floor)
  })

  it('소지·바닥에 없으면 착용 슬롯에서 찾는다(location worn)', () => {
    const worn = wornBag()
    expect(resolveContainer(input({ inventory: [worn] }))).toEqual({
      location: 'worn',
      container: worn,
    })
  })

  it('같은 이름이 소지품과 바닥에 모두 있으면 소지품이 이긴다', () => {
    const bag = carriedBag()
    const room = makeRoom({ items: [makeItem('i-bag', '자루', BAG)] })
    expect(resolveContainer(input({ inventory: [bag], room }))?.location).toBe('carried')
  })

  it('같은 이름이 바닥과 착용에 모두 있으면 바닥이 이긴다', () => {
    const room = makeRoom({ items: [makeItem('i-bag', '자루', BAG)] })
    expect(resolveContainer(input({ inventory: [wornBag()], room }))?.location).toBe('floor')
  })

  it('서수는 단계마다 0부터 센다 — 소지품 1개·바닥 2개면 서수 2는 바닥 두 번째', () => {
    const first = makeItem('i-bag1', '자루', BAG)
    const second = makeItem('i-bag2', '자루', BAG)
    const room = makeRoom({ items: [first, second] })
    const found = resolveContainer(
      input({
        inventory: [carriedBag()],
        room,
        selector: { kind: 'name', query: '자루', ordinal: 2 },
      }),
    )
    expect(found).toEqual({ location: 'floor', container: second })
  })

  it('서수가 소지·바닥에서 모자라면 착용 후보 안에서 센다', () => {
    const wornA = wornBag({ _id: 'obj-w1', slot: 1 })
    const wornB = wornBag({ _id: 'obj-w2', slot: 2 })
    const found = resolveContainer(
      input({
        inventory: [carriedBag(), wornB, wornA],
        selector: { kind: 'name', query: '자루', ordinal: 2 },
      }),
    )
    expect(found).toEqual({ location: 'worn', container: wornB })
  })

  it('OINVIS 소지품·바닥 컨테이너는 PDINVI 없는 관찰자에게 후보가 아니다', () => {
    const hiddenBag = carriedBag({ flags: flagsHex(OCONTN, OINVIS) })
    const room = makeRoom({ items: [makeItem('i-bag', '자루', flagsHex(OCONTN, OINVIS))] })
    expect(resolveContainer(input({ inventory: [hiddenBag], room }))).toBeUndefined()
  })

  it('PDINVI 관찰자는 OINVIS 컨테이너도 찾는다', () => {
    const hiddenBag = carriedBag({ flags: flagsHex(OCONTN, OINVIS) })
    const found = resolveContainer(
      input({ inventory: [hiddenBag], observerFlags: flagsHex(PDINVI) }),
    )
    expect(found?.container).toBe(hiddenBag)
  })

  it('OINVIS 착용 컨테이너는 게이트 없이 찾는다(ready[] 루프는 EQUAL만 본다)', () => {
    const worn = wornBag({ flags: flagsHex(OCONTN, OINVIS) })
    expect(resolveContainer(input({ inventory: [worn] }))?.location).toBe('worn')
  })

  it('컨테이너 여부(OCONTN)는 보지 않는다 — 판정은 호출부 게이트 몫이다', () => {
    const plain = carriedBag({ flags: NO_FLAGS })
    expect(resolveContainer(input({ inventory: [plain] }))?.container).toBe(plain)
  })

  it('어디에도 없으면 undefined', () => {
    expect(resolveContainer(input())).toBeUndefined()
  })
})

describe('resolveContainer — id 지목', () => {
  it('containerObjectId는 미착용 소지품 _id와 일치하면 carried', () => {
    const bag = carriedBag()
    const found = resolveContainer(
      input({ inventory: [bag], selector: { kind: 'object', objectId: 'obj-bag' } }),
    )
    expect(found).toEqual({ location: 'carried', container: bag })
  })

  it('containerObjectId는 착용품 _id와 일치하면 worn', () => {
    const worn = wornBag()
    const found = resolveContainer(
      input({ inventory: [worn], selector: { kind: 'object', objectId: 'obj-worn' } }),
    )
    expect(found).toEqual({ location: 'worn', container: worn })
  })

  it('containerObjectId는 가시성 게이트가 없다(본인 소지품 목록에서 온 id)', () => {
    const hiddenBag = carriedBag({ flags: flagsHex(OCONTN, OINVIS) })
    const found = resolveContainer(
      input({ inventory: [hiddenBag], selector: { kind: 'object', objectId: 'obj-bag' } }),
    )
    expect(found?.container).toBe(hiddenBag)
  })

  it('containerInstanceId는 방 바닥 instanceId와 일치하면 floor', () => {
    const floor = makeItem('i-bag', '자루', BAG)
    const found = resolveContainer(
      input({
        room: makeRoom({ items: [floor] }),
        selector: { kind: 'floor', instanceId: 'i-bag' },
      }),
    )
    expect(found).toEqual({ location: 'floor', container: floor })
  })

  it('containerInstanceId는 OINVIS 게이트를 따른다', () => {
    const floor = makeItem('i-bag', '자루', flagsHex(OCONTN, OINVIS))
    const room = makeRoom({ items: [floor] })
    const selector: ContainerSelector = { kind: 'floor', instanceId: 'i-bag' }
    expect(resolveContainer(input({ room, selector }))).toBeUndefined()
    expect(resolveContainer(input({ room, selector, observerFlags: flagsHex(PDINVI) }))).toEqual({
      location: 'floor',
      container: floor,
    })
  })

  it.each([
    { observer: 'PDINVI 없음', observerFlags: NO_FLAGS },
    { observer: 'PDINVI 있음', observerFlags: flagsHex(PDINVI) },
  ])(
    '숨은(OHIDDN) 바닥 컨테이너는 containerInstanceId로 찾히지 않고 이름으로는 찾힌다 ($observer)',
    ({ observerFlags }) => {
      const floor = makeItem('i-bag', '자루', flagsHex(OCONTN, OHIDDN))
      const room = makeRoom({ items: [floor] })
      const selector: ContainerSelector = { kind: 'floor', instanceId: 'i-bag' }

      expect(resolveContainer(input({ room, selector, observerFlags }))).toBeUndefined()
      const named = resolveContainer(input({ room, selector: BY_NAME, observerFlags }))
      expect(named).toEqual({ location: 'floor', container: floor })
      expect(named?.container).toBe(floor)
    },
  )

  it('없는 id면 undefined', () => {
    expect(
      resolveContainer(input({ selector: { kind: 'object', objectId: 'nope' } })),
    ).toBeUndefined()
    expect(
      resolveContainer(input({ selector: { kind: 'floor', instanceId: 'nope' } })),
    ).toBeUndefined()
  })
})

describe('toContainerSelector — 와이어 컨테이너 지목 접기', () => {
  it('containerObjectId → object', () => {
    expect(toContainerSelector({ containerObjectId: 'o1' })).toEqual({
      kind: 'object',
      objectId: 'o1',
    })
  })

  it('containerInstanceId → floor', () => {
    expect(toContainerSelector({ containerInstanceId: 'i1' })).toEqual({
      kind: 'floor',
      instanceId: 'i1',
    })
  })

  it('containerTarget(+containerOrdinal) → name', () => {
    expect(toContainerSelector({ containerTarget: '자루' })).toEqual({
      kind: 'name',
      query: '자루',
    })
    expect(toContainerSelector({ containerTarget: '자루', containerOrdinal: 2 })).toEqual({
      kind: 'name',
      query: '자루',
      ordinal: 2,
    })
  })

  it.each([
    ['없음', {}],
    ['둘', { containerObjectId: 'o1', containerTarget: '자루' }],
    ['서수만', { containerOrdinal: 2 }],
    ['id+서수', { containerInstanceId: 'i1', containerOrdinal: 2 }],
  ])('%s → undefined', (_label, fields) => {
    expect(toContainerSelector(fields)).toBeUndefined()
  })
})
