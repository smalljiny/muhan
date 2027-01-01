# Spec Decisions

- Spec: docs/topics/essential-admin-commands/spec.md
- Initial spec lines: 141

## Round 1 — spec-review-270101220337.md

- Early warning: none

| ID | Fix | Disposition | Detail |
|---|---|---|---|
| R1-1 | [B1] 이미 막힌 계정에 다시 쳤을 때의 동작을 하나로 통일 | accepted | 남은 접속이 있으면 끊고 성공으로, 없으면 거부로 답한다(§3.5) |
| R1-2 | [B2] `*제한`의 잘못된 인자를 전하고 판정하는 방법 명시 | accepted | 앞부분을 공백으로 나눈 `args`를 그대로 보내고 서버가 수와 둘째 단어를 본다(§3.1, §3.5) |
