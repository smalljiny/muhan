import type { ExitEdge, RoomNode } from 'shared'
import { hasFlag, XLOCKD, XCLOSD } from './door.js'
import { F_ISSET, MDINVI, MPGUAR, PFAMIL, PFLYSP, PINVIS, PSILNC } from './hexFlags.js'

/**
 * 이동 게이트 검사 — A4 §1의 순차 거부 검사를 순수 predicate 배열로 이식한다.
 *
 * 오라클 `docs/notes/game-analysis-20260625/a4-movement-rooms.md` §1 + spec §3.3:
 *   원본 `move()`(command2.c:284)는 정규화된 출구명 이후 ~20단 게이트를 순서대로 평가하고,
 *   하나라도 걸리면 즉시 거부·이동 취소한다. 본 이식은 그 순서(콘텐츠)를 보존하되 각 게이트를
 *   부수효과 없는 순수 predicate로 만든다. 강제 게이트는 실 거부하고, 입력 에픽 대기 게이트는
 *   순서상 자리만 지키는 pass-through stub이다. 침묵(2)·전투(3)·비행(6)·경비(9)·성별(10·11)·무소지(12)·
 *   레벨(15·16)은 이동자 level·class·flags·gender·carriedWeight와 출발 방을 입력으로 받아 강제한다(침묵은
 *   PSILNC, 비행은 XFLYSP 출구의 PFLYSP, 성별은 XFEMAL·XMALES 출구의 gender, 무소지는 XNAKED 출구의 소지 무게).
 *
 * 문구: 오라클 문구 끝의 마침표는 빼고 옮긴다(기존 게이트 문구 관례 — "문이 잠겨 있습니다" 등).
 *   `%M%j`의 조사 선택 유틸이 서버에 없어 경비 문구는 `이(가)`를 고정 병기한다(get.ts 관례).
 *
 * 범위: gate 1(출구 존재)·XNOSEE 이름 탐색 제외는 이 모듈 밖(tryMove 담당, Story 7)이다.
 *   여기서는 gate 1b(dangling)부터 20까지를 다룬다. 통과 시 leave/join·점유자 재배치도 tryMove가 한다.
 *
 * 순수성: 모든 게이트는 입력을 읽기만 하고 변형하지 않는다(출구 flags·방 occupants·actor 불변).
 *   문 상태 변경은 door.ts 전이 함수의 carve-out이지 게이트의 책임이 아니다.
 *
 * 분할(#247 D9): 게이트 14 '은신'은 거부가 아니라 부수효과(은신 유지 굴림·해제)라 게이트 배열 밖에 둔다.
 *   게이트를 출발 측(1b~13, `evaluateDepartureGates`)과 목적지 측(15~20, `evaluateDestinationGates`)으로
 *   나누고, tryMove가 그 사이에서 은신 단계를 실행한다. 출발 측에 거부되면 굴리지 않고, 목적지 측에
 *   거부되면 이미 굴린 결과(해제 포함)가 남는다 — 원본 `command2.c:467-492` 뒤 `:509-550` 거부와 같다.
 */

// ── 신규 플래그 비트 상수 (mtype.h 오라클 검증 완료) ──────────────────────────
// XLOCKD·XCLOSD·hasFlag는 door.ts에서 재사용한다(중복 정의 금지). 아래는 이 모듈 신규 상수다.

/** 무소지 출구 — exit.flags 비트 7(XNAKED, mtype.h:536). 소지 무게가 있는 이동자는 지나지 못한다. */
export const XNAKED = 7
/**
 * 등반 출구 — exit.flags 비트 8(XCLIMB, mtype.h:537). 도망 후보 필터가 PLEVIT 없는 이동자에게서 거르고,
 * 이동 등반 단계(climb.ts)가 낙상 굴림 발동과 낙상 뒤 이동 중단 판정에 쓴다.
 */
