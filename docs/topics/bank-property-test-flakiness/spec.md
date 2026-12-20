# 은행 property 테스트 간헐 실패(비-vacuity 카운터) Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #323

> **Scope**: real replset 위 은행 property 테스트 두 개(`packages/server/src/bank/bankVault.property.test.ts`, `packages/server/src/bank/bankGoldCoordinator.property.test.ts`)의 CI 간헐 실패를 고친다. 원인은 **테스트 쪽**이다. 두 실패 모두 `fc.assert`가 30회 전부 불변식을 통과한 뒤, 실행 전체에서 특정 경로가 한 번 이상 나왔는지 세는 비-vacuity 카운터 단언이 0을 만나 실패했다. seed가 매 실행 무작위이고 출력되지 않아 재현도 못 했다. 이 스펙은 (1) 비-vacuity를 확률이 아니라 구성으로 보장하고, (2) seed를 고정·출력할 수 있게 하고, (3) 이 규약을 `docs/specs/property-testing.md`에 적는다. 은행 제품 코드(`bank/*.ts`, `save/keyFence.ts`, 은행 명령 핸들러)는 바꾸지 않는다. 같은 CI 로그의 `Max payload size exceeded`는 `ws/plugin.test.ts`의 의도된 거부 테스트가 남긴 로그라 다루지 않는다(§5).

## 1. Overview

### 1.1 Background

