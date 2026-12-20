# Implementation Plan: bank-property-test-flakiness

## Overview

real replset 위 은행 property 테스트 두 개(`packages/server/src/bank/bankGoldCoordinator.property.test.ts`, `packages/server/src/bank/bankVault.property.test.ts`)의 CI 간헐 실패(이슈 #323)를 테스트 쪽에서 고친다. 두 실패 모두 `fc.assert`가 30회 전부 불변식을 통과한 뒤, 실행 전체 누적 비-vacuity 카운터(`uncertainCommit`·`vaultFull`)가 확률적으로 0이 되어 났다. 이 계획은 (1) `FC_SEED` 해석 헬퍼를 공용 testutil에 두고(D2·D3), (2) 두 테스트에 카운터마다 경로를 확실히 밟는 fast-check `examples`를 넣고 `numRuns: 30 + EXAMPLES.length`로 무작위 30회를 유지하며 seed를 `fc.assert`에 넘기고 비-vacuity 메시지에 남기고(D1·D2), (3) 이 규약과 재현 절차를 `docs/specs/property-testing.md`에 적는다(D5). 은행 제품 코드는 바꾸지 않는다(D6).

fast-check 3.23.2 `Tosser.toss`는 `examples`를 먼저 내고 그다음 `random(seed)`로 index 0부터 무작위 값을 만든다. 따라서 같은 seed에서 수정 뒤 무작위 30개 시나리오는 수정 전 측정(`coord.json`·`vault.json`)과 같고, 카운터는 "수정 전 값 + examples 기여분"이 된다(tick interleaving 비결정성은 카운터에 영향 없음 — 스펙 §1.1).

D8(병합 전 CI 재발 시 이슈 #323에 카운터 이름·run id 기록)은 운영 절차라 Story로 두지 않는다.

## Spec Reference
> Based on: `docs/topics/bank-property-test-flakiness/spec.md` (결정 기록 `docs/topics/bank-property-test-flakiness/spec-decisions.md`)

## 공통 지침 (모든 Story)

- **shared 빌드 먼저**: worktree에서 server 테스트를 돌리기 전에 `pnpm --filter shared build`를 실행한다. bare `shared` import는 `packages/shared/dist`를 쓰므로 dist가 소스보다 낡으면 첫 시나리오에서 `ObjectRepository.insert`의 `ZodError: Unrecognized key "use_output"`로 실패한다(hub 체크아웃에서 관측된 사례). 일회성 측정 하네스에서도 같다.
- **prettier는 바꾼 줄만**: 기존 파일 전체에 prettier를 적용하지 않는다(`prettier --write <file>` 금지). 저장소는 포맷을 강제하지 않으며, 편집 훅이 포맷한 결과도 `git diff -U0 <file>`로 확인해 손대지 않은 영역의 hunk가 있으면 되돌린다.
- **제품 코드 diff 0**: 모든 Story 커밋 뒤 다음 명령이 exit 0, 출력 없음이어야 한다(D6, 스펙 §3.3·§5).
  ```bash
  git diff --exit-code --name-only "$(git merge-base origin/develop HEAD)" HEAD -- 'packages/server/src/bank' ':(exclude)packages/server/src/bank/*.test.ts' ':(exclude)packages/server/src/bank/*.testutil.ts' 'packages/server/src/save' 'packages/server/src/ws'
  ```
- **일회성 측정 하네스(커밋하지 않음)**: 반복 검증(스펙 §3.4-2·§3.5)은 저장소 밖 scratchpad 사본에서 한다. 측정 스크립트·배치 테스트·결과 JSON은 저장소에 커밋하지 않는다.
  1. 사본 만들기 — 커밋 전 작업 트리(추적 + 미추적 비-ignore 파일)를 옮긴다: `mkdir -p <H> && git ls-files -co --exclude-standard -z | tar --null -T - -cf - | tar -xf - -C <H>` (`<H>`는 scratchpad 아래 새 디렉토리). 이어서 `<H>`에서 `pnpm install --frozen-lockfile --offline` → `pnpm --filter shared build`.
  2. 배치 테스트 — 수정된 property 테스트 파일을 `<H>/packages/server/src/bank/<name>Batch.property.test.ts`로 복사하고, `it` 본문만 seed 루프로 감싼다: 환경 변수 `SEED_BASE`(기본 1000)·`BATCHES`·`RANDOM_RUNS`(기본 30)·`OUT`을 읽고, seed마다 새 `Stats`로 `fc.assert(prop, { numRuns: RANDOM_RUNS + EXAMPLES.length, seed, examples: EXAMPLES })`를 try/catch로 돌려 `{ seed, stats, failure }`를 모아 `OUT`에 JSON으로 쓴다(수정 전 측정 도구 `bankCoordBatch.property.test.ts`와 같은 형태). 시나리오 생성기·`EXAMPLES`·property 본문은 원본 파일과 글자 그대로 같아야 한다(`diff`로 확인 — 차이는 루프·입출력 래퍼뿐).
  3. 판정 — 다음 명령으로 결과 JSON(여러 개면 모두)을 모아 센다. 출력 `<배치 수> 0 <배치 수>`(배치 수·불합격 배치 수·고유 seed 수)와 exit 0이 합격이다.
     ```bash
     node -e "const fs=require('fs');const a=process.argv.slice(1).flatMap(f=>JSON.parse(fs.readFileSync(f,'utf8')));const bad=a.filter(x=>x.failure!==undefined||Object.values(x.stats).some(v=>v<1));console.log(a.length,bad.length,new Set(a.map(x=>x.seed)).size);process.exit(bad.length===0?0:1)" <OUT 파일들>
     ```

## Story List

### [x] Story 1: FC_SEED 해석 헬퍼 추가
- **Type**: tdd
- **Goal**: 두 은행 property 테스트가 같이 쓸 seed 해석 함수를 `bank/bankGoldCoordinator.testutil.ts`에 단위 테스트와 함께 둔다(D2·D3).
- **Tasks**:
  - [x] T1.1 — Write failing unit tests for resolvePropertySeed
    - 새 파일 `packages/server/src/bank/bankGoldCoordinator.testutil.test.ts`(선례: `src/util/clock.testutil.test.ts`).
    - 시그니처: `resolvePropertySeed(raw: string | undefined = process.env.FC_SEED, random: () => number = Math.random): number`.
    - 케이스: `'1095'` → 1095, `'-7'` → -7, `'0'` → 0; `undefined`·`''`·`'abc'`·`'1.5'`·`' 12'`·`'1e3'`·`'99999999999999999999'`(안전 정수 밖) → 주입한 `random`으로 만든 값; 무작위 값은 `Number.isInteger`이고 32비트 부호 있는 정수 범위(`-2**31 ≤ x < 2**31`)이며 `random`이 0과 0.9999…일 때 양 끝이 범위 안.
    - 기본 인자 경로(`process.env.FC_SEED`)는 `vi.stubEnv('FC_SEED', '42')` → 42로 한 번 확인하고 `vi.unstubAllEnvs()`로 정리한다.
  - [x] T1.2 — Implement resolvePropertySeed in bankGoldCoordinator.testutil.ts
    - 정수 문자열 판정은 `/^-?\d+$/` + `Number.isSafeInteger`. 통과하면 그 값, 아니면 `Math.floor(random() * 2 ** 32) - 2 ** 31`.
    - JSDoc에 용도(로컬 재현용 `FC_SEED`, 스펙 D2·D3), "정수 문자열이 아니면 무작위"를 적는다. 모듈 머리말 주석의 소비자 목록에 vault property를 더한다.
  - [x] T1.3 — Run server type-check, lint, and the new unit test
- **Completion Criteria**:
  - [x] T1.1 테스트를 구현 전에 실행해 실패(RED)를 확인했다 — `pnpm --filter server exec vitest run src/bank/bankGoldCoordinator.testutil.test.ts`가 구현 전 실패, 구현 뒤 통과
  - [x] `grep -n 'export function resolvePropertySeed' packages/server/src/bank/bankGoldCoordinator.testutil.ts`가 1줄을 출력한다
  - [x] `pnpm --filter server type-check`와 `pnpm --filter server lint`가 exit 0
  - [x] 기존 두 property 테스트는 아직 바뀌지 않았다 — `git diff --exit-code --name-only HEAD -- packages/server/src/bank/bankGoldCoordinator.property.test.ts packages/server/src/bank/bankVault.property.test.ts`가 exit 0, 출력 없음
  - [x] 공통 지침의 제품 코드 diff 0 명령이 exit 0, 출력 없음
  - [x] `git diff -U0 packages/server/src/bank/bankGoldCoordinator.testutil.ts`의 hunk가 헬퍼 추가·머리말 주석 줄뿐이다(전체 포맷 변경 없음)
- **Done**: bd07201a2b94770192ec7e809ad962e2776481ed
- **Commit**: `test(server): 은행 property 테스트 seed 해석 헬퍼를 추가한다`
  ```
  FC_SEED가 정수 문자열이면 그 값, 아니면 32비트 무작위 seed를 돌려준다.
  두 은행 property 테스트가 seed를 fast-check에 넘기고 실패 메시지에 남기는 데 쓴다.
  ```

### [x] Story 2: 금화 조정기 property의 비-vacuity를 examples로 보장
- **Type**: tdd
- **Goal**: `bankGoldCoordinator.property.test.ts`의 비-vacuity 카운터 10개가 모든 seed에서 ≥ 1이고, 실패 메시지에 seed가 나오며, `FC_SEED`로 재현된다(Goals 1~3).
- **Tasks**:
  - [x] T2.1 — Pass resolved seed to fc.assert and include it in non-vacuity messages
    - `it` 첫머리에서 `const seed = resolvePropertySeed()`; `fc.assert(…, { numRuns: 30, seed })`(이 단계에서는 examples 없음).
    - 비-vacuity 단언 10줄을 `for (const [name, count] of Object.entries(stats)) expect(count, \`${name} seed=${String(seed)}\`).toBeGreaterThanOrEqual(1)`로 바꾼다(카운터 이름과 seed가 메시지에 나온다). 위 주석은 유지·갱신한다.
  - [x] T2.2 — Confirm FC_SEED=1095 fails with counter name and seed in the message (RED)
    - `FC_SEED=1095 pnpm --filter server exec vitest run src/bank/bankGoldCoordinator.property.test.ts` → 실패, 메시지에 `uncertainCommit seed=1095`. 이 실행이 스펙 §3.5 "seed 출력" 확인을 겸한다.
    - `FC_SEED=1134` → `capExceeded seed=1134`로 실패, `FC_SEED=1158` → 실패(카운터 이름 기록).
  - [x] T2.3 — Add EXAMPLES scenarios covering every counter and pass them to fc.assert
    - `const EXAMPLES: ReadonlyArray<[Scenario]>`(`Scenario`는 `scenarioArb` 값 타입 — 예: `type Scenario = typeof scenarioArb extends fc.Arbitrary<infer T> ? T : never`). 시나리오 값은 생성기 범위 안에 둔다(`charGold` 600~5000, `bankGold` 0~5000 또는 상한-500~상한).
    - 4개(스펙 Open Question 2 결정 — 주제별 묶음, 시나리오마다 주석에 올리는 카운터를 적는다):

      | 이름 | charGold | bankGold | cmds | 올리는 카운터 |
      |---|---|---|---|---|
      | 불확실 | 1000 | 0 | `uncertain deposit 100 commit`, `uncertain withdraw 100 abort` | `uncertainCommit`, `uncertainAbort` |
      | 성공·잔액 실패 | 1000 | 0 | `bank deposit 100`, `bank withdraw 50`, `overflow bankBalance 0`, `overflow liveBalance 0` | `depositOk`, `withdrawOk`, `asyncInsufficient`(출금 51 > 잔고 50), `syncLiveInsufficient`(입금 951 > 라이브 950) |
      | 상한 | 1000 | `MAX_BANK_GOLD - 10` | `overflow bankCap 0` | `capExceeded`(입금 11) |
      | 겹침 | 1000 | 0 | `overlap deposit 100 inner [innerBank withdraw 10, release]` | `overlapWithInner`, `inProgress`, `releaseDuringFence` |

    - 겹침 시나리오 확인(스펙 Open Question 3): inner 첫 명령 `innerBank`는 라이브를 빼지 않으므로 두 번째 `release` 시점에 라이브가 있어 `:506-508` 조건으로 `releaseDuringFence`가 센다. `innerBank withdraw 10`은 `predict`가 sync가 아니므로(잔고 0이면 async) `BankOperationInProgressError`로 거부되어 `inProgress`가 센다.
    - `fc.assert(…, { numRuns: 30 + EXAMPLES.length, seed, examples: [...EXAMPLES] })`. `numRuns` 옆 주석에 "examples는 numRuns 안에서 먼저 소비 — 무작위 30회 유지(D1)"를 적는다.
  - [x] T2.4 — Update header comment with examples, seed, and FC_SEED usage
    - 머리말 재현성 한계 문단 아래에 비-vacuity 보장 방식(examples)과 `FC_SEED=<n> pnpm --filter server exec vitest run <file>` 재현 문장을 더한다.
  - [x] T2.5 — Verify failing seeds now pass and examples alone raise every counter
    - `FC_SEED=1095`·`1134`·`1158`·`1000` 각각 통과.
    - 공통 지침의 일회성 하네스에서 `RANDOM_RUNS=0 BATCHES=1`로 examples만 실행 → 10개 카운터 모두 ≥ 1(스펙 §3.5, D4 — CI 테스트로 남기지 않음).
  - [x] T2.6 — Run the one-off 400-batch check for seeds 1000–1399
    - 하네스에서 `SEED_BASE=1000 BATCHES=400 OUT=<coord-after.json>`(수정 전 약 510초). 결과 JSON은 scratchpad에만 둔다.
- **Completion Criteria**:
  - [x] T2.2 RED: examples 추가 전 `FC_SEED=1095 pnpm --filter server exec vitest run src/bank/bankGoldCoordinator.property.test.ts`가 exit ≠ 0이고 출력에 `uncertainCommit seed=1095`가 있다(seed 출력 확인 겸)
  - [x] 수정 뒤 `FC_SEED=<n> pnpm --filter server exec vitest run src/bank/bankGoldCoordinator.property.test.ts`가 n = 1095, 1134, 1158 각각에서 exit 0
  - [x] `FC_SEED` 없이 같은 명령이 exit 0
  - [x] 일회성 하네스 examples-only 실행(`RANDOM_RUNS=0`) 결과 JSON에 대해 공통 지침 판정 명령이 `1 0 1`, exit 0
  - [x] 일회성 하네스 400배치 결과에 대해 공통 지침 판정 명령이 `400 0 400`, exit 0(seed 1000~1399, 불변식 실패·카운터 0 모두 없음)
  - [x] 배치 테스트와 커밋한 테스트의 차이가 루프·입출력 래퍼뿐임을 `diff`로 확인했다
  - [x] 무작위 30회 유지 — `grep -n 'numRuns: 30 + EXAMPLES.length' packages/server/src/bank/bankGoldCoordinator.property.test.ts`가 1줄, `grep -n 'numRuns: 30 }' packages/server/src/bank/bankGoldCoordinator.property.test.ts`는 exit 1·출력 없음
  - [x] 불변식 단언(`:610-618` 블록의 `expect` 5개와 `observed` 단언)은 그대로다 — `git diff -U0` hunk에 그 줄의 삭제가 없다
  - [x] `EXAMPLES` 길이 4 — examples 추가로 인한 실행 시간 증가가 시나리오 4개분임을 확인하고, `FC_SEED` 없는 단독 실행의 vitest 소요 시간을 수정 전·후로 Story 보고서에 적었다
  - [x] `wc -l < packages/server/src/bank/bankGoldCoordinator.property.test.ts`가 800 미만
  - [x] `git diff -U0 packages/server/src/bank/bankGoldCoordinator.property.test.ts`의 hunk가 import·`EXAMPLES` 정의·머리말 주석·`it` 본문의 seed/`fc.assert` 옵션/비-vacuity 단언 영역뿐이다(전체 포맷 변경 없음)
  - [x] `pnpm --filter server type-check`와 `pnpm --filter server lint`가 exit 0
  - [x] 공통 지침의 제품 코드 diff 0 명령이 exit 0, 출력 없음
  - [x] 일회성 하네스·결과 JSON이 저장소에 없다 — `git status --porcelain`에 `Batch.property.test.ts`·`*.json` 측정 산출물이 나오지 않는다
- **Done**: 6e9cfc70c0eace29554f94836dee5313896bc6fa
- **Commit**: `test(server): 금화 조정기 property의 비-vacuity를 지정 시나리오로 보장한다`
  ```
  카운터 10개를 각각 확실히 밟는 지정 시나리오 4개를 examples로 먼저 실행하고,
  numRuns를 30 + examples 수로 넘겨 무작위 30회를 유지한다.
  seed를 FC_SEED 또는 무작위로 정해 fast-check에 넘기고 비-vacuity 메시지에
  카운터 이름과 seed를 남긴다.

  Refs #323
  ```

### [x] Story 3: 은행 물품 property의 비-vacuity를 examples로 보장
- **Type**: tdd
- **Goal**: `bankVault.property.test.ts`의 비-vacuity 카운터 5개가 모든 seed에서 ≥ 1이고, 실패 메시지에 seed가 나오며, `FC_SEED`로 재현된다(Goals 1~3).
- **Tasks**:
  - [x] T3.1 — Pass resolved seed to fc.assert and include it in non-vacuity messages
    - `resolvePropertySeed`를 기존 `./bankGoldCoordinator.testutil.js` import에 더한다. `fc.assert(…, { numRuns: 30, seed })`.
    - 비-vacuity 단언 5줄을 Story 2와 같은 `Object.entries(stats)` 루프와 `<name> seed=<n>` 메시지로 바꾼다.
  - [x] T3.2 — Confirm FC_SEED=1091 fails with vaultFull and seed in the message (RED)
    - `FC_SEED=1091 pnpm --filter server exec vitest run src/bank/bankVault.property.test.ts` → 실패, 메시지에 `vaultFull seed=1091`.
  - [x] T3.3 — Add EXAMPLES scenarios covering every counter and pass them to fc.assert
    - `const EXAMPLES: ReadonlyArray<[Scenario]>`. 2개(주제별 묶음):

      | 이름 | seeds | fill | cmds | crash | 올리는 카운터 |
      |---|---|---|---|---|---|
      | 보관 한도 | `{inVault:false, money:false, value:1}` × 2 | `oneLeft` | `store 0`, `store 0` | false | `storeOk`(채움 199 → 200), `vaultFull`(두 번째 단일 보관이 `보관함 안에 더이상…`) |
      | 받아 | `{inVault:true, money:false, value:1}`, `{inVault:true, money:true, value:100}` | `none` | `retrieve 0`, `retrieveAll` | false | `retrieveOk`(`retrieve 0` → `NAMES[0]` 장검), `retrieveAllOk`, `goldAdded`(MONEY 100냥 금화 전환) |

    - `crash: false`로 두어 불변식 1~4 전체를 지나게 한다. 첫 시나리오 두 번째 `store 0`은 `storeTarget`이 남은 미착용 소지품(방패)을 고르므로 `storeAllNothing`이 아니라 단일 보관 한도 문구를 받는다(`ws/bankGates.ts:183`).
    - `fc.assert(…, { numRuns: 30 + EXAMPLES.length, seed, examples: [...EXAMPLES] })`와 D1 주석.
  - [x] T3.4 — Update the file header non-vacuity paragraph to describe examples and FC_SEED
    - 머리말 "비-vacuity:" 문단을 examples 보장·seed 메시지·`FC_SEED` 재현으로 고친다.
  - [x] T3.5 — Verify seed 1091 now passes and examples alone raise every counter
    - `FC_SEED=1091`·`1000` 각각 통과. 하네스(공통 지침, 파일을 다시 옮겨 갱신)에서 `RANDOM_RUNS=0 BATCHES=1` → 5개 카운터 ≥ 1.
  - [x] T3.6 — Run the one-off 200-batch check for seeds 1000–1199
    - 하네스에서 50배치씩 4개 병렬: `SEED_BASE=1000`·`1050`·`1100`·`1150`, `BATCHES=50`, `OUT`을 각각 다르게(수정 전 약 1,000초).
- **Completion Criteria**:
  - [x] T3.2 RED: examples 추가 전 `FC_SEED=1091 pnpm --filter server exec vitest run src/bank/bankVault.property.test.ts`가 exit ≠ 0이고 출력에 `vaultFull seed=1091`이 있다(seed 출력 확인 겸)
  - [x] 수정 뒤 같은 명령(`FC_SEED=1091`)이 exit 0
  - [x] `FC_SEED` 없이 같은 명령이 exit 0
  - [x] 일회성 하네스 examples-only 실행 결과에 대해 공통 지침 판정 명령이 `1 0 1`, exit 0
  - [x] 일회성 하네스 200배치(4개 JSON) 결과에 대해 공통 지침 판정 명령이 `200 0 200`, exit 0(seed 1000~1199)
  - [x] 배치 테스트와 커밋한 테스트의 차이가 루프·입출력 래퍼뿐임을 `diff`로 확인했다
  - [x] 무작위 30회 유지 — `grep -n 'numRuns: 30 + EXAMPLES.length' packages/server/src/bank/bankVault.property.test.ts`가 1줄, `grep -n 'numRuns: 30 }' packages/server/src/bank/bankVault.property.test.ts`는 exit 1·출력 없음
  - [x] 불변식 단언(`:380-419` 블록)은 그대로다 — `git diff -U0` hunk에 그 줄의 삭제가 없다
  - [x] `EXAMPLES` 길이 2 — `FC_SEED` 없는 단독 실행의 vitest 소요 시간을 수정 전·후로 Story 보고서에 적었다
  - [x] `git diff -U0 packages/server/src/bank/bankVault.property.test.ts`의 hunk가 import·`EXAMPLES` 정의·머리말 주석·`it` 본문의 seed/`fc.assert` 옵션/비-vacuity 단언 영역뿐이다(전체 포맷 변경 없음)
  - [x] `pnpm --filter server type-check`와 `pnpm --filter server lint`가 exit 0
  - [x] `pnpm --filter server test`가 exit 0(커버리지 게이트 포함, 다른 테스트 무변경 확인)
  - [x] 공통 지침의 제품 코드 diff 0 명령이 exit 0, 출력 없음
  - [x] 일회성 하네스·결과 JSON이 저장소에 없다 — `git status --porcelain`에 측정 산출물이 나오지 않는다
- **Done**: 0d2951768a9bb3b0c293c4f1e8e5f3c83d829276
- **Commit**: `test(server): 은행 물품 property의 비-vacuity를 지정 시나리오로 보장한다`
  ```
  보관 한도 거부와 받아·금화 가산 경로를 확실히 밟는 지정 시나리오 2개를
  examples로 먼저 실행하고, numRuns를 30 + examples 수로 넘겨 무작위 30회를
  유지한다. seed를 fast-check에 넘기고 비-vacuity 메시지에 카운터 이름과 seed를
  남긴다.

  Refs #323
  ```

### [ ] Story 4: property 기준 문서에 비-vacuity 카운터 규약과 seed 재현 절차 추가
- **Type**: config
- **Goal**: `docs/specs/property-testing.md`가 "CI 비-vacuity 카운터는 확률 표본에 기대지 않는다" 규약과 `FC_SEED` 재현 절차를 담는다(Goal 4, D5).
- **Tasks**:
  - [ ] T4.1 — Add a CI non-vacuity counter subsection to property-testing.md
    - `### 시연 범위와 비-vacuity 증명` 바로 뒤에 새 `###` 소절(예: "CI 비-vacuity 카운터"). 내용:
      - 관측 카운터를 CI에서 단언하면 카운터마다 경로를 확실히 밟는 지정 시나리오를 `examples`로 넣는다. 무작위 표본에서 경로가 나올 확률에 기대지 않는다(이슈 #323 사례: 30회 1배치 기준 coordinator 2.25%, vault 0.5%).
      - fast-check는 `examples`를 `numRuns` 안에서 먼저 소비하므로 `numRuns: <무작위 횟수> + examples.length`로 넘겨 무작위 탐색 횟수를 유지한다. 같은 seed에서 무작위 부분은 examples 유무와 무관하게 같다.
      - seed는 `resolvePropertySeed()`(`packages/server/src/bank/bankGoldCoordinator.testutil.ts`, 다른 패키지 소비자가 생기면 `shared/property/arbitraries.testutil.ts`로 옮김 — D3)로 정해 `fc.assert`에 넘기고, 비-vacuity 메시지에 `<카운터> seed=<n>`을 넣는다.
      - 재현: `FC_SEED=<n> pnpm --filter server exec vitest run <file>`. 로컬 재현 전 `pnpm --filter shared build`(dist가 낡으면 `ZodError`). tick interleaving 비결정성 때문에 불변식 실패 재현은 fast-check 출력의 `seed`+`path`를 쓴다. `FC_SEED`는 로컬 재현용이며 CI에서 고정하지 않는다.
      - examples가 경로를 놓치면 모든 seed에서 결정적으로 실패하므로 별도 CI 테스트를 두지 않는다(D4).
    - 기존 "개발 시점 수동 증명" 문단은 글자 그대로 유지한다.
  - [ ] T4.2 — List the two bank property tests and the seed helper in the structure section
    - `## 구조`의 트리 또는 바로 아래 문장에 `packages/server/src/bank/`의 두 property 테스트와 `bankGoldCoordinator.testutil.ts`(`resolvePropertySeed`)를 더한다.
  - [ ] T4.3 — Check other reference docs for stale counter descriptions
    - `grep -rn 'property.test' docs/specs --include='*.md'` 결과(현재 `bank-items.md:130`)를 읽고, 카운터·seed 동작을 서술한 문장이 있으면 맞춘다. 보존 성질 참조만 있으면 고치지 않는다.
- **Completion Criteria**:
  - [ ] `grep -n 'examples' docs/specs/property-testing.md`가 1줄 이상, `grep -n 'FC_SEED' docs/specs/property-testing.md`가 1줄 이상 출력한다
  - [ ] `grep -n 'numRuns' docs/specs/property-testing.md`가 `examples.length`를 더하는 규칙 줄을 출력한다
  - [ ] `grep -n 'pnpm --filter shared build' docs/specs/property-testing.md`가 1줄 이상 출력한다
  - [ ] 기존 수동 증명 문단 보존 — `grep -n '개발 시점 수동 단계로 증명한다(CI 재실행 게이트 아님)' docs/specs/property-testing.md`가 1줄을 출력한다
  - [ ] 문서의 경로·함수 이름이 실제와 일치한다 — `grep -n 'export function resolvePropertySeed' packages/server/src/bank/bankGoldCoordinator.testutil.ts`가 1줄
  - [ ] `git diff --name-only HEAD`가 `docs/specs/` 아래 파일만 출력한다(이 Story는 코드 무변경)
  - [ ] T4.3 확인 결과 — `grep -rn 'property.test' docs/specs --include='*.md'`가 출력한 각 참조 줄과 판정(수정함 / 보존 성질 참조라 수정 없음)을 Story 보고서에 기록한다
  - [ ] 공통 지침의 제품 코드 diff 0 명령이 exit 0, 출력 없음
- **Commit**: `docs(specs): property 비-vacuity 카운터 규약과 seed 재현 절차를 적는다`
  ```
  CI에서 관측 카운터로 비-vacuity를 단언하면 examples로 경로를 보장하고
  numRuns에 examples 수를 더해 무작위 횟수를 유지하며, seed를 메시지에 남기고
  FC_SEED로 재현한다는 규약을 추가한다. 기존 개발 시점 수동 증명 문단은 유지한다.

  Refs #323
  ```

## 스펙 Open Questions 처리

| # | 처리 |
|---|---|
| 1 vault 실패율 구간 | 추가 측정하지 않는다. examples가 구성으로 보장하고, Story 3의 200배치는 회귀 확인용이다 |
| 2 examples 묶음 | 주제별 묶음: coordinator 4개, vault 2개. 시나리오 주석에 올리는 카운터를 적고, 실패 메시지에 카운터 이름이 나오므로 어느 경로가 빠졌는지 분명하다 |
| 3 겹침 안 release | `:506-508`은 release 시점에 라이브가 있을 때만 센다. 겹침 예시는 inner 순서를 `innerBank` → `release`로 두어 라이브가 있는 채 release한다(Story 2 T2.3) |
| 4 CI에서 FC_SEED | 쓰지 않는다. 로컬 재현용으로 문서화한다(Story 4) |
