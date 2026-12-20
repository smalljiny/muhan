import { z } from 'zod'

/**
 * 단일 타격 서술자의 와이어 형태 — combat:attacked·combat:observed와 PvP 3종(combat:pvpAttacked·
 * combat:pvpReceived·combat:pvpObserved)의 `attacks` 원소가 이 상수 하나를 직접 참조한다(variant 사이의
 * 드리프트 방지). 필드 의미와 서버 AttackDescriptor와의 대응(D11 — specialAttack 제외 6필드)은
 * combat:attacked variant 주석을 따른다.
 *
 * events.ts에서 따로 떼어 둔 이유: pvpEvents.ts가 events.ts를 import하면 events.ts가 pvpEvents.ts를
 * import하는 것과 순환이 되어, 모듈 최상위의 z.array(wireAttackSchema)가 초기화 전 바인딩을 읽을 수
 * 있다. 그래서 이 모듈은 events.ts를 import하지 않고, events.ts가 이 상수를 import해 다시 export한다.
 */
export const wireAttackSchema = z.strictObject({
  hit: z.boolean(),
  damage: z.int(),
  critical: z.boolean(),
  fumble: z.boolean(),
  durabilityHit: z.boolean(),
  weaponDropped: z.boolean(),
})
