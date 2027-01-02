# 은행 물품 보관

> 은행 방(RBANK)의 명령 다섯 개 — 금화 명령(`잔액`·`입금`·`출금`)과, 아이템을 캐릭터↔은행 계좌 사이에서 `object.owner` 교체로 옮기는 물품 명령(`보관물`·`받아`). 오라클 `bank.c`(`bank`·`deposit`·`withdraw`·`bank_inv`·`input_bank`·`drop_all_bank`·`output_bank`·`get_all_bank`) 이식. 금화 트랜잭션과 조정기의 저장 계약은 [`save-policy.md`](save-policy.md) §은행/금화 트랜잭션, 와이어는 [`protocol-commands.md`](protocol-commands.md)(`item:bank`)·[`protocol-events.md`](protocol-events.md)(`bank:list`·`bank:result`·`bank:observed`).

## 개요

보관 집합은 `object.owner={type:'bank', id: bankAccountId}` 역참조로 파생한다. slot 사용량도 이 파생 집합의 길이로 계산하며, 별도 카운터나 `items[]` 배열을 저장하지 않는다(스키마 무변경). 보관·인출은 DB에 직접 쓰지 않고 **write-behind 마킹** `markObjectDirty({...doc, owner})` 한 번으로 소유를 옮긴다. `slot`·`equipped`·`shotscur` 등 다른 필드는 그대로다.

직접 `updateById`로 옮기면 같은 아이템의 옛 pending 스냅샷이 나중에 flush되며 소유를 되돌린다. 마킹으로 옮기면 저장 엔진의 키별 LWW 교체와 seq 대체가 옛 스냅샷을 밀어내므로 fence가 필요 없다. 이전의 직접 write 서비스(`bankItemService.ts`)는 지웠다.

## 소유 모델

- 캐릭터 소유 아이템의 기준은 **라이브 인벤**이다.
- 은행 소유 아이템은 라이브 그래프에 없고, 기준은 **저장소 + objects pending**이다. 명령마다 읽으며 세션 캐시는 두지 않는다.
- 은행 소유 아이템의 writer는 그 계좌 주인의 은행 명령 하나뿐이다. 캐릭터별 직렬 레인(`bank/bankLane.ts`, 진행 1 + 대기 `BANK_LANE_MAX_QUEUED = 4`)이 은행 명령을 도착 순서대로 하나씩 실행한다. 대기 중인 명령은 차례가 오면 그때 상태로 게이트를 다시 판정한다. 상한을 넘으면 동기로 거부한다("은행 일을 보고 있습니다. 잠시 후 다시 하세요." — 원문이 없는 포트 문구).

## 구조

| 파일 | 역할 |
|------|------|
| `bank/bankVault.ts` | 보관 집합 읽기(`loadBankVault`, `overlayPendingBankHoldings`)와 `모두` 보관·인출의 순수 판정(`planStoreAll`, `planRetrieveAll`). `BANK_SLOT_LIMIT = 200`(오라클 `shotsmax`) |
| `world/overlayPendingHoldings.ts` | 저장소에서 읽은 아이템 위에 objects pending을 겹치고 정렬하는 공용 함수. 은행(`overlayPendingBankHoldings`)과 접속(`world/overlayPendingObjects.ts`)이 함께 쓴다 |
| `bank/bankLane.ts` | 캐릭터별 직렬 레인. 작업 하나의 throw는 레인을 멈추지 않는다(`onTaskError`). 오류를 로그로 남기는 조립은 `ws/loggedLane.ts`의 `createLoggedLane`이 맡는다 |
| `repo/bankRepository.ts` | `findByOwner`, `ensureForOwner`(owner unique 인덱스 upsert, 중복 키는 한 번 재조회로 흡수, `{account, created}` 반환) |
| `ws/bankGates.ts` | 원문 `BANK_MESSAGES`와 명령별 동기·적용 단계 판정 표(첫 실패 반환, 상점 `checkShopGates` 형태) |
| `ws/bankDeps.ts` | `BankWiringInputs` → `BankHandlerDeps` 조립(`assembleBankDeps`). 조정기 프로덕션 인스턴스도 여기서 만든다 |
| `ws/handlers/bankCommand.ts` | `item:bank` 핸들러. 동기 단계 → 레인 제출 → 정착 시점 `sendToCharacter` |
| `ws/handlers/laneSteps.ts` | 직렬 레인을 쓰는 핸들러들의 공통 단계 `submitOrReject`·`settleToSelf`(아래 "레인 핸들러의 공통 단계") |
| `ws/handlers/bankVaultFlow.ts` | 물품 명령의 비동기 단계(계좌 확보·보관 집합 읽기)와 적용 단계 연결 |
| `ws/handlers/bankVaultTrade.ts` | 적용 단계: 라이브 재해석, 인벤 변경, 마킹, 이벤트. 인벤 삽입(`insertByInventoryOrder` 계열) 호출이 은행 쪽에서는 이 파일에만 있다 |
| `ws/handlers/bankObservers.ts` | 명령한 방에 보내는 관찰 통지(`bank:observed`) |

