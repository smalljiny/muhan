import type { CreatureInstance } from 'shared'
import type { DamageLedger } from './enmity.js'
import { createDamageLedger, removeEnemy } from './enmity.js'

/**
 * creatureLedgers.ts — 몬스터(defender)별 데미지 원장 라우터.
 *
 * ## 왜 필요한가
 * `DamageLedger`(enmity.ts)는 `Map<attackerId, number>`라 **defender를 키에 담지 않는다**.
 * `resolveAttack`이 모든 몬스터 defender에 대해 하나의 원장에 누적하면, 플레이어가 몬스터 B에 준
 * 데미지가 attackerId 단일 키로 합산돼 몬스터 A 사망 보상(exp·alignment·groupkill)을 부풀린다.
 * `distributeCreatureDeath`(deathDistribution.ts)는 건네받은 원장을 "이 몬스터에 가해진 데미지"로
 * **검증 없이 신뢰**하므로, 원장을 몬스터별로 갈라 주는 책임은 호출자에게 있다. 이 모듈이 그
 * 라우터다 — 라이브 연결은 단일 원장 대신 이 객체를 쥐고 `for(defender.instanceId)`로 얻은 원장에
 * 누적하고, 같은 원장을 사망 분배에 넘긴다.
 *
 * 원장 타입 자체를 defender-scoped(`Map<defenderId, Map<attackerId, number>>` 등)로 바꾸는 것은
 * enmity.ts·resolveAttack·combatTick에 파급되는 인프라 변경이라 여기 범위 밖이다(#99). 이 모듈은
 * `DamageLedger` 타입을 그대로 두고 바깥에서 라우팅만 한다.
 *
 * 팩토리가 Map을 클로저로 소유하며 전역 싱글턴을 조회하지 않는다(createDamageLedger·
 * createCombatRegistry 선례) — 인스턴스 간 상태를 공유하지 않아 테스트마다 격리된다.
 */
export interface CreatureLedgers {
  /** instanceId의 원장을 돌려준다. 없으면 만들어 캐시한다(같은 id에는 항상 같은 참조). */
  for(instanceId: string): DamageLedger
  /** 죽은 몬스터의 원장을 버린다. 이후 같은 id로 for()를 부르면 빈 원장이다. */
  discard(instanceId: string): void
  /**
   * 몬스터 원장에서 공격자 항목 하나를 지운다(오라클 `del_enm_crt`가 etag를 free하며 누적 피해도 함께
   * 사라지는 것에 대응). 원장이 없으면 아무것도 하지 않고 **새로 만들지 않는다** — `for()`를 경유하면 빈
   * 원장이 캐시돼 누수가 된다. 항목을 지워 원장이 비면 라우터에서 그 원장도 지운다(#197 D8). 적 목록
   * (`enemies`)은 건드리지 않는다 — 적 목록과 짝으로 지우는 호출자는 아래 `forgetEnemy`를 쓴다.
   *
   * ⚠ 빈 원장을 지워도 안전한 전제: `for()`로 얻은 원장 참조를 `forget` 이후까지 쥐고 누적하는 호출자가
   * 없어야 한다. 쥐고 있으면 그 참조에 쌓은 피해가 라우터에서 떨어진 고아 Map에 남아 사망 분배에서
   * 빠진다. 지금은 성립한다 — `combatTick`은 라운드마다 `ledgers.for(...)`를 다시 부르고, 공격 핸들러도
   * 호출마다 다시 얻는다. 라운드 안에서도 플레이어 사망 seam은 그 라운드의 마지막 누적 뒤에 실행된다(시전
   * 치사는 라운드를 즉시 끝내고, 근접 치사는 end-of-round 판정이다).
   */
  forget(instanceId: string, attackerId: string): void
  /**
   * 조회 전용 — 수명 검증용이며 원장을 만들지 않는다. `for()`는 없으면 만들어 캐시하므로 "원장이
   * 라우터에 남았는가"를 `for()`로 확인하면 확인 행위 자체가 원장을 남긴다.
   */
  has(instanceId: string): boolean
  /**
   * 조회 전용 — 지금 남아 있는 원장의 수다. 서버 상태 기록이 읽는다. 이 수가 늘기만 하면 원장을 지우는
   * 길이 빠진 것일 수 있다. 어느 몬스터의 원장인지(목록)는 내보이지 않는다.
   */
  count(): number
}

