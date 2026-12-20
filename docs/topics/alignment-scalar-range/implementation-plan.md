# Implementation Plan: alignment-scalar-range

## Overview

`Character.alignment`를 원본과 같은 `-1000..+1000` 성향 스칼라로 바로잡는다(#123). 먼저 shared에 범위 상수를 두고 스키마에 범위를 건다. 스키마를 v8로 올리고, `backfillCharacterV8`이 v7 이하 문서의 성향을 무조건 0으로 되돌린다(D3). 다음으로 생성 인터뷰의 선/악 선택(1|2)을 성향이 아니라 PvP 동의 `chaos`로 저장하고, 웹 클라이언트 `create:alignment` 단계에 원본 동의 안내를 싣는다(D5·D11). 그 위에 라이브 사망 seam의 기여자 적립에 `applyAlignmentDelta`(±1000 클램프)를 더하고(D7 해제), 같은 기여자의 등록 전투상태 `alignment`도 in-place로 맞춘다(D6·D8). 성향 소비처 7곳은 코드를 바꾸지 않는다. known divergence 주석을 걷어내고 원본 임계값 경계 테스트로 실제 값에서의 동작을 고정한 뒤, 기준 문서를 고친다. 와이어 스키마와 `PROTOCOL_VERSION`은 바꾸지 않고(§3.6), `ws/liveWorldWiring.ts`도 바꾸지 않는다(D8). 각 Story는 커밋 하나이고, 단독으로 테스트·타입 검사·lint를 통과한다.

### 스펙 리뷰 노트 반영

- 스펙 §1.3 "Independently revertible" 행의 "(§3.1 D3)"는 §4의 **D3**(기존 1|2 마이그레이션)을 가리키는 것으로 읽는다. 이 계획의 D3 참조는 모두 §4 D3이다.
- `PlayerDeathDeps.combatRegistry`를 `Pick<CombatRegistry, 'get' | 'register'>`로 넓히면 `register`만 가진 기존 단위 테스트 스텁이 타입 검사에서 깨진다. 계획 작성 시점의 스텁은 `ws/assembleDeathSeams.atomicity.test.ts:66`의 `combatRegistry: { register: vi.fn() }` 하나다. 나머지 `assembleDeathSeams*.test.ts`·`healthPulseWiring.test.ts`·`attack.testutil.ts`는 실제 `createCombatRegistry()`를 넘긴다. S4가 이 스텁에 `get`을 더하고, 서버 전체 type-check로 다른 스텁이 남지 않았는지 확인한다.

### 공통 가드 (모든 Story의 Completion Criteria에 포함)

- `git diff --name-only -- packages/server/src/ws/liveWorldWiring.ts`가 빈 출력이고, `wc -l < packages/server/src/ws/liveWorldWiring.ts`가 **779 이하**다(계획 작성 시점 develop `89bce150` 기준 779줄, D8).
- `git diff --name-only -- packages/shared/src/protocol`이 빈 출력이다(와이어 스키마·`PROTOCOL_VERSION` 불변, §3.6).
- `git diff --name-only -- legacy/muhan data/world packages/port`가 빈 출력이고, `git status --porcelain -- legacy/muhan data/world packages/port`도 빈 출력이다.

### 병행 토픽과 겹치는 지점

| 병행 토픽 | 겹치는 파일 | 이 계획의 처리 |
|---|---|---|
| `name-ordinal-euckr-collation` (#137) | `ws/assembleDeathSeams.ts`. 그쪽은 `room.items.push(...drops)`(현재 :306)·`room.items.push(...floorItems)`(현재 :502) 두 줄과 그 주변의 삽입 순서 도우미만 바꾼다. `docs/specs/combat.md` 사망 seam 절도 고칠 수 있다 | S4는 헤더 D7 절(:103-107)과 처리 순서 (2) 줄, `prepareCredits`·`commitCredits`, `DeathSteps`의 `fireCreatureDeath` 유니온, `PlayerDeathDeps.combatRegistry` 타입만 고친다. 두 `room.items.push(...)` 줄과 그 바로 위 주석, 헤더 "drops를 방에 넣는다" 절(:109-124), 처리 순서 (3) 줄(:48), 확정 (1') 절(:163-164)은 건드리지 않는다. S4 Completion Criteria가 이를 diff로 확인한다. 새 테스트는 기존 파일 끝에 독립 `describe`로 넣거나 새 파일에 둔다 |
| `bank-command-wiring` (#275) | 예상 파일 겹침 없음. 그쪽이 `PROTOCOL_VERSION`을 올린다 | 이 토픽은 `PROTOCOL_VERSION`을 올리지 않는다(공통 가드). `liveWorldWiring.ts`를 바꾸지 않는다(D8) |
| 스키마 버전 | `CURRENT_CHARACTER_SCHEMA_VERSION` | S1이 7 → 8로 올린다. 다른 토픽도 이 상수를 올려 나중에 병합되는 쪽이 생기면, 그쪽이 rebase 때 다음 번호(9)로 다시 올리고 자기 backfill 스텝을 그 번호로 옮긴다. 이 토픽이 나중에 병합되면 `backfillCharacterV8`을 다음 빈 번호로 바꾼다(스펙 §3.7) |

## Spec Reference
> Based on: `docs/topics/alignment-scalar-range/spec.md`

## Story List

### [x] Story 1: 성향 범위 상수·스키마 제약·v8 backfill·dev 시드
- **Type**: tdd
- **Goal**: `alignment`를 `ALIGNMENT_MIN..ALIGNMENT_MAX`(-1000..1000)로 제약하고, 스키마 v8에서 v7 이하 문서의 `alignment`를 무조건 0으로 되돌리며, dev 시드 성향을 0으로 바꾼다(목표 1, D1·D2·D3·D4).
- **Tasks**:
  - [x] T1.1 — Write schema range tests for alignment in character.test.ts
    - `packages/shared/src/schema/character.test.ts`: `alignment` `-1000`·`1000`·`0` 통과, `-1001`·`1001`·`1.5` 거부. `ALIGNMENT_MIN === -1000`, `ALIGNMENT_MAX === 1000`.
  - [x] T1.2 — Add ALIGNMENT_MIN/MAX and range-constrain characterSchema.alignment
    - `packages/shared/src/schema/character.ts`에 `export const ALIGNMENT_MIN = -1000`, `export const ALIGNMENT_MAX = 1000`을 두고 `alignment: z.int().min(ALIGNMENT_MIN).max(ALIGNMENT_MAX)`로 바꾼다.
    - `packages/shared/src/schema/index.ts`의 named export 줄(:7)에 두 상수를 더한다(`shared` 루트에서 import 가능해야 한다).
    - 필드 주석(:106-118)에서 "1=선/2=악", "한시적 인코딩", "값 범위 제약을 의도적으로 두지 않는다" 단락을 지우고 "원본 `short alignment`(mstruct.h:176), 생성 시 0(command1.c:217), 몬스터 처치 적립이 ±1000으로 클램프(creature.c:305-309). v7 이하 문서는 backfillCharacterV8이 0으로 되돌린다"로 고친다.
  - [x] T1.3 — Write backfillCharacterV8 tests in characterBackfill.test.ts
    - 새 `describe('backfillCharacterV8')`를 기존 V7 블록 뒤에 둔다: v7 문서 `alignment` 1·2·0 → 0, `schemaVersion` 8. `chaos` 부재는 부재 그대로, `true`는 `true`, `false`는 `false`(D4). 다른 필드 불변. 입력 객체 비변형(동결 입력 또는 깊은 복사 비교). v8 문서(`alignment: -500`)는 같은 참조 그대로 반환. `schemaVersion` 없는 문서도 0·8.
    - 합성 체인: v5 문서(alignment 없음)를 V2→…→V8 순서로 통과시키면 `alignment` 0·`schemaVersion` 8이고 `characterSchema.safeParse`가 성공한다.
    - stepwise 규약: V6·V7이 v8 문서(`alignment: -500`, `schemaVersion: 8`)를 같은 참조로 통과시킨다.
    - `CURRENT_CHARACTER_SCHEMA_VERSION` 블록(:193-195)의 기대값을 8로 바꾼다.
  - [x] T1.4 — Implement backfillCharacterV8 and bump CURRENT_CHARACTER_SCHEMA_VERSION to 8
    - `packages/server/src/repo/characterBackfill.ts`: 진입 가드·출구 스탬프는 리터럴 8(stepwise 규약). `version >= 8`이면 `raw` 그대로, 아니면 `{ ...raw, alignment: 0, schemaVersion: 8 }`. JSDoc에 "무조건 0인 이유"(스펙 §3.1, D3)와 `chaos`를 건드리지 않는 이유(D4)를 적는다.
    - 모듈 헤더의 버전 설명(:4-14)에 v8을 더한다(합성 체인 V8∘V7∘…∘V2). V6 JSDoc의 "v5 문서 중 일부는 이미 1(선)·2(악) 실값" 문장은 사실 기록이라 두되, 그 값이 V8에서 0이 된다는 한 줄을 더한다.
  - [x] T1.5 — Extend characterRepository parse chain to backfillCharacterV8
    - `packages/server/src/repo/characterRepository.ts:66-72`: `backfillCharacterV8(backfillCharacterV7(...))`. JSDoc의 체인 표기(:56)도 V8로 고친다.
  - [x] T1.6 — Write repository integration tests for v7 raw document migration
    - `packages/server/src/repo/characterRepository.test.ts`(기존 `createMongoTestDb` 하네스): v7 raw 문서(`alignment: 2`, `chaos` 없음) 삽입 → `findById`가 `alignment 0`·`schemaVersion 8`·`chaos` 부재. 같은 문서를 flush 경로가 쓰는 저장소 쓰기 메서드로 다시 쓰면 raw 저장 문서의 `schemaVersion`이 8, `alignment`가 0이다.
    - 기존 "v6 문서의 alignment를 보존한다" 류의 체인 단언이 있으면 새 계약(0)으로 고친다.
  - [x] T1.7 — Bump repository-loaded test fixtures from schemaVersion 7 to the current version
    - `world/characterFixtures.testutil.ts:45`, `repo/characterRepository.test.ts:33`, `world/markCharacterDirty.test.ts:32`의 `schemaVersion: 7`을 `CURRENT_CHARACTER_SCHEMA_VERSION`으로 바꾼다(저장소 왕복이 backfill passthrough로 남게 하는 것이 이 픽스처들의 의도다 — 7로 두면 V8이 `alignment: 1`을 0으로 바꿔 왕복 단언이 깨진다). `characterBackfill.test.ts`의 리터럴 7은 stepwise 테스트 입력이라 그대로 둔다.
  - [x] T1.8 — Set DEV_SEED_ALIGNMENT to 0 and update its tests and comments
    - `auth/devSeedCharacter.ts:31-32`를 `DEV_SEED_ALIGNMENT = 0`(원본 생성 중립값)으로 바꾸고 주석을 "원본 생성 시 0(command1.c:217)"으로 고친다. 모듈 머리말(:11-15)의 "#123이 … 바꾸면" 예시는 과거형 사례로 고치거나, 갱신 조건 일반 서술만 남긴다.
    - `auth/devSeedCharacter.test.ts`: 시드 성향 0.
  - [x] T1.9 — Fix other tests that relied on the old schema version or alignment chain
    - 깨지는 테스트는 버전 7 왕복·체인 후 1|2 보존에 기대는 단언만이어야 한다. 그 밖의 실패는 회귀로 보고 원인을 고친다(스펙 §8 검증 게이트).
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/schema/character.test.ts` 통과(범위 경계·상수)
  - [x] `pnpm --filter server exec vitest run src/repo/characterBackfill.test.ts src/repo/characterRepository.test.ts src/auth/devSeedCharacter src/world/markCharacterDirty.test.ts` 통과(V8 무조건 0, chaos 불변, 입력 비변형, v8 passthrough, stepwise, 체인, 실제 MongoDB v7 → v8, dev 시드 0)
  - [x] `grep -n 'CURRENT_CHARACTER_SCHEMA_VERSION = 8' packages/server/src/repo/characterBackfill.ts`가 한 줄을 출력한다
  - [x] `grep -n 'backfillCharacterV8' packages/server/src/repo/characterRepository.ts`가 import와 호출을 출력한다
  - [x] `grep -rn 'schemaVersion: 7' packages/server/src --include='*.ts' --exclude='characterBackfill.test.ts'`가 `characterBackfill.ts` 외의 줄을 출력하지 않는다(픽스처 버전 갱신 확인)
  - [x] `grep -n '한시적 인코딩' packages/shared/src/schema/character.ts`가 exit 1, 출력 없음
  - [x] `pnpm --filter shared test`·`pnpm --filter shared type-check`·`pnpm --filter shared lint` 통과
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드: `git diff --name-only -- packages/server/src/ws/liveWorldWiring.ts` 빈 출력, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 779, `git diff --name-only -- packages/shared/src/protocol` 빈 출력, `git diff --name-only -- legacy/muhan data/world packages/port` 빈 출력, `git status --porcelain -- legacy/muhan data/world packages/port` 빈 출력
- **Done**: 67f5270adb51bf503e3fdb8ca3fec7b5bd94c186
- **Commit**: `feat(server): 성향을 -1000..1000으로 제약하고 v8 backfill로 0으로 되돌린다`
  ```
  shared에 성향 범위 상수를 두고 캐릭터 스키마에 범위를 건다. v7 이하
  문서의 alignment는 생성 선택 코드나 sentinel뿐이라 v8 backfill이 무조건
  0으로 되돌리고 chaos는 건드리지 않는다. dev 시드 성향도 원본 생성
  중립값 0으로 바꾼다.
  ```

### [x] Story 2: 생성 선악 선택을 PvP 동의(`chaos`)로 저장
- **Type**: tdd
- **Goal**: 생성 인터뷰의 선/악 선택(1|2, 응답 계약 불변)을 `chaos`로 옮기고 신규 캐릭터의 `alignment`를 0으로 저장한다(목표 2, D5).
- **Tasks**:
  - [x] T2.1 — Write adapter tests mapping choice 2 to chaos true and 1 to chaos false
    - `auth/firebaseSessionAuthAdapter.test.ts`: 선택 2 → 저장 문서 `alignment 0`·`chaos true`, 선택 1 → `alignment 0`·`chaos false`(키 존재, `false` 명시). 각 저장 문서에 `composeCharacterFlags`를 적용하면 PCHAOS 비트가 선택 2에서만 선다.
    - 기존 테스트 :258-266 "alignment(v6 필수)를 영속한다"의 `persisted?.alignment === 2` 단언을 새 계약으로 바꾼다.
  - [x] T2.2 — Add FSM regression test that the alignment reply domain stays 1|2
    - `ws/fsm/sessionFsm.test.ts`: `create:alignment` 단계에서 `1`·`2`는 `race` 단계로 진행하고 `0`·`3`은 거부(단계 유지). 이미 같은 단언이 있으면 확인만 한다.
  - [x] T2.3 — Store alignment 0 and chaos from the choice in createCharacter
    - `auth/firebaseSessionAuthAdapter.ts:108-113`: `alignment: 0`, `chaos: dto.alignment === 2`. 주석을 "생성 선택은 PCHAOS 동의(command1.c:302-316, 악 F_SET·선 F_CLR)이고 성향 스칼라는 원본처럼 0에서 출발한다(command1.c:217)"로 고친다.
  - [x] T2.4 — Update JSDoc of the choice code in sessionFsm and sessionAuthPort
    - `ws/fsm/sessionFsm.ts:347`의 `createAlignmentSchema` 주석, `CreateCollected.alignment`(:112 부근), `auth/sessionAuthPort.ts:33`의 `alignment(1=선/2=악)` 설명을 "선악 선택 코드(1=선/2=악) — PCHAOS 동의 선택이고 성향 스칼라가 아니다(command1.c:302-316)"로 고친다. 이름·값·promptId는 바꾸지 않는다(D5).
  - [x] T2.5 — Add creation interview to setChaos allowed oracle paths
    - `character/personalityFlags.ts:111-112` `setChaos` 주의 문구에 "생성 인터뷰(create_ply, command1.c:302-316) — 클라이언트가 원본 동의 안내를 보여 준다"를 원본 경로로 더한다. 어댑터는 `setChaos`를 쓰지 않고 문서 리터럴에 `chaos`를 싣는다(신규 문서 생성이라 기존 `Character`가 없다).
  - [x] T2.6 — Extend session auth integration test so choice 2 passes the PvP consent bit
    - `ws/sessionAuthFlow.integration.test.ts` 또는 `auth/sessionAuthAssembly.integration.test.ts` 중 Firebase 어댑터와 실제 저장소로 생성하는 쪽에 케이스를 더한다: 인터뷰 선택 2로 만든 캐릭터를 다시 조회하면 `chaos === true`이고 `composeCharacterFlags` 결과에 PCHAOS(28) 비트가 서서 `checkPvpGate`의 동의 검사(`combat/pvp.ts:146-150`)를 그 캐릭터 쪽에서 막지 않는다. 선택 1은 `chaos === false`이고 동의 검사에서 막힌다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/auth/firebaseSessionAuthAdapter.test.ts src/ws/fsm/sessionFsm.test.ts src/ws/sessionAuthFlow.integration.test.ts src/auth/sessionAuthAssembly.integration.test.ts` 통과(선택 2 → chaos true·성향 0, 선택 1 → chaos false·성향 0, PCHAOS 비트, 응답 계약 1|2 불변)
  - [x] `grep -n "'create:alignment'" packages/server/src/ws/fsm/sessionFsm.ts`가 기존 promptId 줄을 출력한다(D5 — 이름 불변)
  - [x] `grep -n 'alignment: dto.alignment' packages/server/src/auth/firebaseSessionAuthAdapter.ts`가 exit 1, 출력 없음
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드: `git diff --name-only -- packages/server/src/ws/liveWorldWiring.ts` 빈 출력, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 779, `git diff --name-only -- packages/shared/src/protocol` 빈 출력, `git diff --name-only -- legacy/muhan data/world packages/port` 빈 출력, `git status --porcelain -- legacy/muhan data/world packages/port` 빈 출력
- **Done**: c26e0fb3cb9c4820112b258d245ad255790df8ad
- **Commit**: `feat(server): 생성 인터뷰의 선악 선택을 PvP 동의(chaos)로 저장한다`
  ```
  원본 create_ply의 선악 질문은 PCHAOS 동의 선택이다. 악을 고르면
  chaos를 켜고 선을 고르면 false로 저장하며, 성향 스칼라는 원본처럼 0에서
  출발한다. 응답 값 1|2와 promptId는 그대로다.
  ```

### [x] Story 3: 클라이언트 성향 선택 단계의 원본 동의 안내
- **Type**: tdd
- **Goal**: `create:alignment` 프롬프트가 원본 동의 안내(command1.c:302-306)와 정수 응답 형식을 보여 준다(목표 2, D11).
- **Tasks**:
  - [x] T3.1 — Write SessionPrompt test for the create:alignment consent guidance
    - `packages/client/src/components/SessionPrompt.test.tsx`: `promptId: 'create:alignment'`, `kind` 텍스트 입력일 때 스펙 §3.2 인용문 전체가 보이고 `(1=선함, 2=악함)`이 포함된다. 다른 promptId의 안내와 FALLBACK 동작은 기존 단언을 유지한다.
  - [x] T3.2 — Add create:alignment entry to STEP_GUIDANCE
    - `packages/client/src/components/SessionPrompt.tsx:9-14` `STEP_GUIDANCE`에 스펙 §3.2 인용문을 그대로 넣는다("선한 구성원은 … 성향을 고르십시요(1=선함, 2=악함)."). 원문 철자("고르십시요")를 고치지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/components/SessionPrompt.test.tsx` 통과
  - [x] `grep -n "'create:alignment'" packages/client/src/components/SessionPrompt.tsx`가 한 줄을 출력한다
  - [x] `pnpm --filter client test`·`pnpm --filter client type-check`·`pnpm --filter client lint`·`pnpm --filter client build` 통과
  - [x] 공통 가드: `git diff --name-only -- packages/server/src/ws/liveWorldWiring.ts` 빈 출력, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 779, `git diff --name-only -- packages/shared/src/protocol` 빈 출력, `git diff --name-only -- legacy/muhan data/world packages/port` 빈 출력, `git status --porcelain -- legacy/muhan data/world packages/port` 빈 출력
- **Done**: 5f5dc85dc462dc549ce699b2e5a1f66bd4b5dede
- **Commit**: `feat(client): 성향 선택 단계에 원본 PvP 동의 안내를 보여 준다`
  ```
  악을 고르면 다른 악한 구성원과 서로 공격할 수 있게 되므로, 원본 생성
  화면과 같은 동의 안내 문구를 보여 주고 응답 형식(1=선함, 2=악함)을
  덧붙인다.
  ```

### [x] Story 4: 몬스터 처치 성향 적립과 등록 전투상태 반영
- **Type**: tdd
- **Goal**: 라이브 사망 seam이 기여자마다 `alignment = clamp(alignment + alignmentDelta, ±1000)`을 경험치와 같은 적립 문서에 싣고, 등록 전투상태의 `alignment`를 같은 객체에 in-place로 맞춘다(목표 3, D6·D7·D8).
- **Tasks**:
  - [x] T4.1 — Write applyAlignmentDelta table and property tests
    - 새 파일 `packages/server/src/character/alignment.test.ts`: `(0, +200) → 200`, `(950, +100) → 1000`, `(1000, +1) → 1000`, `(-950, -100) → -1000`, `(-1000, -1) → -1000`, `(1000, -200) → 800`, `(0, 0) → 0`이고 `Object.is(applyAlignmentDelta(0, 0), -0)`가 거짓.
    - fast-check: 범위 안 시작값과 ±200 안 델타 열을 fold한 결과가 매 단계 `[-1000, 1000]`이고, 테스트 안에 독립으로 적은 "더한 뒤 상한·하한" 참조 구현과 같다.
  - [x] T4.2 — Implement applyAlignmentDelta in packages/server/src/character/alignment.ts
    - `applyAlignmentDelta(current, delta)` = `Math.min(ALIGNMENT_MAX, Math.max(ALIGNMENT_MIN, current + delta))`. 상수는 `shared`에서 import한다. `-0`이 나오지 않게 한다(`deathDistribution.ts:128` 관례, 필요하면 `0 + …`). 머리말에 원본 순서(creature.c:305-309, 더한 뒤 상·하한)를 적는다.
  - [x] T4.3 — Write death seam tests for alignment accrual and combat state sync
    - `ws/assembleDeathSeams.test.ts` 끝에 독립 `describe('처치 성향 적립')`를 더한다(기존 블록은 고치지 않는다):
      - 몬스터 성향 `-500` 처치 → 기여자 라이브 성향 `+100`, `+1000` → `-200`, `0` → 불변. 시작 `950` + 델타 `+200` → `1000`(클램프). 기여자 2명 모두 같은 델타를 받는다.
      - `markCharacterDirty`에 넘긴 문서의 `alignment`가 적립 값이다.
      - 등록 전투상태가 있는 기여자는 `combatRegistry.get(id)`가 **처치 전과 같은 객체**(`toBe`)이고 그 `alignment`가 적립 값이다. 등록 전투상태가 없는 기여자는 처치 뒤에도 `combatRegistry.get(id)`가 `undefined`다.
    - `ws/assembleDeathSeams.atomicity.test.ts` 끝에 독립 `describe`를 더한다:
      - `register`가 던진 기여자는 경험치·성향 모두 미적용이고 전투상태 `alignment`도 그대로다.
      - `markCharacterDirty`만 던진 기여자는 라이브 성향과 전투상태 성향이 올라 있다.
      - `syncCombatAlignment` 단계가 던지면(스텁 `get`이 던지게 함) `{ step: 'syncCombatAlignment', characterId, creatureInstanceId, roomId }` 로그 1건이 남고, 다음 기여자 적립과 drops 투입·몬스터 제거·원장 폐기가 계속된다.
  - [x] T4.4 — Add get to the register-only combatRegistry stub in atomicity test
    - `ws/assembleDeathSeams.atomicity.test.ts:66`의 `combatRegistry: { register: vi.fn() }`를 `{ get: vi.fn(() => undefined), register: vi.fn() }`로 바꾼다(T4.3의 던지는 `get` 케이스는 이 setup에 옵션을 더해 주입한다).
    - `pnpm --filter server type-check`로 `PlayerDeathDeps`를 직접 만드는 다른 스텁이 남았는지 확인하고, 남았으면 같은 방식으로 `get`을 더한다.
  - [x] T4.5 — Widen PlayerDeathDeps.combatRegistry to Pick of get and register
    - `ws/assembleDeathSeams.ts:240`: `Pick<CombatRegistry, 'get' | 'register'>`. JSDoc에 "몬스터 사망 적립도 같은 인스턴스로 등록 전투상태를 찾는다(D8)"를 더한다. `assembleDeathSeams.test.ts:647-657`의 키 집합 타입 테스트는 키가 바뀌지 않으므로 그대로 통과해야 한다.
  - [x] T4.6 — Add alignment to the credit document in prepareCredits
    - `prepareCredits`(:416-434): `character: { ...live.character, experience: …, alignment: applyAlignmentDelta(live.character.alignment, award.alignmentDelta) }`. `// alignmentDelta는 싣지 않는다(D7 …)` 줄을 지운다.
  - [x] T4.7 — Add isolated syncCombatAlignment step after register in commitCredits
    - `commitCredits`(:444-462): `register`가 성공한 기여자마다 `register` 바로 뒤, `markCharacterDirty` 앞에서 `isolateStep(logError, playerSite, 'syncCombatAlignment', …)`를 부른다. 본문은 `deps.playerDeathDeps.combatRegistry.get(characterId)`가 있으면 그 객체의 `alignment`에 `merged.character.alignment`를 대입하고, 없으면 아무것도 하지 않는다(등록·제거는 진입 래퍼 몫). 새 객체로 교체하거나 `register`를 부르지 않는다(D6).
    - `DeathSteps['fireCreatureDeath']` 유니온에 `'syncCombatAlignment'`를 더하고, 헤더 I5 절의 `step` 목록(:67-68)과 확정 절(:58-61)에 이 단계를 한 줄로 적는다.
  - [x] T4.8 — Rewrite the D7 header section and step (2) of the processing order
    - 헤더 "## alignmentDelta를 적용하지 않는다 (D7)"(:103-107)를 "## 처치 성향을 적립한다 (#123 D6·D7)"로 바꾼다: 경험치와 같은 문서·같은 `register`·같은 `markCharacterDirty`로 확정되어 #197 원자성 규칙을 그대로 받는다는 것, `register` 성공 뒤 등록 전투상태 `alignment`를 in-place로 맞추는 이유(호출자가 쥔 참조의 `nextAttackAt`·`hpCurrent` 갱신 유실 방지, `attack.ts:389`), PvP 처치는 성향을 바꾸지 않는다는 것.
    - 처리 순서 (2)(:47)를 "기여자 경험치·성향을 라이브 레지스트리에 적립하고 …"로 고친다. (3)·"drops를 방에 넣는다" 절·확정 (1')는 건드리지 않는다.
  - [x] T4.9 — Make PlayerCombatState.alignment mutable and list it in the carve-out
    - `combat/playerState.ts:68-69`: `readonly`를 떼고 JSDoc을 "성향 — PALADIN 보정·성향형 선공이 읽는다. 처치 적립이 사망 seam에서 in-place 대입(가변)"으로 고친다. 헤더 가변 carve-out 목록(:12-14)에 `alignment`를 더한다.
    - `toPlayerCombatState` JSDoc(:117-118)과 :151-152 주석의 "v6 required … backfillCharacterV6" 서술을 "required, 범위 -1000..1000(스키마)"로 정리한다.
  - [x] T4.10 — Point deathDistribution accrual comments to this topic
    - `combat/deathDistribution.ts`의 "누적·클램프는 #99" 류 주석(:12·:37·:65·:76·:128)을 "누적·±1000 클램프는 사망 seam(`ws/assembleDeathSeams.ts` `prepareCredits`)이 적용한다"로 고친다. :36-37의 기여자 축(damage>0 vs present) divergence 서술은 그대로 둔다(§5). 계산 코드는 바꾸지 않는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/character/alignment.test.ts src/ws/assembleDeathSeams src/combat/deathDistribution` 통과(표·property·`-0` 없음, 적립·클램프·2명 동일 델타, register 실패 시 둘 다 미적용, markDirty 실패 시 적립 유지, 전투상태 참조 동일성, 미등록 시 등록 안 생김, syncCombatAlignment 격리 로그 1건과 후속 단계 계속)
  - [x] `git diff -U0 -- packages/server/src/ws/assembleDeathSeams.ts | grep -n 'room\.items\.push'`가 exit 1, 출력 없음(#137이 바꾸는 floor push 줄 보존)
  - [x] `grep -c 'room\.items\.push' packages/server/src/ws/assembleDeathSeams.ts`가 `2`를 출력한다
  - [x] `grep -n "Pick<CombatRegistry, 'get' | 'register'>" packages/server/src/ws/assembleDeathSeams.ts`가 한 줄을 출력한다
  - [x] `grep -n 'alignmentDelta는 싣지 않는다' packages/server/src/ws/assembleDeathSeams.ts`가 exit 1, 출력 없음
  - [x] `grep -n 'readonly alignment' packages/server/src/combat/playerState.ts`가 exit 1, 출력 없음
  - [x] `grep -n '#99' packages/server/src/combat/deathDistribution.ts`의 출력에 alignment 누적·클램프 줄이 없다(기여자 축·ledger 스코핑 줄만 남는다) — 리뷰로 확인
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과(넓힌 `combatRegistry` 타입의 남은 스텁이 없음을 type-check로 확인)
  - [x] 공통 가드: `git diff --name-only -- packages/server/src/ws/liveWorldWiring.ts` 빈 출력, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 779, `git diff --name-only -- packages/shared/src/protocol` 빈 출력, `git diff --name-only -- legacy/muhan data/world packages/port` 빈 출력, `git status --porcelain -- legacy/muhan data/world packages/port` 빈 출력
- **Done**: 8b19fe1908a0249082d33d57459ef024dcf9e614
- **Commit**: `feat(server): 몬스터 처치 성향 적립을 켜고 전투상태에 반영한다`
  ```
  기여자마다 -trunc(몬스터 성향/5)를 경험치와 같은 적립 문서에 더하고
  ±1000으로 클램프한다. register가 성공한 기여자는 등록 전투상태의
  alignment를 같은 객체에 대입해 다음 자동 라운드가 바로 새 값을 본다.
  조립 파일은 바꾸지 않고 기존 전투 레지스트리 의존을 get까지 넓힌다.
  ```

### [x] Story 5: 처치 적립이 자동 전투와 선공에 바로 반영되는 통합 테스트
- **Type**: tdd
- **Goal**: 처치 적립 뒤 재조립 없이 같은 전투 등록 상태로 PALADIN 보정과 성향형 선공이 새 성향을 따르는 것을 라이브 월드 통합 테스트로 고정한다(목표 3·4, D6 회귀).
- **Tasks**:
  - [x] T5.1 — Write PALADIN integration test that next auto round uses accrued alignment
    - 새 파일 `packages/server/src/ws/alignmentAccrual.integration.test.ts`. 기존 전투 하네스(`ws/handlers/attack.testutil.ts` 또는 `combat/combatTick.testutil.ts`)로 PALADIN 캐릭터(성향 200, 픽스처)를 세운다. 성향 -500인 몬스터를 처치시키면 라이브 문서 성향이 300이 되고, 처치 전후 `combatRegistry.get(id)`가 같은 객체다. 이어서 공격 명령 재조립(`registerAttack`·`refreshCombatState`) 없이 다음 자동 라운드에서 다른 몬스터를 칠 때 피해가 `n + rng(1,3)` 갈래를 탄다(rng 주입으로 값 고정). 대조로 같은 시나리오에서 처치 전 성향(200)이었다면 `n`이었음을 같은 rng로 단언한다.
  - [x] T5.2 — Write aggro integration test that MEAGGR targets player after accrual
    - 같은 파일에 MEAGGR 몬스터가 있는 방 시나리오를 둔다: 성향 0인 플레이어가 성향 +1000 몬스터 처치로 -200이 된 뒤 다음 tick에서 MEAGGR 몬스터의 선공 후보에 든다. 처치 전(성향 0)에는 후보가 아님을 먼저 단언한다(`combatTick.ts:290-297`이 등록 전투상태 `alignment`를 읽는 경로).
  - [x] T5.3 — Verify non-vacuity by disabling the combat state sync locally
    - 로컬에서 `syncCombatAlignment` 본문을 잠시 비우면 T5.1·T5.2가 실패하는지 확인하고 되돌린다(커밋하지 않음). 결과를 Story 보고서에 적는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/alignmentAccrual.integration.test.ts` 통과(PALADIN +rng 갈래, 같은 전투상태 객체, MEAGGR 후보 전환)
  - [x] 동기화 본문을 비운 로컬 실험에서 두 테스트가 실패했다는 기록이 Story 보고서에 있다
  - [x] `git diff --name-only -- packages/server/src`가 `packages/server/src/ws/alignmentAccrual.integration.test.ts`(와 필요 시 테스트 유틸 `*.testutil.ts`)만 출력한다(프로덕션 코드 무변경)
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드: `git diff --name-only -- packages/server/src/ws/liveWorldWiring.ts` 빈 출력, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 779, `git diff --name-only -- packages/shared/src/protocol` 빈 출력, `git diff --name-only -- legacy/muhan data/world packages/port` 빈 출력, `git status --porcelain -- legacy/muhan data/world packages/port` 빈 출력
- **Done**: d4bfff8d58b70edf508d45d438c02c14e961afd8
- **Commit**: `test(server): 처치 성향 적립이 자동 전투와 선공에 바로 반영됨을 고정한다`
  ```
  PALADIN이 악한 몬스터를 잡아 성향 250을 넘기면 재조립 없이 다음 자동
  라운드 피해가 보정되고, 성향이 -100 이하로 내려간 플레이어를 MEAGGR
  몬스터가 다음 tick에 선공 후보로 고른다.
  ```

### [x] Story 6: 성향 소비처의 known divergence 주석 정리와 경계 테스트
- **Type**: tdd
- **Goal**: 성향 소비처 7곳의 코드를 바꾸지 않고, `[0,2]` 전제의 known divergence 주석을 지우고 원본 임계값 경계 테스트로 실제 값에서의 동작을 고정한다(목표 4, D9·D10).
- **Tasks**:
  - [x] T6.1 — Add boundary tests for study, wear, use-bounce, PALADIN, aggro, and glow
    - 기존 테스트 파일 끝에 독립 `describe('성향 경계(원본 임계값)')`로 더한다:
      - `magic/learning.test.ts`: OGOODO 비법서 `-101` 실패(`alignment`)·`-100` 통과, OEVILO `101` 실패·`100` 통과, 두 플래그 없는 비법서는 `±1000` 통과.
      - `items/flags.test.ts`(`alignmentAllowed`): OGOODO `-51` 거부·`-50` 허용, OEVILO `51` 거부·`50` 허용.
      - `ws/handlers/itemUseCommon.test.ts`(`isAlignmentBounced`): OGOODO `-101` 튕김·`-100` 아님, OEVILO `101` 튕김·`100` 아님.
      - `combat/attackStats.test.ts`: PALADIN `-1 → trunc(n/2)`, `0 → n`, `250 → n`, `251 → n + rng(1,3)`.
      - `combat/aggro.test.ts`: MGAGGR `99` 제외·`100` 후보, MEAGGR `-99` 제외·`-100` 후보.
      - `info/lookCreature.test.ts`: 자신 광채 `-1` red·`0` null·`1` blue, 사람 광채 `-101` null·`-100` blue·`100` blue·`101` null.
    - 코드가 바뀌지 않아 테스트는 처음부터 통과한다. 각 경계마다 해당 비교 연산자를 로컬에서 한 칸 옮기면(예 `< -100` → `<= -100`) 실패하는지 확인하고 되돌린다(커밋하지 않음, 결과를 Story 보고서에 적는다).
  - [x] T6.2 — Fix existing tests that relied on the 1-means-good encoding
    - 1|2를 "선/악"으로 읽던 단언(예: 자신 광채가 `alignment: 1`이라 blue라는 설명·이름)을 실제 스칼라 의미로 고친다. 값 자체가 범위 안이라 통과하는 픽스처(`alignment: 1`/`2`)는 그대로 둔다.
  - [x] T6.3 — Remove known divergence comments in consumer modules
    - `magic/learning.ts:102-110`: known divergence 단락을 지우고 원본 줄 번호를 `magic1.c:305` → `magic1.c:312`로 바로잡는다.
    - `items/flags.ts:96-104`, `ws/handlers/itemUseCommon.ts:205-207`("현 성향 값 범위에서는 발동하지 않는다" 문장), `combat/attackStats.ts:85-95`, `combat/aggro.ts:91-93`의 `[0,2]`·"#123에서 동작" 서술을 지운다. 임계값·코드는 바꾸지 않는다.
  - [x] T6.4 — Rewrite the study.ts note on alignment failure item handling
    - `ws/handlers/study.ts:37·102-107`: "현 값 범위가 `[0,2]`라 … 관측되지 않는다" 문장과 `#123` 추적 주석을 지운다. 성향 실패 시 비법서를 인벤에 남기는 차이가 **이제 관측된다**고 적고, 원본의 바닥 이동·화염 문구(magic1.c:314-316)는 와이어 변경(`item:bounced.action`에 `study` 없음)이 필요한 후속으로 둔다(D9). room owner 서술은 사용 튕김이 `bounceUsedItem`으로 바닥 이동을 이미 한다는 현재 사실에 맞춘다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/magic/learning.test.ts src/items/flags.test.ts src/ws/handlers/itemUseCommon.test.ts src/combat/attackStats.test.ts src/combat/aggro.test.ts src/info/lookCreature.test.ts src/ws/handlers/study` 통과(경계 전부)
  - [x] 연산자 이동 로컬 실험에서 각 경계 테스트가 실패했다는 기록이 Story 보고서에 있다
  - [x] `grep -rnE '\[0,2\]|\[0, 2\]' packages/server/src packages/shared/src --include='*.ts'`가 exit 1, 출력 없음
  - [x] `grep -rn '#123' packages/server/src packages/shared/src --include='*.ts'`가 exit 1, 출력 없음
  - [x] `git diff -- packages/server/src/magic/learning.ts packages/server/src/items/flags.ts packages/server/src/ws/handlers/itemUseCommon.ts packages/server/src/combat/attackStats.ts packages/server/src/combat/aggro.ts packages/server/src/ws/handlers/study.ts`의 변경 줄이 모두 주석 줄이다 — 리뷰로 확인(소비처 코드 불변)
  - [x] `git diff --name-only -- packages/server/src/info/lookCreature.ts`가 빈 출력
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드: `git diff --name-only -- packages/server/src/ws/liveWorldWiring.ts` 빈 출력, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 779, `git diff --name-only -- packages/shared/src/protocol` 빈 출력, `git diff --name-only -- legacy/muhan data/world packages/port` 빈 출력, `git status --porcelain -- legacy/muhan data/world packages/port` 빈 출력
- **Done**: 4610d1380cfc9073a9d240062fbf644c67659a6e
- **Commit**: `test(server): 성향 소비처의 원본 임계값 경계를 실제 값으로 고정한다`
  ```
  연마 ±100, 착용 ±50, 사용 튕김 ±100, PALADIN 0/250, 성향형 선공 ±100,
  봐 광채 경계를 테스트로 고정한다. 성향 값이 [0,2]라 동작하지 않는다던
  주석을 지우고, 연마 성향 실패의 비법서 처리 차이는 후속으로 적는다.
  ```

### [ ] Story 7: 기준 문서의 성향 서술 정정
- **Type**: config
- **Goal**: `docs/specs/`의 성향 값 범위·처치 적립·생성 선택 매핑·known divergence 서술을 구현에 맞춘다(목표 4, 스펙 §3.5).
- **Tasks**:
  - [ ] T7.1 — Update combat.md for PALADIN, aggro, and death seam alignment accrual
    - `combat.md`(:141·155-159·301·714-715·775-777 부근): PALADIN·성향형 선공 known divergence 해제, 사망 seam 처치 성향 적립(클램프, 전투상태 in-place, 원자성), PvP 처치는 성향 불변. 사망 seam 절에서 drops·바닥 순서 문장은 건드리지 않는다(#137).
  - [ ] T7.2 — Update character-flags.md for creation chaos mapping
    - :148 `setChaos` 표에 생성 인터뷰 경로 추가, :254 "생성 인터뷰의 선/악 선택은 `chaos`를 켜지 않는다" 정정(신규만, 기존 캐릭터는 D4로 켜지 않음), :256 E6 미포함 서술 삭제.
  - [ ] T7.3 — Update persistence.md and account-character.md for v8 and the range
    - `persistence.md:47·75`: V8 단계(무조건 0, chaos 불변), 필드 설명(-1000..1000). `account-character.md:40`: 생성 매핑(선택 → chaos, 성향 0), 범위.
  - [ ] T7.4 — Update magic-progression.md, items-equipment.md, and transport-shell.md
    - `magic-progression.md:66`(연마 성향 게이트 동작, 비법서 처리 차이는 후속), `items-equipment.md:90`(착용 게이트 동작), `transport-shell.md:47`(dev 시드 성향 0).
- **Completion Criteria**:
  - [ ] `grep -rnE '\[0,2\]|\[0, 2\]|1=선/2=악' docs/specs`의 남은 줄이 생성 응답 코드(1|2 선택) 설명뿐이다 — 리뷰로 확인
  - [ ] `git diff -- docs/specs/combat.md` 리뷰로 사망 seam 절의 drops·바닥 순서 문장이 바뀌지 않았다(#137 충돌 방지)
  - [ ] `grep -n '#123' docs/specs/combat.md docs/specs/character-flags.md docs/specs/persistence.md docs/specs/magic-progression.md docs/specs/items-equipment.md docs/specs/account-character.md docs/specs/transport-shell.md`가 exit 1, 출력 없음
  - [ ] `git diff --name-only`가 `docs/specs/` 아래 파일만 출력한다
  - [ ] `git diff --name-only -- docs/specs/transport-protocol.md`가 빈 출력(버전 정책 불변)
  - [ ] 공통 가드: `git diff --name-only -- packages/server/src/ws/liveWorldWiring.ts` 빈 출력, `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 779, `git diff --name-only -- packages/shared/src/protocol` 빈 출력, `git diff --name-only -- legacy/muhan data/world packages/port` 빈 출력, `git status --porcelain -- legacy/muhan data/world packages/port` 빈 출력
  - [ ] 최종 확인: `pnpm type-check`·`pnpm lint`·`pnpm test` 통과
- **Commit**: `docs(specs): 성향 스칼라 범위와 처치 적립, 생성 선택 매핑을 반영한다`
  ```
  성향은 -1000..1000 스칼라이고 몬스터 처치만 바꾼다. 생성 선악 선택은
  PvP 동의(chaos)이며 v8 backfill이 기존 성향을 0으로 되돌린다. 연마·
  착용·사용·PALADIN·선공·광채의 known divergence 서술을 지운다.
  ```

## 구현 순서와 의존 관계

| Story | 선행 | 비고 |
|---|---|---|
| S1 범위·v8·dev 시드 | — | `ALIGNMENT_MIN/MAX`를 S4가 쓴다 |
| S2 생성 매핑 | S1 | 신규 문서가 v8·성향 0으로 만들어진다 |
| S3 클라이언트 안내 | — | 서버 Story와 독립. S2 직후에 두어 생성 경로를 한 묶음으로 본다 |
| S4 처치 적립 | S1 | |
| S5 통합 테스트 | S4 | |
| S6 소비처 경계 | S1 | S4와 독립(코드 불변). 픽스처가 S1의 범위 안이어야 한다 |
| S7 문서 | S1~S6 | 코드 이름(`applyAlignmentDelta`·`syncCombatAlignment`·`backfillCharacterV8`)이 확정된 뒤 |

## 위험과 대응

- **v7 픽스처 왕복 깨짐**: 저장소를 거치는 테스트가 `schemaVersion: 7` 픽스처를 쓰면 V8이 `alignment: 1`을 0으로 바꿔 왕복 단언이 깨진다. S1 T1.7이 해당 픽스처를 현재 버전 상수로 올린다. 그 밖에 실제 MongoDB를 거치는 테스트가 깨지면 같은 원인인지 먼저 본다.
- **전투상태 참조 교체 회귀**: 사망 seam에서 전투상태를 새 객체로 `register`하면 호출자의 in-place 갱신이 유실된다(D6). S4는 `toBe` 참조 동일성으로, S5는 재조립 없는 다음 라운드로 고정한다.
- **소비처 테스트의 vacuity**: 코드가 바뀌지 않아 경계 테스트가 처음부터 통과한다. S5·S6은 로컬 변형 실험으로 테스트가 실제로 실패할 수 있음을 확인한다.
- **병행 토픽 텍스트 충돌**: `assembleDeathSeams.ts`는 S4의 diff 기준(floor push 줄 미변경)으로 #137과의 겹침을 hunk 단위로 줄인다. 스키마 버전 번호가 겹치면 나중 병합 쪽이 다시 올린다(위 표).
- **되돌림**: v8로 올라간 문서는 되돌리지 않는다(스펙 §1.3, D3). 되돌린 v7 코드도 범위 안 값이라 parse를 통과한다.
