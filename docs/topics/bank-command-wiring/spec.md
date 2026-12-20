# 은행 명령 연결 Spec

**Status**: Draft
**Date**: 2026-12-20
**Author**: mario
**Issue**: #275

> **Scope**: 은행 명령 다섯 개(잔액·입금·출금·보관물·받아, `global.c:339-343`)를 라이브 세션에 연결한다. 금화 명령은 #43이 만든 `BankGoldCoordinator`를 거쳐 트랜잭션을 호출하고, 물품 명령은 은행 보관 집합을 저장소 + 미영속 objects 스냅샷으로 읽은 뒤 기존 write-behind 마킹으로 소유를 옮긴다. 동기 `CommandHandler` 계약 안에서 비동기 결과를 내보내는 방식, 캐릭터별 은행 작업 직렬화, 은행 계좌 지연 생성, #43이 넘긴 커밋 결과 불확실 처리, 와이어 명령·이벤트(`PROTOCOL_VERSION` 41 → 42), 웹 클라이언트 입력 해석과 표시를 다룬다. #43의 조정 방식(키 fence·라이브 기준 트랜잭션·해제 직전 재마킹)은 바꾸지 않는다.

## 1. Overview

### 1.1 Background

**은행 명령이 없다.** `clientCommandSchema`(`packages/shared/src/protocol/commands.ts`)에 은행 variant가 없고, 웹 클라이언트 동사 표(`packages/client/src/commandLine/oracleVerbTable.ts:166-170`)에 `보관물`·`잔액`·`입금`·`출금`·`받아`가 등록돼 있지만 해석 핸들러 표(`commandLine/interpretCommandLine.ts:20-52`)에 항목이 없어 passthrough(echo)로 떨어진다. 은행 방은 RBANK(bit 39, `legacy/muhan/src/mtype.h:340`) 플래그가 있는 2곳 — `11 성대한 예식장`, `1027 은 행` — 이다(`data/world/rooms.json` 비트 판정, 상점 RSHOPP 17곳·RPAWNS 1004 판정과 같은 비트 순서로 확인). 서버 `world/roomFlags.ts`에는 RBANK 상수가 없다.

**#43이 금화 쪽 선행을 끝냈다(PR #308, 2026-12-20 병합).** 이슈 본문의 "#43 조정 방식은 이 토픽에서 정한다"는 만료됐다. 지금 있는 것:

- `bank/bankGoldCoordinator.ts` — 라이브 판정 → `openFence([characters:<id>, bankAccounts:<bid>])` → 입금 예약 → 트랜잭션 → 재마킹·release. 메서드는 `async`가 아니고 첫 await 전 실패는 동기 throw, 이후는 reject다(:28-31). 프로덕션 인스턴스는 없다(:39, "조립은 은행 명령을 붙이는 쪽이 맡는다").
- `bank/bankTransactionService.ts` — 은행 쪽 CAS(`$lte MAX_BANK_GOLD−amt`·`$gte amt`) + 캐릭터 쪽 공급 값 `$set {gold}`. 반환은 `Promise<void>`다(:160, :197). 은행 쪽 CAS 필터는 `_id`와 `gold`만 보고 `owner`를 보지 않는다(:173-177, :210-214).
- `save/keyFence.ts`·`SaveEngine.openFence`·`whenUnfenced`, `ws/liveEntryWiring.ts`(hydrate가 fence 해제를 기다림).
- `docs/specs/save-policy.md:280-287` — "은행 명령은 `BankGoldCoordinator`를 통해서만 트랜잭션을 호출한다. 조정기의 프로덕션 인스턴스와 은행 명령 연결은 #275가 한다."

**#43이 #275로 넘긴 것** (PR #308 본문 "알려진 한계", #43 스펙 §5·§6, 코드 주석):

| 항목 | 출처 | 이 토픽 |
|---|---|---|
| T1 커밋 결과 불확실(`UnknownTransactionCommitResult`)을 abort로 반영해 금화 합이 amt만큼 어긋날 수 있음 | PR #308, `bankGoldCoordinator.ts:33-37`, `save-policy.md:287` | 범위 안(D9) |
| T2 계좌 소유자 검증(넘어온 `bankAccountId`가 본인 계좌인지) | PR #308, `bank-items.md:50` | 범위 안(D7·D8) |
| T3 동기 핸들러에서 async 결과를 내보내는 브리지 | #43 스펙 OQ6·D14 | 범위 안(D3) |
| T4 은행 계좌 문서 생성 시점(현재 생성 경로 0건) | #43 스펙 OQ7 | 범위 안(D6) |
| T5 `BankItemService.bankStore/bankWithdraw`의 `objects` 직접 write와 라이브 인벤·objects write-behind 사이의 같은 부류 위험 | #43 스펙 §5, `bankItemService.ts:136,159` | 범위 안(D10·D11) |
| T6 은행 쪽 "문서 없음"과 "값 위반" 구분(CAS 매칭 0) | `bankTransactionService.ts:30-35` | 계좌를 먼저 보장해 해소(D6) |
| T7 은행 보관 조회의 pending 반영 | `save-policy.md:184,288` | 범위 안(D11) |
| T8 재지정 목적지 존재 확인 | #275 작업 항목, `bank-items.md:51` | 구조로 해소(D6·D10) |
| T9 check-then-write TOCTOU(이중 이동·slot 오버슈트) | `bank-items.md:52` | 직렬화로 해소(D4) |
| `character.gold` 상한, `saveNow` 일반 경로 수락 대기 틈 | `save-policy.md:287,291` | 범위 밖(§5) |

**물품 쪽은 그대로 쓸 수 없다.** `BankItemService`는 `objects.updateById(objectId, {owner})`로 DB에 바로 쓴다(`bank-items.md:35`). 그런데 캐릭터 소유 물건은 라이브 인벤(`LiveCharacter.inventory`)이 기준이고 영속은 `markObjectDirty` write-behind다. 같은 물건의 옛 스냅샷(owner=캐릭터)이 registry나 큐에 있으면 직접 write 뒤에 착지해 소유가 되돌아간다. 막으려면 objects 키 fence와 라이브 인벤 제거·재마킹이 함께 필요한데, 그것은 결국 write-behind 마킹으로 소유를 옮기는 것과 같다(§3.5).

**오라클 동작** (`legacy/muhan/src/bank.c`, EUC-KR):

