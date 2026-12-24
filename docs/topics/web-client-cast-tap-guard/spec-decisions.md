# Spec Decisions

- Spec: docs/topics/web-client-cast-tap-guard/spec.md
- Initial spec lines: 78

## Round 1 — spec-review-261224210151.md

- Early warning: none

| ID | Fix | Disposition | Detail |
|---|---|---|---|
| R1-1 | §3.1의 차단 조건 모순 해소 | accepted | 줄이 바뀐 시각을 기준에서 빼고, 마지막 누름(보낸 것과 막은 것 모두)의 시각 하나로 연타를 정한다. 줄이 바뀌었는지는 마지막으로 보낸 뒤로 센다 |
