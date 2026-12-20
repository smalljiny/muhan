// PvP 공격·피격·관찰 이벤트(combat:pvpAttacked·combat:pvpReceived·combat:pvpObserved)의 `[전투]` 한 줄 요약
// (pvp-gate-opening 스펙 §3.8 표, D17). 원본 문장은 쓰지 않고 기존 근접 전투 요약의 세그먼트 어휘만 쓴다.
// - 공격자: `[전투] 당신 → <대상>` · 결과 · 무기 떨굼 · 실수 · 처치 (combat:attacked 규칙)
// - 피해자: `[전투] <공격자> → 당신` · 피격 결과 · 무기 떨굼 · 사망. 공격자가 null(투명)이면 `누군가`.
//   `실수`는 본인 정보가 아니라 두지 않고, `무기 떨굼`은 공격자의 무기가 떨어졌다는 뜻이다.
// - 관찰자: `[전투] <공격자> → <대상>` · 결과 · 무기 떨굼 · 처치 (combat:observed 규칙)
// 세 이벤트 모두 방 상태를 고치지 않는다 — 피해자 퇴장은 뒤이어 오는 presence·world:room이 반영한다.
import type { ServerEvent } from 'shared/protocol'
import {
  describeAttackOutcome,
  describeHitReceived,
  describeWeaponDropped,
  joinSegments,
} from './combatSegments'

/** PvP 이벤트면 요약 한 줄, 아니면 undefined. */
export function describePvpEvent(event: ServerEvent): string | undefined {
  if (event.type === 'combat:pvpAttacked') {
    return joinSegments([
      `[전투] 당신 → ${event.target.name}`,
      describeAttackOutcome(event),
      describeWeaponDropped(event.attacks),
      event.fumble ? '실수' : null,
      event.died ? '처치' : null,
    ])
  }
  if (event.type === 'combat:pvpReceived') {
    return joinSegments([
      `[전투] ${event.attacker?.name ?? '누군가'} → 당신`,
      describeHitReceived(event),
      describeWeaponDropped(event.attacks),
      event.died ? '사망' : null,
    ])
  }
  if (event.type === 'combat:pvpObserved') {
    return joinSegments([
      `[전투] ${event.attacker.name} → ${event.target.name}`,
      describeAttackOutcome(event),
      describeWeaponDropped(event.attacks),
      event.died ? '처치' : null,
    ])
  }
  return undefined
}
