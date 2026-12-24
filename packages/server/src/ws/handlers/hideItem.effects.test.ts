import { describe, it, expect } from 'vitest'
import { SPELL_NO, type ItemInstance, type ServerEvent } from 'shared'
import {
  F_SET,
  OCONTN,
  OHIDDN,
  OPERM2,
  ONOTAK,
  OSCENE,
  OINVIS,
  PDINVI,
  PINVIS,
} from '../../world/hexFlags.js'
import { toItemInstance, type RawItem } from '../../world/itemInstance.js'
import { flagsHex, makeItem } from '../../world/roomFixtures.testutil.js'
import type { SendToRoom } from '../roomBroadcast.js'
import {
  ACTOR,
  ACTOR_NAME,
  NOW,
  OBSERVER,
  ROOM_ID,
  hideItem,
  makeHideItemHarness,
  thief,
} from './hideItem.testutil.js'

/**
 * world:hideItem 핸들러의 표시 변경과 전송(스펙 §3.3) — 바뀌는 것은 그 물건의 OHIDDN 하나이고, 바뀐 때만 방의
 * 모두가 각자 기준 world:room을 받는다. 관찰자는 world:itemHideObserved가 먼저다.
 */

const SUCCESS = 1
const FAIL = 100

const apple = (...bits: number[]) => makeItem('i-1', '사과', flagsHex(...bits))
const pear = () => makeItem('i-2', '배')

const observed = (succeeded: boolean): ServerEvent => ({
  type: 'world:itemHideObserved',
  actor: { characterId: ACTOR, name: ACTOR_NAME },
  itemName: '사과',
  succeeded,
})

function itemIdsOf(event: ServerEvent | undefined): string[] {
  if (event?.type !== 'world:room') throw new Error('world:room이 아니다')
  return event.items.map((item) => item.instanceId)
}

const types = (events: readonly ServerEvent[]) => events.map((event) => event.type)

describe('world:hideItem — 물건의 표시', () => {
  /** 세 물건 사이의 가운데 물건 — 내용물이 있고 다른 비트가 서 있다. */
  function floor(...bits: number[]): ItemInstance[] {
    const inner = makeItem('i-m:0', '금반지', flagsHex(OPERM2))
    return [
      makeItem('i-a', '가죽'),
      makeItem('i-m', '사과', flagsHex(OPERM2, OCONTN, ...bits), [inner], {
        shotscur: 1,
        value: 7,
      }),
      makeItem('i-z', '하늘색 돌'),
    ]
  }

  it.each([
    ['성공은 OHIDDN만 켠다', [], SUCCESS, [OHIDDN]],
    ['이미 숨긴 물건에 실패하면 OHIDDN만 끈다', [OHIDDN], FAIL, []],
    ['숨지 않은 물건에 실패하면 그대로다', [], FAIL, []],
    ['이미 숨긴 물건에 성공하면 그대로다', [OHIDDN], SUCCESS, [OHIDDN]],
  ])('%s — 순서·instanceId·내용물·다른 비트는 그대로다', (_label, before, roll, after) => {
    const h = makeHideItemHarness({ items: floor(...before), rolls: [roll] })

    h.run(hideItem('사과'))

    expect(h.room?.items).toEqual(floor(...after))
  })

  it('짧은 flags의 물건에 실패하면 문자열을 늘리지 않고 방 목록도 보내지 않는다', () => {
    const h = makeHideItemHarness({ items: [makeItem('i-1', '사과', '')], rolls: [FAIL] })

    expect(types(h.run(hideItem('사과')))).toEqual(['world:itemHid'])
    expect(h.room?.items[0]?.flags).toBe('')
    expect(types(h.receivedBy(OBSERVER))).toEqual(['world:itemHideObserved'])
  })

  it('원형 자료와 같은 원형에서 만든 다른 개체는 바뀌지 않는다', () => {
    const { instanceId: _id, ...properties } = makeItem('raw', '사과', flagsHex(OPERM2))
    const raw: RawItem = { ...properties, contains: [{ ...properties, contains: [] }] }
    const before = structuredClone(raw)
    const other = toItemInstance(raw, '9', '0')
    const h = makeHideItemHarness({ items: [toItemInstance(raw, '5', '0')], rolls: [SUCCESS] })

    h.run(hideItem('사과'))

    expect(h.room?.items[0]?.flags).toBe(flagsHex(OPERM2, OHIDDN))
    expect(raw).toEqual(before)
    expect(other.flags).toBe(flagsHex(OPERM2))
  })
})

