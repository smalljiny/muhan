# Spec Decisions

- Spec: docs/topics/post-office-mail/spec.md
- Initial spec lines: 316

## Round 1 — spec-review-261221102449.md

- Early warning: none

| ID | Fix | Disposition | Detail |
|----|-----|-------------|--------|
| R1-1 | B1 `mail:letters` 상한(1~20통)과 경쟁으로 21통 허용·상한 없는 읽기가 충돌 | accepted | 보내기 판정 상한 `MAILBOX_MAX_LETTERS`(20)와 읽기 한도 `MAILBOX_READ_LIMIT`(40)를 나눈다. `listForRecipient`는 보낸 시각 오름차순 최대 40통, `mail:letters` 스키마는 1~40통. 경쟁으로 넘친 편지도 읽을 수 있고 아웃바운드 상한 안에 든다(§3.2·§3.3·D3) |
| N-1 | `findActiveByName` 필터 | accepted | `findByAccount`처럼 `status: { $ne: 'deleted' }`로 구버전 문서를 포함한다 |
| N-2 | 금지 문자 제거 헬퍼 부재 | accepted | shared `chatText.ts`에 앞뒤 공백을 보존하고 금지 문자만 지우는 `stripForbiddenChatChars`를 새로 둔다(§3.6) |
| N-3 | `sessionFsm.ts` 경로 | accepted | §1.1.2를 `fsm/sessionFsm.ts`로 고친다 |

## Round 2 — spec-review-261221102723.md

- Early warning: none

| ID | Fix | Disposition | Detail |
|----|-----|-------------|--------|
| R2-1 | B1 `findActiveByName`의 `status` 기준이 §3.1(`$ne: 'deleted'`)과 D14·§3.10(`'active'`만)에서 다름 | accepted | D14·§3.10을 `status: { $ne: 'deleted' }`(구버전 문서 포함, `findByAccount`와 같음)로 통일한다. 대문자화는 `findActiveByName` 안에서 하는 것으로 §3.3을 맞춘다 |
| N-1 | §3.1 shared 행에 `chatText.ts` 누락 | accepted | `protocol/chatText.ts`(`stripForbiddenChatChars` 추가)를 shared 행에 더한다 |
| N-2 | `findActiveByName` 주입 경로 | accepted | OQ로 남겨 계획 단계에서 `mailStore` 묶음에 이름 조회 함수를 함께 넣는 형태로 확정한다 |
