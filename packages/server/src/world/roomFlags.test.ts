import { describe, it, expect } from 'vitest'
import { loadWorldGraph } from './worldGraph.js'
import { hasFlag } from './door.js'
import { RBANK } from './roomFlags.js'

describe('roomFlags RBANK', () => {
  it('RBANK는 bit 39다(mtype.h:340)', () => {
    expect(RBANK).toBe(39)
  })

  it('기준 월드에서 RBANK 비트가 선 방은 정확히 11과 1027이다(스펙 §1.1)', () => {
    const graph = loadWorldGraph()
    const bankRooms = [...graph.values()]
      .filter((room) => hasFlag(room.flags, RBANK))
      .map((room) => room.roomId)
      .sort((a, b) => a - b)

    expect(bankRooms).toEqual([11, 1027])
  })
})
