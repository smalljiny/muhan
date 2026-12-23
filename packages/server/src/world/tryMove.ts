import { bonusOf, type ExitEdge, type RoomNode } from 'shared'
import { hasFlag, XNOSEE } from './door.js'
import { F_ISSET, PBLIND, PHIDDN } from './hexFlags.js'
import {
  evaluateDepartureGates,
  evaluateDestinationGates,
  type MoveGateActor,
  type MoveGateInput,
  type MoveGateResult,
} from './moveGates.js'
import { resolveMoveStealth, type MoveStealthOutcome } from './stealth.js'
import { recordTrack } from './searchTrack.js'
import type { StealthRng } from './worldRng.js'
import {
  isClimbRollRequired,
  resolveClimb,
  type ClimbOutcome,
  type ClimbRng,
  type FallActor,
  type FallOutcome,
} from './climb.js'
// type-only import라 presence.ts와의 순환은 컴파일 시 지워진다.
import type { PresenceJoinContext, PresenceLeaveContext } from './presence.js'

/**
 * 통합 이동 경로 — 원본 A4 §8의 4중 복제 이동 코드를 단일 `tryMove`로 통합한다.
 *
 * 오라클 `docs/notes/game-analysis-20260625/a4-movement-rooms.md` §1(게이트)·§8(4중 복제) +
 * spec §3.3·§3.4 이식:
 *   원본은 방향 이동·명명 이동·flee·sneak가 각기 거의 동일한 게이트 검사를 복제해 갖고 있었다.
 *   본 이식은 **출구 선택 방식만 mode로 분기**하고, 선택된 출구에 대한 게이트 검사 본체
 *   (`evaluateDepartureGates`·`evaluateDestinationGates`)와 그 사이 은신 유지 단계(14), 통과 후 leave/join 방송·점유자 재배치를 전 mode가 공유한다.
 *   도망(flee)은 게이트 검사를 타지 않고(`ws/handlers/flee.ts`) 재배치(`relocateOccupant`)만 공유한다.
 *
 * 게이트 순서(콘텐츠)는 `moveGates.ts`가 보존한다. 여기서는 그 앞단인
 *   - gate 1(출구 존재) + XNOSEE 이름/방향 탐색 제외(6번째 강제 게이트)
 *   - 출발 측·목적지 측 게이트 사이의 등반 낙상 단계(13, D1)·은신 유지 단계(14, #247 D9) — 둘 다 거부가 아닌 부수효과
 *   - 통과 후 부수효과(방송·재배치)
 * 만 담당한다. dangling(대상 방 없음)은 게이트 검사 내부(danglingGate)가 처리하므로 미해석 target을
 * 그대로 게이트 검사에 넘긴다.
 *
 * 순수성/가변성 경계:
 *   출구 해석·게이트 평가는 부수효과가 없다. 통과 시에만 라이브 가변 carve-out으로
 *   `RoomNode.occupants` Set을 in-place 변경한다(worldGraph 타입 주석과 일치). 그 외 입력은 불변.
 *
 * 범위 밖(구현하지 않음): 추종자(first_fol)·몬스터 추격·트랩 발동(A4 §5), 그리고 A4 §8이 경고한
 *   `F_ISSET(ext, 52)` 경계 밖 접근(비트 52는 4바이트 exit flags 범위 밖 → ltime 침범). 어떤
 *   게이트·flee 로직도 flag 52를 읽지 않는다.
 */

// ── actor·mode·결과 타입 ──────────────────────────────────────────────────────

/**
 * 이동 actor의 최소 shape. 실 `ActorContext`를 import하지 않는다 — currentRoomId는 후속
 * 방 배치 에픽에서 얻으므로(지금은 seam) 로컬 최소 타입으로 둔다. ActorContext가 구조적으로
 * 이 타입에 할당 가능해지면(characterId+currentRoomId 보유) world/를 ws/에 결합하지 않고 붙는다.
 */
export type MoveActor = {
  readonly characterId: string
  readonly currentRoomId: number
}

