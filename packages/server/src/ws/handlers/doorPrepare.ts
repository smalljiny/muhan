import type {
  Character,
  ClientCommand,
  DoorAction,
  ExitEdge,
  ObjectInstance,
  RoomNode,
} from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import type { DoorUnlockDeps } from '../doorDeps.js'
import { checkDoorGates } from '../doorGates.js'
import { resolveLiveScope, type HandlerResult } from './itemHandlerCommon.js'
import { ruleRejected } from './itemUseCommon.js'

/**
 * 문 명령 공통 준비 단계 — 시각 1회 → 라이브·방 해석 → P-flag 1회 합성 → 판정 표(`checkDoorGates`). 부수효과가 없다.
 *
 * 열어·닫아·풀어·잠궈(`doorCommand.ts`)와 따(`doorPick.ts`)가 함께 쓴다. 따 실행기를 명령 핸들러가 부르므로 이 단계를
 * 핸들러 파일 밖에 두어 두 파일이 서로 import하지 않게 한다. 라우터 모듈을 import하지 않는다(플랜 P2).
 */

/**
 * 판정 표가 통과시킨 전이를 door.ts가 거부한 조립 오류(도달하지 않는 방어선). 열어·닫아·풀어·잠궈와 따가 함께 쓴다.
 */
export const TRANSITION_MISMATCH_MESSAGE = '문 상태 전이가 판정과 어긋났다'

type DoorCommand = Extract<ClientCommand, { type: 'world:door' }>

/** 출구·열쇠 지목 — 풀어 실행기(`runUnlock`)를 `사용 <열쇠>` 위임(Story 9)이 같은 모양으로 부른다. */
export type DoorUnlockRequest = Pick<DoorCommand, 'exit' | 'exitOrdinal' | 'key' | 'keyOrdinal'>

/** 판정 통과 장면 — 해석된 방·출구(라이브 참조)·열쇠, 판정에 쓴 캐릭터 문서와 명령 시각. */
export interface DoorScene {
  readonly room: RoomNode
  readonly exit: ExitEdge
  readonly keyObject: ObjectInstance | undefined
  readonly character: Character
  readonly now: number
}

export type DoorPreparation =
  | { readonly ok: true; readonly scene: DoorScene }
  | { readonly ok: false; readonly result: HandlerResult }

/** 시각 1회 → 라이브·방 → flags 1회 → 판정 표. 거부면 `error{rule_rejected, 원문}`, 해석 실패면 `error{internal}`. */
export function prepareDoor(
  deps: DoorUnlockDeps,
  action: DoorAction,
  request: DoorUnlockRequest,
  characterId: string,
  correlationId: string | undefined,
): DoorPreparation {
  const now = deps.now()
  const scope = resolveLiveScope(deps, characterId, correlationId)
  if (!scope.ok) return { ok: false, result: scope.error }
  const { live, room } = scope
  const gate = checkDoorGates({
    action,
    room,
    exit: request.exit,
    exitOrdinal: request.exitOrdinal,
    key: request.key,
    keyOrdinal: request.keyOrdinal,
    actorClass: live.character.class,
    actorFlags: composeCharacterFlags(live.character, now),
    inventory: live.inventory,
  })
  if (!gate.ok) return { ok: false, result: ruleRejected(gate.message, correlationId) }
  return {
    ok: true,
    scene: { room, exit: gate.exit, keyObject: gate.keyObject, character: live.character, now },
  }
}
