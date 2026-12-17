import type { RoomNode } from 'shared'
import { hasFlag, setFlag, XLOCKD, XCLOSD, XLOCKS, XCLOSS } from './door.js'

/**
 * check_exits — 방에 들어올 때 그 방 출구의 자동 재잠금/재닫힘을 평가하는 순수 함수.
 *
 * 오라클 `legacy/muhan/src/room.c:469`(check_exits) 이식. 오라클은 이 함수를 `add_ply_rom`
 * (room.c:20-50)에서 **들어온 방 하나에만** `add_permcrt_rom` → `add_permobj_rom` 다음에 부른다.
 * 포트도 같은 시점·순서로 `worldRuntime.onRoomEntered` 훅이 perm 리스폰 뒤에 부른다(틱 스윕 없음).
 *
 * `XLOCKS`/`XCLOSS`(능력) 출구가 `ltime + interval < now`(strict less-than)이면
 * `XLOCKD`/`XCLOSD`(상태)를 재설정한다. 두 조건은 원본대로 `if / else if`로 배타 평가한다.
 *   - 만료된 `XLOCKS` → `XLOCKD` **와** `XCLOSD`를 **둘 다** 설정한다(잠금은 닫힘을 포함).
 *   - 만료된 `XCLOSS`(단, XLOCKS 아님) → `XCLOSD`만 설정한다.
 * 원본 방 파일의 출구 interval은 모두 0이라(`DEFAULT_EXIT_INTERVAL_SEC`) 문을 연 그 초가 지나면
 * 다음 입장에서 바로 닫힌다. 연 그 초에 들어오면(`ltime == now`) 아직 열린 채다.
 *
 * 문 전이(lock/closeexit)와의 차이 — 타이머 강제 재설정:
 *   `lock`은 XLOCKS + XCLOSD + 열쇠 일치를, `closeexit`은 XCLOSS를 전제한다. 재설정은 그런 전제
 *   없이 능력 비트 + 만료만으로 flags를 되돌린다(room.c:469 충실). 그래서 setFlag를 직접 쓴다.
 *
 * 가변성(immutability) carve-out — 프로젝트 immutability 규칙의 의도된 예외:
 *   라이브 문 상태(`exit.flags` 바이트)를 in-place로 바꾼다. door.ts setFlag와 같은 관례이며,
 *   worldGraph 타입 주석(ExitEdge.flags는 라이브 가변)과 일치한다. ltime·interval과 다른 방은
 *   건드리지 않는다(ltime 갱신은 open/unlock 전이만 담당).
 *
 * 시간 기준 — 단일 시계:
 *   `now`는 `index.ts`의 `now = () => worldClock.currentTick()`이다. 문 전이의 `ltime`(명령 핸들러
 *   `now`)과 입장 판정(훅 `now`)이 같은 도메인이다.
 *
 * 오라클과의 차이(OQ1, divergence) — `XCLOSD ∧ ¬XCLOSS ∧ ¬XLOCKS` 출구:
 *   방 15 '로손' 출구는 닫혀 있지만 닫을·잠글 능력 비트가 없어 재설정되지 않는다. 오라클은 방 캐시
 *   축출 때 열린 상태가 디스크에 남고, 포트는 문 상태를 저장하지 않으므로 한 번 열면 재부팅 전까지
 *   열린 채다. 그런 출구가 방 15 하나뿐임은 `checkExits.realData.test.ts`가 고정한다.
 */
export function checkRoomExits(room: RoomNode, now: number): void {
  for (const exit of room.exits) {
    // 만료 판정 — strict less-than(room.c:469). now == ltime+interval이면 아직 만료 아님.
    const expired = exit.ltime + exit.interval < now
    if (expired && hasFlag(exit.flags, XLOCKS)) {
      setFlag(exit.flags, XLOCKD)
      setFlag(exit.flags, XCLOSD)
    } else if (expired && hasFlag(exit.flags, XCLOSS)) {
      setFlag(exit.flags, XCLOSD)
    }
  }
}
