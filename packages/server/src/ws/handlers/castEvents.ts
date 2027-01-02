import type {
  BuffEffectKind,
  CreatureInstance,
  HealthBar,
  MagicObservedEvent,
  ServerEvent,
  SupportEffect,
} from 'shared'
import { computeHpBar } from '../../info/enemyStatus.js'
import type { BuffCastResult } from '../../magic/castBuff.js'
import type { BuffCastRule } from '../../magic/buffSpells.js'
import type { DebuffCastResult } from '../../magic/castDebuff.js'
import type { CastOffensiveResult, CastOffensiveSelfResult } from '../../magic/castOffensive.js'
import type { DebuffCastRule } from '../../magic/debuffSpells.js'
import type { SupportCastResult } from '../../magic/castSupport.js'
import type { BuffTargetResult } from '../buffCastGates.js'
import type { SupportTargetResult } from '../castGates.js'
import type { ActorRef } from '../observerBroadcast.js'

/**
 * 시전 결과·관찰자 이벤트 빌더 — `cast.ts` 핸들러가 실행 결과를 와이어 이벤트로 사상할 때 쓴다(스펙 §3.1).
 * 핸들러 본문을 400줄 이하로 유지하려고 분리했다. 관찰자 전송 자체(격리·2b 방 뷰)는 공용
 * `ws/observerBroadcast.ts`가 담당한다.
 *
 * 두 빌더 모두 `execution.kind`로 먼저 분기한다 — 대상 종류별 결과 타입(`CastOffensiveResult`·
 * `CastOffensiveSelfResult`)이 그 분기에서 좁혀지므로 "자기대상에 hit" 같은 불가능 조합이 타입에 없다.
 */

/** 시전 실행 결과 — 대상별 실행 함수의 반환을 대상 정보와 함께 묶는다. */
export type CastExecution =
  | {
      readonly kind: 'creature'
      readonly creature: Pick<CreatureInstance, 'instanceId' | 'name' | 'hpcur' | 'hpmax'>
      readonly result: CastOffensiveResult
    }
  | { readonly kind: 'self'; readonly result: CastOffensiveSelfResult }
  | {
      /** 다른 사람 대상(pvp-spell-debuff-opening §3.2) — 피해자 id·이름과 실행 코어 결과, 실행 직후의 체력 막대. */
      readonly kind: 'player'
      readonly victim: ActorRef
      readonly targetHealth: HealthBar
      readonly result: CastOffensiveResult
    }

/** 와이어 `magic:cast` — 스키마에서 파생한다. */
export type MagicCastEvent = Extract<ServerEvent, { type: 'magic:cast' }>

/**
 * 본인 결과 `magic:cast`를 짓는다(스펙 §3.1 outcome 4종).
 *   - 몬스터·사람 명중 → hit{targetName, damage, killed, targetHealth}. damage는 저항 뒤 적용 피해(`outcome.dmg`)다. 사람이면
 *     targetName은 피해자 이름이다(magic1.c:1134 "당신은 %s 주문을 %s에게 걸었습니다.").
 *   - 자기대상 → self{damage, clampedToOne}. damage는 HP 1 클램프 前 굴린 피해다.
 *   - spell_fail → failed, tier5 도술사 차단 → mage-only.
 */
export function buildMagicCastEvent(spellName: string, execution: CastExecution): MagicCastEvent {
  if (execution.kind === 'self') {
    const { result } = execution
    if (result.kind === 'mage-only') return { type: 'magic:cast', outcome: 'mage-only', spellName }
    return {
      type: 'magic:cast',
      outcome: 'self',
      spellName,
      damage: result.dmg,
      clampedToOne: result.clampedToOne,
    }
  }
  const { result } = execution
  if (result.kind === 'failed') return { type: 'magic:cast', outcome: 'failed', spellName }
  if (result.kind === 'mage-only') return { type: 'magic:cast', outcome: 'mage-only', spellName }
  return {
    type: 'magic:cast',
    outcome: 'hit',
    spellName,
    targetName: execution.kind === 'player' ? execution.victim.name : execution.creature.name,
    damage: result.outcome.dmg,
    killed: result.outcome.died,
    // 몬스터의 사망 처리는 `hpcur`를 바꾸지 않는다. 사람은 되살아나므로 실행 직후에 만든 막대를 받는다.
    targetHealth:
      execution.kind === 'player'
        ? execution.targetHealth
        : computeHpBar(execution.creature.hpcur, execution.creature.hpmax),
  }
}

