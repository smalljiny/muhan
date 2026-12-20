# Spec Decisions

- Spec: docs/topics/movement-gate-climb-family/spec.md
- Initial spec lines: 114

## Round 1 — spec-review-261220113644.md

- Early warning: none

| ID | Fix | Disposition | Detail |
|----|-----|-------------|--------|
| F1 | 낙상 사망 이벤트 전송 순서 모순 해소 | accepted | 핸들러가 `sendToCharacter(world:fell{died})`를 먼저 push한 뒤 공용 사망 통지 헬퍼를 실행하고 `undefined`를 반환한다(router.ts:61-63, §3.1·D10) |
| F2 | move.ts의 combatRegistry 계약 명시 | accepted | HP 출처는 `PlayerCombatState.hpCurrent`, 부상은 전투상태를 깎고 `applyVitals`로 되쓴다. `MoveHandlerDeps.fall`은 `ws/moveWiring.ts`에서 합성한다. 엔트리가 없으면 등반 판정 이동만 `error{internal}`(§3.1·D11) |