describe('world:hideItem — 전송 순서와 방 목록', () => {
  it('성공하면 본인은 itemHid → world:room, 관찰자는 itemHideObserved → world:room이고 물건이 빠진다', () => {
    const h = makeHideItemHarness({ items: [apple(), pear()], rolls: [SUCCESS] })

    const own = h.run(hideItem('사과', undefined, 'r1'))

    expect(types(own)).toEqual(['world:itemHid', 'world:room'])
    expect(own[0]).toEqual({ type: 'world:itemHid', succeeded: true })
    expect(own[1]).toMatchObject({ roomId: ROOM_ID })
    expect(itemIdsOf(own[1])).toEqual(['i-2'])
    const seen = h.receivedBy(OBSERVER)
    expect(types(seen)).toEqual(['world:itemHideObserved', 'world:room'])
    expect(seen[0]).toEqual(observed(true))
    expect(itemIdsOf(seen[1])).toEqual(['i-2'])
    expect(h.receivedBy(ACTOR)).toEqual([])
  })

  it('숨긴 물건에 실패하면 드러나고 모두의 목록에 돌아온다', () => {
    const h = makeHideItemHarness({ items: [apple(OHIDDN), pear()], rolls: [FAIL] })

    const own = h.run(hideItem('사과'))

    expect(own[0]).toEqual({ type: 'world:itemHid', succeeded: false })
    expect(itemIdsOf(own[1])).toEqual(['i-1', 'i-2'])
    const seen = h.receivedBy(OBSERVER)
    expect(seen[0]).toEqual(observed(false))
    expect(itemIdsOf(seen[1])).toEqual(['i-1', 'i-2'])
  })

  it.each([
    ['숨지 않은 물건에 실패', [], FAIL, false],
    ['이미 숨긴 물건에 성공', [OHIDDN], SUCCESS, true],
  ])('%s하면 표시가 그대로라 결과와 통지만 간다', (_label, bits, roll, succeeded) => {
    const h = makeHideItemHarness({ items: [apple(...bits)], rolls: [roll] })

    expect(h.run(hideItem('사과'))).toEqual([{ type: 'world:itemHid', succeeded }])
    expect(h.receivedBy(OBSERVER)).toEqual([observed(succeeded)])
  })

  it('장면물도 표시가 바뀌면 방 목록을 보낸다(목록 내용은 같다)', () => {
    const h = makeHideItemHarness({ items: [apple(OSCENE), pear()], rolls: [SUCCESS] })

    const own = h.run(hideItem('사과'))

    expect(itemIdsOf(own[1])).toEqual(['i-2'])
    expect(types(h.receivedBy(OBSERVER))).toEqual(['world:itemHideObserved', 'world:room'])
  })

  it('방 목록은 각자 기준이다 — 투명 감지가 있는 관찰자만 투명한 물건을 본다', () => {
    const seer = 'char-3'
    const h = makeHideItemHarness({
      items: [apple(), makeItem('i-inv', '투명구슬', flagsHex(OINVIS))],
      room: { occupants: new Set([ACTOR, OBSERVER, seer]) },
      flags: { [seer]: F_SET('', PDINVI) },
      rolls: [SUCCESS],
    })

    const own = h.run(hideItem('사과'))

    expect(itemIdsOf(own[1])).toEqual([])
    expect(itemIdsOf(h.receivedBy(OBSERVER)[1])).toEqual([])
    expect(itemIdsOf(h.receivedBy(seer)[1])).toEqual(['i-inv'])
  })
})

describe('world:hideItem — 관찰자 예외', () => {
  it('투명한 사람의 통지는 감지하는 관찰자에게만 가고 방 목록은 모두에게 간다', () => {
    const seer = 'char-3'
    const h = makeHideItemHarness({
      character: thief({ buffs: { [String(SPELL_NO.SINVIS)]: { until: NOW + 60 } } }),
      items: [apple()],
      room: { occupants: new Set([ACTOR, OBSERVER, seer]) },
      flags: { [ACTOR]: F_SET('', PINVIS), [seer]: F_SET('', PDINVI) },
      rolls: [SUCCESS],
    })

    expect(types(h.run(hideItem('사과')))).toEqual(['world:itemHid', 'world:room'])
    expect(types(h.receivedBy(OBSERVER))).toEqual(['world:room'])
    expect(types(h.receivedBy(seer))).toEqual(['world:itemHideObserved', 'world:room'])
  })

  it.each([undefined, ''])('이름이 %j이면 통지만 생략하고 방 목록은 보낸다', (name) => {
    const h = makeHideItemHarness({ items: [apple()], name, rolls: [SUCCESS] })

    expect(types(h.run(hideItem('사과')))).toContain('world:itemHid')
    expect(types(h.receivedBy(OBSERVER))).toEqual(['world:room'])
  })

  it('관찰자 전송이 모두 던져도 본인 응답이 오고 단계마다 로그를 남긴다', () => {
    const h = makeHideItemHarness({ items: [apple()], rolls: [SUCCESS] })
    h.sendToRoom.mockImplementation(() => {
      throw new Error('boom')
    })

    expect(types(h.run(hideItem('사과')))).toEqual(['world:itemHid', 'world:room'])
    expect(h.error).toHaveBeenCalledTimes(2)
  })

  it('통지 전송만 던지면 방 목록은 관찰자에게 간다', () => {
    const h = makeHideItemHarness({ items: [apple()], rolls: [SUCCESS] })
    const sent: Parameters<SendToRoom>[1][] = []
    h.sendToRoom
      .mockImplementationOnce(() => {
        throw new Error('boom')
      })
      .mockImplementation((_room, event) => {
        sent.push(event)
      })

    h.run(hideItem('사과'))

    const event = sent[0]
    expect(sent).toHaveLength(1)
    expect(typeof event === 'function' ? event(OBSERVER)?.type : event?.type).toBe('world:room')
  })

  it('숨길 수 없는 물건은 관찰자에게 아무것도 보내지 않는다', () => {
    const h = makeHideItemHarness({ items: [apple(ONOTAK)] })

    h.run(hideItem('사과'))

    expect(h.receivedBy(OBSERVER)).toEqual([])
  })
})
