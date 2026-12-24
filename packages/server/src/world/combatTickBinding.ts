import type { OnCombatTick } from './creatureTick.js'
import { createLateBinding } from './lateBinding.js'

/**
 * 전투 tick 지연 바인딩 슬롯 — creatureTick이 부르는 `onCombatTick`을 나중에 조립된 전투 핸들러로
 * 위임한다. 핸들러는 `ws/tickHandlerWiring.ts`가 꽂는다. 공통 계약(1회 바인딩·참조 안정성 등)은
 * `lateBinding.ts`에 있다.
 *
 * world 레이어는 전투 레이어(combat 디렉토리)를 import하지 않으므로 이 파일은 `world/creatureTick.ts`가
 * 소유한 `OnCombatTick` 타입만 쓴다.
 *
 * 바인딩 전에는 플레이어 세션이 없어 전투 대상이 없다. 이때의 디스패치를 버려도 잃는 라운드가 없다.
 *
 * 예외 격리는 슬롯이 하지 않는다 — 바인딩된 핸들러가 스스로 삼키고 로그를 남긴 뒤 그 몬스터만 건너뛴다
 * (`ws/tickHandlerWiring.ts`).
 */
export interface CombatTickBinding {
  /** creatureTick deps에 넘길 디스패치. 바인딩 전 no-op, 바인딩 후 핸들러에 그대로 위임한다. */
  readonly onCombatTick: OnCombatTick
  /** 실 전투 핸들러를 꽂는다. 두 번째 호출은 조립 오류로 throw한다. */
  bind(handler: OnCombatTick): void
}

export function createCombatTickBinding(): CombatTickBinding {
  const { dispatch, bind } = createLateBinding<Parameters<OnCombatTick>>('전투 tick')
  return { onCombatTick: dispatch, bind }
}
