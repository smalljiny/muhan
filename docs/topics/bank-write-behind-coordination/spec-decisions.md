# Spec Decisions

- Spec: docs/topics/bank-write-behind-coordination/spec.md
- Initial spec lines: 218

## Round 1 — spec-review-261220134205.md

- Early warning: none

| ID | Fix | Disposition | Detail |
|----|-----|-------------|--------|
| B1 | floor 판정과 보류 스냅샷·release·출금 abort 모순 해소 | accepted | floor를 open 시점의 키별 `checkedOutSeq`로 바꿔 큐 경로의 옛 엔트리만 막고 registry 보류 스냅샷은 해제 뒤 영속되게 했다. 큐 활동 0이면 floor 미생성, 활동 0 도달 시 `acceptedSeq` 정리와 같은 지점에서 제거(§3.2·§3.3 출금 5·D7·D8) |
| N1 | 입금 예약과 openFence 실패 순서 | accepted | 한 동기 블록에서 라이브 판정 → openFence → 예약 순서, 이후 단계는 try/finally로 abort·release 보장(§3.3·D17) |
| N2 | openFence 부분 등록 방지 | accepted | `FenceKey = { collection, id }`, 동기 함수, 전 키 사전 검증 뒤 일괄 등록(§3.2·D16) |
