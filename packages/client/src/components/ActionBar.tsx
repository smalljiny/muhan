// 인자 없는 게임 명령 버튼 막대 — `수련`(progress:train)·`소지품`(inventory:list). WsClient를 참조하지 않고
// 콜백 prop 주입만으로 동작한다(RoomPanel 관례). 결과·거부는 이 컴포넌트가 다루지 않는다 — 성공 이벤트는
// 이벤트 로그가, error{rule_rejected}는 오류 배너가 기존 경로로 보인다.
//
// 라벨은 오라클 동사를 그대로 쓴다(D6). `연마`는 오라클에서 학습(study) 별칭이라 레벨업 버튼에 쓰지 않는다.
// 폼 안에 놓여도 제출하지 않도록 버튼은 type="button"이다.

export interface ActionBarProps {
  /** `수련` — 레벨업 명령 송신 콜백(인자 없음). */
  onTrain: () => void
  /** `소지품` — 소지품 조회 명령 송신 콜백(인자 없음). */
  onListInventory: () => void
  /** 미연결 시 조작 차단 — 참이면 두 버튼을 모두 비활성화한다. */
  disabled?: boolean
}

export function ActionBar({ onTrain, onListInventory, disabled }: ActionBarProps) {
  return (
    <div role="group" aria-label="행동">
      <button type="button" disabled={disabled} onClick={() => onTrain()}>
        수련
      </button>{' '}
      <button type="button" disabled={disabled} onClick={() => onListInventory()}>
        소지품
      </button>
    </div>
  )
}
