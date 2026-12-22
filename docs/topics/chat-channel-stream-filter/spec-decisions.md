# Spec Decisions

- Spec: docs/topics/chat-channel-stream-filter/spec.md
- Initial spec lines: 307

## Round 1 — spec-review-261222102407.md

- Early warning: none

| ID | Required Fix | Decision | Change |
|---|---|---|---|
| R1-1 | [B3] 클라이언트에 `zod` 의존성 없음 | accepted | `channelFilterStorage.ts`는 Zod 대신 타입 가드 `isStoredHiddenChannels`로 검증(§3.1 표·저장 절), 새 의존성 없음 |
