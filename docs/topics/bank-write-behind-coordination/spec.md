# 은행 트랜잭션·write-behind 조정 Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: mario
**Issue**: #43

> **Scope**: 은행 금화 트랜잭션(`BankTransactionService`)과 저장 엔진의 write-behind 경로가 같은 `characters` 문서를 써도 커밋된 입금·출금이 되돌아가지 않게 하는 조정 seam을 만든다. 저장 엔진에 키 단위 fence를 더하고, 트랜잭션의 캐릭터 쪽 금화를 라이브 상태에서 가져오게 바꾸고, 두 경로를 묶는 조정기와 재진입 대기를 더한 뒤 실제 MongoDB 통합 테스트로 "stale flush가 커밋된 결과를 되돌리지 못함"을 고정한다. 은행 명령(잔액·입금·출금·보관물·받아)의 WS 연결은 #275가 한다.

## 1. Overview

### 1.1 Background

`BankTransactionService.deposit/withdraw`는 `characters`·`bankAccounts`의 gold를 Mongo 트랜잭션으로 직접 쓴다(`packages/server/src/bank/bankTransactionService.ts:119-187`). 같은 `characters` 문서는 저장 엔진의 write-behind 경로(`markDirty` → 주기 flush → `updateById` `$set`)로도 쓰인다(`save/saveEngine.ts:164-168`). 두 경로 사이에 키별 조정 지점이 없어서, 클래스 도크스트링은 "#43 해소 전에는 은행 명령을 연결하지 않는다"는 blocking 계약을 걸어 두었다(`bankTransactionService.ts:36-53`, `docs/specs/save-policy.md:273-276`).

코드를 다시 읽은 결과, 위험은 이슈 원문의 "stale flush" 하나가 아니라 셋이다.

**H1. 커밋 뒤 stale 스냅샷 착지.** 전체 Character 스냅샷을 마킹하는 라이브 writer는 이미 많다 — 전투 라운드 통지(`ws/combatRoundNotifier.ts:134`, 매 tick), health-pulse(`ws/healthPulseWiring.ts:224`), 공격(`ws/handlers/attack.ts:410`), 이동(`ws/handlers/move.ts:122`), 학습(`ws/handlers/study.ts:204`), 사망·부활 seam(`ws/assembleDeathSeams.ts:425,477`), 세션 종료(`ws/liveSessionLifecycleAdapter.ts:139`), 줍기·금화 버리기(`ws/handlers/get.ts:103`, `ws/handlers/dropGold.ts:65`), 상점(`ws/handlers/shopTrade.ts:103,128`). 이 스냅샷은 모두 gold를 싣는다(`world/markCharacterDirty.ts:167-185`는 `status`만 뺀다). 트랜잭션 커밋 시점에 같은 키의 옛 스냅샷이 다음 네 상태 중 하나에 있으면 커밋 뒤에 `$set gold`로 착지한다.

| 상태 | 위치 | 기존 `saveNow`가 막는가 |
|---|---|---|
| 미착수 | `DirtyTracker.registry` (`save/dirtyTracker.ts:62`) | 예 — `tracker.evict` (`saveEngine.ts:299`) |
| 큐 pending | `AsyncWriteQueue.pending` | 예 — `queue.evict` (`saveEngine.ts:300`, `asyncWriteQueue.ts:284-297`) |
| in-flight | 워커가 write 중 | 예 — 완료 await (`asyncWriteQueue.ts:294-296`) |
| checkout 뒤 수락 대기 | 스케줄러 지역 배열, backpressure로 `enqueue` 블록 (`save/saveScheduler.ts:113-120`) | **아니오** — `saveEngine.ts:42-45`, `asyncWriteQueue.ts:272-278`가 "첫 호출자가 붙는 토픽에서 닫아야 한다"고 남겼다 |

**H2. 트랜잭션이 낡은 DB gold를 기준으로 판정한다.** 이 저장소의 기준 상태는 라이브 메모리다(`docs/specs/save-policy.md:3`). 상점 사·팔아는 `{...live.character, gold: goldAfter}`를 레지스트리에 등록하고 마킹만 한다(`shopTrade.ts:96-104,119-128`). 그래서 DB의 `character.gold`는 라이브 값보다 최대 한 저장 주기(기본 120초, `saveEngine.ts:118`) 늦다. 그런데 입금 1단계는 DB 값에 CAS를 건다(`bankTransactionService.ts:127-131`의 `{gold:{$gte:amount}}` + `$inc`).
- 방금 금화 1000을 주운 캐릭터(라이브 1000, DB 0)의 1000 입금은 `InsufficientFundsError`로 거부된다.
- 방금 상점에서 1000을 쓴 캐릭터(라이브 0, DB 1000)의 1000 입금은 통과해 은행에 1000이 생긴다. 다음 flush가 캐릭터 gold를 라이브 0으로 덮으면 **은행 1000이 무에서 생긴다(복제)**.
즉 stale flush를 모두 막아도, 캐릭터 쪽 판정·차감을 DB에 맡기는 한 돈이 맞지 않는다.