| 명령 | 함수 | 판정 순서 → 문구 | 성공 문구 |
|---|---|---|---|
| 잔액 | `bank` :102-126 | RBANK 아님 "은행에서만 가능합니다." | "당신의 잔고는 %ld냥입니다." (계좌 파일이 없으면 0, 파일을 만들지 않음 :116-122) |
| 입금 | `deposit` :271-331 | RBANK → 인자 수 ≠1 "얼마를 입금하시려고요?" → `모두`면 금액=소지금(아래 두 검사 건너뜀 :290-293) → `N냥`(바이트 길이 >2, 끝이 냥)이 아니면 "사용법 : 몇냥 입금" → `atol` < 1 "돈의 단위는 음수가 될수 없습니다." → 소지금 부족 "당신은 그만큼의 돈을 가지고 있지 않습니다." → 은행+금액 > 3억 "\n은행에는 3억이상 입금할 수 없습니다. 죄송합니다\n" | "당신은 %ld냥을 입금했습니다.\n" + "은행의 잔고가 %ld냥이 되었습니다." |
| 출금 | `withdraw` :333-387 | RBANK → 인자 수 ≠1 "얼마를 출금하시려고요?" → `모두`면 금액=잔고 → 냥 형식 아님 "사용법 : 몇냥 출금" → < 1 "돈의 단위는 음수가 될수 없습니다." → 잔고 부족 "당신은 그만큼의 돈을 저금해두지 않았습니다." | "당신은 %ld냥을 출금했습니다.\n" + "은행의 잔고가 %ld냥이 되었습니다." |
| 보관물(인자 없음) | `bank_inv` :63-100 | RBANK | 계좌 없음: "보관하고 있는 물건이 없습니다."(그리고 빈 계좌 파일 생성 :79-85). 있음: "당신의 이름이 새겨진 보관함입니다.\n" + "보관품의 목록 : %s.\n"(`list_obj`), 목록이 비면 "보관하고 있는 물건이 없습니다." |
| 보관물 X | `input_bank` :128-187 | RBANK → `모두`·`모든X`면 `drop_all_bank` → 미착용 소지품에 없음 "당신은 그런것을 갖고 있지 않습니다." → slot ≥ 200 "보관함 안에 더이상 넣을 수 없습니다.\n" → OCONTN "보따리 종류는 보관할 수 없습니다.\n" | "당신은 %1i%j 보관시켰습니다.\n", 관찰 "\n%M%j %1i%j 보관시켰습니다." |
| 보관물 모두 | `drop_all_bank` :389-481 | 대상: 미착용 소지품 순서, PDINVI 아니면 OINVIS 제외. 항목별: questnum·class<DM 건너뜀, OEVENT 건너뜀, OCONTN 실패, slot 가득 실패 | 넣은 것 없음 "당신은 보관시킬 물건을 아무것도 갖고 있지 않습니다." / 실패 있음 "더이상 물건을 보관시킬 수 없습니다."(성공 문구 앞) / 성공 문구는 단일과 같다 |
| 받아 X | `output_bank` :190-269 | RBANK → (계좌 로드) → 인자 없음 "은행으로부터 무엇을 받으시려고요?" → `모두`·`모든X`면 `get_all_bank` → 보관함에 없음 "그 안에 그런것은 없어요." → `(무게 초과 && cnt_ptr->parent_rom) \|\| 개수 > 150` "당신은 더이상 가질 수 없습니다." | OPERMT면 `get_perm_obj`. "당신은 %1i%j 받았습니다.", 관찰 "\n%M이 %1i%j 받았습니다.". OEVENT이고 ONEWEV 아니면 이어서 "\n%I%j 사라졌습니다."와 함께 물건 삭제 |
| 받아 모두 | `get_all_bank` :484-588 | 대상: OSCENE·ONOTAK·OHIDDN 제외, PDINVI 아니면 OINVIS 제외. 항목별: 무게 초과 또는 개수 > 150 실패(heavy), OTEMPP면 OPERM2·OTEMPP 해제, OEVENT이고 ONEWEV 아니면 건너뜀, OPERMT면 `get_perm_obj`, MONEY면 금화에 더하고 "\n당신은 이제 %ld냥을 가지고 있습니다." | 없음 "보관품이 아무것도 없습니다." / heavy "가지고 있는 물건이 너무 무거워 들 수가 없습니다.\n"(전부 heavy면 여기서 끝) / 성공 문구는 단일과 같다 |

오라클 메모:
- 단일 받아의 무게 게이트는 죽어 있다. 은행 보관함 object는 `read_obj`가 `parent_rom = 0`으로 읽으므로(`files1.c:384-387`) `&& cnt_ptr->parent_rom`이 항상 거짓이고 개수 > 150만 남는다. `모두` 받아(:527)에는 이 조건이 없어 무게가 걸린다.
- 은행 명령은 은신(PHIDDN)을 풀지 않는다(상점과 다르다). 금화 명령은 관찰자에게 알리지 않는다.
- 보관함 순서는 `add_obj_obj`(`object.c:45-86`)의 이름·`adjustment` 오름차순 삽입이고, 저장·재적재(`read_obj`)가 순서를 보존한다.
- 개수 `cnt`는 착용 수 + `count_inv(ply, -1)`(`bank.c:213-216`)이다. 포트 `carryState(...).invCount`(`items/carryState.ts:44`)와 같다.
- 단일 보관은 questnum·OEVENT를 보지 않는다. `모두` 보관만 본다.

**상점이 선례다.** `item:shop` 하나에 action으로 다섯 명령을 가르고(`commands.ts:375-389`), 판정 표 `ws/shopGates.ts`, 상태 변경 `ws/handlers/shopTrade.ts`, 관찰 `ws/handlers/shopObservers.ts`, deps 조립 `ws/shopDeps.ts`(`assembleShopDeps`가 시전·아이템 deps 인스턴스를 참조 그대로 싣는다), 레지스트리 등록 `ws/router.ts:227-228`·`ws/commandRegistryDeps.ts`로 나뉜다(`docs/specs/shop-commands.md`). 다른 점은 은행은 DB를 기다려야 한다는 것이다. 현재 `ws/handlers/` 비테스트 핸들러는 모두 동기이고(`ws/router.ts:65` `CommandHandler`가 이벤트를 동기 반환), 비동기 결과 전송 선례는 시전 deps의 `sendToCharacter`(`ws/handlers/combatHandlerDeps.ts:72`, 부활·지원 효과 통지)다.

### 1.2 Purpose

- 은행 방 두 곳에서 다섯 명령이 오라클 판정 순서와 원문 문구대로 동작하게 한다.
- 금화는 `BankGoldCoordinator`만 거쳐 움직이고, 커밋 결과가 불확실해도 캐릭터+은행 금화 합이 맞게 한다.
- 보관·인출은 물건이 언제나 라이브 인벤과 은행 보관 집합 중 정확히 한 곳에 있게 하고, 재접속·크래시 뒤에도 복제·소실이 없게 한다.
- 클라이언트가 어떤 계좌를 지목할 수 없게 해, 본인 계좌만 쓰인다는 것을 구조로 보장한다.

### 1.3 결합 근거 (Mergeable Unit Check)

목표(§2)는 금화 명령(G2)과 물품 명령(G3)으로 나뉘고, 각각은 독립 배포가 가능하다. 분할 신호("목표 3개 이상이 각각 독립 배포 가능")의 경계에 있지만 한 토픽으로 둔다.