export const XCLIMB = 8
/**
 * 하강 등반 출구 — exit.flags 비트 9(XREPEL, mtype.h:538). 이동 등반 단계(climb.ts)가 낙상 굴림을 발동하지만,
 * XCLIMB와 달리 낙상해도 이동을 멈추지 않는다. 도망 후보 필터는 이 비트를 보지 않는다(command7.c).
 */
export const XREPEL = 9
/**
 * 험한 등반 출구 — exit.flags 비트 10(XDCLIM, mtype.h:539). 도망 후보 필터가 PLEVIT 없는 이동자에게서 거르고,
 * 이동 등반 단계(climb.ts)가 낙상 확률에 50을 더한다(단독으로는 굴림을 발동하지 않는다).
 */
export const XDCLIM = 10
/** 비행 전용 출구 — exit.flags 비트 11(XFLYSP, mtype.h:540). PFLYSP 없는 이동자는 지나지 못한다. */
export const XFLYSP = 11
/** 여성 전용 출구 — exit.flags 비트 12(XFEMAL, mtype.h:541). 남성 이동자는 지나지 못한다. */
export const XFEMAL = 12
/** 남성 전용 출구 — exit.flags 비트 13(XMALES, mtype.h:542). 남성이 아닌 이동자는 지나지 못한다. */
export const XMALES = 13
/** 야간 전용 출구 — exit.flags 비트 16(32비트 배열). 낮에는 닫혀 있다. */
export const XNGHTO = 16
/** 주간 전용 출구 — exit.flags 비트 17(32비트 배열). 밤에는 닫혀 있다. */
export const XDAYON = 17
/** 경비 출구 — exit.flags 비트 18(XPGUAR, mtype.h:547). 출발 방 MPGUAR 몬스터가 통행을 막는다. */
export const XPGUAR = 18

// ── class 임계 상수 (mtype.h:102~104) ─────────────────────────────────────────
// world/ 는 combat/ 을 import하지 않는다(계층 규약). roomTargetResolvers.ts의 로컬 CARETAKER와 같은
// 이유로 여기 로컬 상수를 두고, 테스트가 combat/constants.ts 값과 같음을 단언한다.

/** 이동 게이트가 읽는 class 임계값. INVINCIBLE=9·CARETAKER=10·SUB_DM=11·DM=12(mtype.h). */
export const MOVE_GATE_CLASS = {
  INVINCIBLE: 9,
  CARETAKER: 10,
  SUB_DM: 11,
  DM: 12,
} as const

/**
 * 남성 성별 값 — 캐릭터 문서 `gender`의 1(남)/2(여) 규약. 원본 PMALES(mtype.h:357)에 대응한다.
 * 게이트 모듈은 아이템 계층을 import하지 않으므로 로컬 상수로 두고, 테스트가 아이템 플래그 모듈의 `MALE`과
 * 같음을 단언한다.
 */
export const MOVE_GATE_MALE = 1

// 주의: 아래 방 플래그는 room.flags(8바이트=64비트) 배열을 읽는다. XNGHTO(16, 출구)와
// RTHREE(16, 방)는 비트 번호가 같지만 서로 다른 flags 배열이라 충돌하지 않는다.

/** 안전지대 — room.flags 비트 11(RNOKIL, mtype.h:312). PvP 무조건 금지(command5.c:177). */
export const RNOKIL = 11
/** 대련장(서바이벌 존) — room.flags 비트 36(RSUVIV, mtype.h:337). 선악 PvP 게이트 면제(command5.c:184). */
export const RSUVIV = 36
/** 1인 전용 방 — room.flags 비트 14. 점유자 1명 이상이면 만원. */
export const RONEPL = 14
/** 2인 전용 방 — room.flags 비트 15. 점유자 2명 이상이면 만원. */
export const RTWOPL = 15
/** 3인 전용 방 — room.flags 비트 16. 점유자 3명 이상이면 만원. */
export const RTHREE = 16
/** 패거리 방 — room.flags 비트 37(RFAMIL, mtype.h:338). PFAMIL 없는 이동자는 들어가지 못한다. */
export const RFAMIL = 37
/** 패거리 전용 방 — room.flags 비트 38(RONFML, mtype.h:339). 패거리 번호가 방 special과 같아야 한다. */
export const RONFML = 38
/** 결혼(사유지) 방 — room.flags 비트 40(RONMAR, mtype.h:341). 결혼 번호가 방 special과 같아야 한다. */
export const RONMAR = 40

