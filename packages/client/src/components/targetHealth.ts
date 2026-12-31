// 내 공격이 맞은 대상의 남은 체력을 이벤트에서 고른다. 막대를 싣는 이벤트가 늘면 여기만 고친다.
import type { HealthBar, ServerEvent } from 'shared/protocol'

/** 줄 끝에 그릴 막대. 맞지 않았거나 막대를 싣지 않는 이벤트면 null이다. */
export function targetHealthOf(event: ServerEvent): HealthBar | null {
  switch (event.type) {
    case 'combat:attacked':
    case 'combat:pvpAttacked':
    case 'skill:meleeResult':
      return event.targetHealth
    case 'combat:round':
      return event.counter?.targetHealth ?? null
    case 'magic:cast':
      return event.outcome === 'hit' ? event.targetHealth : null
    default:
      return null
  }
}
