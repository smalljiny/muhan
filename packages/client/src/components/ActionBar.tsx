// 인자 없는 게임 명령 버튼 막대 — `수련`(progress:train)·`소지품`(inventory:list)·`도망`(combat:flee)·
// `숨어`(world:hide)·`잠력격발`(combat:upDmg). WsClient를 참조하지 않고 콜백 prop 주입만으로 동작한다(RoomPanel 관례). 결과·거부는
// 이 컴포넌트가 다루지 않는다 — 성공 이벤트는 이벤트 로그가, error{rule_rejected}는 오류 배너가 기존 경로로
// 보인다.
//
// 라벨은 오라클 동사를 그대로 쓴다(D6). `연마`는 오라클에서 학습(study) 별칭이라 레벨업 버튼에 쓰지 않는다.
// 폼 안에 놓여도 제출하지 않도록 버튼은 type="button"이다.
//
// `도망`은 전투 여부와 무관하게 항상 보인다(OQ1 기본값). 클라이언트는 전투 상태를 정확히 알지 못하므로
// 판정은 서버가 맡고, 비전투 중 누르면 서버의 error{rule_rejected}가 오류 배너로 보인다.
//
// `숨어`는 `도망` 뒤에 두고 disabled를 공유한다. 성공률·대기 판정은 서버가 맡아 결과는 world:hid 문장이 이벤트
// 로그에, 대기 중 거부는 error{rule_rejected}가 오류 배너에 보인다.
//
// `잠력격발`은 `숨어` 뒤에 클래스와 무관하게 항상 두고 disabled를 공유한다(숨어 선례). 무적·초인 자격, 사용 중,
// 대기 거부는 서버가 error{rule_rejected}로 알리고, 결과·관찰·만료는 combat:upDmg* 문장이 로그에 보인다.
// onUpDmg는 선택 prop이다 — 넘기지 않으면 버튼은 그려지되 눌러도 아무것도 보내지 않는다(기존 호출부 보존).

export interface ActionBarProps {
  /** `수련` — 레벨업 명령 송신 콜백(인자 없음). */
  onTrain: () => void
  /** `소지품` — 소지품 조회 명령 송신 콜백(인자 없음). */
  onListInventory: () => void
  /** `도망` — 도망 명령 송신 콜백(인자 없음). */
  onFlee: () => void
  /** `숨어` — 숨어 명령 송신 콜백(인자 없음). */
  onHide: () => void
  /** `잠력격발` — 잠력격발 명령 송신 콜백(인자 없음). */
  onUpDmg?: () => void
  /** 미연결 시 조작 차단 — 참이면 모든 버튼을 비활성화한다. */
  disabled?: boolean
}

export function ActionBar({
  onTrain,
  onListInventory,
  onFlee,
  onHide,
  onUpDmg,
  disabled,
}: ActionBarProps) {
  return (
    <div role="group" aria-label="행동">
      <button type="button" disabled={disabled} onClick={() => onTrain()}>
        수련
      </button>{' '}
      <button type="button" disabled={disabled} onClick={() => onListInventory()}>
        소지품
      </button>{' '}
      <button type="button" disabled={disabled} onClick={() => onFlee()}>
        도망
      </button>{' '}
      <button type="button" disabled={disabled} onClick={() => onHide()}>
        숨어
      </button>{' '}
      <button type="button" disabled={disabled} onClick={() => onUpDmg?.()}>
        잠력격발
      </button>
    </div>
  )
}
