import type { ServerEvent } from 'shared'
import { OwnershipError } from '../../auth/sessionAuthPort.js'
import { handleCharacterRequest, ownershipError } from './characterRequests.js'
import {
  ConnectionState,
  type FsmContext,
  type SessionContext,
  type StateHandler,
} from './sessionModel.js'
import { decideCharacterSelectInput } from './sessionDeciders.js'
import { hydrateAndEnter } from './worldEntry.js'

export type { SessionLiveWorld } from './liveWorldEntry.js'
export {
  ConnectionState,
  type SessionContext,
  type FsmContext,
  type StateHandler,
} from './sessionModel.js'
export { decideCharacterSelectInput } from './sessionDeciders.js'

/**
 * 세션 FSM — 원작 `io->fn` 함수 포인터 상태머신을 대체하는 연결 상태 머신.
 *
 * 3층 아키텍처로 functional-core/imperative-shell를 확장한다. 상태 모델(`ConnectionState`·상수·context 타입)은
 * `sessionModel.ts`, 1층은 `sessionDeciders.ts`에 있고 이 파일은 2층·3층과 재내보내기를 담는다:
 *  1층 순수 decider(`decideCharacterSelectInput`, `sessionDeciders.ts`): 프레임→결정.
 *      포트·emit·소켓 없음. plain-data 입력→결정으로 단위 테스트한다.
 *  2층 StateHandler(`stateHandlers`의 onEnter/handleInput): 포트를 호출하고 이벤트를 주입 `emit`으로만
 *      내보낸다(소켓 직접 접근 금지). 시드 어댑터 + 배열 수집 emit으로 소켓 없이 검증한다.
 *  3층 연결(`applyTransition`·`enterInitialState`·`handleSessionFrame`): ctx.state를 단일 지점에서
 *      변이하고 onEnter 콜백을 실행한다. `gameFrame.ts`의 프레임 처리(셸)가 emit=safeSend를 주입해 호출한다.
 */

/** session_state error 이벤트를 만든다(현재 상태에서 허용되지 않는 프레임). */
function sessionStateError(message: string): ServerEvent {
  return { type: 'error', code: 'session_state', message }
}

/**
 * 2층 characterSelect StateHandler.
 *
 * onEnter: 계정 캐릭터 목록을 조회해 characterList를 발생시킨다.
 * handleInput: 만들기·삭제 명령은 `characterRequests.ts`가 처리한다. 그 밖은 decider로 해석해, select면 소유권을
 * 포트로 검증해 통과 시 entered 발생 + command 전이, OwnershipError면 unauthorized error + 상태 유지,
 * reject면 session_state error + 유지다.
 */
const characterSelectHandler: StateHandler = {
  async onEnter(session) {
    const characters = await session.sessionAuth.listCharacters(session.account.accountId)
    session.emit({ type: 'session:characterList', characters })
  },
  async handleInput(session, frame) {
    const requested = await handleCharacterRequest(session, frame)
    if (requested !== undefined) return requested

    const decision = decideCharacterSelectInput(frame)
    if (decision.kind === 'reject') {
      session.emit(sessionStateError('현재 세션 단계에서 허용되지 않는 명령이다'))
      return ConnectionState.characterSelect
    }

    // assertOwnership은 이제 Promise를 반환한다 — await해야 reject(OwnershipError)가 이 try에서 잡힌다.
    // await 없이 호출하면 rejected Promise가 이 동기 try를 빠져나가 셸의 방어 try/catch로 흘러가므로
    // unauthorized 매핑이 무력화된다.
    try {
      await session.sessionAuth.assertOwnership(session.account.accountId, decision.characterId)
    } catch (error) {
      if (error instanceof OwnershipError) {
        session.emit(ownershipError())
        return ConnectionState.characterSelect
      }
      throw error
    }

    // assertOwnership을 통과해 소유가 증명된 **뒤**에만 로드한다(소유 미증명 캐릭터 로드 금지).
    return hydrateAndEnter(session, decision.characterId, ConnectionState.characterSelect)
  },
}

