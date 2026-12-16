import type { ClientCommand, DoorAction, ExitEdge, ObjectInstance, RoomNode } from 'shared'
import { composeCharacterFlags } from '../../character/flags.js'
import { closeexit, lock, openexit, unlock } from '../../world/door.js'
import type { ActorContext } from '../actorContext.js'
import type { DoorHandlerDeps, DoorUnlockDeps } from '../doorDeps.js'
import { checkDoorGates } from '../doorGates.js'
import { makeErrorEvent } from '../serverEvent.js'
import { resolveLiveScope, type HandlerResult } from './itemHandlerCommon.js'
import { notifyDoorObservers } from './doorObservers.js'
import { ruleRejected, spendItemCharge } from './itemUseCommon.js'

/**
 * world:door 핸들러 — 오라클 문 명령 열어 `openexit`(command6.c:365)·닫아 `closeexit`(:419)·풀어 `unlock`(:472)·
 * 잠궈 `lock`(:553)을 잇는다(#272 G1·G2·G4, 스펙 §3.1·§3.2·§3.4). 따 `picklock`(:641)은 Story 8이 채운다.
 *
 * ## 단계(첫 거부에서 멈추고, 거부는 부수효과가 없다)
 *   1. 시각 1회(`deps.now`, 입장 훅의 재닫힘 판정과 같은 시계 — 스펙 §3.3) → 라이브·방 해석(없으면 `error{internal}`).
 *   2. P-flag 1회 합성(`composeCharacterFlags`) → 판정 표(`checkDoorGates`). 거부면 `error{rule_rejected, 원문}`.
 *   3. 은신 해제(`F_CLR(ply_ptr, PHIDDN)`, :399·:453·:530·:621) — 판정 뒤·전이 전. `revealed` 방송이 관찰 통지보다 먼저다.
 *   4. 전이(`world/door.ts`) — 열어·풀어는 `ltime = now`, 닫아·잠궈는 ltime 유지. 출구 객체를 in-place로 바꾼다.
 *   5. 풀어만 열쇠 `shotscur` 1 소모(:532) — 새 문서로 교체 → `markObjectDirty` → `inventory:updated`(`spendItemCharge`).
 *      0이 돼도 파괴하지 않는다(오라클은 지우지 않는다). 잠궈는 열쇠를 소모하지 않는다.
 *   6. 관찰자 `world:doorObserved`(투명 행위자 생략·격리) — 오라클처럼 전이·열쇠 소모 **뒤**(`broadcast_rom`이 마지막)
 *      → 본인 `world:doorResult`(반환).
 *
 * ## 원본과 다른 점
 * - 본인 문구는 `world:doorResult{action, exit}`로 보내고 클라이언트가 원문을 짓는다. 풀어는 열쇠 `use_output`이 비어
 *   있지 않을 때만(공백 한 칸 포함, 오라클 `use_output[0]`) `useOutput`을 싣고, 없으면 클라이언트가 "## 찰칵 ##"을 보인다.
 * - 문 상태는 저장하지 않는다(D3 — deps에 방 저장 seam이 없다). 반대편 방 출구는 연동하지 않는다(D9 — 출구는 방마다
 *   독립이다).
 *
 * 라우터 모듈을 import하지 않는다(플랜 P2) — 반환은 `HandlerResult`이고 시그니처는 라우터 `CommandHandler`와
 * 구조적으로 맞는다.
 */

type DoorCommand = Extract<ClientCommand, { type: 'world:door' }>

/** 출구·열쇠 지목 — 풀어 실행기(`runUnlock`)를 `사용 <열쇠>` 위임(Story 9)이 같은 모양으로 부른다. */
export type DoorUnlockRequest = Pick<DoorCommand, 'exit' | 'exitOrdinal' | 'key' | 'keyOrdinal'>

/** 따기 자리표시 문구 — Story 8이 따 실행기로 바꾼다. */
export const DOOR_PICK_NOT_WIRED_MESSAGE = '따기 명령은 아직 연결되지 않았다'

/** 판정 표가 통과시킨 전이를 door.ts가 거부한 조립 오류(도달하지 않는 방어선). */
const TRANSITION_MISMATCH_MESSAGE = '문 상태 전이가 판정과 어긋났다'

/** 판정 통과 장면 — 해석된 방·출구(라이브 참조)·열쇠와 명령 시각. */
interface DoorScene {
  readonly room: RoomNode
  readonly exit: ExitEdge
  readonly keyObject: ObjectInstance | undefined
  readonly now: number
}

type DoorPreparation =
  | { readonly ok: true; readonly scene: DoorScene }
  | { readonly ok: false; readonly result: HandlerResult }

/** 1·2단계 — 시각 1회 → 라이브·방 → flags 1회 → 판정 표. 부수효과가 없다. */
function prepareDoor(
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
  return { ok: true, scene: { room, exit: gate.exit, keyObject: gate.keyObject, now } }
}

/** 열쇠 없이 판정되는 전이와 잠궈 — 풀어는 `runUnlock`이 열쇠를 들고 직접 전이한다. */
type PlainDoorAction = 'open' | 'close' | 'lock'