/**
 * tryMove의 이동자 — 방송·훅 seam이 받는 `MoveActor`에 게이트가 읽는 level·class·flags·gender·carriedWeight·
 * familyId·houseId·isInvitedTo를 더한다. gender는 라이브 문서 값, carriedWeight는 `carryState(...).weightCarried`(오라클 `weight_ply`),
 * familyId는 `family?.id ?? 0`(패거리 전용 게이트), houseId·isInvitedTo는 집 번호와 초대 명단(결혼 게이트)이다.
 * `MoveActor` 자체는 넓히지 않는다(presence 방송·사망 재배치·부활 통지는 게이트를 타지 않는다).
 * 상위 타입이라 방송·훅 seam에 그대로 넘어간다. flags는 호출부가 `composeCharacterFlags`로 합성한다.
 * dexterity는 캐릭터 유효 민첩(`effectiveStatsAt`)이다 — 은신 유지 굴림이 `bonusOf`로 바꾼다(D6).
 * hpCurrent·fallResistance는 등반 낙상 단계(13)가 읽는다 — hpCurrent는 이동 시각 전투상태 hp(세션 중 hp 권위, D11),
 * fallResistance는 `fallResistance(dex, inventory)`(climb.ts) 결과를 돌려주는 지연 계산이다. 등반 단계가 발동하는
 * 출구에서만 불린다.
 */
export type TryMoveActor = MoveActor &
  Pick<
    MoveGateActor,
    | 'level'
    | 'class'
    | 'flags'
    | 'gender'
    | 'carriedWeight'
    | 'familyId'
    | 'houseId'
    | 'isInvitedTo'
  > & {
    readonly dexterity: number
    readonly hpCurrent: number
    readonly fallResistance: () => number
  }

/**
 * 이동 mode — 출구 **선택 방식**만 결정한다(게이트 검사 본체는 공유). spec §3.4:
 *   - directional/named/sneak: 이름/방향 문자열(selector)로 출구를 선형 탐색.
 *   - flee: 출구 선택·도착 판정은 `world/flee.ts`가 맡는다. `tryMove`는 받지 않고,
 *     presence 문맥과 `relocateOccupant` ctx만 이 값을 쓴다.
 */
export type MoveMode = 'directional' | 'named' | 'flee' | 'sneak'

/** `tryMove`가 받는 mode — 이름/방향 탐색 mode만. flee는 `relocateOccupant`로 직접 재배치한다. */
export type TryMoveMode = Exclude<MoveMode, 'flee'>

/**
 * tryMove 의존성 주입 seam(전역 금지 — 인자 주입). 실 연결은 워드 그래프·G2 게임시각·Story 5
 * 채널 어댑터 경유이며, E4-1b는 fake 주입으로 검증한다.
 */
