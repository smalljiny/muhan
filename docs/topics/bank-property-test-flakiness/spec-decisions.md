# Spec Decisions

- Spec: docs/topics/bank-property-test-flakiness/spec.md
- Initial spec lines: 185

## Round 1 — spec-review-261221031029.md

- Early warning: none

| ID | Fix | Disposition | Detail |
|----|-----|-------------|--------|
| R1-1 | `fc.assert`의 `numRuns`와 `examples` 관계를 하나로 통일 — 무작위 30회 유지(`numRuns: 30 + examples.length`)를 택하고 Non-goals의 `numRuns` 증가를 확률 완화 목적으로 한정 | accepted | §1.2, §2 목표 2, §3.1, §3.2, §3.3, §4 D1, §5 Non-goals |