### 레인 핸들러의 공통 단계 (`ws/handlers/laneSteps.ts`)

은행 레인을 재사용하는 모든 명령 핸들러가 함께 쓴다. 게이트, 판정, 문구, 라이브가 없을 때의 처리는 각 핸들러가 정한다.

- **`submitOrReject(lane, laneKey, task, busy)`**: 레인에 넣고 `undefined`를 돌려준다. 대기열이 차서 `BankLaneFullError`가 났을 때만 `busy()`를 불러 그 이벤트를 돌려준다. 다른 오류는 조립 오류라 그대로 던진다. `laneKey`는 캐릭터 id가 아닐 수 있다(집 번호). 은행·우편·게시판·투표·사용자정보·메모·집 초대·이혼·패거리(사람 레인)가 쓴다.
- **`settleToSelf(deps, turn, run)`**: 레인 차례에 저장소 단계 `run`을 돌려 나온 이벤트를 본인에게 보낸다. `undefined`면 보내지 않는다. `run`이 오류로 끝나면 `{ err, characterId, type }`만 error 로그로 남기고 `turn`이 만든 `error{internal}`을 보낸다. 로거가 던져도 답은 나간다. 보내기의 오류는 저장소 오류로 다루지 않고 레인으로 나간다. 우편·게시판·투표·사용자정보·메모·패거리가 쓴다.

다음은 공통 단계를 쓰지 않고 자기 파일에서 처리한다.

- 은행의 비동기 오류 표(`bankGold.ts`의 `BANK_ERROR_REPLIES`)와 대기한 은행 명령의 판정 오류
- 차례가 온 뒤 패거리 레인이 찼을 때의 답(`familyCommand.ts`의 `runPersonTurn`)
- 집 초대의 저장 단계와 이혼의 조회 단계

### 보관 집합 읽기 (`loadBankVault`)

1. `ensureForOwner(characterId)`로 계좌 id를 얻는다. 목적지 계좌가 여기서 보장된다.
2. 같은 동기 구간에서 `peekPendingObjects()`를 읽고 `objects.findByOwner({type:'bank', id})`를 시작한다(진입 hydrate의 선형화 지점과 같은 형태).
3. `overlayPendingBankHoldings`가 겹친다.
   - 지금까지 겹친 집합에 없는 id이고 owner가 다른 주체인 문서는 스키마로 검증하지 않고 건너뛴다. 검증해도 "집합에 없는 id를 뺀다"가 되어 결과가 같다. pending은 서버 전체의 대기 문서라 대부분이 여기에 든다.
   - 툼스톤 id는 뺀다.
   - owner가 이 계좌인 pending 문서는 추가하거나 교체한다.
   - 집합에 있는 id인데 owner가 다른 주체인 pending 문서는 뺀다(인출로 옮겨 간 아이템).
   - 검증한 스냅샷이 스키마에 맞지 않으면 `logger.error` 1건을 남기고 그 건만 건너뛴다. 로그가 남는 경우는 [save-policy.md](save-policy.md) §재적재 시 미영속 objects 반영에 있다.
4. 결과를 소지품과 같은 `compareInventoryOrder`(이름 → adjustment → `_id` 바이트)로 정렬한다.

pending을 DB 조회보다 먼저 읽어도 되는 이유가 있다. 그 사이 flush되는 스냅샷은 DB 값과 같고, 새 마킹은 레인 때문에 이 작업이 끝나기 전에 생기지 않는다.

겹치는 규칙은 공용 함수 `overlayPendingHoldings` 하나에 있다. `overlayPendingBankHoldings`와 `overlayPendingObjects`는 읽는 주체와 로그 문구만 정한다.

## 동작

모든 명령은 먼저 RBANK(방 플래그 39) 게이트를 본다. 판정 거부는 `error{rule_rejected, 원문}`이고, 동기 거부는 핸들러 반환값으로, 비동기 거부는 정착 시점에 보낸다. 문구는 원문에서 앞뒤 줄바꿈만 뺀다. 띄어쓰기와 맞춤법은 원문 그대로다. 은행 명령은 은신을 풀지 않는다(오라클 `bank.c`에 PHIDDN 해제가 없다).