/**
 * 관찰자 결과 `magic:observed`를 짓는다(스펙 §3.1). `hit`·`self`에만 짓고 `failed`·`mage-only`는
 * `undefined`다(오라클도 시전자에게만 출력). 자기대상 분기는 `killed` 키를 싣지 않는다(strict 스키마 refine).
 * 사람 대상은 언제나 `undefined`다 — 관찰자는 `magic:pvpObserved`를 받는다(pvp-spell-debuff-opening D14).
 * 시전자 이름 해석·미해석 생략은 공용 관찰자 전송이 담당하고, 이 함수는 해석된 이름을 받는다.
 */
export function buildMagicObservedEvent(
  actor: ActorRef,
  spellName: string,
  execution: CastExecution,
): MagicObservedEvent | undefined {
  if (execution.kind === 'self') {
    if (execution.result.kind !== 'self') return undefined
    return { type: 'magic:observed', actor, spellName, target: { kind: 'self' } }
  }
  if (execution.kind === 'player') return undefined
  const { result, creature } = execution
  if (result.kind !== 'hit') return undefined
  return {
    type: 'magic:observed',
    actor,
    spellName,
    target: { kind: 'creature', name: creature.name },
    killed: result.outcome.died,
  }
}

/** 해석이 끝난 지원 주문 대상 — 거부 갈래를 뺀 `resolveSupportTarget` 결과. */
export type ResolvedSupportTarget = Exclude<SupportTargetResult, { readonly kind: 'rejected' }>

/**
 * 지원 주문 본인 결과 `magic:cast`를 짓는다(스펙 §3.1).
 *   - spell_fail → failed(공격 주문과 같은 outcome).
 *   - 성공 → restored{target, effect}. target은 self·player{name}·room이다. 대상 id는 와이어에 싣지 않는다.
 */
export function buildSupportCastEvent(
  spellName: string,
  result: SupportCastResult,
  target: ResolvedSupportTarget,
): MagicCastEvent {
  if (result.kind === 'failed') return { type: 'magic:cast', outcome: 'failed', spellName }
  return {
    type: 'magic:cast',
    outcome: 'restored',
    spellName,
    target:
      target.kind === 'player' ? { kind: 'player', name: target.name } : { kind: target.kind },
    effect: result.effect,
  }
}

/**
 * 지원 주문 관찰자 `magic:observed`를 짓는다(스펙 §3.1 수신자 표). 자기 시전은 target self, 타인 시전은
 * target player{name}이다. 전회복·failed는 관찰자 통지가 없어 호출부가 부르지 않는다(타입에서 room을 뺀다).
 * 회복·치유라 사망이 없으므로 `killed` 키를 싣지 않는다(strict 스키마 refine).
 */
export function buildSupportObservedEvent(
  actor: ActorRef,
  spellName: string,
  target: Exclude<ResolvedSupportTarget, { readonly kind: 'room' }>,
): MagicObservedEvent {
  if (target.kind === 'self')
    return { type: 'magic:observed', actor, spellName, target: { kind: 'self' } }
  return { type: 'magic:observed', actor, spellName, target: { kind: 'player', name: target.name } }
}

/** 와이어 `magic:received` — 스키마에서 파생한다. */
type MagicReceivedEvent = Extract<ServerEvent, { type: 'magic:received' }>

/**
 * 지원 주문 대상 통지 `magic:received`를 짓는다(스펙 §3.1). 타인 시전의 대상, 전회복의 시전자 외 플레이어가
 * 받는다. actor `null`은 시전자가 그 수신자에게 투명하다는 뜻이다(#229 D20 — 호출부가 수신자마다
 * `actorRefFor`로 계산한다). 상태 통지라 correlationId를 싣지 않는다.
 */
export function buildMagicReceivedEvent(
  actor: ActorRef | null,
  spellName: string,
  effect: SupportEffect,
): MagicReceivedEvent {
  return { type: 'magic:received', actor, spellName, effect }
}

/** 와이어 `magic:debuffObserved` — 스키마에서 파생한다. */
type MagicDebuffObservedEvent = Extract<ServerEvent, { type: 'magic:debuffObserved' }>

/**
 * 디버프 본인 결과 `magic:cast`를 짓는다(스펙 D12).
 *   - spell_fail → 기존 failed.
 *   - 면역·반탄 → debuffed{resisted:true}. 공포(MPERMT)·이혼대법(레벨·MNOCHA)에서만 나온다(스키마 refine).
 *   - 적용 → debuffed{resisted:false}. 백치술 손실량은 싣지 않는다(오라클은 대상에게만 출력).
 * effect는 표 행(`rule.effect`)에서 꺼낸다 — 클라이언트가 이 값으로 주문별 원문을 고른다.
 */