// ── 입력·결과 타입 ────────────────────────────────────────────────────────────

/**
 * 게이트가 참조하는 이동자 shape. world/ 를 ws/ 에 결합하지 않도록 로컬 최소 타입으로 둔다.
 *   - characterId: 전투 게이트가 출발 방 몬스터 `enemies`와 대조한다.
 *   - level·class: 레벨 게이트(15·16)와 경비·레벨 class 면제가 읽는다.
 *   - flags: P-flag 16자 hex. 호출부가 `composeCharacterFlags(character, now)`로 합성한다. 침묵 게이트가
 *     PSILNC, 비행 게이트가 PFLYSP, 경비 게이트가 PINVIS를 읽는다.
 *   - gender: 라이브 문서 `gender`(1=남·2=여). 성별 게이트가 읽으며 `=== MOVE_GATE_MALE`만 남성이다
 *     (미설정 undefined는 남성 아님 — 원본 PMALES 미세팅과 같다).
 *   - carriedWeight: `carryState(live, flags).weightCarried`(착용품 포함) = 오라클 `weight_ply`. 무소지 게이트가 읽는다.
 *   - familyId: 패거리 번호(`family?.id ?? 0`) = 오라클 `daily[DL_EXPND].max`. 패거리 전용 게이트가 방 special과
 *     대조한다. 패거리 가입 여부(PFAMIL)는 합성 flags에서 읽는다(패거리 게이트).
 */
export type MoveGateActor = {
  readonly characterId: string
  readonly level: number
  readonly class: number
  readonly flags: string
  readonly gender: number | undefined
  readonly carriedWeight: number
  readonly familyId: number
}

/**
 * 게이트 검사 입력. exit·targetRoom은 이미 해석된 상태로 주입된다(출구 선택·대상 해석은
 * tryMove의 mode 분기 담당). currentHour는 G2 gameTime.currentHour() 주입값(0~23)이다.
 * targetRoom이 undefined면 dangling(대상 방 없음)이다. sourceRoom은 이동자가 떠나는 방으로,
 * 전투·경비 게이트가 그 방 몬스터를 읽는다.
 */
export interface MoveGateInput {
  readonly exit: ExitEdge
  readonly sourceRoom: RoomNode
  readonly targetRoom: RoomNode | undefined
  readonly actor: MoveGateActor
  readonly currentHour: number
}

/** 게이트 평가 결과. 통과면 ok:true, 거부면 ok:false + 거부 사유 메시지. */
export type MoveGateResult = { readonly ok: true } | { readonly ok: false; readonly reason: string }

/** 통과 결과 상수 — 재사용해 stub·통과 경로가 동일 객체를 반환한다. */
const PASS: MoveGateResult = { ok: true }

// ── 강제 게이트 predicate ─────────────────────────────────────────────────────

/**
 * 1b dangling — 대상 방이 그래프에 없으면 거부한다.
 *
 * spec §3.3가 gate 1 직후·나머지 앞에 배치한 확정 순서다(원본 command2.c:510의 dangling
 * 검사가 게이트 중반에 있으나, 대상 방이 없는 경우는 다른 어떤 방 게이트보다 선행해야 논리적이라
 * 스펙이 의도적으로 재정렬했다 — 되돌리지 않는다).
 */
export function danglingGate(input: MoveGateInput): MoveGateResult {
  return input.targetRoom === undefined ? { ok: false, reason: '그쪽으로 지도가 없습니다' } : PASS
}