보관·받아의 관찰 통지는 **명령한 방**에 나간다. 동기 단계가 해석한 방을 `BankVaultScene`에 싣고 적용 단계가 그 방을 쓴다. 레인에서 기다린 명령은 차례가 와서 다시 판정한 때의 방이다. 기다리는 동안 은행이 아닌 방으로 옮겼으면 거부하고 어느 방에도 알리지 않으며, 다른 은행으로 옮겼으면 적용하고 그 은행에만 알린다(`ws/handlers/bankVaultRoom.test.ts`가 고정한다). 보관함을 읽는 사이 행위자가 다른 방으로 가도 명령은 적용되고 통지는 은행에만 나간다. 받는 사람은 통지 시점에 그 방에 있는 사람이고, 행위자의 이름과 투명 여부도 통지할 때 읽는다. 원본은 명령과 통지가 같은 순간, 같은 방이다(`bank.c:181`·`:252`·`:475`·`:583`).

### 금화 명령 (잔액·입금·출금)

계좌는 클라이언트가 지목하지 않는다. 서버가 행위자 `characterId`로 찾는다. 금화는 `BankGoldCoordinator`만 거쳐 움직인다(`ws/handlers/bankGold.ts`). 금화 명령은 관찰자에게 알리지 않는다.

- **잔액**: 동기 RBANK → 비동기 `findByOwner` → `bank:result{balance, bankGold}`. 계좌가 없으면 0을 보내고 계좌를 만들지 않는다(오라클 `bank` :116-122).
- **입금**:
  1. 동기 판정 순서: RBANK "은행에서만 가능합니다." → 금액 형태(`amount`·`all` 둘 다 없음) "얼마를 입금하시려고요?" → `amount`가 라이브 소지금보다 큼 "당신은 그만큼의 돈을 가지고 있지 않습니다."
  2. 비동기: `ensureForOwner`로 계좌를 보장하고 금액을 확정한다(`all`이면 그 시점 라이브 소지금). 금액이 0이면 트랜잭션 없이 `bank:result{deposit, amount: 0, bankGold}`를 보낸다(오라클 `입금 모두`는 금액 검사를 건너뛴다). 아니면 `coordinator.deposit`.
  3. 정착: 성공이면 `character:stats` → `bank:result{deposit, amount, bankGold}`. `BankCapExceededError`는 "은행에는 3억이상 입금할 수 없습니다. 죄송합니다"이고 환불된 금화를 `character:stats`로 알린다. 조정기 `InsufficientFundsError`(판정 뒤 금화가 줄었을 때)는 소지금 부족 문구다.
- **출금**: 동기 RBANK → 금액 형태 "얼마를 출금하시려고요?" → 비동기 `ensureForOwner` → `all`이면 금액 = 계좌 잔고 → 0이면 트랜잭션 없이 0냥 결과 → `coordinator.withdraw` → 성공이면 `character:stats` → 결과. 은행 CAS의 `InsufficientFundsError`는 "당신은 그만큼의 돈을 저금해두지 않았습니다."
- **오류 대응**: `BankOperationInProgressError`·`BankLaneFullError`는 레인 포화 문구(앞의 것은 레인 때문에 정상 흐름에서 나오지 않는 방어용)다. `CharacterNotLiveError`는 조용히 끝난다(세션 종료 — 금화는 조정기가 보류 스냅샷으로 처리한다). `BankCommitUnknownError`(커밋 결과 판정 불가)·`SaveEngineShuttingDownError`와 그 밖의 오류는 `logger.error` + `error{internal}`이다.

### 보관물 (인자 없음) — 목록

`ensureForOwner` 결과가 `created`이면 `bank:list{hasAccount:false, items:[]}`를 보낸다. 오라클은 이때 헤더 없이 "보관하고 있는 물건이 없습니다."를 내고 빈 계좌를 만든다. 그 밖에는 `loadBankVault`의 결과를 `list_obj` 가시성(OHIDDN·OSCENE 제외, PDINVI가 없으면 OINVIS 제외)으로 걸러 `bank:list{hasAccount:true, items}`를 보낸다.

### 보관 (보관물 X, 캐릭터 → 은행)

