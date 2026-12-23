import {
  withJosa,
  type DoorAction,
  type ExitEdge,
  type ObjectInstance,
  type RoomNode,
} from 'shared'
import { resolveUnwornObject } from '../items/carriedTargetResolver.js'
import {
  canPickLock,
  hasFlag,
  KEY,
  XCLOSD,
  XCLOSS,
  XLOCKD,
  XLOCKS,
} from '../world/door.js'
import { findExit } from '../world/findExit.js'
import { F_ISSET, PBLIND } from '../world/hexFlags.js'

/**
 * 문 명령 5종(열어·닫아·풀어·잠궈·따)의 판정 순서 — 오라클 command6.c:365-713을 명령별 순서 있는
 * 게이트 배열로 옮긴다(스펙 §3.1, D6, `world/moveGates.ts`·`castGates.ts` 표 패턴).
 *
 * 순서가 곧 계약이다. 첫 거부에서 멈추고 원문 문구를 돌려준다. 각 거부는 앞선 게이트를 모두 통과한
 * 입력에서만 나온다.
 *
 * 범위: 거부 판정과 출구·열쇠 해석까지다. 은신 해제(`F_CLR(ply_ptr, PHIDDN)`)·따기 쿨다운·굴림·
 * 출구 상태 전이·열쇠 소모는 부수효과라 핸들러가 이 표를 통과한 뒤에 한다.
 *
 * 순수성: 입력(방 출구 flags·소지품)을 읽기만 한다. 통과 결과의 `exit`은 라이브 출구 객체 참조
 * 그대로라 핸들러가 door.ts 전이 함수로 in-place 갱신한다.
 *
 * 인자 없음: 와이어는 빈 문자열을 허용한다(오라클 `cmnd->num < 2`·`< 3`). 빈 출구 인자는 `findExit`에서
 * 모든 출구에 접두 일치하므로 해석 게이트보다 먼저 거른다. 열쇠 인자는 `undefined`와 `''`를 같게 본다.
 *
 * 열쇠 해석: 미착용 소지품만 본다 — 오라클 `find_obj(ply_ptr, ply_ptr->first_obj, …)`(:508·:589).
 * 열쇠 판정 필드(`type`·`shotscur`·`ndice`)는 v2 자기기술 인스턴스가 싣는다.
 */

/**
 * 문 명령 거부 문구 — 오라클 command6.c:365-713 print 인자 원문(앞뒤 `\n`만 뺀다).
 *
 * 키마다 원문 줄 번호를 단다. 원문 대조: `iconv -f euc-kr -t utf-8 -c legacy/muhan/src/command6.c`.
 * `%I%j`의 조사는 물건 이름의 받침으로 고른다 — 조사 코드 `"0"`은 은/는, `"1"`은 이/가.
 * 풀어(:521 부숴져)와 잠궈(:612 부서져)의 철자 차이는 원문 그대로 둔다.
 */
export const DOOR_MESSAGES = {
  // ── 열어 openexit(:365) ──
  openNoArg: '무엇을 열고 싶으세요?', // :377
  openNoExit: '그런 출구는 없습니다.', // :385
  openLocked: '그것은 잠겨져 있습니다.', // :390
  openAlreadyOpen: '벌써 열려져 있습니다.', // :395
  // ── 닫아 closeexit(:419) ──
  closeNoArg: '무엇을 닫고 싶으세요?', // :431
  closeNoExit: '그런 출구는 없습니다.', // :439
  closeAlreadyClosed: '벌써 닫혀져 있습니다.', // :444
  closeNotClosable: '당신은 그 출구를 닫을 수 없습니다.', // :449
  // ── 풀어 unlock(:472) ──
  unlockWhat: '무엇을 풀고 싶으세요?', // :485(인자 없음)·:493(미해석) 같은 문구
  unlockNotLocked: '그것은 잠궈져 있지 않습니다.', // :498
  unlockNoKeyArg: '뭘 가지고 열려구요?', // :503
  unlockKeyNotCarried: '당신은 그런것을 갖고 있지 않습니다.', // :511
  unlockNotKey: '그것은 열쇠가 아닙니다.', // :516
  unlockKeyBroken: (itemName: string) => `${withJosa(itemName, '이/가')} 부숴져 버렸습니다.`, // :521 "%I%j", "1"
  unlockKeyMismatch: '열쇠가 맞지 않습니다.', // :526
  // ── 잠궈 lock(:553) ──
  lockWhat: '무엇을 잠굴려구요?', // :566(인자 없음)·:574(미해석) 같은 문구
  lockAlreadyLocked: '그것은 이미 잠궈져 있습니다.', // :579
  lockNoKeyArg: '뭘 가지고 잠구려구요?', // :584
  lockKeyNotCarried: '당신은 그런것을 가지고 있지 않습니다.', // :592
  lockNotKey: (itemName: string) => `${withJosa(itemName, '은/는')} 열쇠가 아닙니다.`, // :597 "%I%j", "0"
  lockNotLockable: '당신은 그것을 잠굴수 없습니다.', // :602
  lockNotClosed: '먼저 문을 닫아야 될것 같군요.', // :607
  lockKeyBroken: (itemName: string) => `${withJosa(itemName, '이/가')} 부서져 버렸습니다.`, // :612 "%I%j", "1"
  lockKeyMismatch: '열쇠가 맞지 않습니다.', // :617
  // ── 따 picklock(:641) ──
  pickNotThief: '도둑만 자물쇠를 딸 수 있습니다.', // :654
  pickNoArg: '무엇을 따시려구요?', // :659
  pickNoExit: '그런건 여기 없습니다.', // :667
  pickBlind: '당신은 눈이 멀어 있어 딸 수 없습니다.', // :671
  pickNotLocked: '그것은 잠궈져 있지 않습니다.', // :675
} as const