export function buildDebuffCastEvent(
  spellName: string,
  targetName: string,
  rule: DebuffCastRule,
  result: DebuffCastResult,
): MagicCastEvent {
  if (result.kind === 'failed') return { type: 'magic:cast', outcome: 'failed', spellName }
  return {
    type: 'magic:cast',
    outcome: 'debuffed',
    spellName,
    targetName,
    effect: rule.effect,
    resisted: result.kind === 'resisted',
  }
}

/**
 * 디버프 관찰자 통지 `magic:debuffObserved`를 짓는다(스펙 D11). 호출부는 적용 전부와 이혼대법 반탄에만 부른다
 * (spell_fail·공포 면역은 오라클도 시전자에게만 출력). 시전자 이름은 공용 관찰자 전송이 해석해 넘긴다.
 */
export function buildDebuffObservedEvent(
  actor: ActorRef,
  spellName: string,
  rule: DebuffCastRule,
  targetName: string,
  resisted: boolean,
): MagicDebuffObservedEvent {
  return {
    type: 'magic:debuffObserved',
    actor,
    spellName,
    effect: rule.effect,
    targetName,
    resisted,
  }
}

/** 해석이 끝난 버프 대상 — 거부 갈래를 뺀 `resolveBuffTarget` 결과(self 또는 같은 방 player). */
export type ResolvedBuffTarget = Exclude<BuffTargetResult, { readonly kind: 'rejected' }>

/** 와이어 버프 대상 — 대상 id는 싣지 않고 이름만 싣는다. */
function wireBuffTarget(
  target: ResolvedBuffTarget,
): { readonly kind: 'self' } | { readonly kind: 'player'; readonly name: string } {
  return target.kind === 'self' ? { kind: 'self' } : { kind: 'player', name: target.name }
}

/**
 * 버프 본인 결과 `magic:cast`를 짓는다(#229 스펙 §3.4 8단계·§3.11).
 *   - spell_fail → 기존 failed.
 *   - 적용 → buffed{target, effect, extended}. effect는 표 행(`rule.effect`), extended는 시전 방 RPMEXT 여부다.
 * 은둔법 전투 중 거부(`rejected`)는 호출부가 `error{rule_rejected}`로 답하므로 이 빌더의 입력이 아니다.
 */
export function buildBuffCastEvent(
  spellName: string,
  rule: BuffCastRule,
  result: Exclude<BuffCastResult, { readonly kind: 'rejected' }>,
  target: ResolvedBuffTarget,
): MagicCastEvent {
  if (result.kind === 'failed') return { type: 'magic:cast', outcome: 'failed', spellName }
  return {
    type: 'magic:cast',
    outcome: 'buffed',
    spellName,
    target: wireBuffTarget(target),
    effect: rule.effect,
    extended: result.extended,
  }
}

/** 와이어 `magic:buffReceived` — 스키마에서 파생한다. */
type MagicBuffReceivedEvent = Extract<ServerEvent, { type: 'magic:buffReceived' }>

/**
 * 버프 대상 통지 `magic:buffReceived`를 짓는다(#229 스펙 §3.11). 타인 시전의 대상 1명만 받는다. actor `null`은
 * 시전자가 그 수신자에게 투명하다는 뜻이다(D20 — 호출부가 `actorRefFor`로 계산한다). RPMEXT 여부는 싣지 않는다.
 */
export function buildBuffReceivedEvent(
  actor: ActorRef | null,
  spellName: string,
  effect: BuffEffectKind,
): MagicBuffReceivedEvent {
  return { type: 'magic:buffReceived', actor, spellName, effect }
}

/** 와이어 `magic:buffObserved` — 스키마에서 파생한다. */
type MagicBuffObservedEvent = Extract<ServerEvent, { type: 'magic:buffObserved' }>

/**
 * 버프 관찰자 통지 `magic:buffObserved`를 짓는다(#229 스펙 §3.11). 자기 시전은 target self, 타인 시전은
 * player{name}이다. 시전자·대상이 투명하게 보이는 관찰자 거르기는 공용 관찰자 전송이 맡는다.
 */
export function buildBuffObservedEvent(
  actor: ActorRef,
  spellName: string,
  effect: BuffEffectKind,
  target: ResolvedBuffTarget,
): MagicBuffObservedEvent {
  return { type: 'magic:buffObserved', actor, spellName, effect, target: wireBuffTarget(target) }
}