**H3. 트랜잭션 도중의 재진입과 라이브 객체 교체.** 라이브 엔트리는 in-place 변이가 아니라 새 문서로 `register` 교체된다(`world/liveCharacterRegistry.ts:22,41`, `shopTrade.ts:102`). 그래서 트랜잭션 시작 때 잡은 객체 참조는 커밋 시점의 기준이 아니다. 또 세션이 트랜잭션 await 중에 완전히 release된 뒤 재진입하면, hydrate는 pending 스냅샷과 DB를 커밋 전 상태로 읽어 새 라이브 객체를 만든다(`world/liveCharacterEntry.ts:262-276`). 그 객체의 다음 마킹은 커밋된 출금 금화를 덮는다.

도달 가능성: 아직 충돌은 없다 — `BankTransactionService`의 비테스트 호출처가 0건이고(`index.ts`는 `BankRepository`만 만든다, `index.ts:56`) `clientCommandSchema`에 은행 명령이 없다. #275가 은행 명령을 연결하는 순간 H1·H2·H3가 모두 열린다. 핸들러 계약은 동기다(`ws/router.ts:60-63` `CommandHandler`가 `ServerEvent | … | undefined`를 동기 반환하고, `ws/handlers/` 비테스트 파일에 async 핸들러가 없다).

### 1.2 Purpose

#275가 은행 명령을 연결해도 커밋된 입금·출금이 write-behind 경로 때문에 되돌아가거나 복제되지 않도록, 트랜잭션 경로를 연결해도 안전한 상태로 만든다. 구체적으로:
- 은행 트랜잭션이 도는 동안 해당 캐릭터 키의 write-behind write가 DB에 닿지 않고(H1), 끝나면 라이브 최신 스냅샷 하나로 이어지게 한다.
- 캐릭터 쪽 금화 판정·값은 라이브 상태가 정하고, 은행 쪽 판정은 DB CAS가 정한다(H2).
- 트랜잭션 도중 재진입·종료가 끼어도 금화가 맞게 한다(H3).

### 1.3 결합 근거

목표 5개(§2)는 하나의 의존 사슬이다. fence(G1)만 병합하면 쓰는 곳이 없고, 트랜잭션 변경(G2)만 병합하면 H1이 열린 채 캐릭터 쪽 CAS만 사라진다. 조정기(G3)는 G1·G2 없이는 성립하지 않고, 재진입 대기(G4)는 G1의 `whenUnfenced`를 소비한다. 통합 테스트(G5)는 넷을 함께 걸어야 "되돌림 없음"을 증명할 수 있다. 나누면 같은 통합 하네스를 단계마다 다시 세워야 해 검증 비용이 두 배가 된다.

## 2. Goals

1. **G1 저장 엔진 키 fence.** `SaveEngine`에 `openFence(keys)`(→ `FenceHandle`), `whenUnfenced(collection, id)`를 더한다. fence가 열린 키는 H1의 네 상태 모두에서 fence 이전 스냅샷이 DB에 닿지 못하고, fence 중 새 마킹은 보류됐다가 해제 뒤 flush된다. `shutdown()`과 `saveNow()`는 열린 fence가 닫힐 때까지 기다린다.
2. **G2 트랜잭션의 캐릭터 쪽을 라이브 기준으로 바꾼다.** `BankTransactionService.deposit/withdraw`는 은행 쪽 CAS(`$gte`·`$lte MAX_BANK_GOLD-amt`)를 그대로 두고, 캐릭터 쪽은 DB CAS·`$inc` 대신 호출자가 주는 공급 함수의 값으로 `$set {gold}`한다.
3. **G3 조정기.** `bank/bankGoldCoordinator.ts`의 `BankGoldCoordinator.deposit/withdraw`가 라이브 판정 → fence 동기 등록 → 예약(입금) → 트랜잭션 → 라이브 반영·재마킹 → fence 해제를 한 흐름으로 묶는다. 같은 캐릭터의 동시 은행 작업은 동기로 거부한다.
4. **G4 재진입 대기.** hydrate가 저장소 조회 선형화 지점 전에 `whenUnfenced('characters', id)`를 기다린다. 진입 코어 조립을 `ws/liveWorldWiring.ts`에서 새 `ws/liveEntryWiring.ts`로 옮겨 `liveWorldWiring.ts`는 줄이 줄어든다.
5. **G5 테스트와 문서.** 실제 MongoDB replica set 통합 테스트와 property 테스트로 "stale flush가 커밋된 입금·출금을 되돌리지 못하고, 캐릭터+은행 금화 합이 보존됨"을 고정한다. `save-policy.md`의 blocking 계약과 `bankTransactionService.ts` 도크스트링을 해소 상태로 고친다.

## 3. Architecture

### 3.1 구성 요소

```
BankGoldCoordinator (bank/bankGoldCoordinator.ts, 신규)
  ├─ liveRegistry.get / register        라이브 판정·예약·반영 (기준 상태)
  ├─ SaveEngine.openFence([characters:id, bankAccounts:bid]) → FenceHandle
  ├─ BankTransactionService.deposit/withdraw(characterId, bankAccountId, amount, resolveCharacterGold)
  │     은행 쪽 CAS + 캐릭터 쪽 $set {gold: resolveCharacterGold()}
  ├─ markCharacterDirty (world/markCharacterDirty.ts 헬퍼)   해제 직전 재마킹
  └─ FenceHandle.release()              재마킹과 같은 동기 블록

LiveCharacterEntry.hydrate ── await whenUnfenced('characters', id) ── 기존 선형화 지점(peek → findById)
```

