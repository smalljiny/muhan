// 이벤트 로그 한 행의 표시 문자열을 만드는 순수 함수.
// world:room은 방 스냅샷 전체가 실려 직렬화 비용·가독성이 모두 나쁘므로 `<방 이름> (#<roomId>)` 한 줄로
// 요약하고(직렬화하지 않는다), 그 밖의 타입은 원시 JSON을 그대로 돌려준다.
//
// combat:round도 직렬화하지 않고 `[전투] <몬스터 이름>` 뒤에 ` · `로 세그먼트를 이어 한 줄로 요약한다.
// 세그먼트 순서는 피격 → 반격 → 처치 → 사망이며, 해당 사항이 없는 세그먼트는 생략한다.
// - received: 근접 명중 `피격 <damage>`(치명타면 `피격 <damage> 치명`), 근접 빗맞음 `피격 빗나감`,
//   시전 `주문 <damage>`, null이면 생략. 몬스터의 근접 실수(fumble)는 빗맞음이므로 `피격 빗나감`으로 쓴다.
// - counter: 명중 `반격 <damage>`, 실수(fumble) `반격 불발`, 빗맞음 `반격 빗나감`, null이면 생략.
// - monsterDied면 `처치`, youDied면 `사망`.
// 방의 몬스터 목록은 이 이벤트로 고치지 않는다 — 방 상태의 출처는 world:room 스냅샷뿐이다(D12).
//
// combat:observed(같은 방 다른 플레이어의 공격 관찰)도 직렬화하지 않고 `[전투] <공격자> → <대상>` 뒤에
// ` · `로 세그먼트를 이어 한 줄로 요약한다. 세그먼트 순서는 결과 → 무기 떨굼 → 처치다.
// - 결과: 명중이면 `피해 <damage>`(치명타면 `피해 <damage> 치명`), 전부 빗맞음이면 `빗나감`.
// - 타격(attacks) 중 하나라도 weaponDropped면 `무기 떨굼`. durabilityHit은 파손 신호가 아니라 쓰지 않는다.
// - died면 `처치`.
// 이 요약도 방 상태는 고치지 않는다 — 처치된 몬스터는 뒤이어 오는 world:room 스냅샷이 빼낸다(D12).
import type { ServerEvent } from 'shared/protocol'

type CombatRoundEvent = Extract<ServerEvent, { type: 'combat:round' }>
type CombatObservedEvent = Extract<ServerEvent, { type: 'combat:observed' }>

export function describeEvent(event: ServerEvent): string {
  if (event.type === 'world:room') {
    return `${event.name} (#${event.roomId})`
  }
  if (event.type === 'combat:round') {
    return describeCombatRound(event)
  }
  if (event.type === 'combat:observed') {
    return describeCombatObserved(event)
  }
  return JSON.stringify(event)
}

function describeCombatRound(event: CombatRoundEvent): string {
  const segments = [
    `[전투] ${event.creatureName}`,
    describeReceived(event.received),
    describeCounter(event.counter),
    event.monsterDied ? '처치' : null,
    event.youDied ? '사망' : null,
  ]
  return joinSegments(segments)
}

function describeReceived(received: CombatRoundEvent['received']): string | null {
  if (received === null) return null
  if (received.kind === 'cast') return `주문 ${received.damage}`
  if (!received.hit) return '피격 빗나감'
  return received.critical ? `피격 ${received.damage} 치명` : `피격 ${received.damage}`
}

function describeCounter(counter: CombatRoundEvent['counter']): string | null {
  if (counter === null) return null
  if (counter.fumble) return '반격 불발'
  if (!counter.hit) return '반격 빗나감'
  return `반격 ${counter.damage}`
}

function describeCombatObserved(event: CombatObservedEvent): string {
  const segments = [
    `[전투] ${event.attacker.name} → ${event.targetName}`,
    describeObservedOutcome(event),
    event.attacks.some((attack) => attack.weaponDropped) ? '무기 떨굼' : null,
    event.died ? '처치' : null,
  ]
  return joinSegments(segments)
}

function describeObservedOutcome(event: CombatObservedEvent): string {
  if (!event.hit) return '빗나감'
  return event.critical ? `피해 ${event.damage} 치명` : `피해 ${event.damage}`
}

// null 세그먼트(해당 사항 없음)를 빼고 ` · `로 잇는다.
function joinSegments(segments: readonly (string | null)[]): string {
  return segments.filter((segment): segment is string => segment !== null).join(' · ')
}
