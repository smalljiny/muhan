import {
  resolveEffectiveHpMax,
  type Character,
  type ClientCommand,
  type HealthBar,
  type RoomNode,
  type ServerEvent,
} from 'shared'
import type { ActorContext } from '../actorContext.js'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { AttackDescriptor } from '../../combat/resolveAttack.js'
import { applyVitals } from '../../combat/applyVitals.js'
import type { PlayerCombatState } from '../../combat/playerState.js'
import type { initiateAttack } from '../../combat/initiateAttack.js'
import { computeHpBar } from '../../info/enemyStatus.js'
import { withLead } from '../invisibilityRelease.js'
import { safeLogDebug } from '../isolate.js'
import { makeErrorEvent } from '../serverEvent.js'
import type { AttackHandlerDeps } from './combatHandlerDeps.js'

/**
 * `attack.ts`(몬스터 대상·진입)와 `attackPlayer.ts`(사람 대상)가 공유하는 단계·타입 — 두 파일이 서로를
 * import하지 않도록(순환 방지) 한 방향 의존의 바닥에 둔다(equipCommon·itemHandlerCommon 선례).
 */

/** 피해자 라이브·전투상태 미등록(불변식 위반) 응답 문구 — 조회(7')와 재조립(9') 두 곳이 쓴다. */
export const TARGET_STATE_MISSING_MESSAGE = '대상 캐릭터 상태를 찾을 수 없습니다'

export type AttackCommand = Extract<ClientCommand, { type: 'combat:attack' }>

/** 와이어 `combat:attacked.attacks` 원소 — 스키마에서 파생한다(형태를 손으로 다시 적지 않는다). */
type WireAttack = Extract<ServerEvent, { type: 'combat:attacked' }>['attacks'][number]

/**
 * `AttackDescriptor`(7필드) → 와이어 원소(6필드). `specialAttack`은 와이어 계약에 없다(D11 — #99 담당).
 *
 * 반환 타입을 명시하는 것이 load-bearing이다. 추론에 맡기면 이 함수가 무엇을 내보내는지 **여기서는**
 * 아무도 검사하지 않고, `serverEventSchema`가 strict라 필드가 하나 새는 순간 런타임에 프레임 전체가
 * 거부된다(예외 없이 이벤트가 사라지는 형태). 명시하면 그 드리프트가 이 줄에서 컴파일 에러가 된다.
 *
 * 다만 이 방어는 **required 필드**만 잡는다 — `AttackDescriptor`에 optional 필드가 붙으면 rest
 * 구조분해가 그것을 실어 보내도 타입은 통과한다. 그 갈래의 실질 방어는 `attack.test.ts`의
 * `Object.keys(attack).sort()` 완전 일치 단언이다.
 */
export function toWireAttack(descriptor: AttackDescriptor): WireAttack {
  const { specialAttack: _specialAttack, ...wire } = descriptor
  return wire
}

/** 게이트를 통과한 공격의 판정 결과(`initiateAttack` 성공 갈래). */
export type AttackOutcome = Extract<ReturnType<typeof initiateAttack>, { ok: true }>['outcome']

/** 사람 대상 — (7')에서 읽은 피해자 라이브 엔트리(읽기만, 전투상태 등록은 확인만 했다). */
export interface PlayerTarget {
  readonly kind: 'player'
  readonly victimId: string
  readonly victim: LiveCharacter
}

/** 전투상태를 등록하고 기본 쿨다운을 소모한 공격 — `lead`는 투명 해제 응답 선두다. */
export interface RegisteredAttack {
  readonly actor: ActorContext
  readonly command: AttackCommand
  readonly now: number
  readonly room: RoomNode
  readonly state: PlayerCombatState
  readonly lead: readonly ServerEvent[]
  /**
   * 해제 뒤 공격자 문서에서 읽은 이름·패거리 번호(`family?.id ?? 0`) — 와이어 참조·`checkWar` 입력 전용이다.
   * 되쓰기는 이 값이 아니라 `writeBackAttacker`의 재조회 문서를 쓴다.
   */
  readonly attacker: { readonly name: string; readonly familyId: number }
}