1. 동기: 미착용 소지품을 지목한다. 실패하면 "당신은 그런것을 갖고 있지 않습니다."
2. 비동기: `loadBankVault`.
3. 적용(오라클 `input_bank` 순서):
   1. 라이브를 다시 읽고 아이템을 `_id`로 다시 찾는다. 세션이 끝났으면 아무것도 하지 않는다. 아이템이 없으면 같은 "갖고 있지 않습니다" 문구다.
   2. 보관 집합 길이가 200 이상이면 "보관함 안에 더이상 넣을 수 없습니다."
   3. OCONTN이면 "보따리 종류는 보관할 수 없습니다." — 아이템 인스턴스의 `flags`로 직접 판정한다(`items/carryState.ts`와 같은 방식).
   4. 라이브 인벤에서 빼고 `markObjectDirty({...doc, owner:{type:'bank', id}})`.
   5. `inventory:removed` → `bank:result{store, items:[이름]}` → 관찰 통지.

slot 검사가 OCONTN 검사보다 먼저다. 가득 찬 은행에 보따리를 넣으면 slot 문구가 난다.

### 모두 보관 (보관물 모두·모든X)

`planStoreAll`이 오라클 `drop_all_bank` 순서로 판정한다. 대상은 미착용 소지품 순서이고, PDINVI가 아니면 OINVIS를 빼며, `모든X`는 이름 접두 규칙(`matchesTargetName`)을 쓴다. 항목마다 다음을 본다.

1. questnum이 있고 행위자가 DM 미만이면 건너뛴다.
2. OEVENT면 건너뛴다.
3. OCONTN이면 실패로 센다.
4. 누적 보관 수가 slot 한도에 닿으면 실패로 센다.
5. 그 밖에는 보관한다.

결과:
- 보관한 것이 있으면 한 번에 인벤에서 빼고 아이템마다 마킹한다. `inventory:removed`(아이템마다) → `bank:result{store, items, failed?}` → 관찰 통지. `failed`는 "더이상 물건을 보관시킬 수 없습니다." 안내가 붙는 경우다.
- 보관한 것이 없으면 "당신은 보관시킬 물건을 아무것도 갖고 있지 않습니다."로 거부한다. 실패만 있었을 때도 같다(`bank.c` 기준).
- 같은 이름 묶음 표시는 하지 않고 이름 목록을 싣는다. 보관함 OCNDES 분기는 이식하지 않는다(은행 보관함은 OCNDES가 될 수 없다).

### 받아 X (단일, 은행 → 캐릭터)

1. 동기: 인자가 없으면 "은행으로부터 무엇을 받으시려고요?"
2. 비동기: `loadBankVault`.
3. 적용:
   1. 보관 집합에서 지목한다(꺼내기와 같은 이름·서수·가시성 규칙). 실패하면 "그 안에 그런것은 없어요."
   2. 소지 개수가 150을 넘으면 "당신은 더이상 가질 수 없습니다." 무게는 보지 않는다 — 오라클 `read_obj`가 `parent_rom`을 0으로 두어 무게 조건이 늘 거짓이다.
   3. OPERMT 승격(`get_perm_obj`)을 적용한다.
   4. OEVENT이고 ONEWEV가 아니면 인벤에 넣지 않고 `markObjectDeleted`(툼스톤)한 뒤 `bank:result{retrieve, items, vanished}`를 보낸다. 관찰 통지도 보낸다.
   5. 그 밖에는 인벤 순서 자리에 넣고 `markObjectDirty({...doc, owner:{type:'character', id}})` → `inventory:added` → `bank:result` → 관찰 통지. MONEY 아이템도 아이템째 소지품으로 받는다.

### 모두 받아 (받아 모두·모든X)

`planRetrieveAll`이 오라클 `get_all_bank`로 판정한다. 포트는 OSCENE·ONOTAK·OHIDDN을 먼저 빼고, PDINVI가 아니면 OINVIS를 뺀다. 항목마다 앞 성공이 바꾼 무게·개수로 다시 본다.

- 무게 초과나 개수 150 초과 → heavy
- OTEMPP 해제와 OPERMT 승격(`takeAllTransition`)을 적용한다.
- OEVENT이고 ONEWEV가 아니면 건너뛴다.
- MONEY → 소지금에 더하고 아이템은 툼스톤. 가산 결과가 안전한 정수 밖이면 건너뛴다.
- 그 밖 → 인벤에 넣는다.

결과:
- 받은 것이 있으면 마킹한다. 순서는 아이템 `markObjectDirty` → 금화가 바뀌었으면 `markCharacterDirty` → 금화 아이템 `markObjectDeleted`이다("더하는 쪽 먼저"). 이벤트는 `inventory:added`·`character:stats` → `bank:result{retrieve, items, failed?, goldNow?}` → 관찰 통지. `goldNow`는 MONEY 아이템마다 더한 뒤의 소지금이다(오라클이 항목마다 문구를 낸다). 금화만 받아 `items`가 비면 관찰 통지는 보내지 않는다.
- 받은 아이템도 금화도 없으면: 대상이 없을 때 "보관품이 아무것도 없습니다.", heavy가 하나라도 있을 때 "가지고 있는 물건이 너무 무거워 들 수가 없습니다."로 거부한다. 대상은 있었지만 heavy도 없이 전부 건너뛰었으면 아무 문구 없이 끝난다.
- 오라클은 금화만 받았을 때 `save_bank` 없이 끝나 금화가 복제되는 버그가 있다. 포트는 따르지 않고 금화 아이템을 툼스톤한다.