export interface TryMoveDeps {
  /** 방 그래프 조회 — roomId로 방 노드를 얻는다. 없으면 undefined. */
  readonly resolveRoom: (roomId: number) => RoomNode | undefined
  /** 현재 게임시각(0~23) — G2 gameTime.currentHour() 주입. 시간 게이트가 소비. */
  readonly currentHour: () => number
  /**
   * 출발 방 leave 방송 seam — actor가 아직 출발 방 점유자일 때 호출된다.
   * 이동 경로는 `moved-out` 문맥(mode·선택 출구)을 넘긴다. 접속 종료(`exited`)는 진입 코어가 부른다.
   */
  readonly broadcastLeave: (room: RoomNode, actor: MoveActor, ctx: PresenceLeaveContext) => void
  /**
   * 도착 방 join 방송 seam — actor가 이미 도착 방 점유자가 된 뒤 호출된다.
   * 이동 경로는 `moved-in` 문맥(mode·선택 출구)을 넘긴다. 접속 진입(`entered`)은 진입 코어가 부른다.
   */
  readonly broadcastJoin: (room: RoomNode, actor: MoveActor, ctx: PresenceJoinContext) => void
  /**
   * 방 진입 entry-hook seam — actor가 도착 방 점유자가 된 뒤(join 방송 직후) 호출된다.
   * E4-2가 활성 집합 활성화 + perm 리스폰 검사(Story 4)를 이 훅에 건다. E4-1b/기본 주입은
   * no-op이라 이동 로직·기존 테스트가 불변이다.
   */
  readonly onRoomEntered: (room: RoomNode, actor: MoveActor) => void
  /**
   * 방 퇴장 leave-hook seam — actor가 출발 방 점유자에서 제거된 직후(점유자 delete 後) 호출된다.
   * `broadcastLeave`(delete 前 호출)와 대칭이나 시점이 다르다 — E4-2가 `activeSet.deactivate`를
   * 이 훅에 걸어 빈 방을 비활성화하며, deactivate는 빈 방(occupants 비어있음)을 요구하므로 반드시
   * delete 後에 호출돼야 한다. E4-1b/기본 주입은 no-op이라 이동 로직·기존 테스트가 불변이다.
   */
  readonly onRoomLeft: (room: RoomNode, actor: MoveActor) => void
  /** 은신 유지 굴림 `mrand(1,100)`(command2.c:475). 호출 여부는 `resolveMoveStealth`가 정한다. */
  readonly stealthRng: StealthRng
  /**
   * 은신 해제 seam — 은신 유지 단계가 `lost-roll`·`lost-ineligible`일 때 출발 방 점유 중(leave 방송 前)에
   * 1회 부른다. 실 연결은 `ws/stealthRelease.ts` 헬퍼다(라이브 hidden을 먼저 풀어야 presence 방송이 다시
   * 합성하는 flags가 해제를 읽는다).
   */
  readonly releaseStealth: (actor: MoveActor) => void
  /** 등반 낙상 굴림 `mrand(min,max)`(command2.c:443-465). 실 조립은 공격 의존과 같은 굴림 스트림이다(`ws/moveWiring.ts`). */
  readonly climbRng: ClimbRng
  /**
   * 낙상 피해 반영 seam — 등반 단계가 낙상 결과를 출발 방 점유 중에 1회 넘긴다. 실 연결은 `ws/climbFall.ts`
   * `createApplyFall`이며 `ws/moveWiring.ts`가 조립한다.
   */
  readonly applyFall: (actor: FallActor, outcome: FallOutcome) => void
}

/**
 * 낙상 의존을 뺀 이동 seam — 라이브 조립이 만드는 기본 묶음이다. 도망·아이템 사용처럼 등반 단계를 타지 않는 경로는
 * 이 타입을 그대로 받고, 이동 명령만 `createMoveDeps`가 `climbRng`·`applyFall`을 채운다(계획 P2).
 */
export type TryMoveBaseDeps = Omit<TryMoveDeps, 'climbRng' | 'applyFall'>

/** 결정적 기본 entry-hook — no-op. E4-2가 활성화·perm 리스폰 연결로 대체 주입한다. */
export const noopOnRoomEntered = (_room: RoomNode, _actor: MoveActor): void => {}

/** 결정적 기본 leave-hook — no-op. E4-2가 활성 집합 비활성화 연결로 대체 주입한다. */
export const noopOnRoomLeft = (_room: RoomNode, _actor: MoveActor): void => {}

/** 결정적 기본 은신 해제 — no-op. 실 조립은 `ws/stealthRelease.ts` 헬퍼를 주입한다. */
export const noopReleaseStealth = (_actor: MoveActor): void => {}

/** 결정적 기본 낙상 반영 — no-op. 실 조립은 `ws/climbFall.ts` 헬퍼를 주입한다. */
export const noopApplyFall = (_actor: FallActor, _outcome: FallOutcome): void => {}

/** 등반 낙상으로 이동이 멈춘 결과 — XCLIMB 출구 부상 또는 사망. */
export type FellOutcome = Extract<ClimbOutcome, { kind: 'died' } | { kind: 'hurt'; halts: true }>

/**
 * tryMove 결과(판별 유니온, 스펙 §3.1·D3).
 *   - 통과 `ok:true` — 도착 방. `fall`은 `none` 또는 XREPEL 부상(`hurt{halts:false}`)이다.
 *   - 게이트 거부 `kind:'rejected'` — 사유. `NO_EXIT`·출발 측 거부는 등반 단계 앞이라 `fall: none`, 목적지 측 거부는
 *     이미 실행한 등반 결과(XREPEL 부상이면 `hurt`, 피해는 남는다)를 싣는다.
 *   - 낙상 중단 `kind:'fell'` — XCLIMB 부상 또는 사망. 거부 문구가 없다(원본은 낙상 문구 뒤 아무 문구 없이 끝난다).
 * `stealth`는 은신 유지 단계 결과다 — 은신 단계 앞에서 끝나면 굴리지 않았으므로 `not-hidden`(은신 상태 변화 없음)이고,
 * 목적지 측 거부는 이미 실행한 단계 결과(해제 포함)를 그대로 싣는다(D9).
 */
