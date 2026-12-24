import type { WorldTickSlot } from './worldClock.js'

/**
 * 지연 바인딩 슬롯의 공통 부분 — 월드 런타임을 먼저 만들고, 나중에 조립된 처리기를 꽂는다(#404).
 * `*Binding.ts` 여섯이 이 파일 위에 서고, 각 파일에는 그 슬롯만의 내용을 적는다.
 *
 * ## 왜 지연 바인딩인가
 * 월드 시계와 `createWorldRuntime`은 boot 시점에 만들어진다. 전투와 전송을 아는 처리기는 전송 함수가
 * 생기는 `registerWebsocket` 조립 단계에서야 만들 수 있다. 그래서 슬롯을 먼저 넘기고 처리기가 준비되면
 * `bind`로 꽂는다. world 레이어는 ws·combat 레이어를 import하지 않으므로, 처리기를 아는 쪽이 꽂으러 온다.
 *
 * ## 바인딩 전 no-op이 안전한 근거
 * 바인딩 전 구간은 boot부터 `registerWebsocket`까지다. 이 구간에는 플레이어 세션이 없어 처리할 대상이
 * 없으므로 호출을 버려도 잃는 것이 없다. 버린 호출은 나중에 바인딩된 처리기로 소급 전달하지 않는다.
 *
 * ## 2회 바인딩 금지 근거
 * 슬롯은 프로세스당 1회 만들고 1회 꽂는다. 두 번째 `bind`는 조립 경로가 중복됐다는 뜻이고, 조용히
 * 덮어쓰면 어느 처리기가 살아 있는지 알 수 없다. 그래서 바로 throw해 조립 오류를 드러내고 첫 처리기를
 * 유지한다.
 *
 * ## 참조 안정성
 * `dispatch`와 `slot`은 바인딩 전후로 같은 참조다. 받는 쪽(creatureTick·randomSpawn의 deps, 월드 시계의
 * `register`)이 처음 받은 참조를 보관하므로, 참조가 바뀌면 바인딩이 반영되지 않는다.
 *
 * ## 예외
 * 처리기가 던진 것은 여기서 잡지 않는다. 어디서 막는지는 슬롯마다 다르다.
 */

interface LateBinding<Args extends readonly unknown[]> {
  /** 바인딩 전 no-op, 바인딩 후 처리기에 인자를 그대로 넘긴다. */
  readonly dispatch: (...args: Args) => void
  /** 처리기를 꽂는다. 두 번째 호출은 조립 오류로 throw한다. */
  readonly bind: (handler: (...args: Args) => void) => void
}

/** 지연 바인딩을 만든다. `label`은 조립 오류 글에 들어가는 처리기 이름이다. */
export function createLateBinding<Args extends readonly unknown[]>(
  label: string,
): LateBinding<Args> {
  let bound: ((...args: Args) => void) | null = null

  return {
    dispatch: (...args) => {
      bound?.(...args)
    },
    bind: (handler) => {
      if (bound !== null) {
        throw new Error(`조립 오류: ${label} 핸들러가 이미 바인딩됐다(bind는 1회만 허용)`)
      }
      bound = handler
    },
  }
}

interface TickSlotBinding {
  /** 월드 시계에 넘길 1Hz 슬롯. `run`이 처리기에 tickSec을 그대로 넘긴다. */
  readonly slot: WorldTickSlot
  /** 처리기를 꽂는다. 두 번째 호출은 조립 오류로 throw한다. */
  readonly bind: (handler: (tickSec: number) => void) => void
}

/**
 * 1초 주기 월드 틱 슬롯의 지연 바인딩을 만든다. `name`은 월드 시계가 로그에 남기는 슬롯 이름이다.
 * `run`이 던진 것은 `WorldClock`이 슬롯 단위로 격리한다.
 */
export function createTickSlotBinding(name: string, label: string): TickSlotBinding {
  const { dispatch, bind } = createLateBinding<[tickSec: number]>(label)
  return { slot: { name, intervalSec: 1, run: dispatch }, bind }
}
