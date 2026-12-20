# Spec Decisions

- Spec: docs/topics/info-look-target/spec.md
- Initial spec lines: 121

## Round 1 — spec-review-261220111930.md

- Early warning: none

| ID | Fix | Disposition | Detail |
|----|-----|-------------|--------|
| F1 | 대상 방 해석을 `resolveRoomById`로 정정하고 주입 경로 명시 | accepted | `deps.resolveRoom`은 characterId 기반. `wiring.resolveRoomById`를 `buildGameCommandDeps`→`assembleInfoDeps`로 넘긴다(§3.1) |
| F2 | 시전 deps 목록에서 없는 `resolveRoomItem` 제거 | accepted | `roomTargetResolvers.ts`의 순수 함수 `resolveRoomItem`을 직접 호출(§3.1) |
