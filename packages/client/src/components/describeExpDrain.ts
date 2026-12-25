// 몬스터의 경험치 흡수 문구를 만드는 순수 함수. describeEvent는 위임만 한다.
// - 본인(combat:round): 피격 세그먼트 뒤에 `경험치 <N> 흡수당함`. 원문처럼 0도 알리고, 발동하지 않았으면(null) 생략한다.
// - 방(combat:drainObserved): `<몬스터>이/가 <표적>의 경험치를 갉아먹습니다!`. 조사는 이름의 받침으로 고른다.
import { withJosa } from 'shared/naming'
import type { ServerEvent } from 'shared/protocol'

type Received = Extract<ServerEvent, { type: 'combat:round' }>['received']
type DrainObservedEvent = Extract<ServerEvent, { type: 'combat:drainObserved' }>

export function describeExpDrained(received: Received): string | null {
  if (received?.kind !== 'melee' || received.expDrained === null) return null
  return `경험치 ${received.expDrained} 흡수당함`
}

export function describeDrainObserved(event: DrainObservedEvent): string {
  return `${withJosa(event.creature.name, '이/가')} ${event.target.name}의 경험치를 갉아먹습니다!`
}
