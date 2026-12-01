import type { OnCreatureRemoved } from './creatureTick.js'

/**
 * 비사망 소멸 지연 바인딩 슬롯 — world 레이어가 전투 레이어(combat 디렉토리)를 import하지 않고도
 * 나중에 조립된 핸들러(몬스터 원장 폐기)로 `onCreatureRemoved`를 위임하게 한다(#197 스펙 §3.3·D5).
 *
 * ## 왜 슬롯인가
 * wander-out으로 방에서 빠진 몬스터의 데미지 원장은 전투 레이어의 공유 원장 라우터(`ledgers`)가 쥐고 있다.
 * creatureTick이 그 라우터를 직접 부르면 world 레이어가 전투 레이어를 import하게 된다. 그래서 creatureTick은
 * 자기가 소유한 `OnCreatureRemoved` 타입의 훅만 부르고, 원장을 아는 연결 계층(`ws/liveWorldWiring.ts`)이
 * 공격 핸들러·전투 tick·사망 seam과 **같은** `ledgers` 인스턴스로 만든 핸들러를 이 슬롯에 꽂는다.
 * `createWorldRuntime`(creatureTick 포함)은 boot 시점에 만들어지고 핸들러는 `registerWebsocket` 조립
 * 단계에서야 만들어지므로, 슬롯의 `onCreatureRemoved`를 먼저 넘기고 나중에 `bind`한다(`combatTickBinding.ts`
 * 선례).
 *
 * ## 바인딩 전 no-op이 안전한 근거
 * 바인딩 전 구간은 boot부터 `registerWebsocket`까지다. 이 구간에는 플레이어 세션이 없어 활성 방이 없고
 * (creatureTick은 활성 방만 돈다) 공격도 없으므로, 폐기할 원장이 존재하지 않는다. 버려진 호출은 나중에
 * 바인딩된 핸들러로 소급 전달하지 않는다.
 *
 * ## 2회 바인딩 금지 근거
 * 슬롯은 프로세스당 1회 만들고 1회 꽂는다. 두 번째 `bind`는 조립 경로가 중복됐다는 뜻이고, 조용히
 * 덮어쓰면 어느 `ledgers` 인스턴스의 핸들러가 살아 있는지 알 수 없게 된다. 그래서 즉시 throw해 조립
 * 오류를 드러내고 첫 핸들러를 유지한다.
 *
 * ## 참조 안정성
 * `onCreatureRemoved`는 바인딩 전후로 같은 함수 참조다. creatureTick은 생성 시점에 이 참조를 캡처하므로,
 * 참조가 바뀌면 바인딩이 반영되지 않는다.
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
  let bound: OnCreatureRemoved | null = null

  return {
    onCreatureRemoved(creature, room): void {
      bound?.(creature, room)
    },
    bind(handler: OnCreatureRemoved): void {
      if (bound !== null) {
        throw new Error('조립 오류: 비사망 소멸 핸들러가 이미 바인딩됐다(bind는 1회만 허용)')
      }
      bound = handler
    },
  }
}