/**
 * 방 안 몬스터 중 하나라도 characterId를 적대(`enemies`)하면 true다. 오라클 `ply_is_attacking`
 * (command1.c)이 방 몬스터의 적 목록에서 플레이어를 찾는 판정의 이식이다. 이동 전투 게이트와
 * 도망 판정이 같은 술어를 공유한다.
 */
export function isFightingInRoom(room: RoomNode, characterId: string): boolean {
  return room.creatures.some((creature) => creature.enemies.includes(characterId))
}

/**
 * 2 침묵 — 이동자에 PSILNC가 있으면 거부한다(command2.c:362).
 * 문구는 오라클 "당신은 움직일수 없습니다." 끝의 마침표를 뺀 것이다(모듈 문구 관례).
 */
export function silenceGate(input: MoveGateInput): MoveGateResult {
  return F_ISSET(input.actor.flags, PSILNC)
    ? { ok: false, reason: '당신은 움직일수 없습니다' }
    : PASS
}

/** 3 전투 — 출발 방에서 싸우는 중이면 거부한다(command2.c:367). */
export function combatGate(input: MoveGateInput): MoveGateResult {
  return isFightingInRoom(input.sourceRoom, input.actor.characterId)
    ? { ok: false, reason: '싸우는 중에는 이동할 수 없습니다' }
    : PASS
}

/** 4 잠김 — 출구에 XLOCKD가 세팅됐으면 거부한다(command2.c:387). */
export function lockedGate(input: MoveGateInput): MoveGateResult {
  return hasFlag(input.exit.flags, XLOCKD) ? { ok: false, reason: '문이 잠겨 있습니다' } : PASS
}

/** 5 닫힘 — 출구에 XCLOSD가 세팅됐으면 거부한다(command2.c:391). */
export function closedGate(input: MoveGateInput): MoveGateResult {
  return hasFlag(input.exit.flags, XCLOSD) ? { ok: false, reason: '문이 닫혀 있습니다' } : PASS
}

/**
 * 무소지 술어 — XNAKED 출구에서 소지 무게가 0보다 크면 true다. 이동 게이트와 도망 후보 필터가 공유한다.
 */
export function isNakedBlocked(exit: ExitEdge, carriedWeight: number): boolean {
  return hasFlag(exit.flags, XNAKED) && carriedWeight > 0
}

/**
 * 여성 전용 술어 — XFEMAL 출구에서 남성(`gender === MOVE_GATE_MALE`)이면 true다. 미설정은 남성이 아니다.
 * 이동 게이트와 도망 후보 필터가 공유한다.
 */
export function isFemaleOnlyBlocked(exit: ExitEdge, gender: number | undefined): boolean {
  return hasFlag(exit.flags, XFEMAL) && gender === MOVE_GATE_MALE
}

/**
 * 남성 전용 술어 — XMALES 출구에서 남성이 아니면(미설정 포함) true다. 이동 게이트와 도망 후보 필터가 공유한다.
 */
export function isMaleOnlyBlocked(exit: ExitEdge, gender: number | undefined): boolean {
  return hasFlag(exit.flags, XMALES) && gender !== MOVE_GATE_MALE
}

/**
 * 비행 술어 — XFLYSP 출구에서 PFLYSP가 없으면 true다. 이동 게이트와 도망 후보 필터가 공유한다.
 */
export function isFlightBlocked(exit: ExitEdge, flags: string): boolean {
  return hasFlag(exit.flags, XFLYSP) && !F_ISSET(flags, PFLYSP)
}

/**
 * 6 비행 — XFLYSP 출구에서 이동자에 PFLYSP가 없으면 거부한다(command2.c:395).
 * 문구는 오라클 "그 쪽으로는 날아서 가야 될것 같군요." 끝의 마침표를 뺀 것이다(모듈 문구 관례).
 */
export function flightGate(input: MoveGateInput): MoveGateResult {
  return isFlightBlocked(input.exit, input.actor.flags)
    ? { ok: false, reason: '그 쪽으로는 날아서 가야 될것 같군요' }
    : PASS
}

