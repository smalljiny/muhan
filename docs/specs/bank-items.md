# 은행 물품 보관

> 아이템을 캐릭터↔은행 계좌 사이에서 `object.owner` 교체로 옮기는 은행 물품 명령(`보관물`·`받아`). 오라클 `bank.c`(`bank_inv`·`input_bank`·`drop_all_bank`·`output_bank`·`get_all_bank`) 이식. 은행 **현금** 입출금과 조정기는 [`save-policy.md`](save-policy.md) §은행/금화 트랜잭션, 와이어는 [`transport-protocol.md`](transport-protocol.md)(v42 `item:bank`·`bank:list`·`bank:result`·`bank:observed`).

## 개요

보관 집합은 `object.owner={type:'bank', id: bankAccountId}` 역참조로 파생한다. slot 사용량도 이 파생 집합의 길이로 계산하며, 별도 카운터나 `items[]` 배열을 저장하지 않는다(스키마 무변경). 보관·인출은 DB에 직접 쓰지 않고 **write-behind 마킹** `markObjectDirty({...doc, owner})` 한 번으로 소유를 옮긴다. `slot`·`equipped`·`shotscur` 등 다른 필드는 그대로다.

직접 `updateById`로 옮기면 같은 물건의 옛 pending 스냅샷이 나중에 flush되며 소유를 되돌린다. 마킹으로 옮기면 저장 엔진의 키별 LWW 교체와 seq 대체가 옛 스냅샷을 밀어내므로 fence가 필요 없다. 이전의 직접 write 서비스(`bankItemService.ts`)는 지웠다.

## 소유 모델

- 캐릭터 소유 물건의 기준은 **라이브 인벤**이다.
- 은행 소유 물건은 라이브 그래프에 없고, 기준은 **저장소 + objects pending**이다. 명령마다 읽으며 세션 캐시는 두지 않는다.
- 은행 소유 물건의 writer는 그 계좌 주인의 은행 명령 하나뿐이다. 캐릭터별 직렬 레인(`bank/bankLane.ts`, 진행 1 + 대기 `BANK_LANE_MAX_QUEUED = 4`)이 은행 명령을 도착 순서대로 하나씩 실행한다. 대기 중인 명령은 차례가 오면 그때 상태로 게이트를 다시 판정한다. 상한을 넘으면 동기로 거부한다("은행 일을 보고 있습니다. 잠시 후 다시 하세요." — 원문이 없는 포트 문구).

## 구조

| 파일 | 역할 |
|------|------|
| `bank/bankVault.ts` | 보관 집합 읽기(`loadBankVault`, `overlayPendingBankHoldings`)와 `모두` 보관·인출의 순수 판정(`planStoreAll`, `planRetrieveAll`). `BANK_SLOT_LIMIT = 200`(오라클 `shotsmax`). 보관함 정렬 비교 `compareVaultOrder`가 이 파일에만 있다 |
| `bank/bankLane.ts` | 캐릭터별 직렬 레인. 작업 하나의 throw는 레인을 멈추지 않는다(`onTaskError`) |
| `repo/bankRepository.ts` | `findByOwner`, `ensureForOwner`(owner unique 인덱스 upsert, 중복 키는 한 번 재조회로 흡수, `{account, created}` 반환) |
| `ws/bankGates.ts` | 원문 `BANK_MESSAGES`와 명령별 동기·적용 단계 판정 표(첫 실패 반환, 상점 `checkShopGates` 형태) |
| `ws/bankDeps.ts` | `BankWiringInputs` → `BankHandlerDeps` 조립(`assembleBankDeps`). 조정기 프로덕션 인스턴스도 여기서 만든다 |
| `ws/handlers/bankCommand.ts` | `item:bank` 핸들러. 동기 단계 → 레인 제출 → 정착 시점 `sendToCharacter` |
| `ws/handlers/bankVaultFlow.ts` | 물품 명령의 비동기 단계(계좌 확보·보관 집합 읽기)와 적용 단계 연결 |
| `ws/handlers/bankVaultTrade.ts` | 적용 단계: 라이브 재해석, 인벤 변경, 마킹, 이벤트. 인벤 삽입(`insertByInventoryOrder` 계열) 호출이 은행 쪽에서는 이 파일에만 있다 |
| `ws/handlers/bankObservers.ts` | 같은 방 관찰 통지(`bank:observed`) |

### 보관 집합 읽기 (`loadBankVault`)