**현상(이슈 #323).** 두 CI 실행에서 은행 property 테스트가 한 번씩 실패했고, 재실행하면 통과했다.

| 실행 | 커밋 | 실패 파일 | 실패 줄 | 단언 |
|---|---|---|---|---|
| 50650385105 attempt 1 (develop push) | `874eea5d` | `bankGoldCoordinator.property.test.ts` | `:640:35` | `expect(stats.uncertainCommit).toBeGreaterThanOrEqual(1)` → `expected 0 to be greater than or equal to 1` |
| 50654172113 attempt 1 (PR #321) | `1b476ef0` | `bankVault.property.test.ts` | `:433:29` | `expect(stats.vaultFull).toBeGreaterThanOrEqual(1)` → 같은 문구 |

두 로그(`gh api repos/smalljiny/muhan/actions/runs/<id>/attempts/1/logs`)를 받아 확인했다. 어느 쪽에도 fast-check의 `Property failed after N tests`·`seed`·`path`·`Counterexample`이 없다. 실패 위치가 `fc.assert` 호출(`bankGoldCoordinator.property.test.ts:594-629`, `bankVault.property.test.ts:371-426`)이 아니라 그 **뒤**의 비-vacuity 단언이다. 즉 두 실행 모두 30개 시나리오 전부가 금화·물품 보존 불변식을 통과했고, "이번 실행 표본에 그 경로가 한 번도 나오지 않았다"는 이유로만 실패했다. 이슈 본문은 coordinator 실패를 테스트 이름(불변식 문장)으로 적었지만, 실제로 깨진 것은 불변식이 아니다.

**두 테스트의 구조.**

| 항목 | `bankGoldCoordinator.property.test.ts` | `bankVault.property.test.ts` |
|---|---|---|
| replset | 파일당 `createMongoTestDb`(MongoMemoryReplSet 단일노드, `repo/mongoTestDb.testutil.ts:27-38`), `beforeAll` 60s | 같음 |
| fast-check | `fc.assert(fc.asyncProperty(scenarioArb, …), { numRuns: 30 })`(`:628`). seed·path 미지정 → 매 실행 무작위 | 같음(`:425`) |
| 시나리오 | `charGold` 600~5000, `bankGold` 0~5000 또는 상한-500~상한, 명령 1~12개(`:168-177`) | 물건 1~6개(보관 여부·MONEY·값), 채움 `none·none·oneLeft·full`, 명령 1~10개, 크래시 여부(`:103-110`) |
| 명령 생성기 | live(3)·tick(2)·bank(5)·overflow(3)·release(1)·reenter(1)·overlap(3)·uncertain(2) 가중치(`:124-167`) | store(3)·storeAll(2)·retrieve(3)·retrieveAll(2)·tick(2)·reenter(1)(`:77-84`) |
| 불변식 | DB 캐릭터 gold = 모델, (캐릭터+은행) 합 보존, 은행 gold ∈ [0, MAX_BANK_GOLD], 은행 gold = 모델(`:610-618`) | 물건이 정확히 한 곳, 사라진 것은 MONEY뿐이고 그 합만큼 소지금 증가, 보관 집합 ≤ 200, 재접속 뒤 인벤 동일, shutdown 뒤 DB owner 분포 동일(`:380-419`) |
| 비-vacuity | `Stats` 10개 카운터를 30회 전체에 누적해 각각 ≥ 1(`:631-641`) | `Stats` 5개 카운터 각각 ≥ 1(`:428-433`) |

실패한 두 카운터가 세는 것:

- `uncertainCommit`(`bankGoldCoordinator.property.test.ts:534`): `uncertain` 명령(가중치 2/20)이 `commit` 모드(1/2)로 뽑히고, 그 시점 모델 판정이 성공(`base.phase === 'ok'` — 라이브 있음, 입금이면 라이브 금화 ≥ 금액이고 은행+금액 ≤ 상한, 출금이면 은행 잔고 ≥ 금액)일 때만 는다. 트랜잭션 래퍼가 실제 커밋 뒤 `UnknownTransactionCommitResult` 라벨 오류를 던지고, 조정기가 잔고 재조회로 커밋을 판정하는 경로(`bankGoldCoordinator.ts:209-232`, `:240-287`)를 밟았다는 표지다.
- `vaultFull`(`bankVault.property.test.ts:288-289`): 단일 보관(`store`, 가중치 3/13)이 보관 집합 길이 ≥ 200일 때 받는 `'보관함 안에 더이상 넣을 수 없습니다.'` 오류(`ws/bankGates.ts:183`) 횟수다. 채움이 `full`(1/4)이거나 `oneLeft`(1/4)에서 한 번 보관한 뒤, 미착용 소지품이 남아 있을 때 단일 보관을 해야 나온다. `모두` 보관이 가득 찬 보관함을 만나면 `storeAllNothing` 문구라 세지 않는다(`ws/bankGates.ts:192-194`).

**측정.** 로컬에서 두 테스트를 seed만 바꿔 반복했다(§3.4 재현 절차). 30회 1배치를 CI 1회 실행으로 본다.

| 테스트 | 배치 수(seed) | 불변식 실패 | 카운터 0이 나온 배치 | 카운터별 0 배치 |
|---|---|---|---|---|
| coordinator | 400 (1000~1399) | 0 / 12,000 시나리오 | **9 / 400 (2.25%)** | `uncertainCommit` 8(평균 4.43), `capExceeded` 1(평균 9.58), 나머지 8개 0 |
| vault | 200 (1000~1199) | 0 / 6,000 시나리오 | **1 / 200 (0.5%)** | `vaultFull` 1(seed 1091, 평균 5.97), 나머지 4개 0 |

- coordinator seed 1095를 원본 테스트에 전역 seed로 고정하면(§3.4) CI와 같은 `:640:35 expected 0 to be greater than or equal to 1`로 매번 실패한다. 같은 seed를 세 번 돌린 카운터 10개 값이 배치 측정값과 모두 같았다 — tick이 write 완료를 기다리지 않는 비결정성(`:59-60` 재현성 한계 주석)은 카운터에 영향을 주지 않는다. seed 1000은 통과한다.
- vault seed 1091을 원본 테스트에 고정하면 CI와 같은 `:433:29`로 두 번 모두 실패하고, seed 1000은 통과한다.
- 여유가 얇다. 30회 합계가 1 이하인 배치가 `uncertainCommit` 28/400, `vaultFull` 9/200이다. 생성기 가중치를 조금만 바꿔도 실패율이 크게 오를 수 있다.
- 두 테스트를 합치면 CI 1회당 대략 2.7%(1 − 0.9775 × 0.995) 확률로 둘 중 하나가 실패한다. PR·develop push마다 verify가 돌므로 하루 수 회 관측된 빈도와 맞는다.

**제품 쪽 후보 검토.** 이슈가 요구한 대로 금화·물품 보존이 실제로 깨질 수 있는 제품 경로인지 가렸다.

| 후보 | 판정 | 근거 |
|---|---|---|
| 조정기 불확실 커밋 재조회(D9) | 이번 실패와 무관 | 실패 실행에서 `fc.assert`가 통과했다 = 30개 시나리오 모두 합 보존·모델 일치. 측정 12,000 시나리오에서도 불변식 실패 0. 재조회는 fence가 열린 채 `before`/`before ± amt`만 판정하고(`bankGoldCoordinator.ts:240-287`), 어느 쪽도 아니면 abort 반영 + `logger.error` + `BankCommitUnknownError`(`:249-260`) |
| 커밋 뒤 라벨 없는 방어 분기(`committedBankGold`) | 이번 실패와 무관(알려진 잔여 위험) | 모듈 머리말(`bankGoldCoordinator.ts:50-53`)이 드라이버 계약 위반 시 입금 금화 복제 가능성을 이미 적고 판정 대상에서 뺐다. property는 이 분기를 만들지 않는다 |
| 보관 집합 pending 겹치기·은행 레인 직렬화 | 이번 실패와 무관 | vault 실패 실행도 `fc.assert` 통과(정확히 한 곳·owner 분포·재접속 불변식 모두 성립). `vaultFull`은 판정 게이트 문구 횟수일 뿐 보존과 관계없다 |
| `save/keyFence.ts`·SaveEngine shutdown 대기 | 이번 실패와 무관 | 두 테스트는 run마다 `finally`에서 레인 정착·`shutdown()`을 기다린다(`bankVault.property.test.ts:420-423`, `bankGoldCoordinator.property.test.ts:619-627`). 정리 실패였다면 다음 run의 불변식이나 `run.errors` 단언(`bankVault.property.test.ts:380`)에서 드러난다 |

결론: 원인은 테스트다. 비-vacuity를 "무작위 30회 안에 각 경로가 한 번 이상 나온다"는 확률 사건에 걸었고, 그 확률이 1이 아니다. 제품 버그 신호는 없다.

**재현을 막던 것.**

- seed를 지정하지 않아 fast-check가 매 실행 무작위 seed를 쓴다. `fc.assert`가 통과하면 seed를 출력하지 않으므로, 비-vacuity 실패는 로그만으로 재현할 수 없다.
- 로컬 체크아웃의 `packages/shared/dist`가 소스보다 오래되면 두 테스트가 첫 시나리오에서 `ObjectRepository.insert`의 `ZodError: Unrecognized key "use_output"`로 실패한다(작업 디렉토리에서 관측). bare `shared` import는 dist를 쓰고(`packages/server/vitest.config.ts` alias 주석), fixture는 소스 기준 필드를 넣기 때문이다. 재현 전에 `pnpm --filter shared build`가 필요하다. CI는 build를 먼저 돌려 해당 없다.

**`Max payload size exceeded`.** 두 실패 실행 모두에 있는 `WS_ERR_UNSUPPORTED_MESSAGE_LENGTH` 오류 로그(run 50654172113 `1_verify.txt:1030`, run 50650385105 `:988`)는 `ws/plugin.test.ts:64-78` "MAX_FRAME_BYTES 초과 프레임을 거부하고 연결을 닫는다"가 일부러 `MAX_FRAME_BYTES + 1` 프레임을 보내 서버가 1009로 닫는 것을 확인하는 테스트의 Fastify 로그다(`ws/plugin.ts:468` `maxPayload`). 그 테스트는 두 실행 모두 통과했고(`✓ src/ws/plugin.test.ts (29 tests)`), 은행 테스트와 다른 파일·다른 프로세스 상태다. 관련 없다.

**규약과의 관계.** `docs/specs/property-testing.md` §시연 범위와 비-vacuity 증명(:78-82)은 비-vacuity를 "불변식 경계를 일부러 뒤집어 반례를 확인하는 개발 시점 수동 단계(CI 재실행 게이트 아님)"로 정했다. 두 은행 테스트(`842cc29d`, `02764085`)는 이와 다르게 관측 카운터를 CI 단언으로 넣었다. 카운터 단언 자체는 생성기가 조용히 경로를 빼먹는 회귀를 잡는 장치라 유지할 가치가 있지만, 확률 표본에 의존하면 안 된다. 저장소의 다른 `fc.assert` 테스트(26개 파일)에는 카운터 단언이 없다.

### 1.2 Purpose

- 두 property 테스트가 seed와 무관하게 비-vacuity 단언을 통과하게 한다(구성으로 보장).
- 무작위 탐색(30회)은 그대로 두어 불변식 검증 범위를 줄이지 않는다.
- 실패가 나면 로그만으로 재현할 수 있게 seed를 출력하고, 환경 변수로 seed를 고정할 수 있게 한다.
- 이 규약을 기준 문서에 적어 다음 real replset property가 같은 실수를 하지 않게 한다.

### 1.3 결합 근거 (Mergeable Unit Check)

목표가 세 가지지만 한 PR로 둔다. 두 테스트의 수정(D1·D2)은 같은 원인·같은 방식이고, seed 출력(D2)은 D1 수정이 실제로 비-vacuity를 보장하는지 확인하는 재현 수단이다. 문서(D5)는 이 수정이 만든 규약이다. 셋 다 테스트·문서만 바꾸므로 따로 되돌려도 제품 동작에 영향이 없다.

## 2. Goals

1. `bankGoldCoordinator.property.test.ts`와 `bankVault.property.test.ts`의 비-vacuity 카운터가 모든 seed에서 ≥ 1이다. 지금 실패하는 seed(coordinator 1095 등, vault 1091)에서 통과한다.
2. 무작위 시나리오 30회(`numRuns`는 `30 + examples.length`)와 불변식 단언은 줄이지 않는다.
3. 비-vacuity 단언이 실패하면 메시지에 seed가 나온다. `FC_SEED` 환경 변수로 seed를 고정해 같은 결과를 재현할 수 있다.
4. `docs/specs/property-testing.md`에 "CI 비-vacuity 카운터는 확률 표본에 기대지 않는다" 규약과 재현 절차가 있다.
5. 은행 제품 코드와 다른 테스트는 바뀌지 않는다.

## 3. Architecture

### 3.1 비-vacuity를 구성으로 보장 — fast-check `examples`

`fc.assert`의 `examples` 매개변수는 무작위 시나리오 전에 지정 입력을 먼저 실행한다(fast-check 3.23, 저장소 catalog `^3.23.0`). 각 카운터 경로를 확실히 밟는 지정 시나리오를 `examples`에 넣으면 카운터는 seed와 무관하게 ≥ 1이 된다. 지정 시나리오도 같은 property 본문을 지나므로 불변식도 그대로 검사된다. fast-check는 `examples`를 `numRuns` 안에서 먼저 소비하므로, `numRuns`를 `30 + examples.length`로 넘겨 무작위 30회를 그대로 잇는다(D1).

지정 시나리오(초안 — 계획 단계에서 각각이 해당 카운터를 실제로 올리는지 확인한다):

| 테스트 | 카운터 | 지정 시나리오 |
|---|---|---|
| coordinator | `uncertainCommit` | `charGold 1000, bankGold 0, cmds [uncertain deposit 100 commit]` |
| coordinator | `uncertainAbort` | `… cmds [uncertain withdraw 100 abort]`(bankGold ≥ 100) |
| coordinator | `capExceeded` | `bankGold MAX_BANK_GOLD-10, cmds [overflow bankCap 0]` |
| coordinator | `asyncInsufficient`·`syncLiveInsufficient` | `cmds [overflow bankBalance 0, overflow liveBalance 0]` |
| coordinator | `depositOk`·`withdrawOk` | `cmds [bank deposit 100, bank withdraw 50]` |
| coordinator | `inProgress`·`overlapWithInner`·`releaseDuringFence` | `cmds [overlap deposit 100 inner [innerBank withdraw 10, release]]` |
| vault | `storeOk`·`vaultFull` | 채움 `oneLeft`, 인벤 비-MONEY 물건 2개, `cmds [store 0, store 0]` |
| vault | `retrieveOk`·`retrieveAllOk`·`goldAdded` | 보관 물건 비-MONEY 1개 + MONEY 1개, `cmds [retrieve 0, retrieveAll]` |

카운터별 시나리오를 한두 개로 합칠지는 계획에서 정한다. 카운터마다 지정 시나리오가 최소 하나 있어야 한다(D1).

### 3.2 seed 고정·출력

각 테스트가 시작할 때 seed를 정한다: `FC_SEED`가 정수 문자열이면 그 값, 아니면 무작위 32비트 정수. 이 seed를 `fc.assert(…, { numRuns: 30 + examples.length, seed, examples })`에 넘기고, 비-vacuity 단언 메시지(`expect(value, message)`)에 `seed=<n>`을 넣는다. 불변식 실패는 fast-check가 이미 seed·path·반례를 출력한다. seed 해석 함수는 두 테스트가 같이 쓰므로 공용 test-only 헬퍼 하나로 둔다(D3).

`FC_SEED`로 고정해도 tick의 write interleaving은 비결정적이지만(테스트 머리말 재현성 한계), 카운터 값은 같은 seed에서 세 번 모두 같았다(§1.1 측정). 불변식 실패 재현은 `seed`+`path`가 필요하며 fast-check 출력을 쓴다.

### 3.3 바뀌는 파일

| 파일 | 변경 |
|---|---|
| `packages/server/src/bank/bankGoldCoordinator.property.test.ts` | `examples` 추가, seed 해석·전달, 비-vacuity 메시지에 seed |
| `packages/server/src/bank/bankVault.property.test.ts` | 같음 |
| seed 헬퍼(위치는 D3) | `FC_SEED` 해석 함수 |
| `docs/specs/property-testing.md` | 비-vacuity 카운터 규약·재현 절차 |

제품 코드(`packages/server/src/bank/*.ts` 중 test·testutil이 아닌 파일, `save/`, `ws/`)는 바꾸지 않는다.

### 3.4 재현 절차(조사 때 쓴 방법)

저장소를 건드리지 않으려고 `git archive 76b98426`를 임시 디렉토리에 풀고 `pnpm install --frozen-lockfile --offline` → `pnpm --filter shared build` 뒤 실행했다.

1. 원본 테스트 seed 고정 — `fc.configureGlobal({ seed: Number(process.env.FC_SEED) })`만 하는 setup 파일과, 기존 `vitest.config.ts`에 그 setup을 합친 설정 파일을 두고 실행한다(vitest 4.1 CLI에는 `--setupFiles`가 없다).
   - `FC_SEED=1095 npx vitest run -c <seed 설정> src/bank/bankGoldCoordinator.property.test.ts` → `:640:35` 실패(CI와 같음)
   - `FC_SEED=1000 …` → 통과
   - `FC_SEED=1091 npx vitest run -c <seed 설정> src/bank/bankVault.property.test.ts` → `:433:29` 실패(2회 모두)
2. 확률 측정 — 테스트 사본에서 비-vacuity 단언을 빼고 `fc.assert`를 seed `1000+b`(b = 0…N-1)로 N번 돌려 배치별 카운터와 불변식 실패를 JSON으로 남겼다. coordinator 400배치 약 510초, vault 200배치는 50배치씩 4개 병렬로 약 1,000초.

수정 뒤 수용 검증(§3.5)도 같은 방식으로 한다. D2가 들어가면 1번은 setup 파일 없이 `FC_SEED=<n> pnpm --filter server exec vitest run <file>`로 된다.

### 3.5 테스트 전략

- **회귀 고정**: 지금 실패하는 seed로 수정 뒤 테스트를 돌려 통과를 확인한다 — coordinator 1095·1134(`capExceeded` 0)·1158, vault 1091.
- **반복 검증**: 수정 뒤 coordinator는 seed 1000~1399(400배치), vault는 seed 1000~1199(200배치)로 돌려 비-vacuity 단언 포함 실패 0을 확인한다(§3.4-2와 같은 배치 방식). 수정 전 같은 seed 범위에서 실패가 각각 9회·1회였다. vault는 표본 차이만으로는 약하므로, 수정의 근거는 반복 결과가 아니라 examples가 seed와 무관하게 경로를 밟는다는 구성(아래 항목)이다.
- **examples가 실제로 경로를 밟는지**: 무작위 시나리오를 0으로 둔 확인 실행(`numRuns`를 examples 수로)에서도 모든 카운터 ≥ 1인지 계획 단계 Story에서 한 번 확인한다. CI 테스트로 남기지는 않는다(D4).
- **seed 출력**: 비-vacuity 실패 메시지에 seed가 나오는지는 카운터 하나를 일부러 불가능하게 만든 개발 시점 수동 확인으로 본다(`property-testing.md`의 기존 비-vacuity 수동 증명과 같은 방식).
- **시간**: 두 테스트 합계가 CI에서 지금(각 약 10~25초) 대비 눈에 띄게 늘지 않는다(examples는 시나리오 10개 안팎).

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 비-vacuity 보장 방식 | fast-check `examples`로 카운터마다 경로를 확실히 밟는 지정 시나리오를 넣는다. 무작위 30회와 카운터 단언은 유지한다. fast-check는 `examples`를 `numRuns` 안에서 먼저 소비하므로 `numRuns: 30 + examples.length`로 넘겨 무작위 시나리오 30회를 그대로 둔다 | 카운터 단언은 생성기 회귀(경로 누락)를 잡는 장치라 지우면 안전망이 사라진다. `numRuns`를 늘리면 실패 확률이 줄 뿐 0이 아니고, real replset 테스트 시간이 비례해 는다(로컬 단독 실행 기준 coordinator 30회 약 1.3초, vault 30회 약 5~15초). seed 고정은 결정적이지만 탐색이 사라진다. `examples`는 결정적 보장과 무작위 탐색을 함께 준다 |
| D2 seed 고정·출력 | 테스트가 seed를 직접 정해 `fc.assert`에 넘긴다. `FC_SEED` 환경 변수가 있으면 그 값, 없으면 무작위. 비-vacuity 단언 메시지에 seed를 넣는다 | `fc.assert`는 통과하면 seed를 출력하지 않아 이번 두 실패를 재현할 수 없었다. 같은 seed면 카운터가 결정적임을 확인했다 |
| D3 seed 헬퍼 위치 | 두 테스트가 이미 함께 import하는 `bank/bankGoldCoordinator.testutil.ts`에 둔다. 다른 패키지 property가 쓰게 되면 그때 `shared/property/arbitraries.testutil.ts`로 옮긴다 | 지금 소비자가 은행 테스트 둘뿐이다. 범용 위치로 미리 옮기면 shared 경계(test-only subpath)를 건드리는 변경이 커진다 |
| D4 examples 경로 확인 | 개발 시점 확인 한 번으로 하고 별도 CI 테스트는 두지 않는다 | CI에서는 카운터 단언 자체가 이 확인이다 — examples가 경로를 놓치면 모든 seed에서 결정적으로 실패하므로 간헐이 아니라 즉시 드러난다 |
| D5 기준 문서 | `docs/specs/property-testing.md`에 "CI에서 관측 카운터로 비-vacuity를 단언하면 지정 예시(`examples`)로 경로를 보장하고, seed를 메시지에 남기고, `FC_SEED`로 재현한다"를 추가한다. 기존 "개발 시점 수동 증명" 문단은 유지한다 | 기존 규약은 수동 증명만 다뤄 카운터 단언의 확률 문제를 말하지 않았다 |
| D6 제품 코드 | 바꾸지 않는다 | 두 실패 모두 `fc.assert` 통과 뒤 카운터 단언에서 났고, 측정 18,000 시나리오(coordinator 12,000 + vault 6,000)에서 불변식 실패 0이다. 제품 경로 후보(§1.1 표)에 보존 위반 신호가 없다 |
| D7 `Max payload size exceeded` | 다루지 않는다 | `ws/plugin.test.ts:64-78`의 의도된 1009 거부 테스트 로그이고 그 테스트는 통과했다 |
| D8 이슈 기록 | 수정이 병합되기 전 CI에서 같은 실패가 나면 실패 카운터 이름과 run id를 이슈 #323에 남긴다(이슈 할 일 그대로) | 수정 전 빈도 추적. seed가 없으므로 카운터 이름이 유일한 단서다 |

## 5. Non-goals

- 은행 제품 코드(`bankGoldCoordinator.ts`·`bankTransactionService.ts`·`bankVault.ts`·`bankLane.ts`·`save/keyFence.ts`·은행 핸들러) 변경.
- 커밋 뒤 라벨 없는 방어 분기(`committedBankGold`)의 금화 복제 가능성 — 모듈 머리말이 이미 적은 알려진 잔여 위험이고 이번 실패와 무관하다.
- tick이 write 완료를 기다리지 않는 비결정성 제거 — 불변식이 interleaving과 무관해야 한다는 설계 의도이고, 카운터에는 영향이 없다.
- 다른 property 테스트(카운터 단언이 없는 26개 파일) 변경.
- `ws/plugin.test.ts`의 1009 거부 로그를 조용히 만드는 일.
- 로컬 `packages/shared/dist`가 오래됐을 때의 실패를 막는 장치(예: pretest build) — CI는 build 뒤 test라 해당 없다.
- 실패 확률을 낮추려고 무작위 시나리오 수(30회)를 늘리는 것. examples 수만큼 `numRuns`를 더하는 것은 무작위 30회를 유지하기 위한 것이라 여기에 해당하지 않는다(D1).

## 6. Open Questions

1. vault 실패율 0.5%는 200배치 중 1건 관측이라 구간이 넓다(95% 구간 대략 0.01%~2.8%). 수정이 결정적 보장이라 결론에는 영향이 없다고 보고 추가 측정은 하지 않는다. 더 필요하면 계획 단계에서 정한다.
2. `examples` 시나리오를 카운터별로 둘지 몇 개로 합칠지 — 합치면 빠르지만 한 시나리오가 깨질 때 어느 경로가 빠졌는지 덜 분명하다. 계획 단계에서 정한다.
3. coordinator `releaseDuringFence`·`inProgress`는 측정 400배치에서 0이 없었지만 최솟값이 1이었다. 지정 시나리오로 보장하면 상관없지만, 겹침 시나리오 안에서 release가 inner 명령 순서에 따라 `releaseDuringFence`로 세어지는지(`:505-508`) 계획에서 확인한다.
4. `FC_SEED`를 CI에서 고정해 쓸 일이 있는지 — 이 스펙은 로컬 재현용으로만 둔다.

## 7. Related Documents

- 이슈 #323
- CI run 50654172113(attempt 1 실패, attempt 2 통과), run 50650385105(attempt 1 실패)
- `docs/specs/property-testing.md` — property 테스트 규약(비-vacuity 수동 증명)
- `packages/server/src/bank/bankGoldCoordinator.property.test.ts`, `packages/server/src/bank/bankVault.property.test.ts`, `packages/server/src/bank/bankGoldCoordinator.testutil.ts`
- `packages/server/src/bank/bankGoldCoordinator.ts`(불확실 커밋 판정 D9), `packages/server/src/ws/bankGates.ts`(보관 한도 게이트)
- 도입 커밋: `842cc29d`(coordinator property), `be5fe2ea`(불확실 커밋 재조회), `02764085`(vault property), `0f970b61`(vault 시작 상태 한도 안)