export type TryMoveResult =
  | {
      readonly ok: true
      readonly arrivedRoom: RoomNode
      readonly stealth: MoveStealthOutcome
      readonly fall: ClimbOutcome
    }
  | {
      readonly ok: false
      readonly kind: 'rejected'
      readonly reason: string
      readonly stealth: MoveStealthOutcome
      readonly fall: ClimbOutcome
    }
  | {
      readonly ok: false
      readonly kind: 'fell'
      readonly fall: FellOutcome
      readonly stealth: 'not-hidden'
    }

// ── mode별 출구 해석 ──────────────────────────────────────────────────────────

/**
 * 이름·방향으로 출구를 찾을 때 XNOSEE 출구만 제외한다(6번째 강제 게이트 gate 1).
 *
 * 방 표시 필터(`roomView.ts`)는 XSECRT·XINVIS·XNOSEE를 숨기지만, 이름·방향 탐색은
 * 가시성 비트 중 XNOSEE만 제외한다. 오라클 출구 탐색(command2.c:347-355)과 같은 의도된
 * 비대칭이다. 표시 필터를 여기에 적용하면 오라클에서 지나갈 수 있던 비밀 출구 통행이
 * 조용히 막힌다. 잠금·닫힘 등 통행 게이트는 이 필터 뒤에서 `evaluateDepartureGates`가
 * 따로 검사한다(아래 gate 검사 단계).
 *
 * 도망 후보 필터(XSECRT·XINVIS·닫힌 출구 등)는 `world/flee.ts`가 담당하며 이 필터와 무관하다.
 */
function isNotNoSee(exit: ExitEdge): boolean {
  return !hasFlag(exit.flags, XNOSEE)
}

/**
 * mode에 따라 source 방에서 사용할 출구를 해석한다. 못 찾으면 undefined. 이동 핸들러가 전투상태 없는 이동자의
 * 등반 출구 여부를 미리 판정할 때도 같은 탐색을 쓴다(계획 P3) — 두 경로가 다른 출구를 보지 않게 하나로 둔다.
 * selector와 이름이 일치하고 XNOSEE 아닌 출구를 선형 탐색한다.
 *
 * directional/named/sneak 3개 mode는 이 seam에서 **의도적으로 동일한** 이름 탐색이다 —
 * 원본은 방향어(2/ㄴ→남)를 이름으로 정규화(A3 §2)한다. 은신 유지 판정은 출구 선택이 아니라 게이트 사이의
 * 은신 단계(14, `tryMove`)가 mode와 무관하게 맡는다. sneak 명령은 원본에서 도달 불가라 옮기지 않았고
 * (#247 D1) `'sneak'` 값은 타입에만 남는다.
 */
export function findMoveExit(sourceRoom: RoomNode, selector: string): ExitEdge | undefined {
  return sourceRoom.exits.find((exit) => isNotNoSee(exit) && exit.name === selector)
}

// ── 통합 이동 경로 ────────────────────────────────────────────────────────────

/** 등반 단계 앞에서 끝난 결과의 낙상 값 — 굴리지 않았다. */
const NO_FALL: ClimbOutcome = { kind: 'none' }

/** 출구를 못 찾았을 때의 거부 문구(막힌 방향). */
const NO_EXIT_REASON = '길이 막혀 있습니다'

/** 출구를 못 찾았을 때의 거부 사유(막힌 방향). 등반·은신 단계 앞이라 낙상·은신 변화가 없다. */
const NO_EXIT: TryMoveResult = {
  ok: false,
  kind: 'rejected',
  reason: NO_EXIT_REASON,
  stealth: 'not-hidden',
  fall: NO_FALL,
}

