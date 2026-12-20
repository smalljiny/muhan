// 근접 전투 `[전투]` 한 줄 요약이 공유하는 세그먼트 어휘와 이음 함수.
// describeEvent.ts(combat:round·combat:attacked·combat:observed)와 describePvpEvent.ts(PvP 세 시점)가
// 같은 어휘를 쓰도록 한 곳에 둔다 — 규칙 설명은 describeEvent.ts 머리말이 담당한다.

// 판정 집계(명중 여부·피해·치명타) — 공격 이벤트들이 공유하는 필드만 본다.
interface AttackJudgement {
  readonly hit: boolean
  readonly damage: number
  readonly critical: boolean
}

// 공격자·관찰자 시점 결과 문구 — 명중이면 피해, 전부 빗맞으면 빗나감.
export function describeAttackOutcome(outcome: AttackJudgement): string {
  if (!outcome.hit) return '빗나감'
  return outcome.critical ? `피해 ${outcome.damage} 치명` : `피해 ${outcome.damage}`
}

// 맞은 쪽 시점 근접 결과 문구 — 명중이면 `피격 <damage>`(치명타면 ` 치명`), 빗맞으면 `피격 빗나감`.
export function describeHitReceived(received: AttackJudgement): string {
  if (!received.hit) return '피격 빗나감'
  return received.critical ? `피격 ${received.damage} 치명` : `피격 ${received.damage}`
}

// 타격 중 하나라도 무기를 떨궜으면 `무기 떨굼`. durabilityHit은 파손 신호가 아니라 쓰지 않는다.
export function describeWeaponDropped(
  attacks: readonly { readonly weaponDropped: boolean }[],
): string | null {
  return attacks.some((attack) => attack.weaponDropped) ? '무기 떨굼' : null
}

// null 조각(해당 사항 없음)을 빼고 separator로 잇는다.
export function joinNonNull(parts: readonly (string | null)[], separator: string): string {
  return parts.filter((part): part is string => part !== null).join(separator)
}

// 세그먼트를 ` · `로 잇는다.
export function joinSegments(segments: readonly (string | null)[]): string {
  return joinNonNull(segments, ' · ')
}