1. `ensureForOwner(characterId)`로 계좌 id를 얻는다. 목적지 계좌가 여기서 보장된다.
2. 같은 동기 구간에서 `peekPendingObjects()`를 읽고 `objects.findByOwner({type:'bank', id})`를 시작한다(진입 hydrate의 선형화 지점과 같은 형태).
3. `overlayPendingBankHoldings`가 겹친다.
   - 툼스톤 id는 뺀다.
   - owner가 이 계좌인 pending 문서는 추가하거나 교체한다.
   - owner가 다른 주체인 pending 문서는 뺀다.
   - 스키마에 맞지 않는 스냅샷은 `logger.error` 1건을 남기고 그 건만 건너뛴다.
4. 결과를 소지품과 같은 `compareInventoryOrder`(이름 → adjustment → `_id` 바이트)로 정렬한다.

pending을 DB 조회보다 먼저 읽어도 되는 이유가 있다. 그 사이 flush되는 스냅샷은 DB 값과 같고, 새 마킹은 레인 때문에 이 작업이 끝나기 전에 생기지 않는다.

캐릭터 진입용 `world/overlayPendingObjects.ts`는 캐릭터 전용이라 일반화하지 않고 은행용 함수를 따로 둔다.

## 동작

모든 명령은 먼저 RBANK(방 플래그 39) 게이트를 본다. 판정 거부는 `error{rule_rejected, 원문}`이고, 동기 거부는 핸들러 반환값으로, 비동기 거부는 정착 시점에 보낸다. 문구는 줄바꿈·띄어쓰기까지 원문 그대로다. 은행 명령은 은신을 풀지 않는다(오라클 `bank.c`에 PHIDDN 해제가 없다).

### 보관물 (인자 없음) — 목록

`ensureForOwner` 결과가 `created`이면 `bank:list{hasAccount:false, items:[]}`를 보낸다. 오라클은 이때 헤더 없이 "보관하고 있는 물건이 없습니다."를 내고 빈 계좌를 만든다. 그 밖에는 `loadBankVault`의 결과를 `list_obj` 가시성(OHIDDN·OSCENE 제외, PDINVI가 없으면 OINVIS 제외)으로 걸러 `bank:list{hasAccount:true, items}`를 보낸다.

### 보관 (보관물 X, 캐릭터 → 은행)

1. 동기: 미착용 소지품을 지목한다. 실패하면 "당신은 그런것을 갖고 있지 않습니다."
2. 비동기: `loadBankVault`.
3. 적용(오라클 `input_bank` 순서):
   1. 라이브를 다시 읽고 물건을 `_id`로 다시 찾는다. 세션이 끝났으면 아무것도 하지 않는다. 물건이 없으면 같은 "갖고 있지 않습니다" 문구다.
   2. 보관 집합 길이가 200 이상이면 "보관함 안에 더이상 넣을 수 없습니다.\n"
   3. OCONTN이면 "보따리 종류는 보관할 수 없습니다.\n" — 물건 인스턴스의 `flags`로 직접 판정한다(`items/carryState.ts`와 같은 방식).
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
- 보관한 것이 있으면 한 번에 인벤에서 빼고 물건마다 마킹한다. `inventory:removed`(물건마다) → `bank:result{store, items, failed?}` → 관찰 통지. `failed`는 "더이상 물건을 보관시킬 수 없습니다." 안내가 붙는 경우다.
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
   5. 그 밖에는 인벤 순서 자리에 넣고 `markObjectDirty({...doc, owner:{type:'character', id}})` → `inventory:added` → `bank:result` → 관찰 통지. MONEY 물건도 물건째 소지품으로 받는다.

### 모두 받아 (받아 모두·모든X)

`planRetrieveAll`이 오라클 `get_all_bank`로 판정한다. 포트는 OSCENE·ONOTAK·OHIDDN을 먼저 빼고, PDINVI가 아니면 OINVIS를 뺀다. 항목마다 앞 성공이 바꾼 무게·개수로 다시 본다.

- 무게 초과나 개수 150 초과 → heavy
- OTEMPP 해제와 OPERMT 승격(`takeAllTransition`)을 적용한다.
- OEVENT이고 ONEWEV가 아니면 건너뛴다.
- MONEY → 소지금에 더하고 물건은 툼스톤. 가산 결과가 안전한 정수 밖이면 건너뛴다.
- 그 밖 → 인벤에 넣는다.

