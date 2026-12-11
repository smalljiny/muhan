import { describe, it, expect } from 'vitest'
import { OINVIS, PDINVI } from '../world/hexFlags.js'
import { flagsHex, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { resolveCarriedObject } from './carriedTargetResolver.js'
import {
  resolveUnwornObject,
  resolveUnwornObjectById,
  resolveWornObject,
} from './carriedTargetResolver.js'
import { makeObjectInstance as makeInstance } from './objectFixtures.testutil.js'
import { projectStats } from './objectPairing.js'
import { MAXWEAR } from './taxonomy.js'

/** OINVIS(비트 2)만 세팅된 object flags. */
const INVIS_FLAGS = flagsHex(OINVIS)
/** PDINVI(비트 21, 투명 감지)만 세팅된 관찰자 P-flags. */
const DETECT_INVIS = flagsHex(PDINVI)

/**
 * 인스턴스가 이름·별칭·flags를 직접 싣는다(자기기술 v2) — 템플릿 인덱스 없이 해석한다.
 * `BOOK`은 대부분의 케이스가 공유하는 `비법서` 속성 묶음이다.
 */
const BOOK = { name: '비법서' } as const
const INVIS_BOOK = { name: '비법서', flags: INVIS_FLAGS } as const

describe('resolveCarriedObject — 1단 인벤 탐색(find_obj)', () => {
  it('미착용 인벤 아이템을 이름 접두로 해석한다', () => {
    const inventory = [
      makeInstance({ _id: 'a', name: '단도' }),
      makeInstance({ _id: 'b', ...BOOK }),
    ]

    const result = resolveCarriedObject(inventory, '비법', NO_FLAGS)

    expect(result?.instance._id).toBe('b')
    expect(result?.template.name).toBe('비법서')
  })

  it('서수 2를 주면 두 번째 매치를 고른다', () => {
    const inventory = [
      makeInstance({ _id: 'first', ...BOOK }),
      makeInstance({ _id: 'second', ...BOOK }),
    ]

    const result = resolveCarriedObject(inventory, '비법서', NO_FLAGS, 2)

    expect(result?.instance._id).toBe('second')
  })

  it('서수가 매치 수를 넘으면 undefined를 반환한다', () => {
    const inventory = [makeInstance({ _id: 'only', ...BOOK })]

    expect(resolveCarriedObject(inventory, '비법서', NO_FLAGS, 2)).toBeUndefined()
  })

  it('질의가 어느 후보에도 안 맞으면 undefined를 반환한다', () => {
    const result = resolveCarriedObject([makeInstance({ ...BOOK })], '방패', NO_FLAGS)

    expect(result).toBeUndefined()
  })

  it('빈 인벤이면 undefined를 반환한다', () => {
    expect(resolveCarriedObject([], '비법서', NO_FLAGS)).toBeUndefined()
  })

  it('별칭(keys)으로도 매치한다 — `단도`를 `도`로 지목', () => {
    const inventory = [makeInstance({ _id: 'dagger', name: '단도', keys: ['도', '칼'] })]

    expect(resolveCarriedObject(inventory, '도', NO_FLAGS)?.instance._id).toBe('dagger')
    expect(resolveCarriedObject(inventory, '칼', NO_FLAGS)?.instance._id).toBe('dagger')
  })
})

describe('resolveCarriedObject — 1단 OINVIS 가시성 게이트', () => {
  it('투명(OINVIS) 후보를 1단에서 제외하고 서수 슬롯도 소모하지 않는다', () => {
    // 투명 후보가 배열 **앞**에 있다 — 매칭 후에 걸렀다면 서수 1이 두 번째 가시 후보를 골랐을 배치다.
    const inventory = [
      makeInstance({ _id: 'invis', ...INVIS_BOOK }),
      makeInstance({ _id: 'visible-1', ...BOOK }),
      makeInstance({ _id: 'visible-2', ...BOOK }),
    ]

    expect(resolveCarriedObject(inventory, '비법서', NO_FLAGS)?.instance._id).toBe('visible-1')
    expect(resolveCarriedObject(inventory, '비법서', NO_FLAGS, 2)?.instance._id).toBe('visible-2')
    // 투명 후보만 있는 질의는 미해석이다.
    expect(resolveCarriedObject([inventory[0]!], '비법서', NO_FLAGS)).toBeUndefined()
  })

  it('관찰자가 PDINVI(투명 감지)를 들면 OINVIS 후보가 후보로 복귀한다', () => {
    const inventory = [
      makeInstance({ _id: 'invis', ...INVIS_BOOK }),
      makeInstance({ _id: 'visible-1', ...BOOK }),
    ]

    expect(resolveCarriedObject(inventory, '비법서', DETECT_INVIS)?.instance._id).toBe('invis')
    expect(resolveCarriedObject(inventory, '비법서', DETECT_INVIS, 2)?.instance._id).toBe(
      'visible-1',
    )
  })
})

describe('resolveCarriedObject — 2단 착용 슬롯 스캔(ready[])', () => {
  it('1단이 미해석이면 착용 슬롯을 slot 오름차순으로 스캔해 첫 매치를 돌려준다', () => {
    // 배열 순서를 슬롯 순서와 어긋나게 둔다 — 정렬이 실제로 일어나는지 본다.
    const inventory = [
      makeInstance({ _id: 'slot-7', ...BOOK, equipped: true, slot: 7 }),
      makeInstance({ _id: 'slot-2', ...BOOK, equipped: true, slot: 2 }),
      makeInstance({ _id: 'slot-5', ...BOOK, equipped: true, slot: 5 }),
    ]

    expect(resolveCarriedObject(inventory, '비법서', NO_FLAGS)?.instance._id).toBe('slot-2')
  })

  it('2단 서수는 0부터 다시 세어 착용 후보 안에서만 계산된다', () => {
    const inventory = [
      makeInstance({ _id: 'slot-1', ...BOOK, equipped: true, slot: 1 }),
      makeInstance({ _id: 'slot-3', ...BOOK, equipped: true, slot: 3 }),
    ]

    expect(resolveCarriedObject(inventory, '비법서', NO_FLAGS, 2)?.instance._id).toBe('slot-3')
  })

  it('1단이 해석되면 착용 슬롯을 스캔하지 않는다', () => {
    const inventory = [
      makeInstance({ _id: 'worn', ...BOOK, equipped: true, slot: 0 }),
      makeInstance({ _id: 'carried', ...BOOK }),
    ]

    expect(resolveCarriedObject(inventory, '비법서', NO_FLAGS)?.instance._id).toBe('carried')
  })

  it('착용 스캔은 OINVIS를 거르지 않는다(오라클 ready[] 루프에 가시성 판정이 없다)', () => {
    const inventory = [makeInstance({ _id: 'invis-worn', ...INVIS_BOOK, equipped: true, slot: 4 })]

    expect(resolveCarriedObject(inventory, '비법서', NO_FLAGS)?.instance._id).toBe('invis-worn')
  })

  // `ready[]`에 자리가 없는 슬롯값 3종 — 오라클 루프 `for(n=0; n<MAXWEAR; n++)`가 도달할 수 없다.
  it.each([
    ['null', null],
    ['음수', -1],
    ['MAXWEAR 이상', MAXWEAR],
  ])('slot이 %s인 착용 인스턴스는 2단 후보에서 빠진다', (_label, badSlot) => {
    const invalid = makeInstance({ _id: 'invalid', ...BOOK, equipped: true, slot: badSlot })
    // 무효 슬롯을 배열 앞에 둔다 — 걸러지지 않으면 정렬 첫 자리를 차지해 이 케이스가 깨진다.
    const inventory = [invalid, makeInstance({ _id: 'valid', ...BOOK, equipped: true, slot: 6 })]

    expect(resolveCarriedObject(inventory, '비법서', NO_FLAGS)?.instance._id).toBe('valid')
    expect(resolveCarriedObject([invalid], '비법서', NO_FLAGS)).toBeUndefined()
  })

  it('착용 후보도 없으면 undefined를 반환한다', () => {
    const inventory = [makeInstance({ _id: 'worn', ...BOOK, equipped: true, slot: 1 })]

    expect(resolveCarriedObject(inventory, '방패', NO_FLAGS)).toBeUndefined()
  })

  it('2단 서수가 착용 매치 수를 넘으면 undefined다(1단 결과가 남지 않는다)', () => {
    const inventory = [makeInstance({ _id: 'worn', ...BOOK, equipped: true, slot: 1 })]

    expect(resolveCarriedObject(inventory, '비법서', NO_FLAGS, 2)).toBeUndefined()
  })

  it('1단 서수는 착용품을 세지 않는다(서수 2가 두 번째 미착용 후보를 고른다)', () => {
    // 착용품이 배열 앞에 있다 — 1단이 착용품을 세면 서수 2가 'carried-1'을 골랐을 배치다.
    const inventory = [
      makeInstance({ _id: 'worn', ...BOOK, equipped: true, slot: 0 }),
      makeInstance({ _id: 'carried-1', ...BOOK }),
      makeInstance({ _id: 'carried-2', ...BOOK }),
    ]

    expect(resolveCarriedObject(inventory, '비법서', NO_FLAGS, 2)?.instance._id).toBe('carried-2')
  })
})

describe('resolveCarriedObject — ordinal 0 갈래(와이어 도달 불가, 오라클 고정용)', () => {
  it('ordinal 0이면 1단이 구조적으로 미해석이라 착용 슬롯 결과가 반환된다', () => {
    const inventory = [
      makeInstance({ _id: 'carried', ...BOOK }),
      makeInstance({ _id: 'worn', ...BOOK, equipped: true, slot: 3 }),
    ]

    expect(resolveCarriedObject(inventory, '비법서', NO_FLAGS, 0)?.instance._id).toBe('worn')
  })

  it('ordinal 0에서 착용 후보가 없으면 undefined다(1단 결과가 남지 않는다)', () => {
    const inventory = [makeInstance({ _id: 'carried', ...BOOK })]

    expect(resolveCarriedObject(inventory, '비법서', NO_FLAGS, 0)).toBeUndefined()
  })
})

describe('resolveCarriedObject — 자기기술 인스턴스·순수성', () => {
  it('템플릿 번호(objnum)와 무관하게 인스턴스 이름으로 해석한다(미해석 제외 없음)', () => {
    const inventory = [
      makeInstance({ _id: 'unknown-objnum', objnum: 999_999, ...BOOK }),
      makeInstance({ _id: 'real-1', ...BOOK }),
    ]

    expect(resolveCarriedObject(inventory, '비법서', NO_FLAGS)?.instance._id).toBe('unknown-objnum')
    expect(resolveCarriedObject(inventory, '비법서', NO_FLAGS, 2)?.instance._id).toBe('real-1')
  })

  it('objnum 없는 착용 인스턴스도 2단 후보가 된다', () => {
    const { objnum: _omit, ...worn } = makeInstance({
      _id: 'no-objnum-worn',
      ...BOOK,
      equipped: true,
      slot: 0,
    })

    expect(resolveCarriedObject([worn], '비법서', NO_FLAGS)?.instance._id).toBe('no-objnum-worn')
  })

  it('반환한 쌍은 입력 인스턴스 참조와 그 인스턴스의 projectStats 투영을 싣는다', () => {
    const instance = makeInstance({ ...BOOK })

    const result = resolveCarriedObject([instance], '비법서', NO_FLAGS)

    expect(result?.instance).toBe(instance)
    expect(result?.template).toEqual(projectStats(instance))
  })

  it('입력 배열·원소를 변형하지 않는다(immutability)', () => {
    const inventory = [
      makeInstance({ _id: 'slot-7', ...BOOK, equipped: true, slot: 7 }),
      makeInstance({ _id: 'slot-2', ...BOOK, equipped: true, slot: 2 }),
    ]
    const snapshot = structuredClone(inventory)

    resolveCarriedObject(inventory, '비법서', NO_FLAGS)

    // 2단 정렬이 입력 배열을 in-place로 뒤집지 않는지까지 본다.
    expect(inventory).toEqual(snapshot)
    expect(inventory.map((i) => i._id)).toEqual(['slot-7', 'slot-2'])
  })
})

describe('resolveUnwornObject — 1단 단독(미착용 + 가시성 게이트)', () => {
  it('미착용 아이템만 이름·서수로 해석하고 착용품은 보지 않는다', () => {
    const inventory = [
      makeInstance({ _id: 'worn', ...BOOK, equipped: true, slot: 0 }),
      makeInstance({ _id: 'first', ...BOOK }),
      makeInstance({ _id: 'second', ...BOOK }),
    ]

    expect(resolveUnwornObject(inventory, '비법서', NO_FLAGS)?.instance._id).toBe('first')
    expect(resolveUnwornObject(inventory, '비법서', NO_FLAGS, 2)?.instance._id).toBe('second')
    expect(resolveUnwornObject(inventory, '비법서', NO_FLAGS, 3)).toBeUndefined()
  })

  it('착용품 이름만 일치하면 undefined다(착용 슬롯으로 넘어가지 않는다)', () => {
    const inventory = [makeInstance({ _id: 'worn', ...BOOK, equipped: true, slot: 0 })]

    expect(resolveUnwornObject(inventory, '비법서', NO_FLAGS)).toBeUndefined()
  })

  it('OINVIS 후보는 서수 슬롯을 소모하지 않고 빠지며 PDINVI 관찰자에게는 돌아온다', () => {
    const inventory = [
      makeInstance({ _id: 'invis', ...INVIS_BOOK }),
      makeInstance({ _id: 'plain', ...BOOK }),
    ]

    expect(resolveUnwornObject(inventory, '비법서', NO_FLAGS)?.instance._id).toBe('plain')
    expect(resolveUnwornObject(inventory, '비법서', DETECT_INVIS)?.instance._id).toBe('invis')
  })
})

describe('resolveWornObject — 2단 단독(착용 슬롯, 게이트 없음)', () => {
  it('착용 슬롯을 slot 오름차순으로 세고 미착용품은 보지 않는다', () => {
    const inventory = [
      makeInstance({ _id: 'carried', ...BOOK }),
      makeInstance({ _id: 'slot-7', ...BOOK, equipped: true, slot: 7 }),
      makeInstance({ _id: 'slot-2', ...BOOK, equipped: true, slot: 2 }),
    ]

    expect(resolveWornObject(inventory, '비법서')?.instance._id).toBe('slot-2')
    expect(resolveWornObject(inventory, '비법서', 2)?.instance._id).toBe('slot-7')
    expect(resolveWornObject(inventory, '비법서', 3)).toBeUndefined()
  })

  it('OINVIS 착용품도 지목된다', () => {
    const inventory = [makeInstance({ _id: 'invis-worn', ...INVIS_BOOK, equipped: true, slot: 4 })]

    expect(resolveWornObject(inventory, '비법서')?.instance._id).toBe('invis-worn')
  })

  it('슬롯 번호가 없는 착용 인스턴스는 후보가 아니다', () => {
    const inventory = [makeInstance({ _id: 'no-slot', ...BOOK, equipped: true, slot: null })]

    expect(resolveWornObject(inventory, '비법서')).toBeUndefined()
  })
})

describe('resolveUnwornObjectById — 미착용 id 지목', () => {
  it('미착용 아이템을 _id로 찾아 인스턴스 참조와 투영을 돌려준다', () => {
    const target = makeInstance({ _id: 'target', ...BOOK })
    const inventory = [makeInstance({ _id: 'other', name: '단도' }), target]

    const result = resolveUnwornObjectById(inventory, 'target')

    expect(result?.instance).toBe(target)
    expect(result?.template).toEqual(projectStats(target))
  })

  it('OINVIS 아이템도 가시성 게이트 없이 찾는다', () => {
    const inventory = [makeInstance({ _id: 'invis', ...INVIS_BOOK })]

    expect(resolveUnwornObjectById(inventory, 'invis')?.instance._id).toBe('invis')
  })

  it('착용 중인 아이템의 id면 undefined다', () => {
    const inventory = [makeInstance({ _id: 'worn', ...BOOK, equipped: true, slot: 0 })]

    expect(resolveUnwornObjectById(inventory, 'worn')).toBeUndefined()
  })

  it('없는 id면 undefined다', () => {
    expect(resolveUnwornObjectById([makeInstance({ _id: 'a' })], 'missing')).toBeUndefined()
  })
})
