import type { RoomNode } from 'shared'
import { NO_HOUSE_ID } from '../house/houseDirectory.js'
import { hasFlag } from '../world/door.js'
import { RONMAR } from '../world/moveGates.js'
import { CONFIRM_FLAG, reject, rejectConnectionString } from './familyArgs.js'

/**
 * `ops:house`의 사용법과 인자 검증. DB 없이 알 수 있는 것만 보므로 연결하기 전에 부른다
 * (private-house-invite 스펙 §3.6).
 */
export const USAGE = [
  '사용법: ops:house <하위 명령> [인자]',
  '  list                           거주자를 번호 순서로 본다(번호·이름·받은 때)',
  '  show <번호>                    그 번호의 방, 거주자, 초대 명단을 본다',
  '  assign <번호> <이름> [--yes]   번호를 준다. 다른 번호가 있으면 바꾼다',
  '  release <이름> [--yes]         번호를 거둔다. 초대 명단은 번호에 남는다',
  `${CONFIRM_FLAG}가 없으면 미리 보기만 한다(종료 코드 1).`,
] as const

/** 집 번호가 있는 사유지 방. */
export interface HouseRoom {
  readonly houseId: number
  readonly roomId: number
  readonly name: string
}

/** 집 번호 하나와 그 번호를 쓰는 방 전부. */
export interface House {
  readonly id: number
  readonly rooms: readonly HouseRoom[]
}

/** 월드에서 집 번호가 있는 사유지 방만 월드 순서로 고른다. */
export function privateHouseRooms(
  rooms: Iterable<Pick<RoomNode, 'roomId' | 'name' | 'flags' | 'special'>>,
): readonly HouseRoom[] {
  return [...rooms].flatMap(({ roomId, name, flags, special: houseId = NO_HOUSE_ID }) =>
    hasFlag(flags, RONMAR) && houseId !== NO_HOUSE_ID ? [{ houseId, roomId, name }] : [],
  )
}

/** 사유지 방이 쓰는 번호만 받는다. 접속 문자열을 잘못 넣었을 수 있어 넣은 값을 찍지 않는다. */
export function parseHouse(raw: string, houseRooms: readonly HouseRoom[]): House {
  const id = /^\d+$/.test(raw) ? Number(raw) : NaN
  const rooms = houseRooms.filter(({ houseId }) => houseId === id)
  if (rooms.length === 0) reject('번호는 사유지 방이 쓰는 1 이상의 번호여야 합니다')
  return { id, rooms }
}

/** 접속 문자열인지만 본다. 그런 캐릭터가 있는지는 연결한 뒤에 본다. */
export function parseCharacterName(raw: string): string {
  rejectConnectionString(raw)
  return raw
}