### 3.2 키 fence 의미 (G1)

**시그니처.** 키는 `whenUnfenced(collection, id)`와 같은 두 성분으로 표현한다: `type FenceKey = { readonly collection: string; readonly id: string }`, `openFence(keys: readonly FenceKey[]): Promise<FenceHandle>`. `openFence`는 `async` 함수가 아니다 — 아래 동기 구간을 호출 즉시 실행하고, 실패는 **동기 throw**로 알린 뒤(거부된 Promise가 아니다), 성공하면 비동기 구간의 Promise를 돌려준다. 그래서 호출자는 throw가 없었다는 사실만으로 fence가 등록됐음을 안다(§3.3 입금 순서가 이것에 기댄다).

**동기 구간 — 검증 먼저, 등록은 전부 아니면 전무.** (1) 모든 키를 먼저 검증한다: shutdown 시작 뒤면 throw, `id`가 비어 있지 않은 문자열이 아니면 throw(`assertSaveId`, `saveEngine.ts:95-99`), 같은 호출 안 중복 키면 throw, 이미 fence가 열린 키가 하나라도 있으면 throw. (2) 검증을 모두 통과한 뒤에만 키 전부를 fence 집합에 넣고 floor를 기록한다. 검증 단계의 throw는 어떤 키도 등록하지 않으므로 부분 등록이 없다.

**floor 기준 — "이미 checkout된 엔트리"만 막는다.** 막아야 하는 것은 open 시점에 registry를 **이미 떠난**(checkout된) 옛 엔트리다. registry에 남아 보류할 엔트리는 막지 않는다. 이를 위해 tracker는 키별로 **마지막으로 checkout한 엔트리의 seq**(`checkedOutSeq`)를 기록한다. 근거가 되는 성질: `checkout()`은 registry를 통째로 비우므로(`dirtyTracker.ts:108-118`) open 시점 registry에 있는 엔트리는 모두 그 키의 마지막 checkout 뒤에 마킹됐고, seq가 단조 증가하므로(`dirtyTracker.ts:73-76`) **registry 엔트리의 seq > checkedOutSeq ≥ 큐 경로(수락 대기·pending·in-flight)에 있는 같은 키의 모든 엔트리 seq**다. 따라서 floor = open 시점의 `checkedOutSeq(key)`로 두면 큐 경로의 옛 엔트리만 걸리고, 보류 엔트리와 fence 중·해제 뒤의 새 마킹(모두 seq > floor)은 걸리지 않는다.

**floor 수명.** floor는 큐에 둔다. open 시점에 그 키의 큐 활동(수락 대기 + pending + in-flight, `asyncWriteQueue.ts:155-157`의 키별 활동 카운터)이 **0이면 floor를 만들지 않는다** — 막을 옛 엔트리가 큐 경로에 없다. 0보다 크면 floor를 기록하고, 그 키의 활동이 0이 되는 시점(기존 `acceptedSeq` 정리와 같은 지점, `asyncWriteQueue.ts:323-333`)에 지운다. 활동이 0이 되면 seq ≤ floor인 엔트리가 큐 경로에 더는 없고 이후 수락될 엔트리는 모두 seq > floor이므로, 이 시점에 지워도 판정이 바뀌지 않는다. floor는 fence의 열림·닫힘과 독립이다 — `release()` 뒤에도 옛 수락 대기 엔트리가 남아 있으면 floor는 남아 그 엔트리를 막는다.

| 시점·상태 | 처리 |
|---|---|
| open 동기 구간 | 위 검증 → 전 키 등록 → 키별 floor 기록(큐 활동 > 0일 때만) |
| 미착수(registry) | **보류**한다. 지우지 않고 seq도 바꾸지 않는다 — 조정기가 재마킹하지 못하는 경로(§3.4)와 출금 abort(§3.3)에서 이 스냅샷이 해제 뒤 평소대로 영속된다. seq > floor라 floor에 걸리지 않는다. `checkout()`은 fence 키를 건너뛰고 registry에 남긴다(건너뛴 키는 `checkedOutSeq`도 갱신하지 않는다) |
| 큐 pending | `queue.evict`로 취소한다 |
| in-flight | 완료를 await한 뒤 open이 resolve한다 |
| checkout 뒤 수락 대기 | floor로 닫는다 — seq ≤ floor인 엔트리는 언제 수락을 시도하든 `superseded`로 끝난다(기존 `isSuperseded`·`acceptedSeq` 장치와 같은 자리에서 판정, `asyncWriteQueue.ts:21-26,311-315`) |
| tracker inProgress | 큐 evict 뒤 제거한다(읽기 측 불변식 — `dirtyTracker.ts:179-187`) |
| fence 중 새 마킹 | registry에 보류(코얼레싱은 평소대로). `peekPending`은 평소대로 보류 스냅샷을 돌려준다 |
| `release()` | 동기·멱등. fence 집합에서 키를 빼고 `whenUnfenced` 대기자를 깨운다. 보류된 registry 엔트리는 다음 flush에 평소처럼 나간다 |
| `saveNow(같은 키)` | `whenUnfenced` 뒤 진행한다(현재 프로덕션 호출자 0건, `saveEngine.ts:44`) |
| `shutdown()` | `scheduler.stop()` 뒤, 최종 flush 전에 모든 열린 fence의 해제를 기다린다. shutdown 시작 뒤의 `openFence`는 throw한다 |

