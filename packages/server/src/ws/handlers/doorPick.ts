import { StatIndex, bonusOf, effectiveStatsAt } from 'shared'
import { picklock, picklockChance } from '../../world/door.js'
import type { ActorContext } from '../actorContext.js'
import { pleaseWaitMessage } from '../castGates.js'
import type { DoorHandlerDeps } from '../doorDeps.js'
import { PICK_COOLDOWN_SECONDS } from '../pickCooldowns.js'
import { makeErrorEvent } from '../serverEvent.js'
import { notifyDoorObservers } from './doorObservers.js'
import { prepareDoor, TRANSITION_MISMATCH_MESSAGE, type DoorUnlockRequest } from './doorPrepare.js'
import type { HandlerResult } from './itemHandlerCommon.js'

/**
 * 따 실행기 — 오라클 `picklock`(command6.c:641-713)을 잇는다(#272 G3·G4·D5·D10, 스펙 §3.1·§3.4).
 *
 * ## 단계(오라클 순서)
 *   1. 판정 표(`prepareDoor` → `checkDoorGates`) — 클래스(:653) → 인자(:658) → 출구(:663) → 실명(:670) → XLOCKD(:674).
 *      거부는 부수효과가 없다(은신·대기 그대로).
 *   2. 은신 해제(`F_CLR(ply_ptr, PHIDDN)`, :679) — 대기 검사보다 **먼저**라 대기 거부여도 이미 풀린다.
 *   3. 대기 검사(:681-687) — `t < LT(LT_PICKL)`이면 `please_wait` 문구로 거부(`error{rule_rejected}`).
 *   4. 대기 소비(:689-690) — **굴림 전에** `now + 10`. 실패한 시도도 대기를 쓴다.
 *   5. 확률(:692-697) — `picklockChance`(XUNPCK이면 0). 민첩 보너스는 `bonusOf(dexterity)`다(`hideSucceeds` 선례).
 *   6. 시도 방 통지(:699) — 굴림 결과와 무관하게 굴림 **전에** `world:doorObserved{pick, phase:'attempt'}`.
 *   7. 굴림 `mrand(1,100) <= chance`(:702). 성공이면 `XLOCKD`만 풀고(ltime 유지 — 다음 입장 때 다시 잠긴다) 관찰자에게
 *      `phase:'success'`(:706). 본인은 `world:doorResult{pick, succeeded}`(반환).
 *
 * ## 원본과 다른 점
 * - 본인 문구("당신은 문을 따는데 성공했습니다."·"실패하였습니다!")는 클라이언트가 `succeeded`로 짓는다.
 * - 대기는 비영속이다(D5, `pickCooldowns.ts`).
 *
 * 관찰 통지는 `doorObservers.ts`(투명 행위자 생략·격리)를 쓴다. 라우터 모듈과 명령 핸들러(`doorCommand.ts`)를
 * import하지 않는다(플랜 P2 — 핸들러가 이 실행기를 부른다).
 */
export function runPick(
  deps: DoorHandlerDeps,
  request: DoorUnlockRequest,
  actor: ActorContext,
  correlationId: string | undefined,
): HandlerResult {
  const characterId = actor.characterId
  const prepared = prepareDoor(deps, 'pick', request, characterId, correlationId)
  if (!prepared.ok) return prepared.result
  const { room, exit, character, now } = prepared.scene

  deps.releaseStealth(characterId)
  const wait = deps.pickCooldowns.remaining(characterId, now)
  if (wait > 0) return makeErrorEvent('rule_rejected', pleaseWaitMessage(wait), correlationId)
  deps.pickCooldowns.consume(characterId, now, PICK_COOLDOWN_SECONDS)

  const chance = picklockChance(
    {
      class: character.class,
      level: character.level,
      dexBonus: bonusOf(effectiveStatsAt(character, now)[StatIndex.dexterity]),
    },
    exit.flags,
  )
  notifyDoorObservers(deps, room, characterId, {
    action: 'pick',
    exit: exit.name,
    phase: 'attempt',
  })
  const succeeded = deps.rng(1, 100) <= chance
  if (succeeded) {
    // 판정 표가 XLOCKD를 먼저 확인했고 그 사이 출구를 바꾸는 단계가 없어 전이 거부는 도달하지 않는다(방어선).
    // 도달하면 은신 해제·대기 소비·시도 통지는 이미 일어난 뒤다(doorCommand.ts의 전이 불일치 경로와 같다).
    if (!picklock(exit))
      return makeErrorEvent('internal', TRANSITION_MISMATCH_MESSAGE, correlationId)
    notifyDoorObservers(deps, room, characterId, {
      action: 'pick',
      exit: exit.name,
      phase: 'success',
    })
  }
  return [{ type: 'world:doorResult', action: 'pick', exit: exit.name, succeeded }]
}
