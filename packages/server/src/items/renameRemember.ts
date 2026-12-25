import { F_CLR, F_ISSET, F_SET } from '../world/hexFlags.js'

/**
 * 명명·기억 순수 규칙 — 원본 `chg_name`(command8.c:1021-1103)과 `moon_set`(command8.c:1105-1147)의
 * 판정 순서와 물건 새김을 옮긴다.
 *
 * 대상 해석·인자 수 검사·문구 전송은 핸들러와 클라이언트가 맡고, 여기서는 이미 찾은 물건 하나를
 * 판정하고 바뀐 새 객체를 만든다. 모든 함수는 입력을 바꾸지 않는다.
 */

/** 이름을 바꿀 수 있는 물건 — OCNAME(mtype.h:519). */
export const OCNAME = 43

/** 이름을 바꾼 물건 — ONAMED(mtype.h:523). */
export const ONAMED = 47

/** 아직 장소를 기억하지 않은 빈 돌의 값(command8.c:1132). */
export const STONE_BLANK_VALUE = 1001

/** 기억을 시킬 수 없는 광장 방 번호(command8.c:1127). */
export const PLAZA_ROOM_ID = 1001

/**
 * 명명 판정 결과.
 * - `not-nameable`: OCNAME이 없다 — "명명 할수 있는 물건이 아닙니다."
 * - `silent`: 이름이 비었다 — 문구 없이 끝난다
 * - `rename`: 이름을 바꾼다
 */
export type RenameJudgement = 'not-nameable' | 'silent' | 'rename'

/**
 * 기억 판정 결과.
 * - `plaza`: 광장이다 — "광장에선 기억을 시킬 수 없습니다."
 * - `already`: 빈 돌이 아니다 — "그것은 이미 어떤 장소를 기억하고 있습니다."
 * - `remember`: 지금 방을 새긴다
 */
export type RememberJudgement = 'plaza' | 'already' | 'remember'

/** 기억이 새기는 방 — 번호와 이름만 본다. */
export interface RememberedRoom {
  readonly roomId: number
  readonly name: string
}

/**
 * 명명 판정 — OCNAME 검사(command8.c:1073-1077)가 빈 이름 검사(command8.c:1086-1089)보다 먼저다.
 * 이름은 핸들러가 넘친 결합 문자를 지운 값을 받는다. 여기서는 다듬지 않는다.
 */
export function judgeRename(object: { readonly flags: string }, name: string): RenameJudgement {
  if (!F_ISSET(object.flags, OCNAME)) return 'not-nameable'
  if (name === '') return 'silent'
  return 'rename'
}

/**
 * 이름을 바꾼 새 물건 — 이름 교체(command8.c:1093), OCNAME 끄기(command8.c:1095),
 * ONAMED 켜기(command8.c:1099). 다른 비트와 필드는 그대로 둔다.
 */
export function renameObject<T extends { readonly name: string; readonly flags: string }>(
  object: T,
  name: string,
): T {
  return { ...object, name, flags: F_SET(F_CLR(object.flags, OCNAME), ONAMED) }
}

/**
 * 기억 판정 — 광장 검사(command8.c:1127-1130)가 빈 돌 검사(command8.c:1132-1135)보다 먼저다.
 * 원본처럼 값만 보고 종류·플래그·이름은 보지 않는다.
 */
export function judgeRemember(
  object: { readonly value: number },
  roomId: number,
): RememberJudgement {
  if (roomId === PLAZA_ROOM_ID) return 'plaza'
  if (object.value !== STONE_BLANK_VALUE) return 'already'
  return 'remember'
}

/**
 * 방을 새긴 새 물건(command8.c:1142-1144) — `value` = 방 번호, `description` = "<방 이름>의 광경이
 * 어른거립니다.", `keys[1]` = 방 이름. 원본 고정 길이 버퍼의 넘침은 재현하지 않아 이름을 자르지 않는다.
 * `keys`가 비어 있으면 `keys[0]`을 빈 문자열로 채우고, `keys[2]` 이후는 그대로 둔다.
 */
export function rememberRoom<
  T extends {
    readonly value: number
    readonly description: string
    readonly keys: readonly string[]
  },
>(object: T, room: RememberedRoom): T {
  return {
    ...object,
    value: room.roomId,
    description: `${room.name}의 광경이 어른거립니다.`,
    keys: [object.keys[0] ?? '', room.name, ...object.keys.slice(2)],
  }
}