결과:
- 받은 것이 있으면 마킹한다. 순서는 물건 `markObjectDirty` → 금화가 바뀌었으면 `markCharacterDirty` → 금화 물건 `markObjectDeleted`이다("더하는 쪽 먼저"). 이벤트는 `inventory:added`·`character:stats` → `bank:result{retrieve, items, failed?, goldNow?}` → 관찰 통지. `goldNow`는 MONEY 물건마다 더한 뒤의 소지금이다(오라클이 항목마다 문구를 낸다). 금화만 받아 `items`가 비면 관찰 통지는 보내지 않는다.
- 받은 물건도 금화도 없으면: 대상이 없을 때 "보관품이 아무것도 없습니다.", heavy가 하나라도 있을 때 "가지고 있는 물건이 너무 무거워 들 수가 없습니다.\n"로 거부한다. 대상은 있었지만 heavy도 없이 전부 건너뛰었으면 아무 문구 없이 끝난다.
- 오라클은 금화만 받았을 때 `save_bank` 없이 끝나 금화가 복제되는 버그가 있다. 포트는 따르지 않고 금화 물건을 툼스톤한다.

### 마킹 순서와 캐릭터 문서

소유 이동은 물건 문서 한 건의 owner 교체라 꼬리 이동(`markDirtyRelocating`)이 필요 없다. 캐릭터 문서는 소지품 배열을 저장하지 않으므로, 금화가 바뀌지 않는 보관·인출은 캐릭터를 마킹하지 않는다.

### 재접속과 크래시

- 보관 직후 재접속: 진입 overlay가 owner=은행 pending을 "다른 주체 소유"로 빼므로 인벤에 나오지 않는다. 보관 집합 겹치기는 같은 pending을 넣는다.
- 인출 직후 재접속: 진입 overlay가 owner=캐릭터 pending을 넣고, 보관 집합 겹치기는 뺀다.
- flush 전 크래시: 물건 문서는 한 건이라 DB 값 하나가 남는다. 복제·소실 없이 최대 한 저장 주기만큼 되돌아간다(write-behind 손실 모델).

이 보존 성질(물건이 정확히 한 곳에 있고 보관 집합이 200 이하이며 재접속·shutdown 뒤 분포가 같다)은 실제 replica set property 테스트 `bank/bankVault.property.test.ts`가 확인한다.

## 제약사항

- **스키마 무변경** — `bankAccount` 문서에 `items[]` 배열을 두지 않는다. `object.ts`·`bankAccount` 스키마는 그대로다.
- **본인 계좌** — `bankAccountId`는 와이어에 없다. 서버가 행위자 `characterId`의 owner 조회(`findByOwner`·`ensureForOwner`)로 정하므로 클라이언트가 남의 계좌를 지목할 수단이 없다. 금화 트랜잭션은 은행 쪽 CAS 필터에도 `owner: characterId`를 건다.
- **원자성** — 소유·slot 검사와 마킹은 같은 동기 적용 단계에서 일어나고, 같은 계좌의 다른 writer는 레인이 막는다. 검사와 쓰기 사이 경합이 없다.
- **보관 실패 시 계좌 생성** — 보관이 거부돼도 계좌는 이미 `ensureForOwner`로 만들어진다. 오라클은 거부 경로에서 계좌 파일을 저장하지 않는 경우가 있다.
- **`모든X` 대상 선별** — 오라클 `get_all_bank`는 `모든X`에서 OHIDDN·OSCENE·ONOTAK 물건도 뽑힐 수 있지만, 포트는 제외를 먼저 적용한다.
- **로컬 서수 거부** — 클라이언트는 범위 밖 서수를 서버에 보내지 않고 원문으로 거부한다("당신은 그런것을 갖고 있지 않습니다."·"그 안에 그런것은 없어요."). 이 경로는 RBANK 게이트를 거치지 않는다(상점과 같은 종류의 차이).
- **shutdown 뒤 마킹** — shutdown 뒤 적용 단계가 마킹하면 그 마킹은 drain에 들어가지 못할 수 있다. 결과는 크래시와 같다.

## 관련 문서

- **오라클**: `legacy/muhan/src/bank.c` · `docs/notes/game-analysis-20260625/a8-items-economy.md`(§9 은행)
- **영속**: [save-policy.md](save-policy.md)(write-behind·`peekPendingObjects`·은행 조정기) · [persistence.md](persistence.md)(`object.owner` 단일 소유·bankAccount 스키마)
- **와이어**: [transport-protocol.md](transport-protocol.md)(v42)
- **형제 시스템**: [economy.md](economy.md)(금화·소지 한도) · [shop-commands.md](shop-commands.md)(판정 표·영속 순서 선례) · [items-equipment.md](items-equipment.md)