/**
 * 사람 대상의 체력 막대 — 근접, 차기, 공격 주문이 함께 쓴다. 최대치에는 잠력격발의 +100이 든다(원본은 `hpmax`에
 * 더해 둔다). PvP 사망 처리가 체력을 되살리므로 호출자는 그보다 앞에서 부른다.
 */
export function victimHealthBar(
  state: Pick<PlayerCombatState, 'hpCurrent'>,
  character: Character,
  now: number,
): HealthBar {
  return computeHpBar(state.hpCurrent, resolveEffectiveHpMax(character, now))
}

/**
 * 재조회 → 전투상태 hp·mp 되쓰기 → 등록 → 영속 마킹 — 공격자·피해자 되쓰기(근접·공격 주문 PvP)가 공유하는 절차다.
 * 최신 문서에 hp·mp만 얹고 `{ ...relive }`로 나머지(인벤토리)를 그대로 옮긴다 — 새 엔트리를 통째로 지으면
 * 진입에서 1회 로드한 인벤이 조용히 사라지고 되돌릴 경로가 없다. 하한 0 클램프의 근거는
 * `combat/applyVitals.ts`가 단독 담당한다. 미등록이면 아무것도 쓰지 않고 undefined.
 */
export function writeBackVitals(
  deps: Pick<AttackHandlerDeps, 'liveRegistry' | 'markCharacterDirty'>,
  characterId: string,
  state: PlayerCombatState,
): Character | undefined {
  const relive = deps.liveRegistry.get(characterId)
  if (relive === undefined) return undefined
  const character: Character = applyVitals(relive.character, state)
  deps.liveRegistry.register({ ...relive, character })
  deps.markCharacterDirty(characterId, character)
  return character
}

/**
 * (12) ★ 공격자 재조회 → 되쓰기·마킹. 공격 도중 사망 seam이 엔트리를 교체했을 수 있다(`attack.ts` 헤더 참조).
 * 미등록이면 아무것도 쓰지 않고 undefined — 호출자가 `attackerMissing`으로 격리한다. 사람 대상 갈래도 쓴다.
 */
export function writeBackAttacker(
  deps: AttackHandlerDeps,
  attack: RegisteredAttack,
): Character | undefined {
  return writeBackVitals(deps, attack.actor.characterId, attack.state)
}

/** 되쓰기 직전 재조회 실패 응답 — 투명 해제는 이미 일어났으므로 해제 문구 선두를 유지한다(castDebuff와 같은 순서). */
export function attackerMissing(attack: RegisteredAttack): ServerEvent | readonly ServerEvent[] {
  return withLead(
    attack.lead,
    makeErrorEvent('internal', '캐릭터 라이브 상태를 찾을 수 없습니다', attack.command.id),
  )
}

/** 거부된 공격의 사유를 진단 로그로 남긴다. */
export function logRejected(
  deps: Pick<AttackHandlerDeps, 'logger'>,
  characterId: string,
  code: string,
  reason: string,
): void {
  safeLogDebug(deps.logger)(() => ({ characterId, code, reason }), '공격 거부')
}

/** 게이트를 통과한 공격의 결과를 진단 로그로 남긴다. `target.hp`는 맞은 뒤 체력이다. */
export function logAttackResult(
  deps: Pick<AttackHandlerDeps, 'logger'>,
  attack: RegisteredAttack,
  target: { readonly id: string; readonly name: string; readonly hp: number },
  outcome: AttackOutcome,
): void {
  safeLogDebug(deps.logger)(
    () => ({
      characterId: attack.actor.characterId,
      roomId: attack.room.roomId,
      targetId: target.id,
      targetName: target.name,
      targetHp: target.hp,
      hit: outcome.hit,
      damage: outcome.damage,
      died: outcome.died,
    }),
    '공격',
  )
}