/**
 * 시간 술어 — 출구가 게임시각 hour에 막혔으면 그 종류를, 아니면 undefined를 반환한다.
 * `'night-only'`는 XNGHTO 출구의 낮(6<t<20), `'day-only'`는 XDAYON 출구의 밤(t<6 || t>20)이다.
 * 이동 시간 게이트와 도망 후보 필터(command7.c `flee()`)가 같은 경계를 공유한다.
 */
export function isTimeBlocked(exit: ExitEdge, hour: number): 'night-only' | 'day-only' | undefined {
  if (hasFlag(exit.flags, XNGHTO) && hour > 6 && hour < 20) return 'night-only'
  if (hasFlag(exit.flags, XDAYON) && (hour < 6 || hour > 20)) return 'day-only'
  return undefined
}

/**
 * 7·8 시간 — 야간/주간 전용 출구를 게임시각(Time%24)으로 게이트한다.
 *
 * XNGHTO(야간전용)는 낮(6<t<20, command2.c:401)에 거부, XDAYON(주간전용)은 밤
 * (t<6 || t>20, :406)에 거부한다. 경계는 strict 비교로 원본과 일치: XNGHTO는 t=7..19에서만
 * 거부(t=6·20 통과), XDAYON은 t<=5 또는 t>=21에서만 거부(t=6·20 통과). §3.3가 두 검사를
 * 한 시간 게이트 행(7·8)으로 묶으므로 XNGHTO를 먼저(원본 순서) 평가한다.
 */
export function timeGate(input: MoveGateInput): MoveGateResult {
  const blocked = isTimeBlocked(input.exit, input.currentHour)
  if (blocked === 'night-only') return { ok: false, reason: '그 출구는 밤에만 열려 있습니다' }
  if (blocked === 'day-only') return { ok: false, reason: '그 출구는 밤에는 닫혀 있습니다' }
  return PASS
}

/**
 * 9 경비 — XPGUAR 출구에서 출발 방 MPGUAR 몬스터가 길을 막는다(command2.c:411).
 *
 * 오라클은 `first_mon`을 앞에서부터 돌며 MPGUAR 몬스터마다 (a) 이동자 PINVIS 없음 && class < SUB_DM,
 * (b) 몬스터 MDINVI && class < SUB_DM을 차례로 보고, 처음 걸린 몬스터의 이름으로 거부한다.
 * 두 조건을 합치면 `class < SUB_DM && (!PINVIS || MDINVI)`다.
 */
export function guardGate(input: MoveGateInput): MoveGateResult {
  if (!hasFlag(input.exit.flags, XPGUAR)) return PASS
  const { actor } = input
  if (actor.class >= MOVE_GATE_CLASS.SUB_DM) return PASS
  const invisible = F_ISSET(actor.flags, PINVIS)
  const blocker = input.sourceRoom.creatures.find(
    (creature) =>
      F_ISSET(creature.flags, MPGUAR) && (!invisible || F_ISSET(creature.flags, MDINVI)),
  )
  return blocker === undefined
    ? PASS
    : { ok: false, reason: `${blocker.name}이(가) 당신의 길을 막습니다` }
}

/**
 * 10·11 성별 — XFEMAL 출구에서 남성이면(command2.c:428), XMALES 출구에서 남성이 아니면(:433) 거부한다.
 * 남성 판정은 `gender === MOVE_GATE_MALE`이며 미설정은 남성이 아니다. §3.3가 두 검사를 한 행으로 묶으므로
 * XFEMAL을 먼저(원본 순서) 평가한다. XFEMAL 문구는 오라클이 마침표로 끝나지 않아 그대로 옮기고,
 * XMALES 문구는 끝의 마침표를 뺀다(모듈 문구 관례).
 */