// ── 입력·결과 타입 ────────────────────────────────────────────────────────────

/** 판정 입력. 플래그는 호출부가 `composeCharacterFlags(character, now)`로 1회 합성해 넘긴다. */
export interface DoorGateInput {
  readonly action: DoorAction
  /** 행위자 현재 방 — 출구 목록만 읽는다. */
  readonly room: Pick<RoomNode, 'exits'>
  /** 출구 이름 접두. 빈 문자열은 인자 없음이다. */
  readonly exit: string
  /** 출구 서수(1-base). 생략하면 1. */
  readonly exitOrdinal?: number | undefined
  /** 열쇠 이름 접두(풀어·잠궈). `undefined`·빈 문자열은 인자 없음이다. */
  readonly key?: string | undefined
  /** 열쇠 서수(1-base). 생략하면 1. */
  readonly keyOrdinal?: number | undefined
  /** 행위자 class — 따기 클래스 게이트가 읽는다. */
  readonly actorClass: number
  /** 행위자 P-flag 16자 hex — 출구·열쇠 가시성(PDINVI)과 실명(PBLIND)이 읽는다. */
  readonly actorFlags: string
  /** 행위자 소지품 전부(착용·미착용 혼재). 미착용만 열쇠 후보다. */
  readonly inventory: readonly ObjectInstance[]
}

/** 판정 결과. 통과면 해석된 출구(라이브 참조)와 풀어·잠궈의 열쇠 문서. */
export type DoorGateResult =
  | { readonly ok: true; readonly exit: ExitEdge; readonly keyObject?: ObjectInstance }
  | { readonly ok: false; readonly message: string }

/** 게이트 사이에 넘기는 해석 상태 — 해석 게이트가 채우고 뒤 게이트가 읽는다. */
interface DoorGateState {
  readonly exit?: ExitEdge
  readonly keyObject?: ObjectInstance
}

type DoorGateStep =
  | { readonly ok: true; readonly state: DoorGateState }
  | { readonly ok: false; readonly message: string }

type DoorGate = (input: DoorGateInput, state: DoorGateState) => DoorGateStep

/** 아이템 이름을 보간하는 문구(`%I%j`)와 고정 문구를 함께 받는다. */
type KeyMessage = string | ((itemName: string) => string)

// ── 게이트 팩토리 ────────────────────────────────────────────────────────────

function pass(state: DoorGateState): DoorGateStep {
  return { ok: true, state }
}

function reject(message: string): DoorGateStep {
  return { ok: false, message }
}

/** 출구 해석 게이트 뒤에서만 부른다. 표 순서가 틀렸을 때만 던진다. */
function resolvedExit(state: DoorGateState): ExitEdge {
  if (state.exit === undefined) throw new Error('문 판정 표 순서 오류: 출구 해석 전에 출구를 읽었다')
  return state.exit
}

/** 열쇠 해석 게이트 뒤에서만 부른다. 표 순서가 틀렸을 때만 던진다. */
function resolvedKey(state: DoorGateState): ObjectInstance {
  if (state.keyObject === undefined)
    throw new Error('문 판정 표 순서 오류: 열쇠 해석 전에 열쇠를 읽었다')
  return state.keyObject
}

function renderKeyMessage(message: KeyMessage, key: ObjectInstance): string {
  return typeof message === 'string' ? message : message(key.name)
}

/** 출구 인자 없음 — 오라클 `cmnd->num < 2`. */
function requireExitArg(message: string): DoorGate {
  return (input, state) => (input.exit === '' ? reject(message) : pass(state))
}

/** 출구 해석 — 오라클 `find_ext`(room.c:736). */
function resolveExit(message: string): DoorGate {
  return (input, state) => {
    const exit = findExit(input.room, input.exit, input.exitOrdinal ?? 1, input.actorFlags)
    return exit === undefined ? reject(message) : pass({ ...state, exit })
  }
}

/** 출구 플래그 `bit`가 `rejectWhenSet`과 같으면 거부한다. */
function exitFlagGate(bit: number, rejectWhenSet: boolean, message: string): DoorGate {
  return (_input, state) =>
    hasFlag(resolvedExit(state).flags, bit) === rejectWhenSet ? reject(message) : pass(state)
}

/** 열쇠 인자 없음 — 오라클 `cmnd->num < 3`. */
function requireKeyArg(message: string): DoorGate {
  return (input, state) =>
    input.key === undefined || input.key === '' ? reject(message) : pass(state)
}