/**
 * 등반 낙상 단계(13, command2.c:443-465) — 굴림 여부·결과는 `resolveClimb`가 정하고, 낙상이면 출발 방 점유 중
 * (leave 방송 前)에 피해 반영 seam을 1회 부른다. actor는 출발 방 점유자 `FallActor`로 좁혀 넘긴다 — flags는 호출부가
 * 이동 시각으로 합성한 스냅샷이며 관찰자 투명 필터가 읽는다(계획 P4).
 */
function runClimbStep(deps: TryMoveDeps, actor: TryMoveActor, exit: ExitEdge): ClimbOutcome {
  if (!isClimbRollRequired(exit, actor.flags)) return NO_FALL
  const outcome = resolveClimb(
    {
      exit,
      flags: actor.flags,
      hpCurrent: actor.hpCurrent,
      fallResistance: actor.fallResistance(),
    },
    deps.climbRng,
  )
  if (outcome.kind !== 'none') {
    const fallActor: FallActor = {
      characterId: actor.characterId,
      currentRoomId: actor.currentRoomId,
      flags: actor.flags,
    }
    deps.applyFall(fallActor, outcome)
  }
  return outcome
}

/**
 * 은신 유지 단계(14, command2.c:467-492) — 굴림 자격·은신 여부를 `resolveMoveStealth`로 판정하고,
 * 은신을 잃으면(`lost-roll`·`lost-ineligible`) 출발 방 점유 중에 해제 seam을 1회 부른다. 이동은 계속한다.
 * PHIDDN·PBLIND는 호출부가 합성한 flags에서, dex 보너스는 유효 민첩의 `bonusOf`로 읽는다(D6).
 */
function runStealthStep(deps: TryMoveDeps, actor: TryMoveActor): MoveStealthOutcome {
  const outcome = resolveMoveStealth(
    {
      class: actor.class,
      level: actor.level,
      dexBonus: bonusOf(actor.dexterity),
      blind: F_ISSET(actor.flags, PBLIND),
      hidden: F_ISSET(actor.flags, PHIDDN),
    },
    deps.stealthRng,
  )
  if (outcome === 'lost-roll' || outcome === 'lost-ineligible') deps.releaseStealth(actor)
  return outcome
}

/** `relocateOccupant`가 쓰는 방송·훅 seam — `TryMoveDeps`의 부분집합이다. */
export type RelocateDeps = Pick<
  TryMoveDeps,
  'broadcastLeave' | 'broadcastJoin' | 'onRoomLeft' | 'onRoomEntered'
>

/**
 * 재배치 문맥 — 출구 이동(`moved-out`·`moved-in`에 mode·출구를 싣는다) 또는 출구 없는 순간 이동(`exited`·`entered`,
 * 특수 물약 초인의 돌 — 원본 `del_ply_rom` → `add_ply_rom`).
 */
export type RelocateContext =
  { readonly mode: MoveMode; readonly exit: ExitEdge } | { readonly exitless: true }

function presenceOf(ctx: RelocateContext): {
  readonly leave: PresenceLeaveContext
  readonly join: PresenceJoinContext
} {
  if ('exitless' in ctx) return { leave: { change: 'exited' }, join: { change: 'entered' } }
  const { mode, exit } = ctx
  return {
    leave: { change: 'moved-out', mode, exit },
    join: { change: 'moved-in', mode, exit },
  }
}

/**
 * 통과 후 재배치 — leave 방송 → 출발 방 점유자 제거 → onRoomLeft → 도착 방 점유자 추가 →
 * join 방송 → onRoomEntered. 이동(`tryMove`)·도망·초인의 돌(출구 없는 문맥)이 같은 순서를 공유한다.
 * 라이브 가변 carve-out: occupants Set in-place 변경(worldGraph 타입 주석과 일치).
 * 게이트 검사는 호출부 책임이며 이 함수는 검사 없이 재배치만 한다.
 */