export function genderGate(input: MoveGateInput): MoveGateResult {
  if (isFemaleOnlyBlocked(input.exit, input.actor.gender)) {
    return { ok: false, reason: '여성만 들어갈수 있습니다. 여탕인가~~' }
  }
  if (isMaleOnlyBlocked(input.exit, input.actor.gender)) {
    return { ok: false, reason: '남성만 들어갈수 있습니다' }
  }
  return PASS
}

/**
 * 12 무소지 — XNAKED 출구에서 소지 무게(`weight_ply`)가 0보다 크면 거부한다(command2.c:438).
 * 문구는 오라클 "뭘 가지고는 들어갈수 없습니다." 끝의 마침표를 뺀 것이다(모듈 문구 관례).
 */
export function nakedGate(input: MoveGateInput): MoveGateResult {
  return isNakedBlocked(input.exit, input.actor.carriedWeight)
    ? { ok: false, reason: '뭘 가지고는 들어갈수 없습니다' }
    : PASS
}

/**
 * 15·16 레벨 — 도착 방의 lolevel·hilevel로 이동자 level을 제한한다(command2.c:509·514).
 *
 * lolevel > level이고 class < INVINCIBLE이면 거부한다. 그렇지 않으면 hilevel이 0이 아니고
 * level > hilevel이며 class < CARETAKER일 때 거부한다. 두 필드는 선택 필드라 `?? 0`(제한 없음)으로 읽는다.
 * targetRoom undefined는 dangling 게이트가 선행 거부한다. 직접 호출 방어로 통과한다(capacityGate 관례).
 */
export function levelGate(input: MoveGateInput): MoveGateResult {
  const room = input.targetRoom
  if (room === undefined) return PASS
  const { level, class: cls } = input.actor
  const lolevel = room.lolevel ?? 0
  const hilevel = room.hilevel ?? 0
  if (lolevel > level && cls < MOVE_GATE_CLASS.INVINCIBLE) {
    return { ok: false, reason: `레벨 ${lolevel} 이상이어야 그 곳으로 갈 수 있습니다` }
  }
  if (hilevel !== 0 && level > hilevel && cls < MOVE_GATE_CLASS.CARETAKER) {
    return { ok: false, reason: `그곳으로 갈려면 레벨 ${hilevel}이하여야만 합니다` }
  }
  return PASS
}

/**
 * 정원 술어 — 방 정원 플래그(RONEPL·RTWOPL·RTHREE)와 점유자 수로 만원 여부를 판정한다. 가시 플레이어 대신
 * 전 점유자 수로 근사한다(capacityGate known deviation 참조). 이동 정원 게이트와 도망 도착 판정이 공유한다.
 */
export function isRoomFull(room: RoomNode): boolean {
  const n = room.occupants.size
  return (
    (hasFlag(room.flags, RONEPL) && n > 0) ||
    (hasFlag(room.flags, RTWOPL) && n > 1) ||
    (hasFlag(room.flags, RTHREE) && n > 2)
  )
}

/**
 * 17 정원 — 방 정원 플래그와 점유자 수를 대조해 만원이면 거부한다(command2.c:530).
 *
 * known deviation: 원본은 **가시 플레이어 수**(PINVIS 투명 플레이어 제외)로 판정하나,
 * 가시성 필터는 PINVIS(E5) 입력이 없어 여기서는 **전 점유자 카운트**(occupants.size)로
 * 근사한다. 투명 플레이어가 방에 있으면 원본보다 빨리 만원 판정될 수 있다 — E5 가시성
 * 필터 도입 후 정정한다.
 *
 * targetRoom undefined는 dangling 게이트가 선행 거부하므로 게이트 검사 경로에선 도달 불가다.
 * 직접 호출 시의 방어로 undefined면 통과한다(없음을 만원으로 오판하지 않는다).
 */
export function capacityGate(input: MoveGateInput): MoveGateResult {
  const room = input.targetRoom
  if (room === undefined) return PASS
  return isRoomFull(room) ? { ok: false, reason: '그 방에 있는 사용자가 너무 많습니다' } : PASS
}

