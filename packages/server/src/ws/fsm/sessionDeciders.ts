import { clientCommandSchema } from 'shared'
import { ConnectionState } from './sessionModel.js'

/**
 * 세션 FSM 1층 — 순수 decider. 포트·emit·소켓 없음, plain-data 입력→결정으로 단위 테스트한다.
 * 상태 모델은 `sessionModel.ts`, 2층 핸들러·3층 연결은 `sessionFsm.ts`에 있다.
 */

/**
 * characterSelect 프레임 해석 결정 — 1층 순수 decider의 출력.
 *
 * `select.nextState`는 프레임이 *요청한* 전이 목적지(command)다. 실제 전이는 2층 handleInput이
 * `assertOwnership` 포트 게이트를 통과해야 확정되며, 소유 불일치면 command 대신 현 상태를 유지한다
 * (요청 전이 ≠ 확정 전이 — 포트 게이트 대상).
 */
export type CharacterSelectDecision =
  | { readonly kind: 'select'; readonly characterId: string; readonly nextState: ConnectionState.command }
  | { readonly kind: 'reject'; readonly code: 'session_state' }

/**
 * 1층 순수 decider — characterSelect 상태에서 프레임을 해석한다(포트·emit·소켓 없음).
 *
 * router의 strict 파싱을 미러한다: `clientCommandSchema.safeParse` + 세션 variant narrow로만 판별하고
 * 필드를 hand-parse하지 않는다(우회 표면 재도입 금지). session:selectCharacter로 좁혀지면 select, 그 외(미지
 * type·payload 위반·다른 상태의 명령·비객체)는 모두 session_state reject다.
 */
export function decideCharacterSelectInput(frame: unknown): CharacterSelectDecision {
  const parsed = clientCommandSchema.safeParse(frame)
  if (parsed.success && parsed.data.type === 'session:selectCharacter') {
    return {
      kind: 'select',
      characterId: parsed.data.characterId,
      nextState: ConnectionState.command,
    }
  }
  return { kind: 'reject', code: 'session_state' }
}