export function relocateOccupant(
  deps: RelocateDeps,
  sourceRoom: RoomNode,
  targetRoom: RoomNode,
  actor: MoveActor,
  ctx: RelocateContext,
): void {
  const { leave, join } = presenceOf(ctx)
  deps.broadcastLeave(sourceRoom, actor, leave) // actor는 아직 출발 방 점유자
  sourceRoom.occupants.delete(actor.characterId)
  deps.onRoomLeft(sourceRoom, actor) // delete 後여야 빈 방 deactivate 성립(E4-2)
  targetRoom.occupants.add(actor.characterId)
  deps.broadcastJoin(targetRoom, actor, join) // actor는 이미 도착 방 점유자
  deps.onRoomEntered(targetRoom, actor) // 활성화·perm 리스폰(E4-2 Story 4)
}

/**
 * 통합 이동. 이름/방향 mode가 이 단일 경로를 공유하고 출구 선택 방식만 분기한다.
 *
 * 순서: (1) source 방 해석 → (2) mode별 출구 해석(gate 1 + XNOSEE 제외) → 이후 (3)~(7)은 기본 프로필로
 * `moveThroughExit`에 위임한다(출발 측 게이트 → 등반 → 은신 → 목적지 측 게이트 → 재배치).
 * 어느 게이트든 거부되면 이동을 취소하고(재배치·이동 방송 없음) 거부 결과를 반환한다. XCLIMB 낙상·사망은 은신 단계
 * 앞에서 `fell`로 멈춘다. 등반 단계의 낙상 피해와 은신 단계의 해제는 목적지 측 거부 뒤에도 남는다(D9 — 원본과
 * 같다) — 그 해제가 보낸 `revealed` 방송도 함께 남는다.
 */
export function tryMove(
  deps: TryMoveDeps,
  actor: TryMoveActor,
  selector: string,
  mode: TryMoveMode,
): TryMoveResult {
  // (1) 출발 방 = resolveRoom(actor.currentRoomId). 없으면 거부.
  const sourceRoom = deps.resolveRoom(actor.currentRoomId)
  if (sourceRoom === undefined) return NO_EXIT

  // (2) mode별 출구 해석 — gate 1(존재) + XNOSEE 탐색 제외. 못 찾으면 거부.
  const exit = findMoveExit(sourceRoom, selector)
  if (exit === undefined) return NO_EXIT

  return moveThroughExit(deps, actor, sourceRoom, exit, { ...MOVE_PROFILE_GATES, mode })
}

/**
 * 이동 프로필 — `moveThroughExit`가 단계 본체를 공유하되 명령마다 달리 쓰는 값이다. 출발 측·목적지 측 게이트 평가,
 * 방어 경로의 출구 없음 문구, 재배치 presence mode.
 */
export interface MoveProfile {
  readonly evaluateDeparture: (input: MoveGateInput) => MoveGateResult
  readonly evaluateDestination: (input: MoveGateInput) => MoveGateResult
  readonly noExitReason: string
  readonly mode: TryMoveMode
  /** 공격 대기 단계(13b) — 있으면 등반 뒤·은신 앞에서 `now < nextAttackAt`을 `message(남은 초)`로 거부한다. */
  readonly attackWait?: {
    readonly now: number
    readonly nextAttackAt: number
    readonly message: (seconds: number) => string
  }
}

/** 기본(`move`) 프로필의 게이트 묶음 — 현행 출발·목적지 게이트와 출구 없음 문구. mode는 호출부가 채운다. */
export const MOVE_PROFILE_GATES: Omit<MoveProfile, 'mode'> = {
  evaluateDeparture: evaluateDepartureGates,
  evaluateDestination: evaluateDestinationGates,
  noExitReason: NO_EXIT_REASON,
}

/** 프로필의 출구 없음 문구로 만든 거부 결과 — 등반·은신 단계 앞이라 낙상·은신 변화가 없다. */
function rejectedNoExit(profile: MoveProfile): TryMoveResult {
  return {
    ok: false,
    kind: 'rejected',
    reason: profile.noExitReason,
    stealth: 'not-hidden',
    fall: NO_FALL,
  }
}

/**
 * 출구가 정해진 뒤의 단계 — (3) 도착 방 해석 → (4) 출발 측 게이트 → (4b) 등반 → (4c) 공격 대기(프로필 선택) →
 * (5) 은신 → (6) 목적지 측 게이트 → (7) 재배치. 게이트 평가·문구·presence mode·공격 대기 입력은 프로필이 정하고,
 * 단계 순서와 부수효과는 모든 프로필이 공유한다.
 */
