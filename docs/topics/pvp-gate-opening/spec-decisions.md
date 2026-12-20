# Spec Decisions

- Spec: docs/topics/pvp-gate-opening/spec.md
- Initial spec lines: 241

## Round 1 — spec-review-261220134450.md

- Early warning: none

| ID | Fix | Disposition | Detail |
|----|-----|-------------|--------|
| B1 | PvP 이벤트 3종의 클라이언트 출력 형식 통일 | accepted | 세 이벤트 모두 기존 `[전투]` 한 줄 요약 형식으로 정하고 이벤트별 예시 표를 §3.8에 두었다. §2 목표 4·§6·§8을 같은 기준으로 고쳤고 원본 문장과의 차이는 의도된 차이로 기록(D17) |
| N1 | 사망 갈래에서 공격자 재조회 실패 시 피해자 사망 처리 보장 | accepted | §3.5 4단계를 쿨다운 → 공격자 재조회 → notifyPlayerDeath로 나누고 공격자 쪽 실패를 격리(D18) |
| - | #199 병합 반영 | accepted | §1.3·§3.7·D15·D16·§7을 PR #306 병합 사실에 맞게 갱신 |
