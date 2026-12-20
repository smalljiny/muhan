# 상점 금화 차감 write 순서 보장 Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: mario
**Issue**: #278

> **Scope**: 금화와 소지품을 함께 바꾸는 write-behind 경로를 조사하고, 금화를 빼면서 물건을 더하는 경로(사·몬스터 상점 구입·수리 성공)의 마킹 순서를 기존 "더하는 쪽 먼저, 빠지는 쪽 나중" 규칙(save-policy D8)에 맞춘다. 저장 엔진의 원자성, 은행 경로(#43·#275)는 다루지 않는다.

## 1. Overview

### 1.1 Background

저장 엔진은 같은 flush 안에서 **마킹 순서를 write 시도 순서**로 쓴다(`DirtyTracker`가 `Map` 삽입 순서를 지키고 `AsyncWriteQueue`가 단일 워커 FIFO다). 컬렉션을 넘는 원자성은 없으므로, 아이템 명령은 중단 시 물건이 사라지는 대신 남게 하려고 **더하는 쪽은 일반 seam, 빠지는 쪽은 꼬리 이동 seam**(`markDirtyRelocating`)으로 마킹한다(`docs/specs/save-policy.md` #224 D8). 일반 `markDirty`의 코얼레싱은 이미 대기 중인 키의 **최초 자리**를 유지하기 때문이다.

경로별 조사 결과(`ws/handlers/*`, `ws/assembleDeathSeams.ts`):

| 경로 | 더하는 쪽 | 빠지는 쪽 | 판정 |
|---|---|---|---|
| 사·몬스터 상점 구입(`applyBuy`) | 새 소유 문서 `markObjectDirty` | 캐릭터 금화 `markCharacterDirty`(일반) | **위반** |
| 수리 성공(`applyRepair`) | 수리된 문서 `markObjectDirty` | 캐릭터 금화 `markCharacterDirty`(일반) | **위반** |
| 팔아·제물(`applySell`·`sacrificeObject`·`모두` 버리기) | 캐릭터 금화 | 툼스톤 `markObjectDeleted`(꼬리 이동) | 준수 |
| 줍기·꺼내기(금화·`모두` 포함) | 새 문서·캐릭터 금화 | 컨테이너 `markObjectDirtyRelocating` | 준수 |
| 수리 파손·금화 버리기·수련·학습 | — | 한쪽만 쓰거나 이미 준수 | 해당 없음 |

**지금 도달 가능하다.** 캐릭터 키는 거의 항상 registry에 먼저 대기 중이다 — 상점 방에 들어온 이동, 5초 주기 health-pulse, 전투 라운드 통지가 모두 `markCharacterDirty`를 부른다. 더구나 숨은 캐릭터가 사면 `applyBuy` 직전 은신 해제(`releaseStealth`)가 **같은 명령 안에서** 캐릭터를 먼저 마킹한다. 그래서 시도 순서가 `캐릭터(금화 차감) → 새 소유 문서`가 되고, 그 사이 중단되면 금화만 빠지고 물건이 없다(플레이어 손실). 수리도 같다.

### 1.2 Purpose

사·구입·수리 성공에서 빠지는 쪽(캐릭터 금화 차감)을 꼬리 이동 seam으로 마킹해, 명령 하나 안에서는 물건 write가 금화 차감 write보다 항상 먼저 시도되게 한다. 남는 위험은 기존 D8과 같은 범위로 문서에 고정한다.

## 2. Goals

1. 캐릭터 전체 문서 스냅샷을 꼬리 이동으로 마킹하는 seam `markCharacterDirtyRelocating`(타입 `MarkCharacterDirty`)을 만든다. 스냅샷 생성은 `createMarkCharacterDirty(markDirtyRelocating, now)`를 재사용해 새 복사 로직을 두지 않는다.
2. `applyBuy`·`applyRepair`의 금화 차감 마킹을 이 seam으로 바꾼다. 몬스터 상점 구입은 `applyBuy`를 공유하므로 함께 고쳐진다. 팔아·수리 파손과 다른 경로는 바꾸지 않는다.
3. 실제 `DirtyTracker`로 "캐릭터 키가 먼저 대기 중이어도 사·구입·수리의 시도 순서가 `물건 → 캐릭터`"임을 고정하는 회귀 테스트를 더한다.
4. `docs/specs/shop-commands.md` 제약사항의 "기록 순서 미보장" 두 항목과 등록·마킹 표, `docs/specs/save-policy.md` D8 표에 상점 행과 보장 범위를 반영한다.

## 3. Architecture

- **seam 조립**: 연결 계층이 `markCharacterDirty`를 만드는 자리(`ws/liveWorldWiring.ts`)에서 같은 `now`로 꼬리 이동 인스턴스를 한 개 만들고, 아이템 명령 묶음(`ItemCommandDeps`)을 거쳐 `shopDeps.ts`·`merchantDeps.ts`로 넘긴다. 원시 seam `SaveEngine.markDirtyRelocating`은 이미 있다.
- **줄 수 상한**: `liveWorldWiring.ts`는 797줄로 800줄 상한에 붙어 있다. 꼬리 이동 캐릭터 seam 조립은 `liveWorldWiring.ts`에 줄을 더하지 않고, 이미 `bundle.markDirtyRelocating`·`bundle.now`를 받아 `markObjectDirtyRelocating`을 만드는 `itemCommandDeps.ts`의 `assembleItemCommandDeps`에서 한다.
- **`ShopTradeDeps`**: `markCharacterDirtyRelocating`을 더한다. `applyBuy`·`applyRepair`는 `register` → `markObjectDirty` → `markCharacterDirtyRelocating` 순서를 쓴다. `applySell`은 캐릭터가 더하는 쪽이라 일반 seam을 유지한다.
- **보장 범위**: tracker 대기 단계에서만 성립한다(save-policy D16과 같다). 캐릭터 키를 꼬리로 옮기므로 은신 해제·이동이 먼저 남긴 자리는 무시된다. 이미 checkout돼 큐에 있는 엔트리의 자리는 옮기지 않는다.
- **잔여 위험(문서화)**:
  - 같은 flush의 여러 명령: 팔아(X) 다음 사(Y)면 시도 순서가 `X 툼스톤 → Y → 캐릭터`가 되어, 그 사이 중단 시 X도 판 금화도 없다. 고치기 전(`캐릭터 → X 툼스톤 → Y`)에도 손실 창이 있었고 잃는 것만 바뀐다. save-policy D8의 "여러 명령에 걸친 경우"와 같은 부류다.
  - 큐 단계: 앞 flush의 캐릭터 엔트리가 큐 pending에 남은 채 다음 flush가 오면 큐 코얼레싱이 앞자리를 유지해 순서가 뒤집힐 수 있다. 한 저장 주기(기본 120초) 넘게 큐가 밀린 장애 상황에서만 생긴다.
  - 재시도 소진: 한쪽 write가 영구 실패하면 다른 쪽은 그대로 영속된다(기존 폐기 계약).
  - 두 write 사이 중단 시 물건과 금화가 모두 남는 복제는 받아들인다(D8의 대가).
- **바꾸지 않는 것**: `SaveEngine`·`DirtyTracker`·`AsyncWriteQueue`의 동작, 저장 스키마, 와이어 프로토콜(`PROTOCOL_VERSION` 36 그대로), `packages/port`·`data/world`·`legacy`.

### 테스트 전략

- `ws/handlers/shopTrade.test.ts`: `applyBuy`·`applyRepair`가 꼬리 이동 seam을 부르고 순서가 `markObjectDirty` → `markCharacterDirtyRelocating`인지, `applySell`·`applyRepairBroken`은 그대로인지 본다(호출 기록 fake).
- 마킹 순서 회귀 테스트(`ws/itemCommandMarkOrder.test.ts` 선례): 실제 `DirtyTracker`에 캐릭터 키를 먼저 마킹해 둔 뒤 사·몬스터 구입·수리 성공을 실행하고 `checkout()` 순서가 `[objects, characters]`인지 확인한다. 은신 해제가 같은 명령에서 캐릭터를 먼저 마킹하는 경우와, 팔아 → 사 잔여 위험 순서도 경계로 고정한다.
- 실제 MongoDB는 쓰지 않는다. 기존 상점 명령 테스트(`shopCommand.*.test.ts`·`merchantCommand.buy.test.ts`)는 deps 픽스처만 고쳐 통과시킨다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 해결 방식 | 쓰기 순서 보장(마킹 seam 교체). 트랜잭션·재시작 정합성 검사는 하지 않는다 | 저장소 전체가 이미 D8 순서 규칙을 따르고 상점만 어긋났다. 컬렉션 간 트랜잭션은 키별 큐인 저장 엔진 설계를 바꾸고 Mongo 세션 도입은 #43 범위다. 정합성 검사는 무엇이 빠졌는지 알릴 기록(저널)이 없다 |
| D2 꼬리 이동 범위 | 금화가 빠지는 쪽인 `applyBuy`·`applyRepair`에만 쓴다. `markCharacterDirty` 전역 교체는 하지 않는다 | 캐릭터가 더하는 쪽인 팔아·학습·줍기에서 꼬리로 옮기면 순서가 뒤집힌다(save-policy D16의 전역 꼬리 이동 기각과 같은 이유) |
| D3 seam 형태 | `createMarkCharacterDirty`에 원시 꼬리 이동 seam을 넣어 만든 별도 인스턴스 | 스냅샷 복사·`status` 제외·`lastSeenTick` 규칙을 한 곳에 둔다. 아이템 명령의 `markObjectDirtyRelocating` 조립과 같은 모양이다 |
| D4 큐 단계 | 다루지 않고 잔여 위험으로 적는다 | 큐 코얼레싱 위치를 바꾸려면 `DirtyEntry`·큐 계약이 바뀐다. 발생 조건이 한 주기 넘는 큐 적체라 재시도 소진 위험이 더 크다 |
| D5 중단 시 방향 | 물건·수리 결과가 먼저 저장되고 금화 차감이 뒤따른다. 사이 중단의 복제는 받아들인다 | 플레이어가 잃는 쪽보다 덜 해롭고 D8·학습의 선택과 같다. 중단 시점을 플레이어가 고를 수 없어 악용 경로가 아니다 |
| D6 은행 경계 | `BankTransactionService`·은행 명령은 손대지 않는다 | 은행은 write-behind 밖 직접 트랜잭션 경로라 실패 모델이 다르다. 조정 방식은 #43이 #275 스펙에서 정한다. 이 토픽은 write-behind 경로 안의 순서만 다룬다 |
| D7 프로토콜 | 변경 없음 | 서버 내부 마킹 순서만 바뀌고 이벤트·명령 형태는 같다 |

### Mergeable Unit Check

| Criterion | 판정 |
|---|---|
| Independently deployable | 예 — seam 하나와 두 호출처, 문서 갱신만 있다 |
| Independently revertible | 예 — 되돌리면 현재 순서로 돌아갈 뿐 다른 기능에 영향이 없다 |
| Independent of other PRs | 예 — #275·#43을 기다리지 않는다 |
| Coupling Rationale | 목표 4개는 seam → 호출처 → 회귀 테스트 → 문서의 한 의존 사슬이라 나누면 검증이 두 번 든다 |

## 5. Non-goals

- 컬렉션 간 원자성(Mongo 트랜잭션 세션), 재시작 정합성 검사, 쓰기 저널.
- 큐 단계(checkout 뒤) 순서 보장과 여러 명령에 걸친 순서 보장.
- 은행 입출금 경로와 write-behind 조정(#43, #275).
- 재시도 소진 폐기 정책 변경, 상점 판정·문구·가격 변경.

## 6. Open Questions

없음. 초안의 두 질문은 다음과 같이 정했다.

- 꼬리 이동 캐릭터 seam은 `ItemCommandDeps`에 둔다(같은 인스턴스 공유 원칙 #3). 상점·몬스터 상점 deps는 이를 받아 쓴다.
- 큐 단계 잔여 위험은 새 이슈를 만들지 않고 save-policy의 기존 후속 과제(쓰기 간 의존 순서)에 묶어 적는다.

## 7. Related Documents

- `docs/specs/save-policy.md` — #224 D8, #222 D16, 잔여 위험
- `docs/specs/shop-commands.md` — 영속과 이벤트 순서, 제약사항
- `docs/specs/persistence.md`
- `packages/server/src/ws/handlers/shopTrade.ts`, `packages/server/src/world/markCharacterDirty.ts`, `packages/server/src/save/dirtyTracker.ts`
- #203·PR #276(상점 명령), #277(몬스터 상점), #43·#275(은행)