/**
 * 18 패거리 — RFAMIL 방에 PFAMIL 없는 이동자를 거부한다(command2.c:526). class 면제가 없다.
 * 문구는 오라클 "그곳에는 패거리 가입자만 갈 수 있습니다. " 끝의 마침표·공백을 뺀 것이다(모듈 문구 관례).
 * targetRoom undefined는 dangling 게이트가 선행 거부한다. 직접 호출 방어로 통과한다(capacityGate 관례).
 */
export function familyGate(input: MoveGateInput): MoveGateResult {
  const room = input.targetRoom
  if (room === undefined) return PASS
  return hasFlag(room.flags, RFAMIL) && !F_ISSET(input.actor.flags, PFAMIL)
    ? { ok: false, reason: '그곳에는 패거리 가입자만 갈 수 있습니다' }
    : PASS
}

/**
 * 19 패거리 전용 — class < DM이고 RONFML 방의 special이 이동자 패거리 번호와 다르면 거부한다(command2.c:530).
 * special은 선택 필드라 `?? 0`으로 읽는다. targetRoom undefined는 통과한다(capacityGate 관례).
 */
export function familyOnlyGate(input: MoveGateInput): MoveGateResult {
  const room = input.targetRoom
  if (room === undefined) return PASS
  const { actor } = input
  return actor.class < MOVE_GATE_CLASS.DM &&
    hasFlag(room.flags, RONFML) &&
    actor.familyId !== (room.special ?? 0)
    ? { ok: false, reason: '그곳은 당신이 갈수 없는 곳입니다' }
    : PASS
}

/** 포트 이동자의 결혼 번호. 결혼 시스템이 없어 원본 미혼 기본값 0으로 본다(D4). */
const UNMARRIED_MARRIAGE_ID = 0

/**
 * 20 결혼 — class < DM이고 RONMAR 방의 special이 이동자 결혼 번호와 다르면 거부한다(command2.c:534-549).
 * 포트에는 결혼 번호(`daily[DL_MARRI].max`)와 초대 파일(`invite_<special>`)이 없어, 결혼 번호는 미혼 기본값 0,
 * 초대 목록은 파일 없음으로 판정한다(D4). 그래서 special ≠ 0인 RONMAR 방은 DM 미만에게 모두 막힌다.
 * targetRoom undefined는 통과한다(capacityGate 관례).
 */
export function marriageGate(input: MoveGateInput): MoveGateResult {
  const room = input.targetRoom
  if (room === undefined) return PASS
  return input.actor.class < MOVE_GATE_CLASS.DM &&
    hasFlag(room.flags, RONMAR) &&
    (room.special ?? 0) !== UNMARRIED_MARRIAGE_ID
    ? { ok: false, reason: '그곳은 사유지입니다' }
    : PASS
}

// ── 순서-유지 stub ────────────────────────────────────────────────────────────

/**
 * pass-through stub — 항상 통과한다. §3.3 순서상 자리를 지키되 강제하지 않는 게이트에 쓴다.
 * 입력을 읽지 않으므로 파라미터를 두지 않는다(tsc noUnusedParameters 게이트 회피).
 */
const passStub = (): MoveGateResult => PASS

// ── 게이트 검사 배열 (spec §3.3 순서) ──────────────────────────────────────────────

/** 이름 붙은 게이트. name은 §3.3 행 식별자로 순서 검증에 노출된다. */
interface MoveGate {
  readonly name: string
  readonly evaluate: (input: MoveGateInput) => MoveGateResult
}

/** 게이트 목록을 순서대로 평가해 첫 거부를 반환한다. 모두 통과하면 PASS. */
function evaluateGates(gates: readonly MoveGate[], input: MoveGateInput): MoveGateResult {
  for (const gate of gates) {
    const result = gate.evaluate(input)
    if (!result.ok) return result
  }
  return PASS
}