### 단일과 `모두`의 거름 조건

단일은 `모두`보다 덜 거른다. 원본도 같다. 단일은 `find_obj`(`object.c:134-161`)가 이름과 OINVIS만 보고, `모두`는 `bank.c`의 순회가 따로 거른다.

| 조건 | 단일 보관 (`bank.c:159-175`) | `모두` 보관 (`:410-444`) | 단일 받아 (`:232-265`) | `모두` 받아 (`:510-563`) |
|---|---|---|---|---|
| 투명한 아이템(감지 없음) | 못 찾음 | 거름 | 못 찾음 | 거름 |
| 숨긴 아이템·배경 아이템·못 줍는 아이템 | 됨 | 됨 | 됨 | 거름 |
| 임무 아이템 | 됨 | 건너뜀(DM 제외) | 됨 | 됨 |
| 이벤트 아이템 | 됨 | 건너뜀 | 받은 뒤 사라짐(ONEWEV 제외) | 건너뜀(ONEWEV 제외) |
| 보따리 | 거부 | 못 넣음(안내) | 됨 | 됨 |
| 무게 초과 | 해당 없음 | 해당 없음 | 보지 않음 | 못 받음 |

모든 칸을 `ws/bankFilterMatrix.test.ts`가 확인한다.

### 마킹 순서와 캐릭터 문서

소유 이동은 아이템 문서 한 건의 owner 교체라 꼬리 이동(`markDirtyRelocating`)이 필요 없다. 캐릭터 문서는 소지품 배열을 저장하지 않으므로, 금화가 바뀌지 않는 보관·인출은 캐릭터를 마킹하지 않는다.

### 재접속과 크래시

- 보관 직후 재접속: 진입 overlay가 owner=은행 pending을 "다른 주체 소유"로 빼므로 인벤에 나오지 않는다. 보관 집합 겹치기는 같은 pending을 넣는다.
- 인출 직후 재접속: 진입 overlay가 owner=캐릭터 pending을 넣고, 보관 집합 겹치기는 뺀다.
- flush 전 크래시: 아이템 문서는 한 건이라 DB 값 하나가 남는다. 복제·소실 없이 최대 한 저장 주기만큼 되돌아간다(write-behind 손실 모델).

이 보존 성질(아이템이 정확히 한 곳에 있고 보관 집합이 200 이하이며 재접속·shutdown 뒤 분포가 같다)은 실제 replica set property 테스트 `bank/bankVault.property.test.ts`가 확인한다.

### 클라이언트 입력

`interpretBankCommand`(웹 클라이언트)가 동사 표의 오라클 함수 이름을 action으로 바꾼다.

