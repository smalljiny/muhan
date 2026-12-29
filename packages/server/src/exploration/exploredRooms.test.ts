import fc from 'fast-check'
import { characterSchema, ROOM_ID_MAX, loadWorldFile } from 'shared'
import { describe, expect, it } from 'vitest'
import { addExploredRoom, hasExploredRoom } from './exploredRooms.js'

const ALL_ROOM_IDS = Array.from({ length: ROOM_ID_MAX + 1 }, (_, roomId) => roomId)

const recordOf = (roomIds: Iterable<number>): string =>
  [...roomIds].reduce((record, roomId) => addExploredRoom(record, roomId), '')

const roomsIn = (record: string): number[] =>
  ALL_ROOM_IDS.filter((roomId) => hasExploredRoom(record, roomId))

describe('exploredRooms', () => {
  it('임의의 번호 집합을 더한 뒤 읽으면 그 집합과 같다', () => {
    fc.assert(
      fc.property(fc.uniqueArray(fc.integer({ min: 0, max: ROOM_ID_MAX })), (picked) => {
        const expected = [...new Set([...picked, 0, ROOM_ID_MAX])].sort((a, b) => a - b)
        expect(roomsIn(recordOf(picked.concat(0, ROOM_ID_MAX)))).toEqual(expected)
        // 양 끝을 더하지 않은 짧은 기록도 같다.
        expect(roomsIn(recordOf(picked))).toEqual([...picked].sort((a, b) => a - b))
      }),
      { numRuns: 50 },
    )
  })

  it('더하는 차례가 달라도 같은 문자열이다', () => {
    expect(recordOf([9000, 0, 49, 1001])).toBe(recordOf([1001, 49, 0, 9000]))
  })

  // 저장된 문서를 계속 읽어야 하므로 비트의 자리를 값으로 고정한다.
  it.each([
    [0, 'AQ=='],
    [7, 'gA=='],
    [8, 'AAE='],
    [24, 'AAAAAQ=='],
  ])('%d번 방만 있는 기록은 %s이다', (roomId, record) => {
    expect(addExploredRoom('', roomId)).toBe(record)
  })

  it('더해도 원래 문자열은 바뀌지 않는다', () => {
    const before = recordOf([0, 100])
    const after = addExploredRoom(before, 50)
    expect(roomsIn(before)).toEqual([0, 100])
    expect(roomsIn(after)).toEqual([0, 50, 100])
  })

  it('이미 있는 방을 더하면 같은 문자열이다', () => {
    const record = recordOf([0, 9000])
    expect(addExploredRoom(record, 9000)).toBe(record)
  })

  it.each([-1, 9001, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    '범위 밖의 번호 %d은 읽으면 거짓이고 더하면 그대로다',
    (roomId) => {
      // 상한 길이를 꽉 채워 9001번 자리의 비트까지 켜진 기록이다.
      const full = Buffer.alloc(1128, 0xff).toString('base64')
      expect(hasExploredRoom(full, roomId)).toBe(false)
      expect(addExploredRoom('AQ==', roomId)).toBe('AQ==')
    },
  )

  it('빈 기록과 기록보다 뒤에 있는 방은 거짓이다', () => {
    expect(hasExploredRoom('', 0)).toBe(false)
    expect(hasExploredRoom('AQ==', 8)).toBe(false)
    expect(hasExploredRoom('AQ==', 9000)).toBe(false)
  })
})

describe('exploredRooms — 실제 월드', () => {
  const roomIds = loadWorldFile<{ id: number }[]>('rooms.json').map((room) => room.id)

  it('가장 큰 방 번호가 상한 안이다', () => {
    expect(Math.max(...roomIds)).toBeLessThanOrEqual(ROOM_ID_MAX)
  })

  it('모든 방을 더한 문자열이 스키마를 통과한다', () => {
    const record = recordOf(roomIds)
    expect(roomsIn(record)).toEqual([...roomIds].sort((a, b) => a - b))
    expect(characterSchema.shape.exploredRooms.safeParse(record).success).toBe(true)
  })
})