/** 4단계(열어·닫아·잠궈) — action별 door.ts 전이. 잠궈에 열쇠가 없으면 거부(false)다(판정 표가 막는 방어선). */
function applyPlainTransition(action: PlainDoorAction, scene: DoorScene): boolean {
  const { exit, keyObject, now } = scene
  switch (action) {
    case 'open':
      return openexit(exit, now)
    case 'close':
      return closeexit(exit)
    case 'lock':
      return keyObject !== undefined && lock(exit, keyObject)
  }
}

/**
 * 3·4단계 공통 — 은신 해제 → 전이. 전이가 어긋나면 `error{internal}`을 돌려준다.
 *
 * 전이 불일치 경로는 판정 표가 같은 조건을 먼저 거르므로 도달하지 않는다. 도달하면 은신은 이미 풀린 상태다(오라클도
 * 판정 뒤 `F_CLR(PHIDDN)`을 먼저 하고 전이한다).
 */
function commitTransition(
  deps: DoorUnlockDeps,
  characterId: string,
  correlationId: string | undefined,
  transition: () => boolean,
): HandlerResult | undefined {
  deps.releaseStealth(characterId)
  if (!transition()) return makeErrorEvent('internal', TRANSITION_MISMATCH_MESSAGE, correlationId)
  return undefined
}

/** 열어·닫아·잠궈 — 열쇠를 소모하지 않는 전이. 은신 해제 → 전이 → 관찰자 통지 → 본인 결과. */
function runPlainDoor(
  deps: DoorUnlockDeps,
  action: PlainDoorAction,
  request: DoorUnlockRequest,
  actor: ActorContext,
  correlationId: string | undefined,
): HandlerResult {
  const characterId = actor.characterId
  const prepared = prepareDoor(deps, action, request, characterId, correlationId)
  if (!prepared.ok) return prepared.result
  const { scene } = prepared
  const failed = commitTransition(deps, characterId, correlationId, () =>
    applyPlainTransition(action, scene),
  )
  if (failed !== undefined) return failed
  notifyDoorObservers(deps, scene.room, characterId, { action, exit: scene.exit.name })
  return [{ type: 'world:doorResult', action, exit: scene.exit.name, succeeded: true }]
}

/**
 * 풀어 실행기 — 판정 → 은신 해제 → `XLOCKD` 해제·`ltime = now` → 열쇠 1 소모 → 관찰자 통지. 오라클 순서
 * (`obj_ptr->shotscur--`(:532) 뒤 `broadcast_rom`(:538))대로 열쇠 마킹이 관찰 통지보다 먼저다. 본인 반환은
 * `[world:doorResult{unlock, useOutput?}, inventory:updated]`다.
 *
 * deps는 `ItemUseDeps`의 Pick이라 `사용 <열쇠>`(Story 9)가 자기 묶음을 그대로 넘긴다(플랜 P3).
 */
export function runUnlock(
  deps: DoorUnlockDeps,
  request: DoorUnlockRequest,
  actor: ActorContext,
  correlationId: string | undefined,
): HandlerResult {
  const characterId = actor.characterId
  const prepared = prepareDoor(deps, 'unlock', request, characterId, correlationId)
  if (!prepared.ok) return prepared.result
  const { scene } = prepared
  const key = scene.keyObject
  // 판정 표(풀어)는 열쇠 해석을 통과해야 끝나므로 도달하지 않는다 — 열쇠 없음 방어는 여기 한 곳이다.
  if (key === undefined)
    return makeErrorEvent('internal', TRANSITION_MISMATCH_MESSAGE, correlationId)
  const failed = commitTransition(deps, characterId, correlationId, () =>
    unlock(scene.exit, key, scene.now),
  )
  if (failed !== undefined) return failed
  const spent = spendItemCharge(deps, characterId, key._id, correlationId)
  notifyDoorObservers(deps, scene.room, characterId, { action: 'unlock', exit: scene.exit.name })
  return [
    {
      type: 'world:doorResult',
      action: 'unlock',
      exit: scene.exit.name,
      succeeded: true,
      // 오라클 `if(obj_ptr->use_output[0])` — 빈 문자열만 거짓이다(공백 한 칸은 싣는다).
      ...(key.use_output === '' ? {} : { useOutput: key.use_output }),
    },
    ...spent,
  ]
}

/** `world:door{action, exit, exitOrdinal?, key?, keyOrdinal?, id?}` 명령 핸들러 팩토리. */
export function createDoorHandler(
  deps: DoorHandlerDeps,
): (command: ClientCommand, actor: ActorContext) => HandlerResult | undefined {
  return (command, actor) => {
    // defensive narrow — 라우터는 world:door에만 이 핸들러를 연결한다.
    if (command.type !== 'world:door') return undefined
    switch (command.action) {
      case 'open':
      case 'close':
      case 'lock':
        return runPlainDoor(deps, command.action, command, actor, command.id)
      case 'unlock':
        return runUnlock(deps, command, actor, command.id)
      case 'pick':
        return makeErrorEvent('internal', DOOR_PICK_NOT_WIRED_MESSAGE, command.id)
    }
  }
}