H1 표의 네 번째 상태는 이 토픽이 fence 키에 한해 닫는다. `saveNow` 일반 경로의 같은 틈은 fence와 같은 floor 장치로 닫을 수 있지만, 호출자가 없어 범위 밖으로 둔다(§5).

### 3.3 입금·출금 흐름 (G2·G3)

공통 사전 조건(동기, 첫 await 전): `assertPositiveIntAmount`, `assertDocumentId`(기존 가드 재사용, `bankTransactionService.ts:79-95`), 라이브 엔트리 존재. 같은 캐릭터에 진행 중인 은행 작업은 조정기가 따로 세지 않고, `openFence`의 "이미 열린 키" 동기 throw를 `BankOperationInProgressError`로 바꿔 알린다(D11).

**입금(캐릭터 → 은행)**
1. 동기(첫 await 전, 이 순서로): (a) 라이브 `gold < amt`면 `InsufficientFundsError`(DB를 보지 않는다 — H2). (b) `openFence` 호출 — 동기 구간이 실행된다. 여기서 throw(shutdown 시작 뒤, 이미 열린 키 등)하면 아직 아무것도 바꾸지 않았으므로 그대로 오류를 돌려준다(열린 키는 `BankOperationInProgressError`로 바꿔 알린다). (c) throw가 없었으면 **예약**: `{...live.character, gold: gold − amt}`를 `register`한다(상점의 불변 교체 형태, `shopTrade.ts:96,102`). (a)~(c)는 한 동기 블록이라 사이에 다른 명령이 끼지 않으므로 (a)의 판정이 (c)까지 유효하다. 예약 뒤 같은 캐릭터의 다른 명령(연마·상점)은 줄어든 금화로 판정되므로 같은 금화를 두 번 쓸 수 없다. 예약이 fence 등록 뒤에 오므로 "예약은 됐는데 fence가 없는" 상태가 생기지 않는다.
2. 비동기: (b)가 돌려준 Promise 대기. 이 Promise는 reject하지 않는다 — 기다리는 것은 in-flight write의 종결뿐이고, 큐는 write 실패를 throw 없이 흡수한다(`asyncWriteQueue.ts` 설계 결정 4: `writeWithRetry`는 어떤 경로에서도 throw하지 않는다). 그래도 조정기는 2~5단계를 `try/finally`로 감싸, 예상 밖 예외에도 5번 abort 처리(환불·재마킹)와 `release()`가 실행되게 한다.
3. 트랜잭션: 은행 `$lte MAX_BANK_GOLD−amt` CAS + `$inc +amt`(상한 초과면 `BankCapExceededError`), 캐릭터 `updateOne({_id}, {$set:{gold: resolveCharacterGold()}})`(매칭 0이면 `DocumentNotFoundError`로 abort). 공급 값 = 콜백 시점의 기준 문서(§3.4) gold — 예약이 이미 반영돼 있다. `withTransaction`이 콜백을 재시도해도 매번 다시 읽는다.
4. 커밋: 기준 문서를 그대로 재마킹한다(`markCharacterDirty`). 같은 동기 블록에서 `release()`.
5. abort: 기준 문서에 `+amt` 환불을 `register`하고 재마킹한 뒤 같은 동기 블록에서 `release()`. 오류를 호출자에게 돌려준다.

**출금(은행 → 캐릭터)**
1. 동기: 사전 조건만 보고 라이브 금화는 바꾸지 않는다(커밋 전 크레딧을 쓰게 두지 않는다). `openFence` 호출 — throw하면 바뀐 것이 없으므로 오류만 돌려준다.
2. 비동기: `openFence` 완료 대기(입금 2단계와 같이 `try/finally`로 `release()` 보장).
3. 트랜잭션: 은행 `$gte amt` CAS + `$inc −amt`(부족하면 `InsufficientFundsError`), 캐릭터 `$set {gold: 기준 문서 gold + amt}`(매칭 0이면 abort).
4. 커밋: 기준 문서에 `+amt`를 `register`하고 재마킹, 같은 동기 블록에서 `release()`.
5. abort: 재마킹 없이(라이브를 바꾸지 않았다) `release()`. fence 전부터 registry에 있던 보류 스냅샷과 fence 중 새 마킹은 seq > floor라(§3.2 floor 기준) 다음 flush에서 평소대로 영속된다.

**금화 보존 논증.** 캐릭터 쪽 DB 값은 트랜잭션 안에서만, 은행 쪽 delta와 같은 커밋으로 바뀐다. 커밋 뒤 첫 캐릭터 write는 fence 해제 직전 재마킹(또는 그 뒤의 더 새로운 마킹)이므로 커밋 전 금화가 착지할 수 없다. 트랜잭션 콜백과 커밋 사이에 같은 캐릭터의 다른 금화 변화가 있으면 DB 캐릭터 gold가 그만큼 라이브와 다르지만, 그 차이는 은행과 무관한 평소 write-behind 지연과 같고 재마킹이 덮는다. 어느 시점에 프로세스가 죽어도 DB의 (캐릭터 gold, 은행 gold) 쌍은 커밋 전 쌍이거나 커밋 쌍이다 — 은행 금화의 복제·소실은 없다. 은행과 무관한 진행도의 손실 범위는 기존 write-behind 수용 범위(`save-policy.md:282`)와 같다.

