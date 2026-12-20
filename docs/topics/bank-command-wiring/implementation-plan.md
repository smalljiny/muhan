# Implementation Plan: bank-command-wiring

## Overview

은행 명령 다섯 개(잔액·입금·출금·보관물·받아)를 라이브 세션에 연결한다. 계획은 스펙 §1.3이 정한 자를 자리를 따라 **금화 묶음(S1~S9: 공통 기반 G1 + 금화 명령 G2)** 과 **물품 묶음(S10~S14: 물품 보관 G3)** 으로 나누고, 문서 Story(S15)를 끝에 둔다. 금화 묶음은 와이어 `item:bank`의 금화 action과 `bank:result` 금화 variant를 더하며 `PROTOCOL_VERSION`을 41 → 42로 올린다(S1, 이 토픽에서 유일한 버전 변경). 이어서 계좌 지연 생성, 트랜잭션 서비스의 owner CAS·잔고 반환, 조정기의 커밋 결과 불확실 판정, 캐릭터별 직렬 레인, 판정 표, 핸들러, 조립 경로, 클라이언트 해석·표시를 차례로 만든다. 물품 묶음은 같은 와이어 variant에 list·store·retrieve와 `bank:list`·`bank:observed`를 더한다. 보관 집합은 저장소와 pending을 겹쳐 읽고, 소유는 write-behind 마킹으로 옮긴다. `BankItemService`(직접 write)는 지운다. S9까지만 병합해도 금화 명령이 동작한다. 물품 동사(`보관물`·`받아`)는 그 시점까지 passthrough로 남는다. 각 Story는 커밋 하나이고, 단독으로 테스트·타입 검사·lint를 통과한다.

### 공통 가드 (모든 Story의 Completion Criteria에 포함)

- `git diff --name-only -- legacy/muhan data/world packages/port`가 빈 출력이고, `git status --porcelain -- legacy/muhan data/world packages/port`도 빈 출력이다.
- `git diff --name-only -- packages/server/src/ws/liveWorldWiring.ts`가 빈 출력이고, `wc -l < packages/server/src/ws/liveWorldWiring.ts`가 **779 이하**다(계획 작성 시점 develop `464c0e30` 기준 779줄, D13).
- 스펙 §3.9의 "바꾸지 않는 것"과 병행 토픽 파일이 바뀌지 않는다: `git diff --name-only -- packages/server/src/save packages/server/src/ws/liveEntryWiring.ts packages/server/src/world/liveCharacterEntry.ts packages/server/src/world/overlayPendingObjects.ts packages/server/src/ws/handlers/shopTrade.ts packages/server/src/items/inventoryOrder.ts packages/server/src/ws/assembleDeathSeams.ts packages/server/src/magic/learning.ts packages/shared/src/schema packages/shared/src/index.ts`가 빈 출력이다.
- 각 Story가 바꾼 패키지에 대해 `pnpm --filter <pkg> type-check`·`pnpm --filter <pkg> lint`·`pnpm --filter <pkg> test`가 통과한다. shared를 바꾼 Story는 server·client의 `type-check`도 함께 통과한다(소비자 컴파일 회귀 없음).

아래 Story의 "공통 가드" 항목은 이 네 줄을 가리킨다.

### 병행 토픽과 겹치는 지점

