import { describe, it, expect } from 'vitest'
import { hasFlag } from '../world/door.js'
import { loadWorldGraph } from '../world/worldGraph.js'
import { RTRAIN } from './train.js'
import { trainingRoomClass } from './classChange.js'

/**
 * 직업전환 실데이터 — `data/world/rooms.json`의 수련장(RTRAIN) 8방이 C3 식(command7.c:1129-1133)으로
 * 서로 다른 직업 1~8을 하나씩 가리킨다(스펙 §1.1.3 표).
 */

const graph = loadWorldGraph()

/** 수련장 방 번호 → 직업(스펙 §1.1.3). */
const EXPECTED: ReadonlyArray<readonly [number, string, number]> = [
  [1019, '자객객잔', 1], // command7.c:1129-1133 자객
  [1015, '국술관', 2], // command7.c:1129-1133 권법가
  [1036, '영불사', 3], // command7.c:1129-1133 불제자
  [1017, '검무관', 4], // command7.c:1129-1133 검사
  [1034, '도선관', 5], // command7.c:1129-1133 도술사
  [1053, '연무관', 6], // command7.c:1129-1133 무사
  [1038, '포도청', 7], // command7.c:1129-1133 포졸
  [1055, '도귀당', 8], // command7.c:1129-1133 도둑
]

describe('수련장 8방 실데이터', () => {
  const trainingRooms = [...graph.values()].filter((room) => hasFlag(room.flags, RTRAIN))

  it('RTRAIN 방은 정확히 8개이고 표의 방 번호와 같다', () => {
    expect(trainingRooms.map((room) => room.roomId).sort((a, b) => a - b)).toEqual(
      EXPECTED.map(([id]) => id).sort((a, b) => a - b),
    )
  })

  it.each(EXPECTED)('C3 command7.c:1129-1133 방 %i(%s) → 직업 %i', (roomId, name, cls) => {
    const room = graph.get(roomId)
    expect(room?.name).toContain(name)
    expect(room && hasFlag(room.flags, RTRAIN)).toBe(true)
    expect(trainingRoomClass(room!)).toBe(cls)
  })

  it('직업 1~8이 한 번씩 나온다', () => {
    const classes = trainingRooms.map((room) => trainingRoomClass(room)).sort((a, b) => a - b)
    expect(classes).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('광장 1001은 RTRAIN이 없다', () => {
    const plaza = graph.get(1001)
    expect(plaza).toBeDefined()
    expect(hasFlag(plaza!.flags, RTRAIN)).toBe(false)
  })
})