/** 열쇠 해석 — 미착용 소지품(`find_obj(first_obj)`). */
function resolveKey(message: string): DoorGate {
  return (input, state) => {
    const pair = resolveUnwornObject(
      input.inventory,
      input.key ?? '',
      input.actorFlags,
      input.keyOrdinal ?? 1,
    )
    return pair === undefined ? reject(message) : pass({ ...state, keyObject: pair.instance })
  }
}

/** 열쇠 타입 — `obj_ptr->type != KEY`. */
function requireKeyType(message: KeyMessage): DoorGate {
  return (_input, state) => {
    const key = resolvedKey(state)
    return key.type === KEY ? pass(state) : reject(renderKeyMessage(message, key))
  }
}

/** 깨진 열쇠 — `obj_ptr->shotscur < 1`. */
function requireKeyCharge(message: KeyMessage): DoorGate {
  return (_input, state) => {
    const key = resolvedKey(state)
    return key.shotscur < 1 ? reject(renderKeyMessage(message, key)) : pass(state)
  }
}

/** 열쇠 번호 — `obj_ptr->ndice != ext_ptr->key`. */
function requireKeyFits(message: string): DoorGate {
  return (_input, state) =>
    resolvedKey(state).ndice === resolvedExit(state).key ? pass(state) : reject(message)
}

/** 따기 클래스 — `class != THIEF && class < INVINCIBLE`(:653). */
function requirePickClass(message: string): DoorGate {
  return (input, state) => (canPickLock(input.actorClass) ? pass(state) : reject(message))
}

/** 실명 — `F_ISSET(ply_ptr, PBLIND)`(:670). */
function rejectBlind(message: string): DoorGate {
  return (input, state) => (F_ISSET(input.actorFlags, PBLIND) ? reject(message) : pass(state))
}

// ── 명령별 판정 표 ───────────────────────────────────────────────────────────

const M = DOOR_MESSAGES

/**
 * 명령별 순서 있는 게이트 배열. `Record<DoorAction, …>`라 action이 늘면 타입 검사가 누락을 잡는다.
 * 줄 번호는 command6.c다.
 */
const DOOR_GATES: Readonly<Record<DoorAction, readonly DoorGate[]>> = {
  // openexit :376-397
  open: [
    requireExitArg(M.openNoArg),
    resolveExit(M.openNoExit),
    exitFlagGate(XLOCKD, true, M.openLocked),
    exitFlagGate(XCLOSD, false, M.openAlreadyOpen),
  ],
  // closeexit :430-451
  close: [
    requireExitArg(M.closeNoArg),
    resolveExit(M.closeNoExit),
    exitFlagGate(XCLOSD, true, M.closeAlreadyClosed),
    exitFlagGate(XCLOSS, false, M.closeNotClosable),
  ],
  // unlock :484-528
  unlock: [
    requireExitArg(M.unlockWhat),
    resolveExit(M.unlockWhat),
    exitFlagGate(XLOCKD, false, M.unlockNotLocked),
    requireKeyArg(M.unlockNoKeyArg),
    resolveKey(M.unlockKeyNotCarried),
    requireKeyType(M.unlockNotKey),
    requireKeyCharge(M.unlockKeyBroken),
    requireKeyFits(M.unlockKeyMismatch),
  ],
  // lock :565-619 — "열쇠 아님"(:596)이 XLOCKS(:601)·XCLOSD(:606)보다 먼저다.
  lock: [
    requireExitArg(M.lockWhat),
    resolveExit(M.lockWhat),
    exitFlagGate(XLOCKD, true, M.lockAlreadyLocked),
    requireKeyArg(M.lockNoKeyArg),
    resolveKey(M.lockKeyNotCarried),
    requireKeyType(M.lockNotKey),
    exitFlagGate(XLOCKS, false, M.lockNotLockable),
    exitFlagGate(XCLOSD, false, M.lockNotClosed),
    requireKeyCharge(M.lockKeyBroken),
    requireKeyFits(M.lockKeyMismatch),
  ],
  // picklock :653-677 — 이 뒤의 은신 해제(:679)·쿨다운(:681-690)·굴림은 핸들러 몫이다.
  pick: [
    requirePickClass(M.pickNotThief),
    requireExitArg(M.pickNoArg),
    resolveExit(M.pickNoExit),
    rejectBlind(M.pickBlind),
    exitFlagGate(XLOCKD, false, M.pickNotLocked),
  ],
}

/**
 * 문 명령 판정 — 명령별 게이트를 순서대로 평가해 첫 거부 문구 또는 해석된 출구·열쇠를 돌려준다.
 * 부수효과가 없다(입력 불변).
 */
export function checkDoorGates(input: DoorGateInput): DoorGateResult {
  let state: DoorGateState = {}
  for (const gate of DOOR_GATES[input.action]) {
    const step = gate(input, state)
    if (!step.ok) return step
    state = step.state
  }
  const exit = resolvedExit(state)
  return state.keyObject === undefined
    ? { ok: true, exit }
    : { ok: true, exit, keyObject: state.keyObject }
}