| 병행 토픽 | 겹치는 파일·이름 | 이 계획의 처리 |
|---|---|---|
| `name-ordinal-euckr-collation` (#137) | `items/inventoryOrder.ts`의 `insertById`·`insertAllById` → `insertByInventoryOrder` 계열 이름 변경, 새 비교 함수 `compareInventoryOrder` | 이 토픽은 `inventoryOrder.ts`를 고치지 않는다. 인벤 삽입 호출은 `ws/handlers/bankVaultTrade.ts`(S12·S13)에만, 보관함 정렬 비교 호출은 `bank/bankVault.ts`(S11) 한 곳에만 둔다(D12). **나중에 병합되는 쪽이 맞춘다.** #137이 먼저 병합되면 이 토픽이 develop을 받은 뒤 위 두 파일의 import와 호출 이름을 바꾸고, 정렬 비교를 `compareIdBytes`에서 `compareInventoryOrder`로 바꾼다. 이 토픽이 먼저 병합되면 #137이 `grep -rnE 'insertById\|insertAllById' packages/server/src` 기준을 맞추면서 두 파일을 같이 고친다 |
| #137 | `docs/specs/save-policy.md`(그쪽은 순서 문장 :176, 이쪽은 :184·:280-288) | S15는 은행 절과 :184 문장만 고친다. S15 시작 전에 develop을 다시 받아 문장 단위 충돌을 확인한다 |
| #137 | `packages/shared/src/index.ts` | 이 토픽은 `protocol/index.ts`에만 재노출을 더하고 `shared/src/index.ts`는 건드리지 않는다(공통 가드) |
| #137 | `world/overlayPendingObjects.ts`, `world/liveCharacterEntry.ts`, `ws/handlers/shopTrade.ts` | 건드리지 않는다(공통 가드). 은행 겹치기는 새 함수 `overlayPendingBankHoldings`로 둔다(S11) |
| `alignment-scalar-range` (#123) | 파일 겹침 없음. 피할 파일: `ws/assembleDeathSeams.ts`, `magic/learning.ts`, `shared/src/schema/character.ts`(스키마 버전), 전투 상태 모듈 | 공통 가드로 고정한다. #123 스펙 §3.6은 `PROTOCOL_VERSION`을 올리지 않는다. 그래도 어느 쪽이든 버전을 올린 토픽이 먼저 병합되면 나중 쪽이 develop 값 + 1로 다시 올린다(S1의 `version.ts`·`version.test.ts`·`index.test.ts` 세 곳) |

### 프로토콜 버전 재조정 규칙

S1이 `PROTOCOL_VERSION`을 develop 값(41) + 1 = 42로 올린다. 이 토픽 브랜치가 병합되기 전에 다른 토픽이 develop의 값을 올리면, develop을 받은 뒤 S1이 바꾼 세 곳을 develop 값 + 1로 다시 올리는 커밋을 하나 더 한다. S10은 와이어를 바꾸지만 버전을 올리지 않는다(같은 PR 안의 미배포 v42를 확장한다). 리뷰가 스펙 §1.3대로 토픽을 S9/S10 경계에서 자르라고 하면 S10이 42 → 43으로 올린다.

## Spec Reference
> Based on: `docs/topics/bank-command-wiring/spec.md`

## Story List

### [x] Story 1: 은행 금화 명령 와이어 계약과 프로토콜 42
- **Type**: tdd
- **Goal**: `item:bank`의 금화 action(balance·deposit·withdraw)과 `bank:result` 금화 variant를 shared 스키마에 더하고 `PROTOCOL_VERSION`을 42로 올린다(스펙 §3.2, G4 금화 부분, D2·D18).
- **Tasks**:
  - [x] T1.1 — Write commands.bank.test.ts for gold actions of item:bank
    - 위치: `packages/shared/src/protocol/commands.bank.test.ts`
    - `balance`: 여분 필드(`amount`·`all`·`target`) 거부, `id` 선택.
    - `deposit`·`withdraw`: `amount`(정수 1..`Number.MAX_SAFE_INTEGER`)만, `all: true`만, 둘 다 없음은 통과(서버가 "얼마를 …" 문구로 거부). `amount`+`all` 동시는 거부, `amount` 0·음수·소수·`MAX_SAFE_INTEGER + 1` 거부, `all: false` 거부.
    - 아직 없는 action(`list`·`store`·`retrieve`)은 거부한다(S10에서 허용으로 바뀐다).
  - [x] T1.2 — Write bankEvents.test.ts for gold bank:result variants
    - 위치: `packages/shared/src/protocol/bankEvents.test.ts`
    - `{type:'bank:result', action:'balance', bankGold}`, `{action:'deposit'|'withdraw', amount, bankGold}`. `amount` 0 허용(D14), 음수 거부, `bankGold` 0..`MAX_BANK_GOLD` 정수, 여분 필드 거부.
  - [x] T1.3 — Add protocol/bankCommands.ts and register it in clientCommandSchema
    - `item:bank` 멤버를 `z.discriminatedUnion('action', [...])`로 두고(`info:query` 선례), deposit·withdraw는 `strictObject` + refine("`amount`와 `all`은 함께 올 수 없다")로 둔다. Zod 4 refine 객체는 discriminatedUnion 멤버로 둘 수 있다(commands.ts:642 주석).
    - `commands.ts`에는 union 등록 한 줄과 import만 더한다(699줄 상한 근접, 스펙 §3.2).
  - [x] T1.4 — Add protocol/bankEvents.ts and register bank:result in serverEventSchema
    - `events.ts`에는 union 등록과 import만 더한다(`shopEvents.ts` 선례).
  - [x] T1.5 — Bump PROTOCOL_VERSION to 42 and update version and index tests
    - `protocol/version.ts` 42, `version.test.ts`·`index.test.ts`의 41 단언을 42로 바꾼다. `protocol/index.ts`에 새 스키마 재노출을 더한다.
    - 버전 41을 단언하는 다른 테스트가 있으면 같이 고친다. 찾기: `grep -rnE 'PROTOCOL_VERSION|protocolVersion' packages --include='*.test.ts' --include='*.test.tsx'`로 나온 파일 중 숫자 41을 단언하는 줄.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/commands.bank.test.ts src/protocol/bankEvents.test.ts src/protocol/version.test.ts src/protocol/index.test.ts` 통과
  - [x] `grep -n 'PROTOCOL_VERSION = 42' packages/shared/src/protocol/version.ts`가 한 줄 출력
  - [x] `git diff --stat -- packages/shared/src/protocol/commands.ts packages/shared/src/protocol/events.ts`에서 두 파일 변경이 각각 import와 union 등록 범위(파일당 10줄 이하)다
  - [x] `pnpm --filter shared test`·`pnpm --filter shared type-check`·`pnpm --filter shared lint`, `pnpm --filter server type-check`·`pnpm --filter client type-check` 통과
  - [x] 공통 가드
- **Done**: c24f964aab858e12a075783f44c23ead7a749b4e
- **Commit**: `feat(shared): 은행 금화 명령과 결과 이벤트를 와이어에 더한다`
  ```
  item:bank 명령에 잔액·입금·출금 action을, bank:result 이벤트에 잔고와
  입출금 결과를 더한다. 입출금은 금액과 모두 중 하나만 싣고 계좌 id는
  싣지 않는다. 프로토콜 버전을 42로 올린다.
  ```

### [x] Story 2: RBANK 상수와 계좌 owner 조회·지연 생성
- **Type**: tdd
- **Goal**: 서버가 캐릭터 id로 계좌를 찾고(`findByOwner`) 없으면 멱등하게 만드는(`ensureForOwner`) 저장소 메서드와 RBANK 방 플래그 상수를 더한다(스펙 §3.4 계좌 해석, D6·D7).
- **Tasks**:
  - [x] T2.1 — Write real-MongoDB tests for findByOwner and ensureForOwner
    - 위치: 기존 `packages/server/src/repo/bankRepository.test.ts`(`mongoTestDb.testutil.ts` 단일노드 replica set)에 `describe`를 더한다.
    - `findByOwner`: 없으면 `null`, 있으면 스키마 통과 문서.
    - `ensureForOwner(owner, newId)`: 처음엔 `{created:true}`이고 `gold: 0`·`_id === newId`·현재 `schemaVersion`. 두 번째 호출은 다른 `newId`를 줘도 `{created:false}`이고 첫 문서를 돌려준다(멱등).
    - 동시 두 호출(`Promise.all`, 서로 다른 `newId`): 문서가 정확히 1건이고 두 결과의 `account._id`가 같으며 `created`가 정확히 하나만 `true`다(중복 키 오류 1회 재조회 흡수).
    - 스키마 검증 실패 경로(빈 `newId` 등)는 쓰기 전에 throw하고 문서 수가 0이다.
  - [x] T2.2 — Implement findByOwner and ensureForOwner in BankRepository
    - `ensureForOwner`: 넣을 문서를 `bankAccountSchema.parse`로 먼저 검증 → `findOneAndUpdate({owner}, {$setOnInsert: {_id, gold:0, schemaVersion}}, {upsert:true, returnDocument:'after', includeResultMetadata:true})` → `lastErrorObject.upserted` 유무로 `created`를 정한다. 중복 키(code 11000)면 `findByOwner` 1회 재조회. 반환 `{ account, created }`.
  - [x] T2.3 — Add RBANK = 39 to world/roomFlags.ts with a data-backed test
    - `mtype.h:340` 출처를 주석으로 단다.
    - 새 파일 `packages/server/src/world/roomFlags.test.ts`: `loadWorldGraph()`로 읽은 방 중 RBANK 비트가 선 방 번호가 정확히 `[11, 1027]`이다(스펙 §1.1).
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/repo/bankRepository.test.ts src/world/roomFlags.test.ts` 통과(실제 MongoDB replica set — 멱등, 동시 호출 1건, `findByOwner`; RBANK 방 두 곳)
  - [x] `grep -n 'export const RBANK = 39' packages/server/src/world/roomFlags.ts`가 한 줄 출력
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드
- **Done**: 4718f2417329ad318398b95a3b42b5233b2ff010
- **Commit**: `feat(server): 은행 계좌를 캐릭터 id로 찾고 없으면 만든다`
  ```
  owner unique 인덱스 upsert로 계좌를 지연 생성한다. 동시 생성의 중복 키
  오류는 한 번 다시 읽어 흡수한다. 은행 방 플래그 RBANK(bit 39)를 더한다.
  ```

### [x] Story 3: 트랜잭션 서비스의 owner CAS·잔고 반환·잔고 조회
- **Type**: tdd
- **Goal**: 은행 쪽 CAS 필터에 `owner: characterId`를 넣고, 입출금이 커밋 뒤 은행 잔고 `{ bankGold }`를 돌려주며, D9 판정용 `readBankGold`를 더한다(스펙 §3.4 트랜잭션 서비스 변경, D8).
- **Tasks**:
  - [x] T3.1 — Add owner-mismatch and bankGold return tests to service tests
    - `bank/bankTransactionService.test.ts`: 필터 객체에 `owner`가 들어가는지, 반환이 `returnDocument:'after'` 문서의 `gold`인지.
    - `bank/bankTransactionService.integration.test.ts`(실제 replica set): 다른 캐릭터 소유 계좌 id로 입금 → `BankCapExceededError`로 abort, 출금 → `InsufficientFundsError`로 abort. 두 계좌·두 캐릭터 금화가 모두 그대로다. 정상 입출금은 `{ bankGold }`가 DB 값과 같다.
    - `readBankGold`: 있는 계좌는 gold, 없는 계좌는 `DocumentNotFoundError`.
  - [x] T3.2 — Add owner to bank-side CAS filters and return { bankGold }
    - `deposit`·`withdraw` 반환 타입을 `Promise<{ readonly bankGold: number }>`로 바꾼다. 콜백 안에서 마지막 실행의 `credited.gold`·`debited.gold`를 지역 변수에 담아 `withTransaction` 뒤 돌려준다(콜백 재시도 시 마지막 값).
    - 모듈 머리말의 "에러 구분의 한계" 문단은 "계좌를 먼저 보장하므로(D6) 매칭 0은 값 위반 또는 owner 불일치"로 고친다.
  - [x] T3.3 — Add readBankGold with majority read concern
    - `bankAccounts.findOne({_id}, {readConcern: {level:'majority'}})`. 문서가 없으면 `DocumentNotFoundError`.
  - [x] T3.4 — Keep the coordinator compiling against the new return type
    - `bankGoldCoordinator.ts`의 `transact` 콜백 타입만 `Promise<unknown>`을 받게 넓힌다. 반환값 전달은 S4에서 한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/bank/bankTransactionService` 통과(단위 + 실제 replica set 통합 — owner 불일치 abort·금화 불변, `bankGold` 반환, `readBankGold`)
  - [x] `grep -nE 'owner: characterId' packages/server/src/bank/bankTransactionService.ts`가 두 줄(입금·출금 필터) 출력
  - [x] 기존 `bankGoldCoordinator` 단위·통합·property 테스트가 그대로 통과: `pnpm --filter server exec vitest run src/bank/bankGoldCoordinator`
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드
- **Done**: f3d9131ee0eb919d910874df4bb165ffccbef47b
- **Commit**: `feat(server): 은행 트랜잭션이 계좌 소유자를 확인하고 잔고를 돌려준다`
  ```
  은행 쪽 조건부 갱신 필터에 owner를 넣어 남의 계좌로 금화가 움직이지
  않게 한다. 입출금은 커밋 뒤 은행 잔고를 돌려주고, 커밋 결과 판정용
  majority 잔고 조회를 더한다.
  ```

### [x] Story 4: 조정기 잔고 반환과 커밋 결과 불확실 판정
- **Type**: tdd
- **Goal**: `BankGoldCoordinator.deposit/withdraw`가 `{ bankGold }`를 돌려주고, `UnknownTransactionCommitResult`를 fence가 열린 채 잔고 재조회로 커밋/abort 판정한다(스펙 §3.7, D9, 넘겨받은 T1). 조정 흐름(fence 키·예약·재마킹·release 순서)은 바꾸지 않는다(D1).
- **Tasks**:
  - [x] T4.1 — Add unit tests for bankGold return and uncertain commit resolution
    - `bank/bankGoldCoordinator.test.ts`에 더한다:
      - 성공 시 반환 `bankGold`가 서비스 값과 같다.
      - 트랜잭션 전 fence 안에서 `readBankGold`가 1회 불린다(호출 순서: open 대기 → readBankGold → 트랜잭션).
      - 불확실 오류(`hasErrorLabel('UnknownTransactionCommitResult') === true`) + 재조회 `before + amt`(입금)/`before − amt`(출금) → 커밋 반영(`onCommit` 경로 재마킹), 반환 `bankGold` = 관측값.
      - 재조회 `before` → abort 반영(입금 환불·출금 라이브 재마킹), reject.
      - 관측값이 둘 다 아님·재조회 3회 모두 실패 → abort 반영 + `logger.error` 1건(characterId·bankAccountId·방향·amt·before·관측값 포함) + `BankCommitUnknownError`로 reject.
      - 판정 동안 fence가 유지된다: 재조회 대기 중 `release`가 불리지 않는다(fake fence의 release 시점 기록).
      - 트랜잭션 전 `readBankGold` 실패 → 트랜잭션 0회, abort 반영, reject.
      - 다른 오류(라벨 없음)는 기존처럼 재조회 없이 abort 반영.
    - 재조회 대기는 주입한 `wait(ms)` seam으로 즉시 끝낸다.
  - [x] T4.2 — Extend coordinator property test with uncertain-commit generator
    - `bank/bankGoldCoordinator.property.test.ts`: 트랜잭션 래퍼가 무작위로 "실제 커밋 후 불확실 오류" 또는 "abort 후 불확실 오류"를 내게 하는 생성기를 더하고, 기존 금화 합 보존 불변식(캐릭터 + 은행 = 초기 합)을 다시 확인한다. 생성기가 두 경우를 모두 만들었음을 세는 비-vacuity 단언을 둔다.
  - [x] T4.3 — Implement bankGold return and uncertain commit resolution in runFenced
    - deps의 `transactions` Pick에 `readBankGold`를 더하고, `wait?: (ms: number) => Promise<void>`(기본 `setTimeout` 기반)를 더한다.
    - `runFenced`는 open 대기 → `before = await readBankGold` → 트랜잭션. 불확실 오류면 `readBankGold`를 최대 3회(대기 50·100·200ms) 다시 읽어 판정한다. 커밋이면 `onCommit`, 아니면 `onAbort`, 그 뒤 `release()`는 기존처럼 같은 동기 블록의 finally에서 한다.
    - 판정 불가 시 핸들러가 `error{internal}`로 바꿀 수 있게 전용 오류 `BankCommitUnknownError`를 export해 던진다.
    - 모듈 머리말 "알려진 한계 — 커밋 결과 불확실" 절을 새 판정 규칙으로 바꾼다.
  - [x] T4.4 — Update coordinator testutil to wire readBankGold from the real service
    - `bank/bankGoldCoordinator.testutil.ts`의 `transactions`에 `readBankGold`를 싣는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/bank/bankGoldCoordinator` 통과(단위·통합·property — 반환값, 불확실 커밋/abort/판정 불가, fence 유지, 비-vacuity)
  - [x] `grep -n 'UnknownTransactionCommitResult' packages/server/src/bank/bankGoldCoordinator.ts`가 판정 코드 줄을 출력하고, `grep -n '#275' packages/server/src/bank/bankGoldCoordinator.ts`가 exit 1(넘긴 한계 문구 해소)
  - [x] fence 등록·예약 차감·재마킹·release 순서를 단언하던 기존 테스트가 유지된다: `git diff -- packages/server/src/bank/bankGoldCoordinator.test.ts`에 `-  it(`로 시작하는 삭제 줄이 없다
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드
- **Done**: be5fe2ea1ae94b9f4f39022c1728b53c11c57e80
- **Commit**: `feat(server): 은행 커밋 결과가 불확실하면 잔고를 다시 읽어 판정한다`
  ```
  fence 안에서 트랜잭션 전 잔고를 읽어 두고, 커밋 결과 불확실 오류면
  잔고를 다시 읽어 커밋과 abort를 가른다. 판정하지 못하면 abort로
  반영하고 운영 대사용 error 로그를 남긴다. 입출금은 은행 잔고를 돌려준다.
  ```

### [x] Story 5: 캐릭터별 은행 직렬 레인
- **Type**: tdd
- **Goal**: 같은 캐릭터의 은행 작업을 도착 순서대로 하나씩 실행하고 대기 상한(진행 1 + 대기 4)을 두는 `BankLane`을 만든다(스펙 §3.3, G1, D4·D5).
- **Tasks**:
  - [x] T5.1 — Write bankLane.test.ts for ordering, isolation, and capacity
    - 위치: `packages/server/src/bank/bankLane.test.ts`
    - 같은 캐릭터의 둘째 작업은 첫째가 정착(resolve·reject·동기 throw 모두)한 뒤 시작한다.
    - 다른 캐릭터의 작업은 병행 시작한다.
    - `isIdle(id)`: 진행 중 작업이 없을 때만 `true`.
    - 대기 4개가 찬 상태의 다섯째 대기 투입은 `BankLaneFullError`를 동기로 던지고 대기열은 그대로다.
    - 작업이 throw·reject해도 다음 작업이 돈다. 이때 `onTaskError(err, characterId)` 콜백이 1회 불린다.
    - 모든 작업이 끝나면 캐릭터 항목이 Map에서 지워진다(메모리 누수 없음).
  - [x] T5.2 — Implement bank/bankLane.ts with BANK_LANE_MAX_QUEUED = 4
    - `createBankLane({ onTaskError })` → `{ submit(characterId, task: () => Promise<void> | void): void, isIdle(characterId): boolean }`. `characterId` 키 동적 조회라 실제 `Map`을 쓴다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/bank/bankLane.test.ts` 통과
  - [x] `grep -n 'BANK_LANE_MAX_QUEUED = 4' packages/server/src/bank/bankLane.ts`가 한 줄 출력
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드
- **Done**: 45e649270b9f6a659b840622ca1ebf74e345eaec
- **Commit**: `feat(server): 캐릭터별 은행 작업을 차례로 실행하는 레인을 더한다`
  ```
  같은 캐릭터의 은행 작업은 도착 순서대로 하나씩 실행하고 진행 1개와
  대기 4개를 넘으면 동기로 거부한다. 작업 하나의 실패는 레인을 멈추지
  않는다. 다른 캐릭터와 은행 아닌 명령은 막지 않는다.
  ```

### [x] Story 6: 금화 명령 판정 표와 은행 deps 조립
- **Type**: tdd
- **Goal**: 잔액·입금·출금의 동기 판정 표와 원문 문구 `BANK_MESSAGES`, 은행 핸들러 deps 타입과 조립 함수 `assembleBankDeps`(조정기·레인 1회 생성)를 만든다(스펙 §3.6, D3·D5·D13).
- **Tasks**:
  - [x] T6.1 — Write bankGates.test.ts rows for balance, deposit, and withdraw
    - 위치: `packages/server/src/ws/bankGates.test.ts`. 상점 `shopGates.test.ts` 형태로, 앞 단계를 모두 통과하는 입력을 갖춘 뒤 한 단계씩 실패시킨다(다층 guard 원칙).
    - 잔액: RBANK 아님 → "은행에서만 가능합니다."
    - 입금: RBANK → 금액 없음 "얼마를 입금하시려고요?" → `amount` > 라이브 소지금 "당신은 그만큼의 돈을 가지고 있지 않습니다." `all`은 소지금 검사를 건너뛴다.
    - 출금: RBANK → 금액 없음 "얼마를 출금하시려고요?". 잔고 부족은 동기 표에 없다(DB 판정).
    - 문구는 원문과 바이트 단위로 같다(상한 초과 문구의 앞뒤 `\n` 포함, D15).
  - [x] T6.2 — Implement ws/bankGates.ts with BANK_MESSAGES for gold commands
    - `BANK_MESSAGES`에 금화 명령의 거부 문구 전부와 레인 포화 포트 문구 "은행 일을 보고 있습니다. 잠시 후 다시 하세요."(D5·OQ9 권장값)를 둔다. `checkBankGoldGates(input)`은 규칙 배열의 첫 실패를 돌려준다.
  - [x] T6.3 — Write bankDeps.test.ts asserting reference-shared instances
    - 위치: `packages/server/src/ws/bankDeps.test.ts`
    - `assembleBankDeps(castDeps, itemDeps, inputs)` 결과의 `liveRegistry`·`resolveRoom`·`sendToCharacter`·`sendToRoom`·`resolveCharacterName`·`resolveActorFlags`·`logger`·`markCharacterDirty`가 입력과 같은 참조다(`assembleShopDeps` 선례).
    - 조정기·레인은 호출 1회에 1개씩 만들어진다. 조정기의 `fence`·`peekPendingCharacter`·`transactions`가 `inputs`에서 온다.
  - [x] T6.4 — Implement ws/bankDeps.ts with BankWiringInputs and assembleBankDeps
    - `BankWiringInputs`(금화 부분): `transactions: Pick<BankTransactionService,'deposit'|'withdraw'|'readBankGold'>`, `bankAccounts: Pick<BankRepository,'findByOwner'|'ensureForOwner'>`, `openFence`, `peekPending(collection,id)`, 원시 `markDirty`, `newBankAccountId: () => string`.
    - `assembleBankDeps`가 `createRebaseCharacterSnapshotGold(inputs.markDirty, logger)`·`new BankGoldCoordinator(...)`·`createBankLane(...)`를 한 번씩 만든다. 레인의 `onTaskError`는 `logger.error`다.
    - 라우터 모듈을 import하지 않는다(순환 방지, `shopDeps.ts` 선례). 아이템 deps는 필드 구조 타입으로 받는다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/bankGates.test.ts src/ws/bankDeps.test.ts` 통과
  - [x] `grep -n "from './router.js'" packages/server/src/ws/bankDeps.ts`가 exit 1, 출력 없음
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드
- **Done**: 468f11c1074afe068ca5f39d7ba593185fad4004
- **Commit**: `feat(server): 은행 금화 명령 판정 표와 의존 조립을 더한다`
  ```
  잔액·입금·출금의 판정 순서와 원문 문구를 한 표에 둔다. 은행 핸들러
  의존은 시전·아이템 의존 인스턴스를 그대로 싣고, 금화 조정기와 직렬
  레인은 조립 때 한 번만 만든다.
  ```

### [x] Story 7: 잔액·입금·출금 핸들러와 비동기 브리지
- **Type**: tdd
- **Goal**: `createBankHandler`가 금화 세 action의 동기 거부를 반환값으로, 비동기 결과·거부를 `sendToCharacter`로 내보낸다(스펙 §3.3·§3.4, G1·G2, D3·D6·D14).
- **Tasks**:
  - [x] T7.1 — Write bankCommand.gold.test.ts with fake coordinator and accounts
    - 위치: `packages/server/src/ws/handlers/bankCommand.gold.test.ts`(+ 공용 `bankCommand.testutil.ts`). fake 조정기·fake 계좌 저장소·실제 `DirtyTracker` 기반 마킹 기록.
    - 동기 거부는 반환값 `error{rule_rejected, 원문, correlationId}`이고 `sendToCharacter` 0건, 레인 투입 0건.
    - 통과하면 반환 `undefined`이고, 정착 뒤 `sendToCharacter`로 `character:stats` → `bank:result` 순서로 온다.
    - 잔액: 계좌 없음 → `bankGold: 0`이고 `ensureForOwner` 0회. 있음 → 계좌 gold.
    - 입금: `ensureForOwner` 1회 → `coordinator.deposit(characterId, account._id, amount)`. `all`이면 그 시점 라이브 소지금. 소지금 0의 `입금 모두` → 트랜잭션 0회 + `bank:result{deposit, amount:0, bankGold}`.
    - 출금: `all`이면 `account.gold`. 잔고 0의 `출금 모두` → 트랜잭션 0회 + 0냥 결과.
    - 오류 대응: `BankCapExceededError` → 상한 문구 + 환불을 알리는 `character:stats`. 입금의 조정기 동기 `InsufficientFundsError` → 소지금 부족 문구. 출금의 `InsufficientFundsError` → "당신은 그만큼의 돈을 저금해두지 않았습니다.". `BankOperationInProgressError`·`BankLaneFullError` → 포트 문구. `CharacterNotLiveError` → 전송 0건. `BankCommitUnknownError`·`SaveEngineShuttingDownError`·그 밖 → `logger.error` + `error{internal}`.
    - 레인이 바쁠 때 도착한 명령은 반환 `undefined`이고, 차례가 오면 그때 상태로 동기 게이트를 다시 판정해 거부도 `sendToCharacter`로 보낸다(예: 첫 입금이 소지금을 줄인 뒤 둘째 입금이 소지금 부족).
    - 레인 포화 → 동기 반환 포트 문구.
    - 세션 종료 뒤 정착(`liveRegistry.get` 없음) → 전송 0건, 마킹 0건.
    - 은신(PHIDDN)을 풀지 않는다: `releaseStealth` 호출 0회(D17). 금화 명령은 `sendToRoom` 0회.
  - [x] T7.2 — Implement ws/handlers/bankCommand.ts with action dispatch and lane
    - `createBankHandler(deps)`: `command.type !== 'item:bank'`이면 `undefined`. action 분기 → `deps.lane.isIdle(actorId)`이면 동기 단계를 즉시 돌리고, 아니면 동기 단계째로 레인에 넣는다. 이 Story는 `balance`·`deposit`·`withdraw`만 처리한다.
  - [x] T7.3 — Implement ws/handlers/bankGold.ts async flows and error mapping
    - 오류 클래스 → 이벤트 대응은 표 하나(`instanceof` 순서 고정)로 둔다. 함수는 50줄 이하로 나눈다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/bankCommand` 통과(동기 반환·비동기 전송, 이벤트 순서, 오류 클래스별 문구, 0냥 경로 트랜잭션 0회, 잔액 계좌 미생성, 대기 명령 재판정, 세션 종료 무변화, 은신 미해제)
  - [x] `grep -n 'releaseStealth' packages/server/src/ws/handlers/bankCommand.ts packages/server/src/ws/handlers/bankGold.ts`가 exit 1, 출력 없음
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드
- **Done**: b78f9faa6fa3698d0846f71cdf40b6837f8699b4
- **Commit**: `feat(server): 잔액·입금·출금 핸들러를 더한다`
  ```
  동기 판정 거부는 응답으로 바로 돌려주고, 계좌 조회와 트랜잭션 결과는
  끝난 시점에 본인에게 보낸다. 앞 은행 명령이 진행 중이면 차례를 기다려
  그때 상태로 다시 판정한다. 잔액 조회는 계좌를 만들지 않는다.
  ```

### [x] Story 8: 은행 금화 명령 조립 경로와 실제 DB 통합 테스트
- **Type**: tdd
- **Goal**: `BankWiringInputs`를 `index.ts` → `buildApp` → `registerWebsocket` → `buildGameCommandDeps`로 넘겨 `item:bank`를 등록하고, 실제 MongoDB replica set에서 금화 흐름을 검증한다(스펙 D13, §3.11 B1·B5·B6). `liveWorldWiring.ts`는 바꾸지 않는다.
- **Tasks**:
  - [x] T8.1 — Write bankLiveWorld.integration.test.ts for B1, B5, and B6
    - 위치: `packages/server/src/ws/bankLiveWorld.integration.test.ts`(라이브 월드 묶음 + 실제 `SaveEngine` + 실제 `BankTransactionService`, `mongoSocketHarness.testutil.ts`·`shopLiveWorld.integration.test.ts` 선례).
    - B1: 방 1027에서 입금 → `shutdown()` → DB 캐릭터 금화·은행 잔고가 `bank:result`와 같다. RBANK 아닌 방 → `error{rule_rejected}`, DB 불변.
    - B5: 타인 계좌 id를 조정기에 직접 넣은 입금 → abort, 두 계좌·두 캐릭터 금화 불변(D7·D8).
    - B6: 입금 직후 잔액(레인 대기) → 잔액이 입금 반영 값.
    - 출금 성공 → `shutdown()` 뒤 DB 합 보존.
  - [x] T8.2 — Write registration tests for item:bank in router and commandRegistryDeps
    - `bank` deps가 있으면 `item:bank`가 등록되고, 은행 입력이 없으면 미등록(`unknown_type`)이다.
  - [x] T8.3 — Thread BankWiringInputs through index, app, plugin, and command deps
    - `buildApp(deps.bankWiringInputs?)` → `registerWebsocket(..., liveWorldDeps, bankWiringInputs?)` → `buildGameCommandDeps(wiring, liveWorld, bankInputs?)`가 `bank: assembleBankDeps(wiring.castDeps, wiring.itemDeps, bankInputs)`를 싣는다. `router.ts`의 `GameCommandDeps`에 `bank?: BankHandlerDeps`를 더하고 `registry.set('item:bank', createBankHandler(deps.bank))`.
    - `index.ts`: `new BankTransactionService(conn.client, conn.db)`, `bank`(BankRepository), `saveEngine.openFence`·`peekPending`·`markDirty` 화살표 위임, `newBankAccountId`(ObjectId 16진 문자열)로 `bankWiringInputs`를 만든다.
    - 통합 하니스(`mongoSocketHarness.testutil.ts`)에 같은 입력을 선택 인자로 더한다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/bankLiveWorld.integration.test.ts` 통과(실제 MongoDB replica set — B1·B5·B6, 출금 합 보존)
  - [x] `pnpm --filter server exec vitest run src/ws/router src/ws/commandRegistryDeps src/ws/plugin` 통과
  - [x] `grep -n "'item:bank'" packages/server/src/ws/router.ts`가 한 줄 출력
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint`·`pnpm --filter server build` 통과
  - [x] 공통 가드(특히 `liveWorldWiring.ts` diff 없음, 779줄 이하)
- **Done**: 8024bfb61f7a37467a3089b6407bc96be65935a5
- **Commit**: `feat(server): 은행 금화 명령을 게임 소켓에 연결한다`
  ```
  트랜잭션 서비스·계좌 저장소·fence·보류 조회를 라이브 월드 묶음과 따로
  부팅에서 명령 레지스트리까지 넘기고 item:bank를 등록한다. 실제 replica
  set에서 입출금 영속, 남의 계좌 거부, 연속 명령 순서를 확인한다.
  ```

### [x] Story 9: 클라이언트 금화 동사 해석과 표시
- **Type**: tdd
- **Goal**: 웹 클라이언트가 `잔액`·`입금`·`출금`을 `item:bank`로 해석하고 결과를 원문으로 그린다. 냥 판정·`atol` 해석은 `argForms.ts`로 옮겨 금화 버리기와 공유한다(스펙 §3.8 금화 부분). `보관물`·`받아`는 passthrough로 남는다.
- **Tasks**:
  - [x] T9.1 — Write interpretBankCommand.test.ts for bank, deposit, and withdraw
    - 위치: `packages/client/src/commandLine/interpretBankCommand.test.ts`
    - `잔액 아무거나` → `{action:'balance'}`(인자 무시). 인자 0개·2개 입금 → 금액 없이 전송. `모두` → `all:true`. `100냥` → `amount:100`. `냥`(코드 포인트 1개)·`abc` → "사용법 : 몇냥 입금"/"사용법 : 몇냥 출금" 로컬 거부. `abc냥`·`-5냥` → "돈의 단위는 음수가 될수 없습니다.". 안전 정수 초과 → 입금 "당신은 그만큼의 돈을 가지고 있지 않습니다."/출금 "당신은 그만큼의 돈을 저금해두지 않았습니다.".
    - `interpretCommandLine('보관물')`·`interpretCommandLine('칼 받아')`는 여전히 passthrough다.
  - [x] T9.2 — Move isMoneyWord and atol parsing into argForms.ts
    - `interpretItemCommand.ts`의 냥 판정·`atol` 앞부분 해석을 `argForms.ts`의 export 함수로 옮기고 금화 버리기는 그것을 부른다. 기존 `interpretItemCommand.test.ts`는 수정 없이 통과한다.
  - [x] T9.3 — Implement interpretBankCommand and register three verbs
    - `interpretCommandLine.ts` `HANDLERS`에 `bank`·`deposit`·`withdraw` 세 줄을 더한다(`oracleVerbTable.ts`는 이미 동사를 갖고 있어 바꾸지 않는다).
  - [x] T9.4 — Write describeBankEvent tests and implement gold result texts
    - 위치: `packages/client/src/components/describeBankEvent.ts`·`.test.ts`. 잔액 "당신의 잔고는 N냥입니다.", 입금 "당신은 N냥을 입금했습니다.\n은행의 잔고가 M냥이 되었습니다.", 출금도 같은 형태(줄바꿈 포함 원문). `describeEvent.ts`에 위임 두 줄을 더한다. `bank:result` 분기는 반환 타입을 `string | undefined`로 두고 `default: return undefined` 폴백을 넣어, S10이 `store`·`retrieve` variant를 더해도(S14 전) client type-check가 깨지지 않게 한다.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretBankCommand.test.ts src/commandLine/interpretItemCommand.test.ts src/commandLine/interpretCommandLine src/components/describeBankEvent.test.ts` 통과
  - [x] `git diff --name-only -- packages/client/src/commandLine/interpretItemCommand.test.ts packages/client/src/commandLine/oracleVerbTable.ts`가 빈 출력(공유 헬퍼 이동 회귀 없음)
  - [x] `pnpm --filter client test`·`pnpm --filter client type-check`·`pnpm --filter client lint`·`pnpm --filter client build` 통과
  - [x] 공통 가드
- **Done**: 8c5e82c53a267609e407c5617c5455a4424ec455
- **Commit**: `feat(client): 잔액·입금·출금 입력을 해석하고 결과를 원문으로 보인다`
  ```
  세 동사를 은행 명령으로 바꾸고 냥 금액 형식 오류는 로컬에서 원문으로
  거부한다. 냥 판정과 금액 해석은 금화 버리기와 같은 헬퍼를 쓴다.
  보관물·받아는 아직 그대로 지나간다.
  ```

<!-- 경계: 위 S1~S9가 공통 기반 + 금화 명령(G1+G2), 아래 S10~S14가 물품 보관(G3)이다. -->

### [x] Story 10: 은행 물품 명령 와이어 계약
- **Type**: tdd
- **Goal**: `item:bank`에 list·store·retrieve action을, 이벤트에 `bank:list`·`bank:observed`와 `bank:result` store·retrieve variant를 더한다(스펙 §3.2 물품 부분). 버전은 올리지 않는다(위 "프로토콜 버전 재조정 규칙").
- **Tasks**:
  - [x] T10.1 — Extend commands.bank.test.ts with list, store, and retrieve shapes
    - `list`: 여분 필드 거부. `store`: `target` 또는 `all:true` 필수, `ordinal`(1..99)은 `target`이 있고 `all`이 없을 때만, `all`의 `target`은 `모든X`의 X. `retrieve`: `target` 없음 허용(서버가 원문 거부), `ordinal`은 `target`이 있을 때만, `all` 형태는 store와 같다. `target` 상한 `COMMAND_TARGET_MAX`(상점 `itemNameShape` 재사용).
    - T1.1의 "list·store·retrieve 거부" 케이스를 허용 케이스로 바꾼다.
  - [x] T10.2 — Extend bankEvents.test.ts with bank:list, bank:observed, and item results
    - `failed`는 store·retrieve에서만, `vanished`·`goldNow`는 retrieve에서만 허용(refine). `goldNow` 원소는 비음수 안전 정수. `bank:observed.actor`는 `OccupantRef`.
  - [x] T10.3 — Add item actions to bankCommands.ts and events to bankEvents.ts
    - `commands.ts`는 S1의 등록 줄로 충분하므로 바꾸지 않는다. 새 이벤트 type 두 개(`bank:list`·`bank:observed`)는 `events.ts` union에 등록 한 줄씩 더한다. `protocol/index.ts`에 재노출을 더한다.
  - [x] T10.4 — Answer item actions with unknown_type until the server wires them
    - S12·S13 전까지 `createBankHandler`가 list·store·retrieve에 `error{unknown_type, correlationId}`를 돌려준다(router가 미등록 type에 쓰는 코드와 같다). `bankCommand.gold.test.ts`에 action별 단언 3건을 더한다. S12가 list·store, S13이 retrieve에서 이 응답을 걷어 낸다.
- **Completion Criteria**:
  - [x] `pnpm --filter shared exec vitest run src/protocol/commands.bank.test.ts src/protocol/bankEvents.test.ts src/protocol/index.test.ts` 통과
  - [x] `pnpm --filter server exec vitest run src/ws/handlers/bankCommand` 통과(item action 임시 응답)
  - [x] `git diff --name-only -- packages/shared/src/protocol/version.ts packages/shared/src/protocol/version.test.ts packages/shared/src/protocol/commands.ts`가 빈 출력(버전·명령 union 미변경)
  - [x] `pnpm --filter shared test`·`pnpm --filter shared type-check`·`pnpm --filter shared lint`, `pnpm --filter server test`·`pnpm --filter server type-check`, `pnpm --filter client type-check` 통과
  - [x] 공통 가드
- **Done**: 789c4ee07ec838440433423312f4f51eb47f59ab
- **Commit**: `feat(shared): 은행 보관물 목록·보관·인출 명령과 이벤트를 더한다`
  ```
  item:bank에 목록·보관·인출 action을, 보관함 목록·결과·관찰 이벤트를
  더한다. 보관과 인출은 이름·서수 또는 모두를 싣고, 결과에는 실패 안내와
  사라진 물건, 받은 금화 뒤 소지금을 싣는다.
  ```

### [x] Story 11: 은행 보관 집합 겹치기와 순수 판정, 직접 write 서비스 삭제
- **Type**: tdd
- **Goal**: 보관 집합을 저장소 + objects pending 겹치기로 읽는 `bank/bankVault.ts`(`BANK_SLOT_LIMIT`·`overlayPendingBankHoldings`·`loadBankVault`·`planStoreAll`·`planRetrieveAll`)를 만들고, `BankItemService`와 그 테스트를 지운다(스펙 §3.5, D10·D11·D12, T5·T7).
- **Tasks**:
  - [x] T11.1 — Write bankVault.test.ts for overlay rules and ordering
    - 위치: `packages/server/src/bank/bankVault.test.ts`
    - owner=이 계좌인 pending은 추가·교체, owner가 다른 주체(캐릭터·다른 계좌)인 pending은 저장소에 있어도 제외, 툼스톤 id 제외, 스키마에 안 맞는 스냅샷은 `logger.error` 1건 후 그 건만 건너뜀, 입력 배열 불변.
    - 결과가 보관함 순서(지금은 `compareIdBytes(_id)`, D12)로 정렬된다.
    - `loadBankVault`: `ensureForOwner` → 같은 동기 구간에서 `peekPendingObjects()`를 읽은 뒤 `findByOwner({type:'bank', id})`를 시작한다(호출 순서 기록으로 확인).
  - [x] T11.2 — Write planStoreAll and planRetrieveAll decision-order tests
    - `planStoreAll`: 대상은 미착용 소지품 순서, PDINVI 아니면 OINVIS 제외, `모든X`는 `matchesTargetName` 접두 규칙. 항목별 questnum·class<DM 건너뜀 → OEVENT 건너뜀 → OCONTN 실패 → 누적 slot 200 가득 실패 → 보관. 결과 `{ stored, failed }`.
    - `planRetrieveAll`: 대상 OSCENE·ONOTAK·OHIDDN 제외, PDINVI 아니면 OINVIS 제외. 항목별 무게 초과 또는 개수 > 150 → heavy, OTEMPP 해제(`takeAllTransition`), OEVENT·비ONEWEV → 건너뜀, MONEY → 소지금 가산 + 툼스톤(가산이 안전 정수 밖이면 건너뜀), 그 밖 → 인벤 삽입. 앞 성공이 바꾼 무게·개수로 매번 다시 본다. 결과 `{ taken, money, heavy, goldNow }`.
  - [x] T11.3 — Implement bank/bankVault.ts
    - OCONTN은 물건 인스턴스 `flags`로 판정한다(`items/carryState.ts:55`·`items/allContainer.ts:144` 방식, 템플릿 인덱스 추가 없음).
    - `world/overlayPendingObjects.ts`를 import·일반화하지 않는다(병행 #137).
  - [x] T11.4 — Delete BankItemService and its unit and integration tests
    - `bank/bankItemService.ts`·`.test.ts`·`.integration.test.ts` 삭제. `BANK_SLOT_LIMIT = 200`은 `bankVault.ts`로 옮긴다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/bank/bankVault.test.ts` 통과(겹치기 규칙, 정렬, 호출 순서, 두 계획 함수의 판정 순서·누적)
  - [x] `grep -rnE 'BankItemService|bankItemService' packages/server/src --include='*.ts'`가 exit 1, 출력 없음
  - [x] `grep -rln 'compareIdBytes' packages/server/src/bank packages/server/src/ws --include='bank*.ts'`가 `packages/server/src/bank/bankVault.ts` 한 줄만 출력(보관함 정렬 비교 한 곳, D12)
  - [x] `pnpm --filter server test`(커버리지 80% 유지)·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드
- **Done**: 0c150b3bfb38da2d5dbf2f2bf8f7c7da47e0aeb0
- **Commit**: `feat(server): 은행 보관 집합을 저장소와 보류 스냅샷으로 겹쳐 읽는다`
  ```
  은행 소유 물건은 저장소 조회 위에 objects 보류 스냅샷을 겹쳐 읽고,
  모두 보관과 모두 인출의 항목별 판정을 순수 함수로 둔다. 물건 소유를
  DB에 바로 쓰던 서비스를 지우고 보관 한도 규칙만 옮긴다.
  ```

### [x] Story 12: 보관물 목록과 보관(단일·모두) 연결
- **Type**: tdd
- **Goal**: `보관물`(목록), `보관물 X`, `보관물 모두`·`모든X`가 보관 집합을 읽은 뒤 적용 단계에서 라이브 인벤 제거 + `markObjectDirty`(owner 교체)로 소유를 옮긴다(스펙 §3.5 보관 부분, D10). 실제 DB 통합으로 보관 쪽 B2·B3·B4를 확인한다.
- **Tasks**:
  - [x] T12.1 — Add store and list rows to bankGates.test.ts
    - 보관물 X: RBANK → 미착용 소지품 지목 실패 "당신은 그런것을 갖고 있지 않습니다."(동기) → (적용) 보관 집합 ≥ 200 "보관함 안에 더이상 넣을 수 없습니다.\n" → OCONTN "보따리 종류는 보관할 수 없습니다.\n". 가득 찬 보관함에 컨테이너 보관 → slot 문구가 먼저다.
    - 모두: 넣은 것 없음 "당신은 보관시킬 물건을 아무것도 갖고 있지 않습니다.", 실패만 있음 "더이상 물건을 보관시킬 수 없습니다.".
  - [x] T12.2 — Write bankVaultTrade.test.ts and bankObservers.test.ts for store
    - 마킹 내용: `markObjectDirty({...doc, owner:{type:'bank', id}})` 물건마다 1회, 캐릭터 마킹 0회(금화 불변, §3.5 마킹 순서). 인벤에서 빠진 새 배열로 register 1회. `inventory:removed`(물건마다) → `bank:result{store, items, failed?}` 순서. 관찰 `bank:observed`는 본인 제외 같은 방 점유자에게 1건씩이고 투명 행위자는 상점 관찰과 같은 규칙으로 가린다.
    - 적용 단계 재해석: 비동기 단계 중 물건이 인벤에서 사라졌으면 "당신은 그런것을 갖고 있지 않습니다." 거부, 세션 종료면 무변화.
  - [x] T12.3 — Add list and store cases to bankCommand tests
    - 위치: `ws/handlers/bankCommand.vault.test.ts`. 보관물(인자 없음): 계좌를 새로 만들면 `bank:list{hasAccount:false, items:[]}`, 있으면 가시성(OHIDDN·OSCENE 제외, PDINVI 없으면 OINVIS 제외)으로 거른 이름 목록. 은신 미해제.
  - [x] T12.4 — Implement list and store in bankVaultTrade, bankObservers, and handler
    - `ws/handlers/bankVaultTrade.ts`(목록·보관 적용), `ws/handlers/bankObservers.ts`(`notifyBankObservers`), `bankCommand.ts`의 list·store 분기와 `bankGates.ts`의 보관 행. S10의 임시 응답을 list·store에서 걷어 낸다.
  - [x] T12.5 — Extend BankWiringInputs with object lookup and pending objects
    - `bankDeps.ts`의 `BankWiringInputs`에 `findObjectsByOwner`(ObjectRepository)·`peekPendingObjects`를, `BankHandlerDeps`에 아이템 deps의 `markObjectDirty`·`markObjectDeleted`를 더한다. `index.ts`와 통합 하니스에 두 줄씩 더한다. `bankDeps.test.ts`에 새 필드의 참조 동일성 단언을 더한다.
  - [x] T12.6 — Add store-side B2, B3, and B4 to bankLiveWorld.integration.test.ts
    - B2(보관): 보관 → flush 전 재접속(hydrate) → 인벤에 없고 `보관물` 목록에 있다.
    - B3(보관): 보관 직후 엔진을 버리고(크래시 모사) DB를 읽으면 물건은 캐릭터 소유 한 건이다.
    - B4: 물건의 옛 스냅샷(owner=캐릭터)이 큐에 있는 상태에서 보관 → `shutdown()` → DB owner=은행.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/bankGates.test.ts src/ws/handlers/bankVaultTrade.test.ts src/ws/handlers/bankObservers.test.ts src/ws/handlers/bankCommand src/ws/bankDeps.test.ts` 통과
  - [x] `pnpm --filter server exec vitest run src/ws/bankLiveWorld.integration.test.ts` 통과(실제 MongoDB replica set — 보관 B2·B3·B4와 S8의 B1·B5·B6)
  - [x] `grep -rn 'updateById' packages/server/src/bank packages/server/src/ws/handlers --include='bank*.ts' --exclude='*.test.ts'`가 exit 1, 출력 없음(물건 직접 write 없음; 테스트 파일은 조정기 테스트의 캐릭터 저장소 목 때문에 제외 — S12 진행 중 조정)
  - [x] `pnpm --filter server test`·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드
- **Done**: be370100f4c363cac749d9b52bb280862c359bc7
- **Commit**: `feat(server): 은행 보관물 목록과 보관을 연결한다`
  ```
  보관함 목록은 원본 가시성 규칙으로 거른다. 보관은 라이브 소지품에서
  빼고 물건 owner를 은행 계좌로 바꿔 쓰기 지연 저장에 올린다. 옛 보류
  스냅샷은 키별 최신 교체로 밀려나 소유가 되돌아가지 않는다.
  ```

### [x] Story 13: 받아(단일·모두) 연결과 물품 보존 property
- **Type**: tdd
- **Goal**: `받아 X`, `받아 모두`·`모든X`가 보관 집합에서 물건을 꺼내 라이브 인벤에 넣고 owner를 캐릭터로 바꾼다. OPERMT 승격·OEVENT 소멸·MONEY 가산을 처리하고, 물품 보존 property로 복제·소실이 없음을 확인한다(스펙 §3.5 받아 부분, D16, §3.11 property).
- **Tasks**:
  - [x] T13.1 — Add retrieve rows to bankGates.test.ts
    - RBANK → 인자 없음 "은행으로부터 무엇을 받으시려고요?"(동기) → (적용) 보관함 지목 실패 "그 안에 그런것은 없어요." → `carryState(live).invCount > 150` "당신은 더이상 가질 수 없습니다.". 단일 받아는 무게 초과여도 개수 ≤ 150이면 통과한다(D16).
    - 모두: 대상 없음 "보관품이 아무것도 없습니다.", 전부 heavy "가지고 있는 물건이 너무 무거워 들 수가 없습니다.\n".
  - [x] T13.2 — Add retrieve cases to bankVaultTrade and bankCommand tests
    - 단일: 지목은 꺼내기(`items/take.ts`)와 같은 이름·서수·가시성 규칙. OPERMT → `takeSingleTransition` 승격. OEVENT·비ONEWEV → 인벤에 넣지 않고 `markObjectDeleted` + `bank:result{retrieve, items:[이름], vanished:[이름]}`. 그 밖 → 인벤 삽입(`insertById` 계열) + register + `markObjectDirty({...doc, owner:{type:'character', id}})` → `inventory:added` → `bank:result` → 관찰.
    - 모두: 한 번의 register, 물건 `markObjectDirty`/MONEY 툼스톤 `markObjectDeleted` 뒤에 금화가 바뀌었으면 `markCharacterDirty`(더하는 쪽 먼저, `shop-commands.md` 영속 순서). `character:stats`와 `goldNow`(MONEY 항목마다). heavy가 섞이면 `failed:true`.
  - [x] T13.3 — Implement retrieve in bankVaultTrade and handler
    - 인벤 삽입 호출은 `bankVaultTrade.ts` 안에만 둔다(병행 #137 이름 변경 대응 지점). S10의 임시 응답을 모두 걷어 낸다.
  - [x] T13.4 — Add retrieve-side B2 and B3 to bankLiveWorld.integration.test.ts
    - B2(인출): 인출 → flush 전 재접속 → 인벤에 있고 목록에 없다.
    - B3(인출): 인출 직후 크래시 모사 → DB 물건은 은행 소유 한 건이다.
  - [x] T13.5 — Write bankVault.property.test.ts for item conservation
    - 위치: `packages/server/src/bank/bankVault.property.test.ts`(fast-check, `docs/specs/property-testing.md` 규약, 실제 replica set + 실제 `SaveEngine`).
    - 무작위 명령열(보관·`모두` 보관·인출·`모두` 인출·flush tick·재접속·크래시 모사) 뒤 불변식: 모든 물건 id가 (라이브 인벤 ∪ 보관 집합 겹치기 결과) 중 정확히 한 곳에 있다(MONEY 물건은 사라진 만큼 소지금이 늘었다). 보관 집합 길이 ≤ 200. `shutdown()` 뒤 DB owner 분포가 같은 결과. 크래시 모사 뒤에는 "정확히 한 곳"만 본다.
    - 생성된 명령열에 보관·인출 성공이 각각 1회 이상 있었음을 세는 비-vacuity 단언을 둔다.
- **Completion Criteria**:
  - [x] `pnpm --filter server exec vitest run src/ws/bankGates.test.ts src/ws/handlers/bankVaultTrade.test.ts src/ws/handlers/bankCommand` 통과(단일·모두 받아, OPERMT·OTEMPP 전이, OEVENT 소멸, MONEY 가산과 마킹 순서)
  - [x] `pnpm --filter server exec vitest run src/ws/bankLiveWorld.integration.test.ts src/bank/bankVault.property.test.ts` 통과(실제 MongoDB replica set — B1~B6, 보존 property와 비-vacuity)
  - [x] `grep -rlE 'insertById|insertAllById' packages/server/src/bank packages/server/src/ws --include='bank*.ts'`가 `packages/server/src/ws/handlers/bankVaultTrade.ts` 한 줄만 출력(은행 쪽 삽입 호출 한 파일)
  - [x] `grep -n 'unknown_type' packages/server/src/ws/handlers/bankCommand.ts`가 exit 1(S10 임시 응답 제거)
  - [x] `pnpm --filter server test`(커버리지 80% 유지)·`pnpm --filter server type-check`·`pnpm --filter server lint` 통과
  - [x] 공통 가드
- **Done**: 02764085476499c5d47e535d19db90aff4ee4012
- **Commit**: `feat(server): 은행 받아를 연결하고 물품 보존을 property로 확인한다`
  ```
  인출은 보관 집합에서 물건을 골라 라이브 소지품에 넣고 owner를 캐릭터로
  바꾼다. 영구 물건 승격, 이벤트 물건 소멸, 금화 물건 가산을 원본대로
  처리한다. 재접속·크래시를 섞은 명령열에서 물건이 한 곳에만 있다.
  ```

### [x] Story 14: 클라이언트 보관물·받아 해석과 표시
- **Type**: tdd
- **Goal**: `보관물`·`받아`를 list·store·retrieve로 해석하고 목록·결과·관찰 문구를 원문으로 그린다(스펙 §3.8 물품 부분, D15).
- **Tasks**:
  - [x] T14.1 — Extend interpretBankCommand tests for bank_inv and output_bank
    - `보관물` → `list`, `모두 보관물`·`모든칼 보관물` → store all(+ target), `칼 2 보관물` → store + 이름·서수, 서수 범위 밖 → "당신은 그런것을 갖고 있지 않습니다." 로컬 거부.
    - `받아`(인자 없음) → target 없이 retrieve, `모두 받아`·`모든칼 받아` → retrieve all, 이름·서수, 서수 범위 밖 → "그 안에 그런것은 없어요.".
    - T9.1의 "보관물·받아 passthrough" 단언을 해석 결과 단언으로 바꾼다.
  - [x] T14.2 — Register bank_inv and output_bank handlers in interpretCommandLine
  - [x] T14.3 — Extend describeBankEvent for list, store, retrieve, and observed
    - 목록: `hasAccount:false` 또는 빈 목록 → "보관하고 있는 물건이 없습니다.", 있음 → "당신의 이름이 새겨진 보관함입니다.\n보관품의 목록 : " + ", "로 이은 이름 + ".\n".
    - 보관 "당신은 %1i%j 보관시켰습니다.\n"(`failed`면 "더이상 물건을 보관시킬 수 없습니다."가 앞), 받아 "당신은 %1i%j 받았습니다."(`failed`면 heavy 안내가 앞, `vanished`면 "\n%I%j 사라졌습니다.", `goldNow`마다 "\n당신은 이제 N냥을 가지고 있습니다."). 관찰 보관 "\n%M%j %1i%j 보관시켰습니다.", 관찰 받아 "\n%M이 %1i%j 받았습니다."(고정 "이" 유지, D15·OQ10). 조사는 상점 표시와 같은 조사 함수를 쓴다.
- **Completion Criteria**:
  - [x] `pnpm --filter client exec vitest run src/commandLine/interpretBankCommand.test.ts src/commandLine/interpretCommandLine src/components/describeBankEvent.test.ts` 통과(모든 결과·거부·관찰 문구 원문 일치, 줄바꿈 포함)
  - [x] `pnpm --filter client test`·`pnpm --filter client type-check`·`pnpm --filter client lint`·`pnpm --filter client build` 통과
  - [x] 공통 가드
- **Done**: 7ee5600eb1ab96e403e9d7d90e991033bd4a066b
- **Commit**: `feat(client): 보관물·받아 입력을 해석하고 보관함 결과를 원문으로 보인다`
  ```
  보관물은 목록·보관·모두 보관으로, 받아는 인출·모두 인출로 바꾼다.
  보관함 목록, 보관·인출 결과, 같은 방 관찰 문구를 원문 그대로 그린다.
  ```

### [ ] Story 15: 기준 문서 갱신
- **Type**: config
- **Goal**: `bank-items.md`·`save-policy.md`·`transport-protocol.md`를 구현된 은행 명령 연결에 맞게 고친다(스펙 G5).
- **Tasks**:
  - [ ] T15.1 — Rewrite docs/specs/bank-items.md for write-behind store and retrieve
    - 직접 write 서비스 서술을 write-behind 보관·인출(소유 모델, 보관 집합 겹치기, 판정 순서, slot·OCONTN)로 바꾼다. 보류 항목(:50 본인 계좌, :51 목적지 존재, :52 TOCTOU)을 해소 근거(D6·D7·D8·D4)와 함께 지운다. OCONTN은 인스턴스 `flags` 판정으로 맞춘다.
  - [ ] T15.2 — Update bank sections in docs/specs/save-policy.md
    - :280-288 은행 절에 조정기 프로덕션 인스턴스 위치(`ws/bankDeps.ts`), 커밋 결과 불확실 판정(D9), 은행 소유 물건의 writer(레인 직렬)를 적는다. :184·:288 은행 보관 조회 pending 반영 보류 문장을 해소로 바꾼다. :176 순서 문장은 건드리지 않는다(병행 #137). 시작 전에 develop을 다시 받는다.
  - [ ] T15.3 — Add protocol 42 entry to docs/specs/transport-protocol.md
    - 버전 이력에 42(`item:bank`, `bank:list`·`bank:result`·`bank:observed`)를 더한다.
- **Completion Criteria**:
  - [ ] `grep -rn 'BankItemService' docs/specs`가 exit 1, 출력 없음
  - [ ] `grep -n '#275' docs/specs/save-policy.md docs/specs/bank-items.md`가 exit 1, 출력 없음(넘긴 항목 해소)
  - [ ] `grep -n 'bank:observed' docs/specs/transport-protocol.md`가 새 버전 이력 줄을 출력
  - [ ] `git diff --name-only`가 `docs/specs/` 아래 세 파일만 출력한다
  - [ ] 공통 가드
- **Commit**: `docs(specs): 은행 명령 연결과 물품 소유 이동 방식을 기준 문서에 반영한다`
  ```
  은행 보관·인출이 쓰기 지연 마킹으로 소유를 옮기고 보관 집합을 보류
  스냅샷과 겹쳐 읽는다고 적는다. 커밋 결과 불확실 판정, 본인 계좌 보장,
  직렬 레인과 프로토콜 42 이력을 더한다.
  ```

## 구현 순서와 의존 관계

| Story | 선행 | 비고 |
|---|---|---|
| S1 금화 와이어·42 | — | 토픽 유일의 버전 변경 |
| S2 계좌 저장소·RBANK | — | S1과 독립 |
| S3 트랜잭션 서비스 | — | |
| S4 조정기 | S3 | `readBankGold`·반환 타입 |
| S5 레인 | — | |
| S6 판정 표·deps | S2·S4·S5 | |
| S7 금화 핸들러 | S1·S6 | |
| S8 조립·통합 | S7 | 금화 묶음 실제 DB 검증 |
| S9 클라이언트 금화 | S1 | 서버 Story와 독립. **금화 묶음 끝 — 여기까지로 병합 가능** |
| S10 물품 와이어 | S1·S7 | 버전 미변경(자르면 43) |
| S11 보관 집합 | S2 | |
| S12 목록·보관 | S8·S10·S11 | |
| S13 받아·property | S12 | |
| S14 클라이언트 물품 | S9·S10 | |
| S15 문서 | S1~S14 | develop 재수신 뒤 |

## 위험과 대응

- **병행 토픽 텍스트 충돌**: #137의 `insertById` 이름 변경은 `bankVaultTrade.ts`·`bankVault.ts` 두 파일로 좁혀 두었고, 나중에 병합되는 쪽이 import와 호출을 맞춘다. `save-policy.md`는 문장 단위로 나눠 고친다.
- **프로토콜 번호 경합**: 다른 토픽이 먼저 버전을 올리면 develop을 받은 뒤 세 곳을 develop 값 + 1로 다시 올린다(위 재조정 규칙).
- **조정기 회귀**: S4는 `runFenced`의 open·release 순서를 바꾸지 않는다. 기존 단위·통합·property 테스트 케이스를 지우지 않는 것을 완료 기준으로 둔다.
- **불확실 판정 동안 fence 유지 시간**: 재조회 3회(대기 합 약 350ms + 읽기 시간) 동안 그 캐릭터의 write-behind가 보류된다. 상한은 재조회 횟수가 정한다(#43 D13과 같은 판단).
- **적용 단계 재해석 누락**: 비동기 단계 뒤 `liveRegistry.get`과 물건 `_id` 재조회를 빼먹으면 세션 종료·동시 변경 뒤 잘못 쓸 수 있다. S7·S12·S13 테스트에 세션 종료와 물건 소실 케이스를 넣었다.
- **와이어 확장 중간 상태**: S10~S13 사이에 list·store·retrieve가 스키마에는 있고 서버 처리는 일부만 있다. S10이 `unknown_type` 임시 응답을 두고 S12·S13이 걷어 낸다. 같은 PR 안의 중간 커밋이라 배포 영향은 없다.
- **파일 크기**: `bankCommand.ts`가 커지면 action별 흐름을 `bankGold.ts`·`bankVaultTrade.ts`로 넘겨 파일당 400줄 안팎을 유지한다. `commands.ts`·`events.ts`에는 등록 줄만 더한다.