export function moveThroughExit(
  deps: TryMoveDeps,
  actor: TryMoveActor,
  sourceRoom: RoomNode,
  exit: ExitEdge,
  profile: MoveProfile,
): TryMoveResult {
  // (3) 도착 방 = resolveRoom(exit.targetRoomId). 미해석(dangling)이면 게이트 검사가 거부하므로
  //     undefined를 그대로 게이트 검사에 넘긴다.
  const targetRoom = deps.resolveRoom(exit.targetRoomId)

  // (4) 출발 측 게이트(1b~12) — dangling·전투·XLOCKD·XCLOSD·시간·경비 등 순서 보존. 거부면 굴리지 않는다.
  //     전투·경비는 출발 방 몬스터를, 경비는 이동자 class·flags를, 성별·무소지는 gender·carriedWeight를 읽는다.
  //     같은 입력을 (6) 목적지 측 게이트도 쓴다(패거리 전용 게이트는 familyId를, 결혼 게이트는 houseId·isInvitedTo를 읽는다).
  const gateInput: MoveGateInput = {
    exit,
    sourceRoom,
    targetRoom,
    actor: {
      characterId: actor.characterId,
      level: actor.level,
      class: actor.class,
      flags: actor.flags,
      gender: actor.gender,
      carriedWeight: actor.carriedWeight,
      familyId: actor.familyId,
      houseId: actor.houseId,
      isInvitedTo: actor.isInvitedTo,
    },
    currentHour: deps.currentHour(),
  }
  const departure = profile.evaluateDeparture(gateInput)
  if (!departure.ok) {
    return {
      ok: false,
      kind: 'rejected',
      reason: departure.reason,
      stealth: 'not-hidden',
      fall: NO_FALL,
    }
  }

  // (4b) 등반 낙상 단계(13) — 굴림·피해 반영은 부수효과라 게이트 배열 밖에서 실행한다(D1). 사망 또는 XCLIMB 부상이면
  //      은신을 굴리지 않고 멈춘다. XREPEL 부상은 피해만 남기고 이어 간다.
  const fall = runClimbStep(deps, actor, exit)
  if (fall.kind === 'died' || (fall.kind === 'hurt' && fall.halts)) {
    return { ok: false, kind: 'fell', fall, stealth: 'not-hidden' }
  }

  // (4c) 공격 대기 단계(13b, command6.c:204-210) — `t < i`만 거부한다. 등반 피해는 남고 은신은 굴리지 않는다.
  const wait = profile.attackWait
  if (wait !== undefined && wait.now < wait.nextAttackAt) {
    const reason = wait.message(Math.ceil(wait.nextAttackAt - wait.now))
    return { ok: false, kind: 'rejected', reason, stealth: 'not-hidden', fall }
  }

  // (5) 은신 유지 단계(14) — 굴림·해제는 부수효과라 게이트 배열 밖에서 실행한다(D9).
  const stealth = runStealthStep(deps, actor)
  // (5b) 흔적 기록(command2.c:495-496·command6.c:239-240) — 목적지 측 거부 뒤에도 남는다. RPTRAK 방은 쓰지 않는다.
  recordTrack(sourceRoom, exit.name)

  // (6) 목적지 측 게이트(15~20) — 레벨·정원·패거리·패거리 전용·결혼. 거부돼도 (4b)의 피해·(5)의 해제는 남는다.
  const destination = profile.evaluateDestination(gateInput)
  if (!destination.ok) {
    return { ok: false, kind: 'rejected', reason: destination.reason, stealth, fall }
  }

  // 출발 측 통과 시 targetRoom은 반드시 정의됨(dangling 게이트가 undefined를 선행 거부).
  // 타입 좁힘을 위한 방어 — 도달 불가 경로.
  if (targetRoom === undefined) return rejectedNoExit(profile)

  // (7) 통과 — 공용 재배치(leave 방송 → 이동 → 훅 → join 방송).
  relocateOccupant(deps, sourceRoom, targetRoom, actor, { mode: profile.mode, exit })

  return { ok: true, arrivedRoom: targetRoom, stealth, fall }
}
