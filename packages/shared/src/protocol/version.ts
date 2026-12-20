/**
 * 와이어 프로토콜 버전 — 봉투·payload 계약의 호환성 단일 출처.
 *
 * 계약이 하위 비호환으로 바뀔 때마다 1씩 단조 증가시킨다. 핸드셰이크(system:ready·system:hello)가
 * 이 값을 실어 client·server가 같은 계약 세대를 쓰는지 대조한다.
 *
 * 46 — account-environment-commands: 끝·저장 명령, 작별·저장 완료·설정 결과 이벤트, 설정 키 확장과 설정 목록
 * familyRecall 필드. 병행 토픽과 겹치면 나중에 병합하는 쪽이 develop + 1로 다시 번호를 매긴다(D12).
 */
export const PROTOCOL_VERSION = 46
