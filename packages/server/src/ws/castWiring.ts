import type { AttackHandlerDeps } from './handlers/attack.js'
import type { CastHandlerDeps } from './handlers/cast.js'

/**
 * progress:cast 의존을 조립한다(스펙 §3.3 조립·불변식 #3).
 *
 * 신규 원재료는 없다 — 사망 seam·원장(ledgers)·오프너 수집기(openerAwards)·전투 레지스트리·방 송신기·
 * 리졸버·rng·시계를 `attackDeps`의 **같은 인스턴스**로 싣는다. 새로 만들면 근접과 주문의 원장·적대 누적과
 * 처치 기여자 수집이 갈려, 다른 플레이어가 근접으로 때린 몬스터를 주문으로 처치할 때 보상이 어긋난다.
 * 얕은 복사본을 돌려주는 것은 두 산출물 필드가 각자 확장될 여지를 남기기 위해서다(seam 참조는 동일).
 */
export function createCastDeps(attackDeps: AttackHandlerDeps): CastHandlerDeps {
  return { ...attackDeps }
}