/**
 * 스텁 StateHandler 팩토리 — 셸이 라우터로 위임하는 command 상태의 자리표.
 *
 * command는 셸이 프레임을 라우터(dispatch)로 위임하므로 FSM handleInput이 실제로 도달하지 않지만,
 * `Record<ConnectionState, StateHandler>` 완전성을 위해 둔다. 도달하면 session_state error로 응답하고
 * 상태를 유지한다(조용한 no-op 방지).
 */
function stubHandler(state: ConnectionState): StateHandler {
  return {
    handleInput(session) {
      session.emit(sessionStateError('현재 세션 단계에서 처리할 수 없는 명령이다'))
      // 포트 호출 없이 즉시 상태를 돌려주지만 async handleInput 계약(Promise 반환)에 맞춰 명시 Promise로 반환한다.
      return Promise.resolve(state)
    },
  }
}

/** 상태 → 처리기 연결표. 전이 부수효과는 각 처리기의 onEnter·handleInput에 담긴다. */
export const stateHandlers: Record<ConnectionState, StateHandler> = {
  [ConnectionState.characterSelect]: characterSelectHandler,
  [ConnectionState.command]: stubHandler(ConnectionState.command),
}

/**
 * ctx.state를 대입하고 목적 상태의 onEnter를 실행하는 단일 지점.
 *
 * ctx.state 대입은 이 함수에서만 일어난다(Lock D — Story 6 데드라인 reaper가 매 진입마다 여기 훅한다).
 * applyTransition·enterInitialState가 모두 이 함수를 거쳐 진입 부수효과를 일원화한다.
 *
 * 데드라인 seam: command(월드 진입, in-world 도달점)로 진입하면 진행 데드라인을 clear한다 — 이후 유휴는
 * 하트비트(물리 생존)가 관할하므로 논리 진행 데드라인은 불필요하다. characterSelect로 진입하면 onEnter가 끝난 뒤
 * rearm한다. 첫 목록을 읽지 못하면 고를 수 있는 것이 없으므로, 협상 때의 짧은 제한에 닫혀 다시 연결하게 둔다.
 */
async function enterState(
  ctx: FsmContext,
  session: SessionContext,
  state: ConnectionState,
): Promise<void> {
  ctx.state = state
  await stateHandlers[state].onEnter?.(session)
  if (state === ConnectionState.command) session.clearDeadline()
  else session.rearmDeadline()
}

/**
 * 3층 전이 적용 — handleInput이 반환한 다음 상태로 전이한다.
 *
 * 같은 상태면 no-op이라 onEnter를 다시 실행하지 않는다(reject·유지 시 초기 이벤트 재발생 방지). 다르면
 * enterState(대입 + 다음 onEnter)를 실행한다.
 */
export async function applyTransition(
  ctx: FsmContext,
  session: SessionContext,
  next: ConnectionState,
): Promise<void> {
  if (next === ctx.state) return
  await enterState(ctx, session, next)
}

/**
 * accept(핸드셰이크 완료) 시 characterSelect로 진입시킨다.
 *
 * 셸이 같은 message-handler 프레임 처리 안에서 await 호출해 characterList를 발생시키게 한다(setImmediate
 * 금지). 이제 async이나 셸의 per-connection 프레임 큐가 이 프레임 완결 뒤에만 다음 프레임을 태우므로 emit 순서·
 * 즉시성은 보존된다. ctx.state 초기값이 이미 characterSelect라도 enterState로 대입·onEnter를 명시 실행해 진입
 * 부수효과를 낸다.
 */
export async function enterInitialState(ctx: FsmContext, session: SessionContext): Promise<void> {
  await enterState(ctx, session, ConnectionState.characterSelect)
}

/**
 * 3층 결합 — 현재 상태 처리기로 프레임을 처리하고 그 결과 상태로 전이한다.
 *
 * 셸(`gameFrame.ts`)이 command 이전 상태의 pass 프레임에 대해 호출한다. handleInput이 이벤트를 emit하고 다음
 * 상태를 반환하면 applyTransition이 전이를 확정한다.
 */
export async function handleSessionFrame(
  ctx: FsmContext,
  session: SessionContext,
  frame: unknown,
): Promise<void> {
  const next = await stateHandlers[ctx.state].handleInput(session, frame)
  await applyTransition(ctx, session, next)
}