### 3.4 기준 문서 규칙 (H3)

조정기는 객체 참조를 잡아 두지 않고, 판정·공급·반영 시점마다 기준 문서를 다시 고른다.

| 시점의 상태 | 기준 문서 | 반영 방법 |
|---|---|---|
| 라이브 엔트리 있음 | `liveRegistry.get(id).character` | 새 문서로 `register` → `markCharacterDirty` |
| 라이브 없음(fence 중 release됨), 보류 스냅샷 있음 | `peekPending('characters', id)` | 검증한 뒤 gold만 바꾼 새 스냅샷으로 재마킹(`world/markCharacterDirty.ts`에 둘 `rebaseCharacterSnapshotGold` 헬퍼 — 원시 seam을 조정기에서 직접 부르지 않는다) |
| 둘 다 없음 | 없음 | 커밋이면 DB가 이미 트랜잭션 값이라 재마킹하지 않는다. 트랜잭션 콜백 시점이면 abort한다(release는 항상 마킹하므로 정상 경로에서는 생기지 않는다, `liveSessionLifecycleAdapter.ts:139`) |

release 뒤 재진입은 G4로 fence 해제까지 기다리므로, 새 라이브 객체는 항상 해제 뒤의 pending(재마킹 결과)과 DB를 읽는다. grace 안 재접속은 레지스트리 엔트리를 그대로 쓰므로(`liveCharacterEntry.ts:263-265`) 대기 대상이 아니다.

### 3.5 조립 위치와 줄 수

