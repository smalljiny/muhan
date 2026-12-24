import type { OnCreatureRemoved } from './creatureTick.js'
import { createLateBinding } from './lateBinding.js'

/**
 * 비사망 소멸 지연 바인딩 슬롯 — creatureTick이 부르는 `onCreatureRemoved`를 나중에 조립된 핸들러(몬스터
 * 원장 폐기)로 위임한다(#197 스펙 §3.3·D5). 공통 계약(1회 바인딩·참조 안정성 등)은 `lateBinding.ts`에 있다.
 *
 * ## 왜 슬롯인가
 * wander-out으로 방에서 빠진 몬스터의 데미지 원장은 전투 레이어의 공유 원장 라우터(`ledgers`)가 쥐고 있다.
 * creatureTick이 그 라우터를 직접 부르면 world 레이어가 전투 레이어를 import하게 된다. 그래서 creatureTick은
 * 자기가 소유한 `OnCreatureRemoved` 타입의 훅만 부르고, 원장을 아는 연결 계층(`ws/liveWorldWiring.ts`)이
 * 공격 핸들러·전투 tick·사망 seam과 **같은** `ledgers` 인스턴스로 만든 핸들러를 이 슬롯에 꽂는다.
 *
 * ## 바인딩 전에 버려도 되는 까닭
 * 플레이어 세션이 없어 활성 방이 없고(creatureTick은 활성 방만 돈다) 공격도 없으므로, 폐기할 원장이
 * 존재하지 않는다.
 *
 * 예외 격리는 슬롯이 하지 않는다 — 바인딩된 핸들러가 스스로 삼키고 로그를 남긴다(#197 스펙 §3.3 결정).
 */
export interface CreatureRemovedBinding {
  /** creatureTick deps에 넘길 통지. 바인딩 전 no-op, 바인딩 후 핸들러에 그대로 위임한다. */
  readonly onCreatureRemoved: OnCreatureRemoved
  /** 실 핸들러를 꽂는다. 두 번째 호출은 조립 오류로 throw한다. */
  bind(handler: OnCreatureRemoved): void
}

export function createCreatureRemovedBinding(): CreatureRemovedBinding {
  const { dispatch, bind } = createLateBinding<Parameters<OnCreatureRemoved>>('비사망 소멸')
  return { onCreatureRemoved: dispatch, bind }
}
