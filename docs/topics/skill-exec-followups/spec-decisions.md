# Spec Decisions

- Spec: docs/topics/skill-exec-followups/spec.md
- Initial spec lines: 98

## Round 1 — spec-review-261223204117.md

- Early warning: none

| ID | Fix | Disposition | Detail |
|---|---|---|---|
| R1-1 | [B2] `skillAttacker`와 규칙 모듈 import의 처리 방침을 정한다 | accepted | `skillExecCommon.ts`에 두고, 금지 대상을 `ws/handlers/meleeSkill*.ts`로 한정했다(§3.1, D6) |