- **조정기 조립**: 이 토픽은 프로덕션 인스턴스를 만들지 않는다(호출자는 #275). #275는 `ws/shopDeps.ts`·`assembleShopDeps` 선례(`ws/commandRegistryDeps.ts:5`)대로 `ws/bankDeps.ts`에서 조립하고, `BankTransactionService`는 `index.ts`가 `conn.client`·`conn.db`(`db/connection.ts:35`)로 만든다. `liveWorldWiring.ts`를 거치지 않는다.
- **`liveWorldWiring.ts`(797줄)는 늘리지 않는다**: G4에서 `peekPendingCharacter` 좁히기(`ws/liveWorldWiring.ts:391-394`)와 `createLiveCharacterEntry` 호출(`:441-456`)을 새 `ws/liveEntryWiring.ts`의 `assembleLiveEntry(bundle, whenUnfenced)`로 옮기고, `liveWorldWiring.ts`에는 호출 한 줄만 남긴다(순감). `whenUnfenced`는 `index.ts`가 `saveEngine.whenUnfenced`를 화살표로 감싸 넘긴다(`index.ts:157-165`의 `markDirty`·`peekPending` 위임 형태).
- **파일 크기**: `saveEngine.ts`(323줄)에 fence가 더해져 400줄을 넘으면 fence 상태를 `save/keyFence.ts`로 분리한다. `bankGoldCoordinator.ts`는 400줄 이하로 둔다.

### 3.6 바꾸지 않는 것

- **와이어 프로토콜**: `clientCommandSchema`·`ServerEvent`를 바꾸지 않으므로 `PROTOCOL_VERSION`은 39 그대로다(`packages/shared/src/protocol/version.ts:7`).
- 저장 스키마(`character`·`bankAccount`·`schemaVersion`), `markCharacterDirty`의 전체 스냅샷 계약(`save-policy.md:84`), 기존 라이브 writer 전부, `BankItemService`, `packages/port`·`data/world`·`legacy`.

### 3.7 테스트 전략

**단위 — `save/saveEngine.fence.test.ts`** (FakeClock, mock 어댑터, 즉시 sleep — 기존 `saveEngine.test.ts` 하네스)
- fence 중 마킹 → flush → 해당 키 write 0건, 다른 키는 정상. `release()` 뒤 flush → 보류된 최신 스냅샷 1건 write.
- open 시점 큐 pending → 취소. in-flight → 지연 어댑터로 open이 write 완료 뒤에만 resolve함을 확인.
- 네 번째 상태: capacity 1 큐로 옛 엔트리를 수락 대기에 묶은 채 open → release → 대기 해제 → 그 엔트리는 `superseded`, write 0건.
- 보류 스냅샷 영속(B1 회귀): open 전에 registry에 마킹된 스냅샷 S(이전에 같은 키가 checkout돼 floor가 있는 경우와 없는 경우 둘 다) → 재마킹 없이 `release()` → flush → S가 write된다. 같은 상황에 네 번째 상태의 옛 엔트리를 함께 두면 옛 엔트리만 `superseded`, S는 write된다.
- floor 수명: open 시 큐 활동 0 → floor 미생성(이후 엔트리 정상 수락). 활동 > 0 → 활동이 0이 된 뒤 floor가 지워지고, 그 뒤 같은 키 새 마킹이 정상 write된다.
- 동기 실패 형태: shutdown 뒤 `openFence`·이미 열린 키·빈 id·중복 키가 **동기 throw**(거부된 Promise 아님)이고, `[A, B]`에서 B만 이미 열려 있을 때 throw 뒤 A가 fence 집합에 없음(A의 `whenUnfenced` 즉시 resolve, A 마킹이 flush됨).
- 같은 키 이중 open throw, `release()` 멱등, `whenUnfenced` 즉시/해제 후 resolve, `saveNow`가 fence 해제를 기다림, `shutdown`이 열린 fence를 기다린 뒤 flush, shutdown 뒤 `openFence` throw.

**단위 — `bank/bankGoldCoordinator.test.ts`** (fake 트랜잭션 서비스·실제 `DirtyTracker` 기반 SaveEngine)
- 입금 예약·환불, 출금 커밋 뒤 크레딧, 라이브 금화 부족 거부(DB 미조회), 동시 작업 거부, 콜백 재시도 시 공급 값 재계산.
- `openFence` 실패 시 예약 없음: shutdown 뒤 입금과 진행 중 작업이 있는 캐릭터의 입금 → 오류, 라이브 금화 불변, 마킹 0건. 출금도 같은 조건에서 변화 없음.
- 출금 abort 뒤 보류 스냅샷 영속: fence 전 registry에 있던 캐릭터 스냅샷이 abort·`release()` 뒤 flush에서 write된다.
- fence 중 release: 입금 커밋(보류 스냅샷 유지)·입금 abort(보류 스냅샷 +amt)·출금 커밋(보류 스냅샷 +amt)·출금 abort(그대로) 네 경우의 최종 스냅샷.

**통합 — `bank/bankGoldCoordinator.integration.test.ts`** (`repo/mongoTestDb.testutil.ts`의 단일노드 replica set, 실제 저장소·SaveEngine·`BankTransactionService`) — 이 토픽의 핵심 증명
- I1: 캐릭터 키에 옛 스냅샷(gold 1000)이 registry에 대기 중일 때 300 입금 → `shutdown()` → DB 캐릭터 700, 은행 +300.
- I2: 옛 스냅샷이 in-flight(지연 어댑터 래퍼)일 때 입금·출금 → 최종 DB가 커밋 결과.
- I3: 트랜잭션 콜백 안에서 health-pulse 형태의 마킹을 끼워 넣음 → 최종 DB가 커밋 결과 + 라이브 값.
- I4(H2 회귀): 라이브 0·DB 1000(상점 지출 미flush)에서 1000 입금 → 거부, 은행 불변. I5: 라이브 1000·DB 0(줍기 미flush)에서 1000 입금 → 성공.
- I6: 커밋 직후·재마킹 flush 전에 엔진을 버리고(크래시 모사) DB를 읽음 → (캐릭터+은행) 합 보존.
- I7: fence 중 release 후 재진입 hydrate → 해제 뒤에만 resolve하고 커밋 금화를 본다(진입 코어 + 실제 SaveEngine).

**property — `bank/bankGoldCoordinator.property.test.ts`** (fast-check, `docs/specs/property-testing.md` 규약)
- 무작위 명령열(라이브 금화 변화 + 마킹, flush tick, 입금, 출금, 실패 유발 금액, release·재진입)을 실행한 뒤 `shutdown()` → 불변식: DB 캐릭터 gold = 최종 라이브 gold, DB(캐릭터+은행) 합 = 초기 합 + 은행과 무관한 금화 변화의 합, 은행 gold ∈ [0, `MAX_BANK_GOLD`].

**기존 테스트**: `bankTransactionService.test.ts`·`.integration.test.ts`는 새 시그니처(공급 함수)에 맞춰 고친다. 캐릭터 쪽 `$gte` 거부 케이스는 조정기 테스트(I4)로 옮긴다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 조정 방식 | (a)의 변형: **키 fence + 라이브 기준 트랜잭션 + 해제 직전 재마킹** | H1을 구조적으로 닫으면서 은행·캐릭터 2-문서 원자성을 유지한다. 원작은 거래마다 은행 파일과 플레이어 세이브를 함께 저장했고(`a8-items-economy.md:432`), 원자성은 이식 방향으로 명시돼 있다(같은 문서 :503) |
| D2 (b) gold write-behind 배제 기각 | 채택하지 않는다 | gold writer가 이미 연마·상점·줍기·금화 버리기 등 여러 동기 핸들러다(§1.1 H1). 이들을 모두 직접 트랜잭션 write로 바꾸면 핸들러가 async가 되어 동기 `CommandHandler` 계약(`ws/router.ts:60-63`)과 "gold만 direct write 기각" 결정(#43 2026-07-29 갱신)을 뒤집는다. `markCharacterDirty`가 gold를 빼려면 스냅샷 계약(`save-policy.md:84`)도 바뀐다 |
| D3 라이브 은행 계좌 + write-behind 기각 | 채택하지 않는다 | 은행을 상점처럼 메모리 변이 + 마킹으로 바꾸면 동기 계약은 지키지만 2-문서 원자성이 사라지고 두 write 사이 중단 시 금화 복제 창이 생긴다. 상점의 D8 수용(`save-policy.md:208`)은 물건·금화 교환이고, 은행은 같은 금화를 두 문서로 옮기는 것이라 손실 모델이 다르다(`save-policy.md:253`도 은행을 따로 다룬다). 은행 계좌를 라이브 그래프에 싣는 진입 로드도 새로 필요하다 |
| D4 field-ownership 병합 기각 | 채택하지 않는다 | #43 2번째 댓글이 제안한 per-owner 부분 스냅샷 병합은 저장 엔진의 LWW 교체 계약(`dirtyTracker.ts:68-76`)과 전체 스냅샷 헬퍼를 다시 설계해야 한다. 은행 하나를 위해 모든 writer의 계약을 바꾸는 것은 범위가 과하다 |
| D5 캐릭터 쪽 판정 | 라이브 메모리가 판정하고 트랜잭션은 `$set {gold}`로 공급 값만 쓴다. 은행 쪽은 DB CAS 유지 | H2. 캐릭터의 기준 상태는 메모리고 DB는 최대 한 주기 늦다. 은행 계좌는 이 경로가 유일한 writer라 DB가 기준이다 |
| D6 입금 예약 | 입금은 `openFence` 동기 등록 직후(트랜잭션 전) 라이브 금화를 먼저 줄이고, abort면 환불한다. 출금은 커밋 뒤에만 더한다 | 트랜잭션 await 중 같은 캐릭터의 연마·상점이 같은 금화를 쓰지 못하게 한다. 커밋 전 출금 크레딧을 쓰게 두면 abort 시 음수 금화가 된다 |
| D7 open 시 registry 처리 | 지우지 않고 seq도 그대로 보류. 해제 뒤 평소대로 flush | floor(D8)는 이미 checkout된 엔트리만 걸므로 보류 엔트리는 버려지지 않는다. 출금 abort처럼 재마킹하지 않는 경로도 보류 스냅샷으로 영속된다. 세션 종료처럼 조정기가 라이브 객체로 재마킹할 수 없는 경로에서도 스냅샷이 남는다. 재마킹은 같은 키 코얼레싱으로 보류 스냅샷을 대체한다 |
| D8 네 번째 상태 | floor = open 시점 그 키의 `checkedOutSeq`(마지막 checkout 엔트리 seq). seq ≤ floor 엔트리는 수락 시 `superseded`. 큐 활동이 0이면 floor를 만들지 않고, 활동이 0이 될 때 지운다 | registry는 checkout마다 통째로 비므로 보류 엔트리 seq는 항상 floor보다 크다 — 큐 경로의 옛 엔트리만 걸리고 보류 스냅샷은 해제 뒤 평소대로 영속된다(전역 마킹 순번을 floor로 쓰면 보류 스냅샷까지 버려진다). 기존 D17 seq 장치(`asyncWriteQueue.ts:21-26`)와 같은 판정 자리·정리 시점을 쓰므로 변경 면이 작다 |
| D9 재마킹·해제 원자성 | 재마킹과 `release()`를 같은 동기 블록에서 한다. `FenceHandle.release()`는 동기 | 해제와 재마킹 사이에 flush tick이 끼면 보류된 커밋 전 스냅샷이 먼저 나갈 수 있다. 마이크로태스크 순서에 기대지 않는다 |
| D10 트랜잭션 중 캐릭터 write 범위 | `gold` 필드만 `$set` | 트랜잭션이 스냅샷 형태에 묶이지 않는다. 나머지 필드는 해제 직전 재마킹이 영속한다. Zod 우회는 기존과 같고 값은 조정기가 비음수 정수로 보장한다 |
| D11 동시 은행 작업 | 같은 캐릭터에 fence가 열려 있으면 `openFence`의 동기 throw를 `BankOperationInProgressError`로 바꿔 거부한다. 다른 캐릭터는 독립 | fence 중첩과 대기열을 만들지 않는다. 진행 중 여부의 출처를 fence 집합 하나로 둔다. 1인 1계좌(`bankRepository` `{owner:1}` unique, `persistence.md:167`)라 키가 겹치지 않는다 |
| D16 `openFence` 형태 | `async`가 아닌 함수. 키는 `FenceKey {collection, id}` 배열. 모든 키를 먼저 검증하고 통과하면 전부 등록(전부 아니면 전무), 실패는 동기 throw | 뒤쪽 키 실패 때 앞쪽 키가 등록된 채 남으면 그 키의 write가 영구 보류된다. 동기 throw라야 호출자가 같은 동기 블록에서 "등록 성공"을 확인하고 다음 단계(입금 예약)로 갈 수 있다. 키 표현은 `whenUnfenced(collection, id)`와 같은 성분이다 |
| D17 입금 단계 순서 | 라이브 판정 → `openFence` 동기 구간 → 예약을 한 동기 블록에서. 이후 단계는 `try/finally`로 abort 처리와 `release()`를 보장 | fence 등록이 실패(shutdown 뒤·이미 열림)하면 예약 전이라 되돌릴 것이 없다. 예약을 먼저 하면 실패 경로마다 환불을 빠뜨리지 않아야 한다 |
| D12 fence 대상 키 | `characters:<id>`와 `bankAccounts:<bid>` 둘 다 | `bankAccounts`에는 현재 write-behind writer가 없지만(비테스트 마킹 0건) dispatch 경로는 열려 있다(`saveEngine.ts:167-168`). 비용이 작은 방어다. `bankAccounts`는 이 트랜잭션이 유일한 writer라는 계약을 문서에 적는다 |
| D13 fence 시간 상한 | 따로 두지 않는다 | 길이는 `withTransaction`의 재시도 상한이 정한다. 그동안 보류되는 것은 그 캐릭터 한 명의 write뿐이고 shutdown은 해제를 기다린다 |
| D14 최소 호출자 | 이 토픽은 은행 명령·핸들러를 만들지 않는다 | seam은 실제 MongoDB 통합 테스트로 단독 증명된다(§3.7). 호출자를 붙이려면 동기 핸들러에서 async 결과를 내보내는 방식(응답 시점·순서)을 정해야 하는데, 그것은 명령 UX를 정하는 #275의 결정이다 |
| D15 프로토콜 | 변경 없음 (`PROTOCOL_VERSION` 39) | 서버 내부 영속 경로만 바뀐다 |

### Mergeable Unit Check

| Criterion | 판정 |
|---|---|
| Independently deployable | 예 — 은행 호출자가 없으므로 운영 동작은 G4의 재진입 대기(fence가 없으면 즉시 resolve)뿐이다 |
| Independently revertible | 예 — 되돌리면 blocking 계약이 다시 걸릴 뿐 다른 기능은 그대로다 |
| Independent of other PRs | 예 — #275를 기다리지 않고, #275가 이 토픽을 기다린다 |
| Coupling Rationale | §1.3 — G1~G5는 하나의 의존 사슬이고 통합 증명이 넷을 함께 요구한다 |

## 5. Non-goals

- 은행 명령(잔액·입금·출금·보관물·받아)의 `clientCommandSchema` variant, 핸들러, 메시지, 은행 방 게이트 — #275.
- 동기 `CommandHandler`에서 async 은행 작업 결과를 내보내는 브리지 — #275(§6 OQ6).
- 은행 계좌 문서를 언제 만드는가(현재 생성 경로 없음) — #275(§6 OQ7).
- `BankItemService.bankStore/bankWithdraw`의 `objects` 직접 write(`bank/bankItemService.ts:136,159`)와 라이브 인벤·`objects` write-behind 사이의 같은 부류 위험. fence는 키 일반 API라 #275가 `objects:<id>`에 재사용할 수 있지만, 라이브 인벤 반영 설계는 그쪽 몫이다.
- `saveNow` 일반 경로의 네 번째 상태(호출자 0건).
- `character.gold` 상한(Open Q 3, `bankTransactionService.ts:32-34`), 쓰기 저널·재시작 정합성 검사, 이자·수수료.

## 6. Open Questions

이 토픽에서 정한 것:

- ~~OQ1 fence 대상 키~~ → **해소**: 캐릭터·은행 계좌 두 키(D12).
- ~~OQ2 트랜잭션 안에서 캐릭터 문서를 얼마나 쓰는가~~ → **해소**: `gold`만(D10).
- ~~OQ3 fence 중 같은 키 `saveNow`~~ → **해소**: 해제까지 기다린 뒤 진행(§3.2). throw보다 호출자 부담이 작고 결과가 같다.
- ~~OQ4 fence 시간 상한~~ → **해소**: 두지 않는다(D13).
- ~~OQ5 재진입 대기 조립 위치~~ → **해소**: `ws/liveEntryWiring.ts`로 진입 코어 조립을 옮긴다(§3.5).
- ~~OQ8 open 시 registry를 지울지 보류할지~~ → **해소**: 보류(D7).

이 토픽에서 정하지 않고 #275로 넘기는 것:

- **OQ6 async 브리지**: 은행 핸들러가 동기 계약 안에서 조정기 Promise의 결과(성공 메시지·`character:stats`·오류)를 언제 어떻게 보내는가. 권장 방향: 핸들러는 즉시 `undefined`를 돌려주고, 결과는 세션 전송 포트로 정착 시점에 보낸다. 예약으로 바뀐 금화는 정착 이벤트 하나로 알린다.
- **OQ7 은행 계좌 생성 시점**: 첫 은행 명령 때 지연 생성할지, 캐릭터 생성 때 만들지. 조정기는 계좌가 있다고 가정한다(없으면 은행 쪽 CAS 매칭 0으로 abort되어 금화는 움직이지 않는다).

## 7. Related Documents

- `docs/specs/save-policy.md` — write-behind 계층, `saveNow` evict 근거, 은행 트랜잭션, #43 blocking 계약(273-276), D8·D17
- `docs/specs/bank-items.md`, `docs/specs/economy.md`, `docs/specs/persistence.md`, `docs/specs/shop-commands.md`, `docs/specs/session-lifecycle.md`, `docs/specs/property-testing.md`
- `docs/notes/game-analysis-20260625/a8-items-economy.md` §9 은행
- `packages/server/src/bank/bankTransactionService.ts`, `packages/server/src/save/saveEngine.ts`, `save/dirtyTracker.ts`, `save/asyncWriteQueue.ts`, `save/saveScheduler.ts`, `world/markCharacterDirty.ts`, `world/liveCharacterEntry.ts`, `world/liveCharacterRegistry.ts`, `ws/handlers/shopTrade.ts`, `ws/liveWorldWiring.ts`
- #43(이 토픽), #275(은행 명령 연결, 이 토픽이 선행), #203·#278(상점 금화 write-behind), #81(train·regen 인스턴스 보고)
