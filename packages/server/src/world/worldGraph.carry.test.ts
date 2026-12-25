import { describe, it, expect } from 'vitest'
import { loadWorldGraph } from './worldGraph.js'
import { F_ISSET, MPURIT } from './hexFlags.js'

/**
 * 실데이터 전제 확인 — 방에 박힌 MPURIT(36) 몬스터의 판매 목록 `carry`(monster-shop-purchase T2.4).
 *
 * 스펙 D2는 판매 슬롯을 `carry`에서 0보다 큰 값을 처음 나온 순서대로 중복 없이 모은다. 실데이터가
 * 앞부터 채워지고(0 뒤에 값이 다시 나오지 않음) 양수 값이 겹치지 않음을 고정해, 데이터가 바뀌어
 * 전제가 깨지면 이 테스트가 먼저 알린다.
 */

interface MerchantRow {
  readonly room: number
  readonly name: string
  readonly carry: readonly number[]
}

function embeddedMerchants(): MerchantRow[] {
  const rows: MerchantRow[] = []
  for (const [room, node] of loadWorldGraph()) {
    for (const c of node.creatures) {
      if (F_ISSET(c.flags, MPURIT)) rows.push({ room, name: c.name, carry: c.carry ?? [] })
    }
  }
  return rows.sort((a, b) => a.room - b.room)
}

/** 0이 나온 뒤에는 0만 있는지(앞부터 채움) 본다. */
function isFrontFilled(carry: readonly number[]): boolean {
  const firstEmpty = carry.indexOf(0)
  return firstEmpty === -1 || carry.slice(firstEmpty).every((v) => v === 0)
}

describe('rooms.json — 방에 박힌 MPURIT 몬스터의 carry', () => {
  const merchants = embeddedMerchants()

  it('다섯 몬스터가 길이 10의 판매 목록을 싣는다', () => {
    expect(merchants).toEqual([
      { room: 3, name: '빠텐더', carry: [600, 599, 0, 0, 0, 0, 0, 0, 0, 0] },
      { room: 15, name: '슈퍼마켓 아주머니', carry: [611, 612, 613, 558, 557, 0, 0, 0, 0, 0] },
      { room: 608, name: '한약방 주인', carry: [588, 586, 0, 0, 0, 0, 0, 0, 0, 0] },
      { room: 1075, name: '아가씨', carry: [51, 199, 301, 420, 53, 303, 308, 580, 554, 555] },
      { room: 3189, name: '장사꾼', carry: [551, 552, 553, 587, 589, 556, 495, 558, 0, 0] },
    ])
  })

  it('모든 carry가 앞부터 채워지고 음수가 없다', () => {
    for (const m of merchants) {
      expect(isFrontFilled(m.carry), `${m.room} ${m.name}`).toBe(true)
      expect(
        m.carry.every((v) => v >= 0),
        `${m.room} ${m.name}`,
      ).toBe(true)
    }
  })

  it('양수 값이 한 몬스터 안에서 겹치지 않는다', () => {
    for (const m of merchants) {
      const positive = m.carry.filter((v) => v > 0)
      expect(new Set(positive).size, `${m.room} ${m.name}`).toBe(positive.length)
    }
  })
})