- **공유 기반이 하나다.** 비동기 브리지·캐릭터별 직렬화(G1), 계좌 지연 생성, RBANK 게이트, 와이어 variant `item:bank`, 클라이언트 동사 표 다섯 줄은 두 쪽이 함께 쓴다. 한쪽만 먼저 넣으면 이 기반을 소비자 하나로 설계하게 되는데, 금화(트랜잭션 Promise)와 물품(조회 후 적용)은 비동기 형태가 달라 두 번째 소비자가 기반을 고치게 될 위험이 크다(#43 D14가 호출자 없이 브리지를 정하지 않은 것과 같은 판단).
- **와이어가 두 번 바뀐다.** 나누면 `PROTOCOL_VERSION`을 두 번 올리고 `item:bank` action 집합·클라이언트 해석·이벤트 표시를 두 번 고친다.
- **이슈 범위가 다섯 명령이다.** 오라클 명령 표 한 블록(`global.c:339-343`)이고 `bank_inv`는 목록과 보관을 한 함수로 처리한다.

규모가 리뷰에서 크다고 판정되면 자를 자리는 정해 둔다: Story를 G1+G2(금화, 프로토콜 42) → G3(물품, 프로토콜 43)로 배치하고, 앞 묶음만으로 병합 가능하게 한다. 이때 물품 동사(`보관물`·`받아`)는 앞 묶음에서 passthrough 그대로 둔다.

| Criterion | 판정 |
|---|---|
| Independently deployable | 예 — 새 명령을 더할 뿐이고 기존 명령·저장 경로는 그대로다 |
| Independently revertible | 예 — 되돌리면 은행 동사가 다시 passthrough가 된다. 조정기·트랜잭션 서비스 변경(D7·D9·반환값)은 호출자와 함께 되돌아간다 |
| Independent of other PRs | 예 — #43은 병합됐다. 병행 토픽과 겹치는 곳은 §3.10 |
| Coupling Rationale | 위 세 항목 |

## 2. Goals

1. **G1 비동기 브리지와 직렬화.** 은행 핸들러는 동기 단계의 거부를 반환값으로 돌려주고, 비동기 단계의 결과·거부는 `sendToCharacter`로 정착 시점에 보낸다. 같은 캐릭터의 은행 명령은 도착 순서대로 하나씩 실행한다(대기 상한 있음). 세션이 중간에 끝나면 적용 단계는 아무것도 바꾸지 않는다.
2. **G2 금화 명령(잔액·입금·출금).** 계좌를 캐릭터 id로 서버가 찾고 없으면 만든다. 입출금은 `BankGoldCoordinator`만 거친다. 트랜잭션 서비스는 은행 쪽 CAS에 `owner`를 넣고 커밋 뒤 은행 잔고를 돌려주며, 조정기는 커밋 결과 불확실을 fence 안에서 은행 잔고 재조회로 판정한다.
3. **G3 물품 명령(보관물·받아, 단일·`모두`·`모든X`).** 은행 보관 집합을 `findByOwner({type:'bank'})` + objects pending 겹치기로 읽고, 소유 이동은 라이브 인벤 변경 + `markObjectDirty`(owner 교체)로 한다. `BankItemService`(직접 write)는 지운다.
4. **G4 와이어와 클라이언트.** `item:bank` 명령, `bank:list`·`bank:result`·`bank:observed` 이벤트를 더하고 `PROTOCOL_VERSION`을 42로 올린다. 클라이언트는 다섯 동사를 해석하고 원문 문구로 표시한다.
5. **G5 테스트와 문서.** 판정 순서 표 단위 테스트, 실제 MongoDB replica set 통합 테스트(입출금·보관·인출·재접속·크래시 모사), 물품 보존 property 테스트를 더한다. `bank-items.md`·`save-policy.md`·`transport-protocol.md`를 고친다.

## 3. Architecture

### 3.1 구성 요소

```
client  interpretBankCommand ──item:bank──▶ server router ─▶ createBankHandler (ws/handlers/bankCommand.ts)
                                                                │ 동기 단계: RBANK·인자·소지품 지목 → 거부는 반환
                                                                ▼
                                                     BankLane (bank/bankLane.ts, 캐릭터별 직렬)
                                                                │ 비동기 단계
                     ┌──────────────────────────────────────────┼──────────────────────────────┐
                     ▼                                          ▼                              ▼
        BankAccounts.ensureForOwner / findByOwner     BankGoldCoordinator              loadBankVault
        (repo/bankRepository.ts)                      .deposit/.withdraw               (bank/bankVault.ts: findByOwner
                                                      (fence·트랜잭션·재마킹)            + peekPendingObjects 겹치기)
                     └──────────────────────────────────────────┼──────────────────────────────┘
                                                                ▼ 적용 단계(동기, 라이브 재해석)
                                    bankVaultTrade (ws/handlers/bankVaultTrade.ts) — 인벤 변경·markObjectDirty
                                                                ▼
                                    sendToCharacter(결과 이벤트) · sendToRoom(bank:observed)
```

| 파일 | 패키지 | 역할 |
|---|---|---|
| `world/roomFlags.ts` | server | `RBANK = 39` 상수 추가 |
| `repo/bankRepository.ts` | server | `findByOwner(characterId)`, `ensureForOwner(characterId, newId)` 추가 |
| `bank/bankTransactionService.ts` | server | 은행 쪽 CAS 필터에 `owner`, 반환을 `Promise<{ bankGold }>`로, `readBankGold(bankAccountId)` 추가 |
| `bank/bankGoldCoordinator.ts` | server | 반환을 `Promise<{ bankGold }>`로, 커밋 결과 불확실 판정(D9) |
| `bank/bankLane.ts` (신규) | server | 캐릭터별 직렬 실행기 |
| `bank/bankVault.ts` (신규) | server | `BANK_SLOT_LIMIT`, 보관 집합 겹치기 `overlayPendingBankHoldings`, 순수 판정 `planStoreAll`·`planRetrieveAll` |
| `bank/bankItemService.ts`·`.test.ts`·`.integration.test.ts` | server | 삭제(D10) |
| `ws/bankGates.ts` (신규) | server | 명령별 판정 순서 표와 원문 문구 `BANK_MESSAGES` |
| `ws/bankDeps.ts` (신규) | server | `BankHandlerDeps`·`BankWiringInputs`·`assembleBankDeps`(조정기·레인 인스턴스 1회 생성) |
| `ws/handlers/bankCommand.ts` (신규) | server | `createBankHandler` — action 분기, 동기 단계, 레인 투입 |
| `ws/handlers/bankGold.ts` (신규) | server | 잔액·입금·출금 비동기 흐름과 오류 대응 |
| `ws/handlers/bankVaultTrade.ts` (신규) | server | 목록·보관·인출 적용 단계(인벤 변경·마킹·이벤트) |
| `ws/handlers/bankObservers.ts` (신규) | server | `notifyBankObservers`(상점 관찰 통지와 같은 가시성 규칙) |
| `ws/router.ts`·`ws/commandRegistryDeps.ts` | server | `bank?: BankHandlerDeps` 등록, `assembleBankDeps` 호출 |
| `ws/plugin.ts`·`app.ts`·`index.ts` | server | `BankWiringInputs` 전달, `BankTransactionService`(`conn.client`·`conn.db`) 생성 |
| `protocol/bankCommands.ts`·`protocol/bankEvents.ts` (신규) | shared | `item:bank` variant, 세 이벤트 스키마 |
| `protocol/commands.ts`·`events.ts`·`version.ts`·`index.ts` | shared | union에 한 줄씩 등록, 42 |
| `commandLine/interpretBankCommand.ts` (신규)·`interpretCommandLine.ts`·`argForms.ts` | client | 다섯 동사 해석, 냥 금액 해석을 `argForms.ts`로 옮겨 금화 버리기와 공유 |
| `components/describeBankEvent.ts` (신규)·`describeEvent.ts` | client | 원문 문구 표시 |

`ws/liveWorldWiring.ts`(779줄)는 건드리지 않는다. 은행 입력은 라이브 월드 묶음이 아니라 별도 인자 `BankWiringInputs`로 `index.ts` → `buildApp` → `registerWebsocket` → `buildGameCommandDeps`를 탄다(D13).

### 3.2 와이어 계약 (프로토콜 v42)

```ts
// 명령 — action 판별 유니온(info:query 선례)
{ type: 'item:bank', id?: string } & (
  | { action: 'balance' }
  | { action: 'deposit' | 'withdraw', amount?: number /* 1..MAX_SAFE_INTEGER */, all?: true }
  | { action: 'list' }
  | { action: 'store', target: string, ordinal?: number } | { action: 'store', all: true, target?: string }
  | { action: 'retrieve', target?: string, ordinal?: number } | { action: 'retrieve', all: true, target?: string }
)
// 보관물(인자 없음) — 본인에게 1건
{ type: 'bank:list', hasAccount: boolean, items: string[] }
// 본인 결과 — 본인에게 1건
{ type: 'bank:result', action: 'balance', bankGold: number }
{ type: 'bank:result', action: 'deposit' | 'withdraw', amount: number, bankGold: number }
{ type: 'bank:result', action: 'store', items: string[], failed?: true }
{ type: 'bank:result', action: 'retrieve', items: string[], failed?: true, vanished?: string[], goldNow?: number[] }
// 관찰 — 본인을 뺀 같은 방 점유자에게 1건씩
{ type: 'bank:observed', action: 'store' | 'retrieve', actor: OccupantRef, items: string[] }
```

- `amount`와 `all`은 함께 올 수 없다. 둘 다 없으면 서버가 "얼마를 입금하시려고요?"·"얼마를 출금하시려고요?"로 거부한다(인자 수 ≠ 1).
- `target` 상한은 `COMMAND_TARGET_MAX`, 서수는 1..99이고 `target`이 있을 때만 허용한다(상점 `itemNameShape` 재사용). `all`의 `target`은 `모든X`의 X다.
- `failed`: store는 "더이상 물건을 보관시킬 수 없습니다.", retrieve는 "가지고 있는 물건이 너무 무거워 들 수가 없습니다." 안내가 성공 문구 앞에 붙는 경우만 `true`다.
- `vanished`: OEVENT·비ONEWEV 물건이 받은 직후 사라진 이름(단일 받아). `goldNow`: `모두` 받아에서 MONEY 물건마다 더한 뒤의 소지금(오라클이 항목마다 문구를 낸다).
- 판정 거부는 동기·비동기 모두 `error{rule_rejected, 원문}`이고 `id`를 `correlationId`로 반향한다. 예상 밖 실패는 `error{internal}`이다.
- 금화 변화는 `character:stats`, 소지품 변화는 `inventory:added`·`inventory:removed`로 함께 보낸다. 순서는 상점과 같이 인벤·스탯 이벤트 → `bank:result`다.
- `bankEvents.ts`를 따로 두는 이유는 `events.ts`(711줄)가 상한에 가까워서다(상점 `shopEvents.ts` 선례). 같은 이유로 명령 variant도 `bankCommands.ts`에 두고 `commands.ts`(699줄)에는 union 등록 한 줄만 더한다.

### 3.3 비동기 브리지와 직렬화 (G1)

**두 단계.** 핸들러는 (1) 동기 단계 — RBANK 게이트, 인자 형태, 라이브 소지품 지목처럼 DB 없이 판정되는 것 — 를 돌고 거부면 그 자리에서 `error` 이벤트를 반환한다. 통과하면 (2) 비동기 작업을 `BankLane`에 넣고 `undefined`를 반환한다. 비동기 작업의 결과·거부 이벤트는 정착 시점에 `sendToCharacter(actorId, …)`로 보낸다. 관찰 통지는 적용 단계에서 `sendToRoom`으로 보낸다.

**캐릭터별 직렬 레인** (`bank/bankLane.ts`):
- `submit(characterId, task)`: 그 캐릭터의 진행 중 작업이 없으면 즉시 시작하고, 있으면 뒤에 붙인다. 진행 중 1개 + 대기 최대 `BANK_LANE_MAX_QUEUED = 4`개. 넘치면 동기로 거부한다(`BankLaneFullError` → 원문 없는 포트 문구, D5).
- 레인이 비어 있을 때 도착한 명령은 동기 단계를 즉시 돌아 거부를 반환값으로 낸다. 레인이 바쁠 때 도착한 명령은 **동기 단계째로** 대기열에 들어가고, 차례가 오면 그때의 상태로 게이트를 다시 판정해 모든 이벤트를 `sendToCharacter`로 보낸다. 오라클은 명령을 하나씩 처리하므로, 앞 은행 명령이 끝난 뒤의 상태로 판정하는 것이 원본과 같다.
- 작업 하나의 throw·reject는 레인을 멈추지 않는다(`isolate` 선례). 예상 밖 오류는 `logger.error` + `error{internal}`.
- 다른 캐릭터의 레인은 독립이다. 은행 아닌 명령은 레인과 무관하게 계속 처리된다(이동 등). 그래서 입금 트랜잭션이 도는 동안 방을 나가도 결과는 도착한다 — 게이트는 시작 시점에 판정한다.

**적용 단계의 재해석.** 비동기 단계가 끝나면 `liveRegistry.get(actorId)`를 다시 읽는다. 없으면(세션 종료) 아무것도 바꾸지 않고 보낼 것도 없다(금화는 조정기가 보류 스냅샷으로 처리한다, `save-policy.md:284`). 지목한 소지품은 `_id`로 다시 찾고, 없으면 "당신은 그런것을 갖고 있지 않습니다."로 거부한다.

조정기의 `BankOperationInProgressError`(fence 중복)는 레인 때문에 정상 흐름에서 나오지 않는다. 방어적으로 같은 포트 문구에 대응시킨다.

### 3.4 금화 명령 (G2)

**계좌 해석.** `bankAccountId`는 클라이언트가 보내지 않는다. 서버가 행위자 `characterId`로 `BankRepository.findByOwner`(owner unique 인덱스, `persistence.md:167`)를 부른다.
- `ensureForOwner(characterId, newId)`: `findOneAndUpdate({owner}, {$setOnInsert: {_id: newId, gold: 0, schemaVersion}}, {upsert: true, returnDocument: 'after'})`. 넣는 문서는 `bankAccountSchema`로 먼저 검증한다. 동시 upsert의 중복 키 오류는 한 번 재조회로 흡수한다. 반환은 `{ account, created }`.
- 잔액은 `findByOwner`만 쓴다(없으면 0, 만들지 않음 — 오라클 `bank` :116-122). 입금·출금·보관물(인자 없음)·보관·받아는 `ensureForOwner`를 쓴다(오라클이 이 경로에서 계좌 파일을 만든다).

**잔액**: 동기 RBANK → 비동기 `findByOwner` → `bank:result{balance, bankGold}`.

**입금**:
1. 동기: RBANK → 금액 형태(`all` 또는 `amount`, 둘 다 없으면 "얼마를 입금하시려고요?") → `amount`가 라이브 소지금보다 크면 "당신은 그만큼의 돈을 가지고 있지 않습니다."(오라클은 계좌 로드 전에 본다 :301).
2. 비동기: `ensureForOwner` → 금액 확정(`all`이면 그 시점 라이브 소지금) → 금액이 0이면 트랜잭션 없이 `bank:result{deposit, amount: 0, bankGold}`(오라클 `입금 모두`는 금액 검사를 건너뛰어 0냥 입금 문구를 낸다 :290-293·:321) → `coordinator.deposit(characterId, account._id, amount)`.
3. 정착: 성공이면 `character:stats` + `bank:result{deposit, amount, bankGold}`. `BankCapExceededError` → "\n은행에는 3억이상 입금할 수 없습니다. 죄송합니다\n"(`character:stats`로 환불된 금화를 알린다). 조정기 동기 throw `InsufficientFundsError`(2와 3 사이에 금화가 줄었을 때) → 소지금 부족 문구.

**출금**: 동기 RBANK → 금액 형태 → 비동기 `ensureForOwner` → `all`이면 금액 = `account.gold` → 0이면 트랜잭션 없이 0냥 결과 → `coordinator.withdraw` → 성공이면 `character:stats` + 결과. `InsufficientFundsError`(은행 CAS) → "당신은 그만큼의 돈을 저금해두지 않았습니다."

입금·출금 공통 오류 대응: `BankOperationInProgressError`·`BankLaneFullError` → 포트 문구(D5). `CharacterNotLiveError` → 조용히 끝(세션 종료). `SaveEngineShuttingDownError`와 그 밖 → `logger.error` + `error{internal}`.

**트랜잭션 서비스 변경** (조정 방식은 그대로):
- 은행 쪽 CAS 필터를 `{_id: bankAccountId, owner: characterId, gold: …}`로 바꾼다(D7). 소유가 다르면 매칭 0 → 기존 오류 클래스로 abort.
- `findOneAndUpdate`의 `returnDocument: 'after'` 문서에서 `gold`를 꺼내 `{ bankGold }`로 돌려준다. 조정기도 같은 값을 돌려준다.
- `readBankGold(bankAccountId)`: majority read concern으로 은행 잔고를 읽는다(D9 판정용).

### 3.5 물품 명령 (G3)

**소유 모델.** 캐릭터 소유 물건의 기준은 라이브 인벤이고, 은행 소유 물건의 기준은 "저장소 + objects pending"이다. 은행 소유 물건을 쓰는 writer는 그 계좌 주인의 은행 명령 하나뿐이고 레인이 직렬화한다. 그래서 보관·인출은 DB에 직접 쓰지 않고 `markObjectDirty({...doc, owner})` 한 번으로 소유를 옮긴다. 같은 키의 옛 스냅샷은 저장 엔진의 키별 LWW 교체와 seq 대체(`save-policy.md` §DirtyTracker·§AsyncWriteQueue)가 밀어낸다 — fence가 필요 없다.

**보관 집합 읽기** (`bank/bankVault.ts` `loadBankVault`):
1. `ensureForOwner`로 계좌 id를 얻는다(보관의 목적지 존재가 여기서 보장된다 — T8).
2. 같은 동기 구간에서 `peekPendingObjects()`를 읽고 `objects.findByOwner({type:'bank', id})`를 시작한다(hydrate의 선형화 지점과 같은 형태, `world/liveCharacterEntry.ts` D15).
3. `overlayPendingBankHoldings(stored, pending, bankAccountId, logger)`: 툼스톤 id 제외, owner가 이 계좌인 문서는 추가·교체, owner가 다른 주체인 문서는 제외, 스키마에 안 맞는 스냅샷은 error 1건 남기고 그 건만 건너뜀. 결과는 보관함 순서(D12)로 정렬한다.
   - 기존 `world/overlayPendingObjects.ts`는 캐릭터 전용이고 병행 토픽 #137이 그 정렬 줄을 고치므로, 일반화하지 않고 은행용 함수를 따로 둔다(§3.10).
4. pending을 DB 조회 전에 읽어도 되는 이유: 그 사이 flush되는 스냅샷은 DB 값과 같고, 새 마킹은 레인 때문에 이 작업이 끝나기 전에 생기지 않는다.

**보관물(인자 없음)**: 동기 RBANK → 비동기 `ensureForOwner`(`created`면 `bank:list{hasAccount:false, items:[]}` — 오라클은 이 경우 헤더 없이 "보관하고 있는 물건이 없습니다."를 내고 빈 계좌를 만든다) → `loadBankVault` → `list_obj` 가시성(OHIDDN·OSCENE 제외, PDINVI 없으면 OINVIS 제외 — `info/lookItem.ts:86-95` 선례)으로 거른 이름 목록 → `bank:list{hasAccount:true, items}`.

**보관물 X (단일)**:
1. 동기: RBANK → 미착용 소지품 지목(`resolveUnwornObject`, 오라클 `find_obj(first_obj)`) 실패 "당신은 그런것을 갖고 있지 않습니다."
2. 비동기: `loadBankVault`.
3. 적용: 라이브 재해석(물건 `_id`) → 보관 집합 길이 ≥ `BANK_SLOT_LIMIT`(200) "보관함 안에 더이상 넣을 수 없습니다.\n" → OCONTN(물건 인스턴스 `flags`에 직접 판정 — 현행 `items/carryState.ts:55`·`items/allContainer.ts:144`와 같은 방식, 템플릿 인덱스 추가 없음. `bank-items.md`의 v1 서술은 기준 문서 갱신 때 맞춘다) "보따리 종류는 보관할 수 없습니다.\n" → 라이브 인벤에서 빼서 register → `markObjectDirty({...doc, owner:{type:'bank', id}})` → `inventory:removed` + `bank:result{store, items:[이름]}` → 관찰 통지.

**보관물 모두·모든X**: 동기 RBANK → 비동기 `loadBankVault` → 적용: `planStoreAll`(순수 판정, 오라클 `drop_all_bank` 순서 — 대상은 미착용 소지품 순서, PDINVI 아니면 OINVIS 제외, `모든X`는 `matchesTargetName` 접두 규칙. 항목별 questnum·class<DM 건너뜀 → OEVENT 건너뜀 → OCONTN 실패 → 누적 slot 가득 실패 → 보관) → 결과:
- 보관한 것이 있으면 한 번의 register로 인벤에서 빼고 물건마다 `markObjectDirty` → `inventory:removed`(물건마다) + `bank:result{store, items, failed?}` → 관찰 통지.
- 없고 실패가 있으면 "더이상 물건을 보관시킬 수 없습니다." 거부, 둘 다 없으면 "당신은 보관시킬 물건을 아무것도 갖고 있지 않습니다." 거부.
- 같은 이름 묶음(`obj_str(last_obj, n)`)은 하지 않는다 — 이름 목록을 싣는다(`items/allContainer.ts` D3 선례).
- 보관함 OCNDES 분기(:432-439)는 이식하지 않는다. 은행 보관함은 `zero` 뒤 플래그를 세우지 않아 OCNDES가 될 수 없다.

**받아 X (단일)**:
1. 동기: RBANK → 인자 없음 "은행으로부터 무엇을 받으시려고요?"
2. 비동기: `loadBankVault`.
3. 적용: 보관 집합에서 지목(꺼내기 `items/take.ts`의 내용물 지목과 같은 이름·서수·가시성 규칙) 실패 "그 안에 그런것은 없어요." → `carryState(live).invCount > 150` "당신은 더이상 가질 수 없습니다."(무게는 보지 않는다 — §1.1 오라클 메모) → `takeSingleTransition`(OPERMT 승격 = `get_perm_obj`) → OEVENT이고 ONEWEV 아니면 인벤에 넣지 않고 `markObjectDeleted`(툼스톤) 후 `bank:result{retrieve, items:[이름], vanished:[이름]}`. 아니면 인벤 삽입(소지품 순서 삽입 함수) + register → `markObjectDirty({...doc, owner:{type:'character', id}})` → `inventory:added` + `bank:result` → 관찰 통지.

**받아 모두·모든X**: 동기 RBANK → 비동기 `loadBankVault` → 적용: `planRetrieveAll`(오라클 `get_all_bank` — 대상 OSCENE·ONOTAK·OHIDDN 제외, PDINVI 아니면 OINVIS 제외. 항목별: 무게 초과 또는 개수 > 150 → heavy, OTEMPP면 해제(`takeAllTransition`), OEVENT·비ONEWEV → 건너뜀, MONEY → 소지금에 더하고 물건은 툼스톤(가산이 안전한 정수 밖이면 건너뜀, #196 D12), 그 밖 → 인벤 삽입. 앞 성공이 바꾼 무게·개수로 매번 다시 본다) → 결과:
- 받은 것이 있으면 한 번의 register → 물건 `markObjectDirty`/툼스톤 `markObjectDeleted` → 금화가 바뀌었으면 `markCharacterDirty` → `inventory:added`·`character:stats` + `bank:result{retrieve, items, failed?, goldNow?}` → 관찰 통지.
- 없으면 대상이 있었고 전부 heavy일 때 "가지고 있는 물건이 너무 무거워 들 수가 없습니다.\n", 대상이 없으면 "보관품이 아무것도 없습니다." 거부.

**마킹 순서.** 소유 이동은 물건 문서 한 건의 owner 교체라 꼬리 이동(`markDirtyRelocating`)이 필요 없다. 금화가 늘어나는 `모두` 받아만 "더하는 쪽 먼저" 규칙(`shop-commands.md` §영속과 이벤트 순서)대로 물건 마킹 뒤 캐릭터를 마킹한다. 캐릭터 문서는 소지품 배열을 저장하지 않으므로(`persistence.md:12`) 금화가 바뀌지 않는 보관·인출은 캐릭터를 마킹하지 않는다.

**재접속·크래시.**
- 보관 직후 재접속: 진입 overlay가 owner=은행 pending을 "다른 주체 소유"로 빼므로 인벤에 나오지 않는다(`overlayPendingObjects.ts:47-50`). 보관 집합 겹치기는 같은 pending을 넣는다.
- 인출 직후 재접속: 진입 overlay가 owner=캐릭터 pending을 넣고, 보관 집합 겹치기는 뺀다.
- flush 전 크래시: 물건 문서는 한 건이라 DB 값 하나가 남는다. 보관이면 물건이 인벤으로, 인출이면 보관함으로 돌아간다 — 복제·소실 없이 최대 한 저장 주기만큼 되돌아간다(write-behind 손실 모델).
- shutdown 뒤 적용 단계가 마킹하면 그 마킹은 drain에 들어가지 못할 수 있다. 결과는 위 크래시와 같다(금화는 조정기 fence가 shutdown을 붙잡는다).

### 3.6 판정 표 (`ws/bankGates.ts`)

상점 `checkShopGates` 형태(규칙 배열, 첫 실패 반환)로 명령마다 동기 단계 표와 적용 단계 표를 둔다. 원문은 `BANK_MESSAGES` 한 곳에 둔다. 표의 순서는 §1.1 오라클 표와 같고, 비동기 경계 때문에 바뀌는 곳은 없다 — 오라클이 계좌 로드 뒤에 보는 검사(slot·OCONTN·보관함 지목·개수)는 모두 적용 단계에 있다.

### 3.7 커밋 결과 불확실 (T1, D9)

`runFenced`의 트랜잭션 단계에서 `error.hasErrorLabel?.('UnknownTransactionCommitResult')`이면 abort로 바로 반영하지 않고, **fence가 열린 채로** 판정한다.
1. 트랜잭션 전(fence 안)에 `readBankGold(bankAccountId)`로 `before`를 읽어 둔다.
2. 불확실 오류면 `readBankGold`를 최대 3회(지수 백오프) 다시 읽는다. `bankAccounts`는 이 트랜잭션이 유일한 writer이고(`save-policy.md:286`) 레인·fence가 같은 계좌의 다른 작업을 막으므로, 결과는 `before`(abort) 또는 `before ± amt`(커밋) 둘 중 하나다.
3. 커밋이면 `onCommit`, abort면 `onAbort`를 부르고, 둘 다 아니거나 읽기가 모두 실패하면 abort로 반영하고 `logger.error`에 characterId·bankAccountId·방향·amt·before·관측값을 남긴다(운영 대사용). 사용자에게는 `error{internal}`.
4. 이후 `release()`는 기존과 같이 같은 동기 블록에서 한다(#43 D9).

캐릭터 쪽 `$set {gold}`는 같은 트랜잭션이라 은행 쪽 결과가 곧 캐릭터 쪽 결과다. 판정 동안 fence가 유지되므로 그 캐릭터의 write-behind는 계속 보류된다(#43 D13처럼 상한은 재시도 횟수가 정한다).

### 3.8 클라이언트

- `interpretBankCommand(handler, parsed)` — 동사 표의 오라클 함수 이름(`bank`·`deposit`·`withdraw`·`bank_inv`·`output_bank`)을 action으로 바꾼다.
  - `bank` → `{action:'balance'}`(인자 무시).
  - `deposit`·`withdraw` → 인자 수가 1이 아니면 금액 없이 보내 서버 문구를 받는다. 인자가 정확히 `모두`면 `all`. 냥 형식(코드 포인트 2개 이상, 끝이 냥 — 금화 버리기 `isMoneyWord`)이 아니면 로컬 거부 "사용법 : 몇냥 입금"/"사용법 : 몇냥 출금". `atol` 해석 값 < 1이면 "돈의 단위는 음수가 될수 없습니다.", 안전 정수 초과면 입금 "당신은 그만큼의 돈을 가지고 있지 않습니다."/출금 "당신은 그만큼의 돈을 저금해두지 않았습니다." 냥 판정·`atol` 해석은 `interpretItemCommand.ts`에서 `argForms.ts`로 옮겨 금화 버리기와 함께 쓴다.
  - `bank_inv` → 인자 없으면 `list`, `모두`·`모든X`면 store all, 아니면 store + 이름·서수(서수가 와이어 범위 밖이면 "당신은 그런것을 갖고 있지 않습니다." 로컬 거부).
  - `output_bank` → 인자 없으면 target 없이 retrieve(서버가 원문), `모두`·`모든X`면 retrieve all, 아니면 이름·서수(범위 밖이면 "그 안에 그런것은 없어요.").
  - 로컬 거부는 서버 RBANK 게이트를 건너뛴다. 은행이 아닌 방에서 `-5냥 입금`은 "은행에서만 가능합니다." 대신 음수 문구가 나온다(상점 P5와 같은 종류의 차이).
- `describeBankEvent` — 위 원문을 그린다. `%1i%j`·`%M%j`의 조사는 상점 표시와 같은 조사 함수를 쓴다. 관찰 받아 문구의 고정 "이"(`"\n%M이 %1i%j 받았습니다."`)는 원문 그대로 둔다(D15). 목록은 "보관품의 목록 : " + 이름을 ", "로 이은 것 + "."이다.

### 3.9 바꾸지 않는 것

- #43 조정 흐름(fence 키·예약·재마킹·release 순서·기준 문서 해석), `keyFence.ts`, `saveEngine.ts`, `liveEntryWiring.ts`.
- 저장 스키마(`character`·`object`·`bankAccount`·`schemaVersion`), `markCharacterDirty`의 전체 스냅샷 계약.
- `world/liveCharacterEntry.ts`, `world/overlayPendingObjects.ts`, `ws/liveWorldWiring.ts`, `ws/handlers/shopTrade.ts`.
- `packages/port`·`data/world`·`legacy`.

### 3.10 병행 토픽과 겹치는 곳

| 토픽 | 겹침 | 처리 |
|---|---|---|
| `name-ordinal-euckr-collation` (#137) | 소지품 삽입 함수 이름(`items/inventoryOrder.ts` `insertById` → `insertByInventoryOrder`)과 비교 함수(`compareInventoryOrder`) | 단일·`모두` 받아의 인벤 삽입 호출과 보관함 정렬 비교가 이 함수를 부른다. 먼저 병합된 쪽의 이름을 쓰고, 나중 쪽이 import 1줄·호출부를 맞춘다. 보관함 정렬은 `bank/bankVault.ts` 한 곳에서만 비교 함수를 부른다(D12) |
| #137 | `docs/specs/save-policy.md`(그쪽은 순서 문장 :176, 이쪽은 은행 절 :280-288과 :184), `persistence.md` | 문장 단위로 겹치지 않는다. 문서 갱신 시점에 develop을 다시 받는다 |
| #137 | `packages/shared/src/index.ts` 재노출 | 이쪽은 `protocol/index.ts`에 더하고 `shared/src/index.ts`는 건드리지 않는다 |
| #137 | `world/overlayPendingObjects.ts`, `world/liveCharacterEntry.ts`, `ws/handlers/shopTrade.ts` | 이쪽은 건드리지 않는다(은행 겹치기는 새 함수, §3.5) |
| `alignment-scalar-range` (#123) | 파일 겹침 없음(성향 스칼라·`magic/learning.ts`·전투 보정) | 그쪽도 `PROTOCOL_VERSION`을 올리면 나중에 병합되는 쪽이 develop 값 +1로 맞춘다 |

### 3.11 테스트 전략

**shared**
- `commands.bank.test.ts`: action별 허용 필드, `amount`·`all` 배타, `amount` 범위(1..MAX_SAFE), 서수는 target 있을 때만, store는 target 또는 all 필수, 나머지 action의 여분 필드 거부.
- `bankEvents.test.ts`: action별 필드 refine(`failed`·`vanished`·`goldNow`가 허용된 action에서만), 음수 금액 거부. `version.test.ts`·`index.test.ts` 42.

**server 단위**
- `bankGates.test.ts`: 명령마다 오라클 순서 표를 행 단위로 — 앞 단계 통과 입력을 갖춘 뒤 한 단계씩 실패(다층 guard 원칙). 가득 찬 보관함에 컨테이너 보관 → slot 문구가 먼저. 단일 받아는 무게 초과여도 개수 ≤ 150이면 통과, `모두` 받아는 무게로 heavy.
- `bankLane.test.ts`: 같은 캐릭터 둘째 명령은 첫째 정착 뒤 시작, 다른 캐릭터는 병행, 대기 상한 초과 동기 거부, task throw 뒤에도 다음 task 진행.
- `bankCommand.*.test.ts`(fake 조정기·fake 계좌 저장소·실제 `DirtyTracker` 기반 마킹 기록): 동기 거부는 반환값이고 `sendToCharacter` 0건, 비동기 결과는 반환 `undefined` + 정착 뒤 `sendToCharacter`로 이벤트 순서(인벤·스탯 → 결과), 오류 클래스별 문구, `입금 모두`·`출금 모두` 0냥 경로(트랜잭션 0회), 잔액 계좌 없음 → 0이고 생성 0회, 보관물 계좌 생성 시 헤더 없음, 세션 종료 후 적용 단계 무변화.
- `bankVault.test.ts`: 겹치기 규칙(owner=계좌 추가·교체, 다른 owner 제외, 툼스톤 제외, 손상 스냅샷 error 1건·그 건만 건너뜀, 입력 불변), 정렬, `planStoreAll`·`planRetrieveAll` 판정 순서·누적.
- `bankVaultTrade.test.ts`: 마킹 내용(owner 교체 문서, 툼스톤, 금화 시 캐릭터 마킹 순서), OPERMT·OTEMPP 전이, OEVENT 소멸, 관찰 통지 수신자(투명 행위자 가림 포함).
- `bankGoldCoordinator.test.ts` 추가: 반환 `bankGold`, 불확실 오류 + 재조회 `before±amt` → 커밋 반영, `before` → abort 반영, 그 밖·읽기 실패 → abort + error 로그, 판정 동안 fence 유지(그 사이 flush에 캐릭터 write 0건).
- `bankTransactionService.test.ts` 추가: owner 불일치 → abort·금화 불변, 반환 `bankGold`.

**server 통합 — 실제 MongoDB 단일노드 replica set** (`repo/mongoTestDb.testutil.ts`)
- `bankRepository.test.ts`: `ensureForOwner` 멱등, 동시 두 호출 → 문서 1건, `findByOwner`.
- `bankLiveWorld.integration.test.ts`(라이브 월드 묶음 + 실제 SaveEngine + 실제 트랜잭션 서비스):
  - B1: 은행 방에서 입금 → `shutdown()` → DB 캐릭터 금화·은행 잔고가 결과와 같다. 은행 아닌 방 → 거부, DB 불변.
  - B2: 보관 → flush 전 재접속(hydrate) → 인벤에 없고 보관물 목록에 있다. 인출 → flush 전 재접속 → 인벤에 있고 목록에 없다.
  - B3: 보관 직후 엔진을 버리고(크래시 모사) DB를 읽으면 물건은 캐릭터 소유 한 건이다. 인출도 대칭.
  - B4: 물건에 옛 스냅샷(owner=캐릭터)이 큐에 있는 상태에서 보관 → `shutdown()` → DB owner=은행.
  - B5: 타인의 계좌 id를 조정기에 직접 넣은 입금 → abort, 두 계좌·두 캐릭터 금화 불변(D7).
  - B6: 레인 — 입금 직후 잔액 → 잔액이 입금 반영 값.

**property** (`bankVault.property.test.ts`, fast-check, `property-testing.md` 규약)
- 무작위 명령열(보관·`모두` 보관·인출·`모두` 인출·flush tick·재접속·크래시 모사)을 실행한 뒤 불변식: 모든 물건 id가 (라이브 인벤 ∪ 보관 집합 겹치기 결과) 중 정확히 한 곳에 있다(MONEY 물건은 금화로 바뀐 만큼 소지금이 늘었다), 보관 집합 길이 ≤ 200, `shutdown()` 뒤 DB owner 분포가 같은 결과. 크래시 모사 뒤에는 "정확히 한 곳"만 본다.
- 기존 `bankGoldCoordinator.property.test.ts`에 불확실 커밋(커밋됨/안 됨) 생성기를 더해 금화 합 보존을 다시 확인한다.

**client**
- `interpretBankCommand.test.ts`: 동사별 인자 수, `모두`·`모든X`, 냥 판정(`냥` 하나·`abc냥`·`-5냥`·안전 정수 초과), 서수 범위 밖 로컬 거부. `interpretItemCommand.test.ts`(금화 버리기)는 그대로 통과(공유 헬퍼 이동 회귀).
- `describeBankEvent.test.ts`: 모든 결과·거부·관찰 문구가 원문과 같다(줄바꿈 포함), 조사.

**가드**: `wc -l < packages/server/src/ws/liveWorldWiring.ts` ≤ 779, `git diff --name-only -- legacy/muhan data/world packages/port` 빈 출력, `world/liveCharacterEntry.ts`·`world/overlayPendingObjects.ts`·`ws/handlers/shopTrade.ts` diff 없음.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 조정 방식 | #43의 키 fence + 라이브 기준 트랜잭션 + 해제 직전 재마킹을 그대로 쓴다. 금화 명령은 `BankGoldCoordinator`만 거친다 | `save-policy.md:280-286` 계약. 이 토픽은 호출자이고, 조정기는 반환값(D8)과 불확실 판정(D9)만 더한다 |
| D2 와이어 형태 | `item:bank` variant 하나에 action 판별 유니온(balance·deposit·withdraw·list·store·retrieve). 이벤트는 `bank:list`·`bank:result`·`bank:observed` | 상점 `item:shop`·정보 `info:query` 선례. 오라클 `bank_inv`가 목록·보관을 한 함수로 처리하지만 와이어는 동작별로 나눠 서버 분기를 단순하게 한다. action별 필드가 달라 판별 유니온이 스키마로 강제한다 |
| D3 비동기 브리지 | 동기 단계 거부는 핸들러 반환값, 비동기 결과는 정착 시점 `sendToCharacter`. 거부는 둘 다 `error{rule_rejected}` + `correlationId` | 동기 `CommandHandler` 계약(`router.ts:65`)을 바꾸지 않는다. `sendToCharacter`는 시전 deps에 이미 있는 같은 인스턴스다. #43 OQ6 권장안 |
| D4 직렬화 | 캐릭터별 레인에서 은행 명령을 도착 순서대로 하나씩 실행한다. 대기 중 명령은 차례가 오면 그때 상태로 게이트를 다시 본다 | 오라클은 명령을 하나씩 처리한다. 거부 대신 대기라 `1000냥 입금` 직후 `잔액` 같은 연속 입력이 원본처럼 동작한다. 은행 소유 물건과 계좌의 writer가 하나가 되어 check-then-write 경합(T9)과 slot 오버슈트가 사라진다 |
| D5 레인 상한 | 진행 1 + 대기 4. 넘치면 동기 거부, 문구는 원문이 없어 포트 문구 "은행 일을 보고 있습니다. 잠시 후 다시 하세요." | DB가 느릴 때 대기열이 무한히 자라지 않게 한다. WS 속도 제한(`ws-rate-limit.md`)과 별개로 캐릭터당 메모리를 묶는다 |
| D6 계좌 생성 | 지연 생성. 입금·출금·보관물·보관·인출이 `ensureForOwner`(owner unique 인덱스 upsert)로 만들고, 잔액은 만들지 않는다 | 오라클이 같은 경로에서 계좌 파일을 만든다(`bank.c:84,323,379`). 캐릭터 생성 시 생성은 기존 캐릭터 백필이 필요하다. 계좌를 먼저 보장하므로 은행 쪽 CAS 매칭 0이 "문서 없음"일 수 없고(T6), 보관 목적지가 늘 존재한다(T8) |
| D7 본인 계좌(연결 계층) | `bankAccountId`를 와이어에 두지 않고 서버가 행위자 `characterId`의 owner 조회로 정한다 | 클라이언트가 계좌를 지목할 수단 자체가 없어진다. `bank-items.md:50`의 "라이브 호출자가 인증된 actor의 본인 계좌를 공급" 조건을 구조로 만족한다 |
| D8 본인 계좌(서비스 계층) | 은행 쪽 CAS 필터에 `owner: characterId`를 더한다. 반환은 `{ bankGold }` | 조정기를 다른 호출자가 잘못 써도 남의 계좌로 금화가 가지 않는다. 필터 한 줄이라 비용이 작다. 반환값은 성공 문구 "은행의 잔고가 %ld냥이 되었습니다."에 필요하고 `returnDocument:'after'`가 이미 갖고 있다 |
| D9 커밋 결과 불확실 | fence 안에서 트랜잭션 전 은행 잔고를 읽고, 불확실 오류면 재조회해 `before`/`before±amt`로 커밋 여부를 판정한다. 판정 불가면 abort 반영 + error 로그 | 은행 계좌는 단일 writer이고 레인·fence가 동시 작업을 막아 잔고 비교가 결정적이다. fence 밖에서 사후 보정하면 환불된 라이브 금화가 이미 쓰였을 수 있다. 계좌 스키마에 트랜잭션 표식을 더하는 방식은 스키마 변경이 필요해 택하지 않는다 |
| D10 물품 소유 이동 | write-behind 마킹(`markObjectDirty` owner 교체)으로 옮긴다. `BankItemService`는 지운다 | 직접 `updateById`는 같은 물건의 옛 pending 스냅샷에 덮여 소유가 되돌아간다. 막으려면 objects 키 fence + 라이브 인벤 반영 + 재마킹이 필요한데 그 결과가 마킹 한 번과 같다. 쓰이지 않는 직접 write API를 남기면 같은 위험을 다시 연다. slot 상한·OCONTN 판정만 `bank/bankVault.ts`로 옮긴다 |
| D11 보관 집합 출처 | 저장소 `findByOwner({type:'bank'})` + `peekPendingObjects` 겹치기를 명령마다 읽는다. 세션 캐시는 두지 않는다 | 은행 소유 물건은 라이브 그래프에 없다. 진입 hydrate에 싣으면 `liveCharacterEntry.ts`(병행 #137)를 고쳐야 하고 진입 비용이 늘며 캐시 수명 관리가 생긴다. 오라클도 명령마다 계좌 파일을 읽는다 |
| D12 보관함 순서 | 소지품과 같은 순서 비교로 정렬한다(지금은 `_id` 순, #137 병합 뒤 `compareInventoryOrder`). 비교 호출은 `bankVault.ts` 한 곳 | 오라클 보관함은 `add_obj_obj`의 이름·adjustment 순이고 소지품 `add_obj_crt`와 같은 기준이다. 서수 지목(`칼 2 받아`)이 재접속·flush 전후로 바뀌지 않아야 한다 |
| D13 조립 경로 | `BankWiringInputs`(트랜잭션 서비스·계좌 저장소·objects 조회·fence·pending 조회·원시 markDirty)를 `index.ts` → `buildApp` → `registerWebsocket` → `buildGameCommandDeps`로 넘기고, `ws/bankDeps.ts`가 시전·아이템 deps와 합친다. 조정기·레인은 거기서 1회 만든다 | `liveWorldWiring.ts`를 늘리지 않는다(#43 §3.5와 같은 제약). `assembleShopDeps` 선례대로 공유 인스턴스(시계·방 송신기·마킹 seam)는 참조 그대로 싣는다 |
| D14 금액 0 | `입금 모두`(소지금 0)·`출금 모두`(잔고 0)는 트랜잭션 없이 0냥 성공 결과를 낸다 | 오라클은 `모두`에서 금액 검사를 건너뛰고 0냥 문구를 낸다. 조정기는 양의 정수만 받는다(`assertPositiveIntAmount`) |
| D15 원문 유지 | 문구는 줄바꿈·띄어쓰기까지 원문 그대로 둔다. 관찰 받아의 고정 "이"도 그대로다 | 상점·문 명령 선례(원문 표시). 조사를 고치는 것은 원문 수정이다 |
| D16 단일 받아 무게 | 개수 > 150만 본다 | `read_obj`가 `parent_rom`을 0으로 두어 오라클 무게 조건이 늘 거짓이다(`files1.c:386`, `bank.c:240-241`). `모두` 받아는 무게를 본다 |
| D17 은신 | 은행 명령은 은신을 풀지 않는다 | 오라클 `bank.c`에 PHIDDN 해제가 없다(상점과 다름) |
| D18 프로토콜 | `PROTOCOL_VERSION` 41 → 42 | develop 현재 값 +1. 병행 #137은 올리지 않는다. #123이 올리면 나중 병합 쪽이 맞춘다 |
| D19 토픽 단위 | 금화·물품을 한 토픽으로 둔다. 자를 자리는 §1.3 | 공유 기반(G1)과 와이어를 한 번에 설계·변경한다 |

## 5. Non-goals

- `character.gold` 상한(`save-policy.md:291`, `persistence.md:208`). 출금은 지금처럼 상한 없이 더한다.
- `saveNow` 일반 경로(fence 밖)의 수락 대기 틈 — 호출자 0건(`save-policy.md:287`).
- 쓰기 간 의존 순서(한 저장 주기 안 연속 이동 중 중단, `save-policy.md:211-213`). 은행 이동은 물건 문서 한 건이라 해당하지 않는다.
- 이자·수수료·이체(오라클에 없다, `a8-items-economy.md` §9), 자살 시 계좌 이동(`command5.c:711`), 불량 아이템 점검(`special1.c:297`), 관리 유틸 `bank_check.c`.
- 은행 계좌·보관 집합을 라이브 그래프에 싣는 것(D11).
- 원작 `long` 32비트 `atol` overflow 재현 — 와이어 금액은 안전 정수 범위다(금화 버리기 선례).
- repository 계층 필터의 런타임 검증(`persistence.md:206`).
- 문서·카탈로그 외의 하네스 변경.

## 6. Open Questions

이 스펙에서 정한 것:

- ~~OQ1 비동기 결과 전달~~ → **해소**: 동기 거부는 반환, 비동기는 `sendToCharacter`(D3).
- ~~OQ2 같은 캐릭터 연속 명령~~ → **해소**: 레인 직렬화, 대기 상한 4(D4·D5).
- ~~OQ3 계좌 생성 시점~~ → **해소**: 지연 생성(D6).
- ~~OQ4 본인 계좌 검증~~ → **해소**: 연결 계층(D7) + 서비스 CAS 필터(D8).
- ~~OQ5 커밋 결과 불확실~~ → **해소**: fence 안 잔고 재조회(D9).
- ~~OQ6 `BankItemService` 존치~~ → **해소**: 삭제, 규칙만 이전(D10).
- ~~OQ7 보관 집합 캐시~~ → **해소**: 캐시 없이 명령마다 읽기(D11).
- ~~OQ8 토픽 분할~~ → **해소**: 한 토픽, 자를 자리 명시(D19, §1.3).

리뷰에서 확인할 것 (권장값 있음):

- **OQ9 레인 포화 문구**: 원문이 없다. 권장값 "은행 일을 보고 있습니다. 잠시 후 다시 하세요."(D5). 다른 포트 고유 문구 관례가 있으면 그것을 따른다.
- **OQ10 관찰 받아 조사**: 원문의 고정 "이"를 유지한다(D15). 받침 없는 이름("마리오이 …")이 어색하지만 원문 수정은 하지 않는다는 기존 원칙을 따른다. 조사 교정을 택하면 `describeBankEvent` 한 줄이다.
- **OQ11 은행 방 11(성대한 예식장)**: 데이터상 RBANK가 있어 은행 명령이 동작한다. 원본 데이터 그대로 둔다(권장). 의도가 의심되면 `data/world`를 고치지 않고 별도 이슈로 남긴다.

## 7. Related Documents

- `docs/specs/save-policy.md` — 은행 트랜잭션·조정기 계약(:261-287), objects pending 겹치기(:169-184), 수명 계약
- `docs/specs/bank-items.md` — 갱신 대상(직접 write 서비스 → write-behind 보관·인출, 보류 항목 해소)
- `docs/specs/shop-commands.md` — 명령 연결 구조·판정 표·영속 순서 선례
- `docs/specs/economy.md`, `docs/specs/persistence.md`, `docs/specs/transport-protocol.md`, `docs/specs/live-world-foundation.md`, `docs/specs/property-testing.md`, `docs/specs/ws-rate-limit.md`
- `docs/notes/game-analysis-20260625/a8-items-economy.md` §9 은행
- 오라클: `legacy/muhan/src/bank.c`(전체), `global.c:339-343`, `mtype.h:340`, `files1.c:371-421`, `object.c:45-86`
- 코드: `packages/server/src/bank/bankGoldCoordinator.ts`, `bank/bankTransactionService.ts`, `bank/bankItemService.ts`, `repo/bankRepository.ts`, `save/saveEngine.ts`, `world/overlayPendingObjects.ts`, `items/allContainer.ts`, `items/take.ts`, `items/carryState.ts`, `items/flagTransitions.ts`, `ws/shopDeps.ts`, `ws/shopGates.ts`, `ws/handlers/shopTrade.ts`, `ws/router.ts`, `ws/commandRegistryDeps.ts`, `ws/plugin.ts`, `packages/client/src/commandLine/interpretItemCommand.ts`, `commandLine/oracleVerbTable.ts`
- 이슈: #275(이 토픽), #43(선행, PR #308), #203(상점·은행 분리 출처), #137·#123(병행)