/** 몬스터별 원장 라우터를 만든다. 반환 객체가 Map을 클로저로 소유한다(전역 싱글턴 미조회). */
export function createCreatureLedgers(): CreatureLedgers {
  const ledgers = new Map<string, DamageLedger>()

  return {
    for(instanceId) {
      // 캐시된 참조를 그대로 돌려줘야 누적이 유지된다 — 매번 새 Map을 만들면 직전 라운드
      // 데미지가 사라져 사망 분배에서 기여자가 통째로 빠진다.
      const existing = ledgers.get(instanceId)
      if (existing !== undefined) return existing

      const created = createDamageLedger()
      ledgers.set(instanceId, created)
      return created
    },
    discard(instanceId) {
      // 몬스터 사망 시 해제한다. instanceId는 방별 monotonic 발급이라 재사용되지 않지만, 버리지
      // 않으면 죽은 몬스터 원장이 프로세스 수명 내내 쌓여 누수가 된다(스폰이 반복되는 월드 틱에서
      // 단조 증가). 삭제 후 같은 id를 다시 조회하면 빈 원장이 새로 만들어진다.
      //
      // 호출자는 둘이다 — 몬스터 사망 seam(`fireCreatureDeath`)과 비사망 소멸 훅이다. 배회로 방을 떠나는
      // 몬스터(`world/creatureTick.ts`의 wanderOut splice)는 사망 seam을 타지 않으므로, creatureTick의
      // `onCreatureRemoved` 훅 → 지연 바인딩 슬롯(`world/creatureRemovedBinding.ts`) → `ws/enmityLifecycleWiring.ts`의
      // `createCreatureRemovedHandler`가 같은 라우터 인스턴스로 이 함수를 부른다. `world/`가 `combat/`을 import하지 않는 규약 때문에
      // creatureTick이 직접 부르지 않고 슬롯을 거친다. 방에서 몬스터를 빼는 새 경로가 생기면 같은 훅을 불러야 한다.
      ledgers.delete(instanceId)
    },
    forget(instanceId, attackerId) {
      // get으로만 조회한다 — for()는 없으면 만들어 캐시하므로 "지우러 와서 남기는" 누수가 된다(#197 D8).
      const ledger = ledgers.get(instanceId)
      if (ledger === undefined) return
      ledger.delete(attackerId)
      // 비운 원장은 라우터에서도 지운다. 다음 for()가 새로 만들므로 누적 동작은 같다.
      if (ledger.size === 0) ledgers.delete(instanceId)
    },
    has(instanceId) {
      return ledgers.has(instanceId)
    },
    count() {
      return ledgers.size
    },
  }
}

/**
 * 몬스터 하나에서 캐릭터의 적 항목과 원장 항목을 **짝으로** 지운다 — 오라클 `del_enm_crt`(etag를 free해
 * 적 등록과 누적 피해가 함께 사라진다)에 대응한다.
 *
 * 짝 규칙을 호출 지점마다 다시 적지 않도록 한 곳에 둔다. 한쪽만 지우면 조용히 틀린 상태가 남는다 —
 * 적 목록만 지우면 재교전 때 예전 누적 피해가 보상에 합산되고, 원장만 지우면 몬스터는 계속
 * 적으로 기억하는데 기여 기록이 없다. 적이 아니던 몬스터에 불러도 안전하다(`removeEnemy`는 no-op이고
 * `forget`은 원장을 만들지 않는다).
 */
export function forgetEnemy(
  ledgers: Pick<CreatureLedgers, 'forget'>,
  creature: CreatureInstance,
  characterId: string,
): void {
  removeEnemy(creature, characterId)
  ledgers.forget(creature.instanceId, characterId)
}