- `잔액` → `balance`(인자 무시).
- `입금`·`출금` → 인자 수가 1이 아니면 금액 없이 보내 서버 문구를 받는다. 인자가 정확히 `모두`면 `all`이다. 냥 형식(코드 포인트 2개 이상, 끝이 냥 — `argForms.ts` `isMoneyWord`)이 아니면 "사용법 : 몇냥 입금"·"사용법 : 몇냥 출금"으로 로컬 거부한다. `parseAtolAmount`(C `atol`) 값이 1보다 작으면 "돈의 단위는 음수가 될수 없습니다.", 안전 정수를 넘으면 입금 "당신은 그만큼의 돈을 가지고 있지 않습니다."·출금 "당신은 그만큼의 돈을 저금해두지 않았습니다."다. 냥 판정과 `atol` 해석은 금화 버리기와 같은 `argForms.ts` 함수다.
- `보관물` → 인자가 없으면 `list`, `모두`·`모든X`면 store all, 아니면 이름·서수로 store.
- `받아` → 인자가 없으면 target 없이 retrieve(서버가 "은행으로부터 무엇을 받으시려고요?"), `모두`·`모든X`면 retrieve all, 아니면 이름·서수로 retrieve.
- `describeBankEvent`가 결과·관찰을 원문으로 그린다. 목록은 "당신의 이름이 새겨진 보관함입니다.\n" 뒤에 "보관품의 목록 : " + 이름을 ", "로 이은 것 + ".\n"이고, 비었으면 헤더 뒤에 "보관하고 있는 물건이 없습니다."다. 계좌를 막 만든 경우(`hasAccount:false`)는 헤더 없이 "보관하고 있는 물건이 없습니다."만 낸다. 관찰 받아 문구의 고정 "이"(`"\n%M이 %1i%j 받았습니다."`)도 [이름의 받침으로 고른다](transport-shell.md#이름-뒤-조사).

## 제약사항

- **스키마 무변경** — `bankAccount` 문서에 `items[]` 배열을 두지 않는다. `object.ts`·`bankAccount` 스키마는 그대로다.
- **본인 계좌** — `bankAccountId`는 와이어에 없다. 서버가 행위자 `characterId`의 owner 조회(`findByOwner`·`ensureForOwner`)로 정하므로 클라이언트가 남의 계좌를 지목할 수단이 없다. 금화 트랜잭션은 은행 쪽 CAS 필터에도 `owner: characterId`를 건다.
- **원자성** — 소유·slot 검사와 마킹은 같은 동기 적용 단계에서 일어나고, 같은 계좌의 다른 writer는 레인이 막는다. 검사와 쓰기 사이 경합이 없다.
- **보관 실패 시 계좌 생성** — 보관이 거부돼도 계좌는 이미 `ensureForOwner`로 만들어진다. 오라클은 거부 경로에서 계좌 파일을 저장하지 않는 경우가 있다.
- **`모든X` 대상 선별** — 오라클 `get_all_bank`는 `모든X`에서 OHIDDN·OSCENE·ONOTAK 아이템도 뽑힐 수 있지만, 포트는 제외를 먼저 적용한다.
- **로컬 서수 거부** — 클라이언트는 범위 밖 서수를 서버에 보내지 않고 원문으로 거부한다("당신은 그런것을 갖고 있지 않습니다."·"그 안에 그런것은 없어요."). 이 경로는 RBANK 게이트를 거치지 않는다(상점과 같은 종류의 차이).
- **저장이 끝내 실패한 아이템** — 영구 실패나 재시도 소진, 종료 시한 뒤의 포기로 끝난 스냅샷은 저장 엔진이 버린다([`save-policy.md`](save-policy.md) §제약사항). 그 뒤 보관 집합은 저장소의 옛 값을 읽으므로, 받아 간 아이템이나 금화로 바뀐 아이템이 보관함에 다시 보일 수 있다. 보관이 버려지면 반대로 보관함에서 빠지고, 재접속하면 저장소의 옛 소유대로 소지품에 돌아온다. 한 번도 저장되지 않은 아이템이면 사라진다. 저장 계층 전체의 성질이라 은행에서 따로 처리하지 않는다. 실패는 로그로 확인한다.
- **응답이 오지 않는 DB** — 조회는 저마다 30초에 끊겨 `error{internal}`로 답하고 그 캐릭터의 다음 은행 명령으로 넘어간다([`persistence.md`](persistence.md) 「읽기의 시간 제한」). 조회는 소유 이동과 금화 이동 앞에 있어, 끊겨도 아이템과 금화는 그대로다. 쓰기와 금화 트랜잭션 안의 조회에는 제한이 없다. 잔액을 뺀 명령은 계좌를 보장하는 쓰기(`ensureForOwner`)가 먼저라, DB가 전혀 답하지 않으면 여전히 기다리고 그 캐릭터의 다음 은행 명령도 기다린다.
- **shutdown 뒤 마킹** — 종료는 은행 레인이 비기를 최대 5초 기다린 뒤 저장 엔진을 멈추므로, 그 안에 끝난 명령의 마킹은 마지막 flush에 실린다([`runtime-foundation.md`](runtime-foundation.md)). 5초를 넘긴 명령의 적용 단계가 저장 엔진이 멈춘 뒤 마킹하면 그 마킹은 drain에 들어가지 못할 수 있다. 결과는 크래시와 같다. 그 명령이 금화 fence를 쥐고 있으면 저장 엔진이 해제를 5초 더 기다리고, 넘으면 그 캐릭터와 계좌의 저장하지 않은 변경을 쓰지 않고 로그를 남긴다.

## 관련 문서

- **오라클**: `legacy/muhan/src/bank.c` · `docs/notes/game-analysis-20260625/a8-items-economy.md`(§9 은행)
- **영속**: [save-policy.md](save-policy.md)(write-behind·`peekPendingObjects`·은행 조정기) · [persistence.md](persistence.md)(`object.owner` 단일 소유·bankAccount 스키마)
- **와이어**: [protocol-commands.md](protocol-commands.md)·[protocol-events.md](protocol-events.md)
- **형제 시스템**: [economy.md](economy.md)(금화·소지 한도) · [shop-commands.md](shop-commands.md)(판정 표·영속 순서 선례) · [items-equipment.md](items-equipment.md)

## Decisions

| Decision | Rationale |
|---|---|
| 조정 방식: #43의 키 fence + 라이브 기준 트랜잭션 + 해제 직전 재마킹을 그대로 쓴다. 금화 명령은 `BankGoldCoordinator`만 거친다 | `save-policy.md` 은행 조정 계약. 은행 명령은 호출자이고, 조정기는 반환값과 커밋 결과 불확실 판정만 더한다 |
| 와이어 형태: `item:bank` variant 하나에 action 판별 유니온(balance·deposit·withdraw·list·store·retrieve). 이벤트는 `bank:list`·`bank:result`·`bank:observed` | 상점 `item:shop`·정보 `info:query` 선례. 오라클 `bank_inv`가 목록·보관을 한 함수로 처리하지만 와이어는 동작별로 나눠 서버 분기를 단순하게 한다. action별 필드가 달라 판별 유니온이 스키마로 강제한다 |
| 비동기 브리지: 동기 단계 거부는 핸들러 반환값, 비동기 결과는 정착 시점 `sendToCharacter`. 거부는 둘 다 `error{rule_rejected}` + `correlationId` | 동기 `CommandHandler` 계약을 바꾸지 않는다. `sendToCharacter`는 시전 deps에 이미 있는 같은 인스턴스다 |
| 직렬화: 캐릭터별 레인에서 은행 명령을 도착 순서대로 하나씩 실행한다. 대기 중 명령은 차례가 오면 그때 상태로 게이트를 다시 본다 | 오라클은 명령을 하나씩 처리한다. 거부 대신 대기라 `1000냥 입금` 직후 `잔액` 같은 연속 입력이 원본처럼 동작한다. 은행 소유 아이템과 계좌의 writer가 하나가 되어 check-then-write 경합과 slot 오버슈트가 사라진다 |
| 레인 상한: 진행 1 + 대기 4. 넘치면 동기 거부, 문구는 원문이 없어 포트 문구 "은행 일을 보고 있습니다. 잠시 후 다시 하세요." | DB가 느릴 때 대기열이 무한히 자라지 않게 한다. WS 속도 제한과 별개로 캐릭터당 메모리를 묶는다 |
| 계좌 생성: 지연 생성. 입금·출금·보관물·보관·인출이 `ensureForOwner`(owner unique 인덱스 upsert)로 만들고, 잔액은 만들지 않는다 | 오라클이 같은 경로에서 계좌 파일을 만든다(`bank.c:84,323,379`). 캐릭터 생성 시 생성은 기존 캐릭터 백필이 필요하다. 계좌를 먼저 보장하므로 은행 쪽 CAS 매칭 0이 "문서 없음"일 수 없고, 보관 목적지가 늘 존재한다 |
| 본인 계좌(연결 계층): `bankAccountId`를 와이어에 두지 않고 서버가 행위자 `characterId`의 owner 조회로 정한다 | 클라이언트가 계좌를 지목할 수단 자체가 없다 |
| 본인 계좌(서비스 계층): 은행 쪽 CAS 필터에 `owner: characterId`를 더한다. 반환은 `{ bankGold }` | 조정기를 다른 호출자가 잘못 써도 남의 계좌로 금화가 가지 않는다. 반환값은 성공 문구 "은행의 잔고가 %ld냥이 되었습니다."에 필요하고 `returnDocument:'after'`가 이미 갖고 있다 |
| 커밋 결과 불확실: fence 안에서 트랜잭션 전 은행 잔고를 읽고, 불확실 오류면 재조회해 `before±amt`면 커밋, 마지막 재조회가 `before`면 abort로 판정한다(첫 관측이 `before`여도 majority 반영이 늦을 수 있어 남은 재조회를 계속한다). 마지막 재조회가 실패하거나 둘 다 아닌 값이면 판정 불가로 abort 반영 + error 로그 | 은행 계좌는 단일 writer이고 레인·fence가 동시 작업을 막아 잔고 비교가 결정적이다. fence 밖에서 사후 보정하면 환불된 라이브 금화가 이미 쓰였을 수 있다. 계좌 스키마에 트랜잭션 표식을 더하는 방식은 스키마 변경이 필요해 택하지 않는다 |
| 물품 소유 이동: write-behind 마킹(`markObjectDirty` owner 교체)으로 옮긴다. 직접 write 서비스(`BankItemService`)는 지웠다 | 직접 `updateById`는 같은 아이템의 옛 pending 스냅샷에 덮여 소유가 되돌아간다. 막으려면 objects 키 fence + 라이브 인벤 반영 + 재마킹이 필요한데 그 결과가 마킹 한 번과 같다 |
| 보관 집합 출처: 저장소 `findByOwner({type:'bank'})` + `peekPendingObjects` 겹치기를 명령마다 읽는다. 세션 캐시는 두지 않는다 | 은행 소유 아이템은 라이브 그래프에 없다. 진입 hydrate에 실으면 `liveCharacterEntry.ts`를 고쳐야 하고 진입 비용이 늘며 캐시 수명 관리가 생긴다. 오라클도 명령마다 계좌 파일을 읽는다 |
| 보관함 순서: 소지품과 같은 `compareInventoryOrder`로 정렬한다. 정렬은 접속과 함께 쓰는 `overlayPendingHoldings`가 한다 | 오라클 보관함은 `add_obj_obj`의 이름·adjustment 순이고 소지품 `add_obj_crt`와 같은 기준이다. 서수 지목(`칼 2 받아`)이 재접속·flush 전후로 바뀌지 않아야 한다 |
| 조립 경로: `BankWiringInputs`를 `index.ts` → `buildApp` → `registerWebsocket` → `buildGameCommandDeps`로 넘기고, `ws/bankDeps.ts`가 시전·아이템 deps와 합친다. 조정기·레인은 거기서 1회 만든다 | `liveWorldWiring.ts`를 늘리지 않는다. `assembleShopDeps` 선례대로 공유 인스턴스(시계·방 송신기·마킹 seam)는 참조 그대로 싣는다 |
| 금액 0: `입금 모두`(소지금 0)·`출금 모두`(잔고 0)는 트랜잭션 없이 0냥 성공 결과를 낸다 | 오라클은 `모두`에서 금액 검사를 건너뛰고 0냥 문구를 낸다. 조정기는 양의 정수만 받는다(`assertPositiveIntAmount`) |
| 원문 유지: 문구는 앞뒤 줄바꿈만 빼고 원문 그대로 둔다. 이름 뒤 조사는 관찰 받아의 고정 "이"까지 [받침으로 고른다](transport-shell.md#이름-뒤-조사) | 상점과 같은 규칙이다. 앞뒤 줄바꿈은 터미널의 줄 나눔이라 웹에서는 뜻이 없다. 클라이언트가 두 문장을 이을 때 넣는 줄바꿈(`describeBankEvent.ts`)은 문장을 나누는 것이라 남는다 |
| 대기 문서 고르기: 읽는 쪽이 원시 값의 `_id`와 `owner`만 먼저 보고, 결과를 바꿀 수 없는 문서는 검증하지 않는다 | 검증 비용이 서버 전체의 저장 대기량을 따라 늘지 않는다. 저장 계층은 문서의 뜻을 모른다는 계약을 지킨다. 소유자별 색인을 두면 마킹·저장·폐기마다 맞춰야 한다. 남는 것은 문서마다 필드 몇 개를 보는 순회다 |
| 겹치기 함수: 은행과 접속이 `overlayPendingHoldings` 하나를 쓴다 | 고르는 규칙이 두 벌이 되지 않는다 |
| 통지 방: 명령한 방. 그 사이 자리를 떠난 명령도 적용한다 | 원본은 명령과 통지가 같은 순간, 같은 방이다. 동기 판정을 이미 통과한 명령을 취소하면 답 없는 명령이 생긴다 |
| 단일 받아 무게: 개수 > 150만 본다 | `read_obj`가 `parent_rom`을 0으로 두어 오라클 무게 조건이 늘 거짓이다(`files1.c:386`, `bank.c:240-241`). `모두` 받아는 무게를 본다 |
| 은신: 은행 명령은 은신을 풀지 않는다 | 오라클 `bank.c`에 PHIDDN 해제가 없다(상점과 다름) |
| 레인 핸들러의 공통화 범위: 핸들러 틀 전체가 아니라 넣기와 마치기 두 단계만 모은다 | 판정 순서, 라이브가 없을 때의 처리, 결과의 모양이 기능마다 달라 틀로 묶으면 선택지가 늘고 읽기 어렵다 |
| `submitOrReject`의 `busy`: 이벤트가 아니라 만드는 함수를 받는다 | 문구를 고르는 일이 가득 찼을 때만 일어난다 |
| 레인 이름: 다른 기능이 함께 써도 `BankLane`·`BankLaneFullError`로 둔다 | 고칠 파일이 크게 늘고 동작과 상관없다 |
