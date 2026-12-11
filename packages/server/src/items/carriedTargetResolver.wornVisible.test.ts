import { describe, it, expect } from 'vitest'
import { OINVIS, PDINVI } from '../world/hexFlags.js'
import { flagsHex, NO_FLAGS } from '../world/roomFixtures.testutil.js'
import { resolveWornObjectVisible, resolveWornObjectById } from './carriedTargetResolver.js'
import { makeObjectInstance } from './objectFixtures.testutil.js'
import { MAXWEAR } from './taxonomy.js'

/**
 * 착용품 이름 지목(가시성 게이트) — 오라클 `remove_obj`(command3.c:514-530)는 `ready[0..19]`를 슬롯 순으로
 * 돌며 (PDINVI 또는 OINVIS 아님)이고 이름이 맞는 것을 센다. 게이트가 `match++` 앞이라 투명 착용품은
 * 서수 슬롯을 소모하지 않는다. id 지목은 게이트가 없다(D9).
 */

/** OINVIS만 세팅된 object flags. */
const INVIS_FLAGS = flagsHex(OINVIS)
/** PDINVI(투명 감지)만 세팅된 관찰자 P-flags. */
const DETECT_INVIS = flagsHex(PDINVI)

function worn(_id: string, slot: number, extra: { name?: string; flags?: string } = {}) {
  return makeObjectInstance({ _id, equipped: true, slot, name: '반지', ...extra })
}

describe('resolveWornObjectVisible — 착용품 이름 지목(가시성 게이트)', () => {
  it('착용품을 이름 접두로 해석한다', () => {
    const inventory = [worn('ring', 8), worn('helm', 6, { name: '투구' })]
    expect(resolveWornObjectVisible(inventory, '투', NO_FLAGS)?.instance._id).toBe('helm')
  })

  it('미착용 소지품은 대상이 아니다', () => {
    const inventory = [makeObjectInstance({ _id: 'loose', name: '반지' })]
    expect(resolveWornObjectVisible(inventory, '반지', NO_FLAGS)).toBeUndefined()
  })

  it('OINVIS 착용품은 서수 슬롯을 소모하지 않는다', () => {
    const inventory = [worn('invis', 8, { flags: INVIS_FLAGS }), worn('plain', 9)]

    expect(resolveWornObjectVisible(inventory, '반지', NO_FLAGS)?.instance._id).toBe('plain')
    expect(resolveWornObjectVisible(inventory, '반지', NO_FLAGS, 2)).toBeUndefined()
  })

  it('관찰자가 PDINVI면 OINVIS 착용품도 보인다', () => {
    const inventory = [worn('invis', 8, { flags: INVIS_FLAGS }), worn('plain', 9)]

    expect(resolveWornObjectVisible(inventory, '반지', DETECT_INVIS)?.instance._id).toBe('invis')
    expect(resolveWornObjectVisible(inventory, '반지', DETECT_INVIS, 2)?.instance._id).toBe('plain')
  })

  it('서수는 인벤 배열 순서가 아니라 슬롯 오름차순을 따른다', () => {
    const inventory = [worn('slot12', 12), worn('slot8', 8), worn('slot10', 10)]

    expect(resolveWornObjectVisible(inventory, '반지', NO_FLAGS, 1)?.instance._id).toBe('slot8')
    expect(resolveWornObjectVisible(inventory, '반지', NO_FLAGS, 2)?.instance._id).toBe('slot10')
    expect(resolveWornObjectVisible(inventory, '반지', NO_FLAGS, 3)?.instance._id).toBe('slot12')
  })

  it('slot이 유효 범위 밖이거나 null인 착용 인스턴스는 후보가 아니다', () => {
    const inventory = [
      makeObjectInstance({ _id: 'null-slot', equipped: true, slot: null, name: '반지' }),
      worn('too-high', MAXWEAR),
      worn('negative', -1),
    ]
    expect(resolveWornObjectVisible(inventory, '반지', NO_FLAGS)).toBeUndefined()
  })

  it('입력 배열을 바꾸지 않는다', () => {
    const inventory = [worn('slot12', 12), worn('slot8', 8)]
    const snapshot = inventory.map((instance) => instance._id)
    resolveWornObjectVisible(inventory, '반지', NO_FLAGS)
    expect(inventory.map((instance) => instance._id)).toEqual(snapshot)
  })
})

describe('resolveWornObjectById — 착용품 id 지목(게이트 없음)', () => {
  it('착용품을 _id로 찾는다', () => {
    const inventory = [worn('a', 8), worn('b', 9)]
    expect(resolveWornObjectById(inventory, 'b')?.instance._id).toBe('b')
  })

  it('OINVIS 착용품도 id로는 찾는다', () => {
    const inventory = [worn('invis', 8, { flags: INVIS_FLAGS })]
    expect(resolveWornObjectById(inventory, 'invis')?.instance._id).toBe('invis')
  })

  it('미착용 소지품은 id가 같아도 찾지 않는다', () => {
    const inventory = [makeObjectInstance({ _id: 'loose' })]
    expect(resolveWornObjectById(inventory, 'loose')).toBeUndefined()
  })

  it('slot이 유효 범위 밖인 착용 인스턴스는 찾지 않는다', () => {
    const inventory = [worn('bad', MAXWEAR)]
    expect(resolveWornObjectById(inventory, 'bad')).toBeUndefined()
  })

  it('없는 id면 undefined', () => {
    expect(resolveWornObjectById([worn('a', 8)], 'zzz')).toBeUndefined()
  })
})
