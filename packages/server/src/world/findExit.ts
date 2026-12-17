import { matchTarget, type ExitEdge, type RoomNode } from 'shared'
import { hasFlag, XINVIS, XNOSEE } from './door.js'
import { F_ISSET, PDINVI } from './hexFlags.js'

/**
 * 출구 이름 해석 — 오라클 `find_ext`(room.c:736-761) 이식.
 *
 * 방 출구 목록 순서대로 다음을 모두 만족하는 출구를 세어 `ordinal`번째를 돌려준다.
 *   - 이름 접두 일치: `strncmp(ext->name, str, strlen(str)) == 0`. 정확 일치만 보는 `tryMove`와 달리
 *     `북` 입력이 `북동`도 고른다.
 *   - XNOSEE가 아니다.
 *   - 관찰자에게 PDINVI가 없으면 XINVIS도 아니다(있으면 XINVIS도 후보).
 * XSECRT는 표시 목록에서만 빠지고 이름 해석에서는 거르지 않는다.
 *
 * 빈 `query`는 길이 0 비교라 모든 출구에 접두 일치한다(오라클 `strncmp(…, 0)`). 빈 인자 거부는
 * 호출자(판정 표)가 이 함수보다 먼저 한다.
 *
 * 서수가 1 미만이면 undefined다. 오라클은 `val == 0`이면 첫 출구 검사 직후 `match == val`로
 * 첫 출구를 돌려주지만, 명령 파서가 서수를 1 이상으로 만들고 와이어도 0을 받지 않으므로
 * 도달하지 않는 경로를 옮기지 않는다.
 *
 * 접두·서수 세기는 `shared/naming/matchTarget`에 맡기고 이 함수는 가시성 후보 선별만 한다(출구에는
 * `keys`가 없어 이름만 비교한다). 매칭 전에 걸러야 안 보이는 출구가 서수를 밀지 않는다.
 *
 * 반환값은 라이브 출구 객체 자체다 — 문 전이 함수(door.ts)가 in-place로 상태를 바꾼다.
 */
export function findExit(
  room: Pick<RoomNode, 'exits'>,
  query: string,
  ordinal: number,
  observerFlags: string,
): ExitEdge | undefined {
  const detectsInvisible = F_ISSET(observerFlags, PDINVI)
  const resolvable = room.exits.filter(
    (exit) => !hasFlag(exit.flags, XNOSEE) && (detectsInvisible || !hasFlag(exit.flags, XINVIS)),
  )
  return matchTarget(resolvable, query, ordinal)
}
