import { ROOM_ID_MAX } from 'shared'

/**
 * 가 본 방 기록(`character.exploredRooms`)의 비트를 읽고 더한다.
 *
 * 기록은 방 번호를 자리로 쓰는 비트열을 base64로 적은 문자열이다. 방 번호 n은 n/8번째 바이트의
 * 아래에서 n%8번째 비트다. 가장 큰 번호가 든 바이트까지만 적으므로 빈 문자열은 빈 기록이다.
 */

/** base64는 3바이트를 4글자로 적는다. */
const BYTES_PER_GROUP = 3
const CHARS_PER_GROUP = 4

const isRecordable = (roomId: number): boolean =>
  Number.isInteger(roomId) && roomId >= 0 && roomId <= ROOM_ID_MAX

const byteIndexOf = (roomId: number): number => roomId >> 3
const bitMaskOf = (roomId: number): number => 1 << (roomId & 7)

/** 기록에 방이 있는지 본다. 그 방의 비트가 든 네 글자만 푼다. 범위 밖의 번호는 거짓이다. */
export function hasExploredRoom(exploredRooms: string, roomId: number): boolean {
  if (!isRecordable(roomId)) return false
  const byteIndex = byteIndexOf(roomId)
  const start = Math.floor(byteIndex / BYTES_PER_GROUP) * CHARS_PER_GROUP
  const group = Buffer.from(exploredRooms.slice(start, start + CHARS_PER_GROUP), 'base64')
  const byte = group[byteIndex % BYTES_PER_GROUP] ?? 0
  return (byte & bitMaskOf(roomId)) !== 0
}

/** 방을 더한 새 기록을 돌려준다. 이미 있거나 범위 밖의 번호면 받은 문자열을 그대로 돌려준다. */
export function addExploredRoom(exploredRooms: string, roomId: number): string {
  if (!isRecordable(roomId) || hasExploredRoom(exploredRooms, roomId)) return exploredRooms
  const before = Buffer.from(exploredRooms, 'base64')
  const byteIndex = byteIndexOf(roomId)
  const after = Buffer.alloc(Math.max(before.length, byteIndex + 1))
  before.copy(after)
  after[byteIndex] = (after[byteIndex] ?? 0) | bitMaskOf(roomId)
  return after.toString('base64')
}