/**
 * 출발 측 게이트(1b~13) — spec §3.3 표 순서를 배열 순서로 인코딩한다. 각 stub 항목의 주석은 실 강제를 붙일
 * 대기 에픽이고, 강제 항목은 "강제"로 표기한다. 시간(7·8)·성별(10·11)은 §3.3가 묶은 행 단위로 한 항목씩 둔다.
 */
const MOVE_DEPARTURE_GATES: readonly MoveGate[] = [
  { name: 'dangling', evaluate: danglingGate }, // 1b 강제
  { name: '침묵', evaluate: silenceGate }, // 2 PSILNC 강제
  { name: '전투', evaluate: combatGate }, // 3 ply_is_attacking 강제
  { name: 'XLOCKD', evaluate: lockedGate }, // 4 강제
  { name: 'XCLOSD', evaluate: closedGate }, // 5 강제
  { name: '비행', evaluate: flightGate }, // 6 XFLYSP 강제
  { name: '시간', evaluate: timeGate }, // 7·8 XNGHTO/XDAYON 강제(G2)
  { name: '경비', evaluate: guardGate }, // 9 XPGUAR+MPGUAR 강제
  { name: '성별', evaluate: genderGate }, // 10·11 XFEMAL/XMALES 강제
  { name: '무소지', evaluate: nakedGate }, // 12 XNAKED 강제
  { name: '등반', evaluate: passStub }, // 13 XCLIMB/XREPEL — #199 후속
]

/**
 * 목적지 측 게이트(15~20) — 도착 방 레벨·정원·패거리·패거리 전용·결혼. 레벨(15·16)은 §3.3가 묶은 행 단위로
 * 한 항목이고, 패거리(18)·패거리 전용(19)·결혼(20)은 원본 순서대로 한 항목씩 둔다.
 */
const MOVE_DESTINATION_GATES: readonly MoveGate[] = [
  { name: '레벨', evaluate: levelGate }, // 15·16 lolevel/hilevel 강제
  { name: '정원', evaluate: capacityGate }, // 17 강제(근사)
  { name: '패거리', evaluate: familyGate }, // 18 RFAMIL 강제(class 면제 없음)
  { name: '패거리전용', evaluate: familyOnlyGate }, // 19 RONFML 강제
  { name: '결혼', evaluate: marriageGate }, // 20 RONMAR 강제(결혼 번호 0·초대 없음)
]

/** 출발 측 게이트 이름(1b~13 순서) — 분할 검증 테스트에 노출한다. */
export const MOVE_DEPARTURE_GATE_ORDER: readonly string[] = MOVE_DEPARTURE_GATES.map((g) => g.name)

/** 목적지 측 게이트 이름(15~20 순서) — 분할 검증 테스트에 노출한다. */
export const MOVE_DESTINATION_GATE_ORDER: readonly string[] = MOVE_DESTINATION_GATES.map(
  (g) => g.name,
)

/**
 * 이동 단계 전체 이름을 §3.3 순서대로 나열한다 — 출발 측, 은신 유지 단계(14, tryMove 담당), 목적지 측.
 * 순서 검증 테스트에 노출한다.
 */
export const MOVE_GATE_ORDER: readonly string[] = [
  ...MOVE_DEPARTURE_GATE_ORDER,
  '은신',
  ...MOVE_DESTINATION_GATE_ORDER,
]

/**
 * 출발 측 게이트(1b~13)를 순차 평가한다. 첫 거부에서 즉시 정지해 그 결과를 반환하고, 모두 통과하면
 * { ok: true }다. 순수 함수 — 입력을 변형하지 않는다.
 */
export function evaluateDepartureGates(input: MoveGateInput): MoveGateResult {
  return evaluateGates(MOVE_DEPARTURE_GATES, input)
}

/**
 * 목적지 측 게이트(15~20)를 순차 평가한다. tryMove가 은신 유지 단계(14) 뒤에 부른다. 순수 함수.
 */
export function evaluateDestinationGates(input: MoveGateInput): MoveGateResult {
  return evaluateGates(MOVE_DESTINATION_GATES, input)
}
