# 서버 모듈 크기 분할과 상점 구입 로그 문맥 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #290

> **Scope**: 동작을 바꾸지 않는 서버 구조 정리 한 묶음이다. (1) 이슈 #290: 몬스터 상점 구입 경로의 `applyBuy` 실패 로그를 방 상점 로그와 구분하고, `ws/liveWorldWiring.ts`(767줄)를 상한 안에서 여유 있게 나누고, `docs/specs/transport-protocol.md`의 `GameCommandDeps` 예시를 코드와 맞춘다. (2) 파일 상한(800줄)을 넘은 `ws/fsm/sessionFsm.ts`(817줄)를 응집도 기준으로 나눠 600줄 이하로 만든다. 공개 API(각 모듈의 export 이름 집합)와 런타임 동작은 바뀌지 않는다. 클라이언트에 보이는 변화도, 와이어 변경(`PROTOCOL_VERSION`)도 없다. 상한에 가까운 다른 파일(`ws/plugin.ts` 743, `ws/assembleDeathSeams.ts` 737 등)은 다루지 않는다(§5).

## 1. Overview

### 1.1 Background

**파일 상한과 선례.** 코딩 규칙은 파일당 200~400줄 권장, 800줄 상한이다(`.harness/rules/coding-style.md`). 서버는 상한에 닿을 때마다 조립·타입을 하위 모듈로 빼 왔다.

| 선례 | 내용 | 명명 |
|---|---|---|
| #260 (`6c422a37`·`86485539`·`a5fde7b0` 등) | `liveWorldWiring.ts` 785줄에서 공격·시전·도망 deps 조립을 `ws/combatCommandDeps.ts`로, 공용 deps 타입을 `ws/handlers/combatHandlerDeps.ts`로 뺐다. 기준: 동작 불변, 기존 테스트 diff는 이동뿐, `pnpm deps:check` 신규 순환 경고 0 | `<도메인>CommandDeps.ts`, `<도메인>Wiring.ts`, `<도메인>HandlerDeps.ts` |
| #277·#287 | 상점·몬스터 상점 deps를 `ws/shopDeps.ts`·`ws/merchantDeps.ts`로 두고 `ws/commandRegistryDeps.ts`가 조립한다 | `assemble<X>Deps(castDeps, itemDeps, …)` |
| 진입 코어 | `ws/liveEntryWiring.ts` `assembleLiveEntry(bundle, parts)` — 묶음 부분집합 타입(`LiveEntryBundle`)을 자체 정의해 `liveWorldWiring.ts`를 import하지 않는다 | `assemble<X>(bundle, parts)` |
| #129 (`a6ff505f`) | 방 뷰 리졸버 조립을 `ws/roomViewSources.ts`로 옮겨 wiring 줄 수를 줄였다 | — |
| FSM | `ws/fsm/liveWorldEntry.ts`가 `SessionLiveWorld`·`emitEntryView`를 갖고 `sessionFsm.ts`가 `export type { SessionLiveWorld } from './liveWorldEntry.js'`로 다시 내보낸다 | 재내보내기로 기존 import 경로 유지 |
| 방 채널 | `liveWorldWiring.ts:761-767`이 `roomChannelPortAssembly.ts`의 export를 다시 내보낸다 | 같음 |

**이슈 #290 작성 이후의 변화.** 이슈 본문은 `liveWorldWiring.ts`가 797줄이고 상점·상인 wiring이 그 안에 있다고 적었다. develop `b737d0e8` 기준:

- 줄 수는 767이다. #129의 `roomViewSources.ts` 분리(`a6ff505f`, `c9ce5a82`)와 금화 fence(`6282fb65`)가 줄였다.
- 상점·상인 명령 deps 조립은 이미 `liveWorldWiring.ts` 밖에 있다. `assembleShopDeps`(`ws/shopDeps.ts`, 76줄)·`assembleMerchantDeps`(`ws/merchantDeps.ts`, 55줄)를 `buildGameCommandDeps`(`ws/commandRegistryDeps.ts:79,83`)가 부른다.
- `liveWorldWiring.ts`에 남은 상점 전용 코드는 약 20줄이다. 묶음 필드 `objectTemplates?`와 JSDoc(:160-166), 산출 필드 `resolveRoomById`·`objectTemplates`(:294-297), 빈 인덱스 상수(:361-362), return 한 줄(:742). `resolveRoomById`는 정보 명령(`assembleInfoDeps`)·진입·이동·사망 seam도 쓰는 공용 리졸버라 상점 전용이 아니다.

그래서 상점 잔여분만 옮기면 이슈의 수용 기준("상한 안에서 여유")을 채우지 못한다. 이 스펙은 수용 기준을 기준으로 삼아 응집 단위 두 개(묶음 타입, 진입 전투상태 래퍼)를 뺀다(D2·D3). 상점 잔여분 중 묶음 필드는 묶음 타입과 함께 옮겨지고, 빈 인덱스 기본값 2줄은 팩토리에 남는다(D4).

**`liveWorldWiring.ts` 현재 책임** (767줄):

| 줄 | 묶음 | 줄 수 |
|---|---|---|
| 1-60 | import | 60 |
| 62-106 | 모듈 헤더(공유 불변식 #3 설명) | 45 |
| 108-248 | `LiveWorldLogger`, `LiveWorldWiringBundle`(부트 원재료 계약, 필드별 JSDoc) | 141 |
| 250-260 | `LiveWorldTransport`, `sendNothing` | 11 |
| 262-359 | `LiveWorldWiring`(산출 계약) | 98 |
| 361-362 | `EMPTY_OBJECT_TEMPLATES` | 2 |
| 364-469 | 팩토리 앞부분: 마킹·레지스트리·방 뷰 묶음·송신기·presence·방 변화 통지·진입 코어·원장·적대 정리·`resolveRoom`·은신·대기 저장소 | 106 |
| 470-532 | 진입 전투상태 래퍼 `entry`(`place`: carry 이어받기·G3 무결성 경고·전투상태 등록, `release`: 적대 정리 → 점유 해제 → 전투상태 제거 → 대기 3종 정리) | 63 |
| 534-759 | 팩토리 뒷부분: 리졸버·바인딩·이동·수명·연마·학습·수집기·아이템·사망 seam·전투 명령·소지품·tick·잠력격발·설정·pulse·return | 226 |
| 761-767 | 방 채널 재내보내기 | 7 |

`tickHandlerWiring.ts:17`이 `LiveWorldWiringBundle` 타입을 이 파일에서 import하고, 이 파일은 `tickHandlerWiring.ts`를 import한다. `tsPreCompilationDeps: true`(`.dependency-cruiser.cjs:53`)라 타입 전용 import도 순환으로 잡혀, 지금 `pnpm deps:check`가 `liveWorldWiring.ts → tickHandlerWiring.ts → liveWorldWiring.ts` 경고를 낸다(전체 50건 중 1건, 모두 warn).

**`sessionFsm.ts` 현재 책임** (817줄). 헤더(:19-30)가 3층 구조를 적는다 — 1층 순수 decider, 2층 StateHandler, 3층 연결. 이 구조가 한 파일에 있다.

| 줄 | 묶음 | 층 | 줄 수 |
|---|---|---|---|
| 1-30 | import, `SessionLiveWorld` 재내보내기, 헤더 | — | 30 |
| 32-121 | `ConnectionState`, promptId·신호값 상수(`SELECT_CHARACTER_PROMPT_ID`·`CREATE_SENTINEL`·`DELETE_*`·`CREATE_CONFIRM_VALUE`·`CREATE_PROMPT_IDS`), `CreateStep`·`CreateCollected`·`CreateProgress` | 모델 | 90 |
| 123-204 | `SessionContext`(seam 계약, 긴 JSDoc), `FsmContext`, `DeleteProgress`, `StateHandler` | 모델 | 82 |
| 206-299 | 선택·삭제 decider와 결정 타입(`decideCharacterSelectInput`·`decideDeleteTargetInput`·`decideDeleteConfirmInput`) | 1층 | 94 |
| 301-395 | `CreateDecision`, 생성 단계 Zod 스키마(이름·정수·성별·무기·선악·종족·포인트바이·dto) | 1층 | 95 |
| 396-399 | `createFieldPrompt` | 2층 보조 | 4 |
| 401-467 | `decideCreateInput` | 1층 | 67 |
| 469-536 | `sessionStateError`, `enterCommand`, `advanceCreate` | 2층 | 68 |
| 538-749 | `characterSelectHandler`·`createHandler`·`deleteHandler`·`stubHandler`·`stateHandlers` | 2층 | 212 |
| 751-817 | `enterState`·`applyTransition`·`enterInitialState`·`handleSessionFrame` | 3층 | 67 |

export는 30개다(값 18: `ConnectionState`, 상수 8, decider 4, `advanceCreate`, `stateHandlers`, 3층 함수 3 — 타입 12: `SessionLiveWorld`, `CreateStep`·`CreateCollected`·`CreateProgress`, `SessionContext`·`FsmContext`·`DeleteProgress`·`StateHandler`, 결정 타입 4). 가져다 쓰는 곳은 `plugin.ts`·`connection.ts`·`sessionLifecycle.ts`·`liveWorldBinding.ts`(타입)와 테스트 6개(`sessionFsm.test.ts` 1950줄, `createNameRule.cross.test.ts`, `plugin.test.ts`, `plugin.e2e.test.ts`, `connection.test.ts`, `sessionLifecycle.test.ts`)·`wsTestClient.testutil.ts`다. `sessionFsm`이 끼인 depcruise 순환은 없다.

**`applyBuy` 실패 로그.** `ws/handlers/shopTrade.ts:69-113` `applyBuy`는 방 상점 사(`shopCommand.ts:184`)와 몬스터 상점 구입(`merchantCommand.ts:160`, 6번째 인자 `purchaseTransition`)이 같이 쓴다. 소유 문서 변환(`toOwnedObject`)이 실패하면 두 경로 모두 `'사 소유 문서 변환 실패'`와 `{ err, actorId, itemInstanceId }`를 남긴다(:86-89). 몬스터 상점 경로의 `itemInstanceId`가 `merchant:<objnum>`이라 간접 단서는 있지만, 메시지와 구조화 필드로는 구분되지 않는다. 기존 실패 테스트(`shopTrade.test.ts:184-207`)는 `logger.error` 호출 횟수만 본다.

**`GameCommandDeps` 문서 누락.** `transport-protocol.md:619-630` 예시는 `chat`·`move`·`train`·`study`·`attack` 5필드다. 코드(`ws/router.ts:98-132`)는 `chat`·`move`·`train`·`study`·`teach`·`attack`·`cast`·`get`·`item`·`itemUse`·`inventory`·`flee`·`hide`·`door`·`shop`·`bank`·`merchant`·`info`·`upDmg`·`options` 20필드다. 이슈는 `shop`·`merchant`만 적었지만 다른 13필드도 빠져 있다(누락 합계 15).

### 1.2 Purpose

- 몬스터 상점 구입에서 난 소유 문서 변환 실패가 로그만으로 방 상점과 구분되게 한다.
- `liveWorldWiring.ts`가 다음 명령 몇 개를 연결해도 상한에 닿지 않도록 줄인다(목표 ≤ 600줄).
- `sessionFsm.ts`를 상한 안으로 넣는다(목표 ≤ 600줄). 3층 구조를 파일 경계로 드러낸다.
- 기준 문서의 `GameCommandDeps` 예시가 코드와 같게 한다.
- 위 모두에서 export 표면·런타임 동작·기존 테스트 기댓값을 바꾸지 않는다.

### 1.3 결합 근거 (Mergeable Unit Check)

목표는 넷(G1~G4)이고 각각 따로 배포할 수 있다. 분할 기준(독립 배포 가능한 목표 3개 이상)으로는 분할 권고 신호다. 그래도 한 PR로 둔다(D9).

- G1·G2·G3은 이슈 #290 한 건의 작업 항목이고 이슈가 한 PR을 전제한다.
- G2·G4는 같은 종류의 구조 이동이라 검증이 같다. 전체 테스트 무변경 통과, export 표면 비교, `deps:check` 경고 비교를 한 번에 한다. 나누면 같은 검증을 두 번 돌리고, 리뷰어는 같은 규칙(동작 불변)을 두 번 확인한다.
- G1은 로그 문구와 구조화 필드만 바꾸고 클라이언트 응답은 같다. 따로 PR을 낼 만한 크기가 아니다.

| Criterion | 판정 |
|---|---|
| Independently deployable | 예 — 와이어·저장·클라이언트 변화가 없다 |
| Independently revertible | 예 — 되돌리면 로그 문구와 파일 경계만 원래대로 돌아간다 |
| Independent of other PRs | 예 — 선행 없음. #310과 겹치는 파일은 §3.8 |
| Coupling Rationale | 위 문단 |

## 2. Goals

1. **G1 구입 실패 로그 문맥.** `applyBuy`가 호출 경로(`'shop' | 'merchant'`)를 받아 소유 문서 변환 실패 로그의 메시지와 구조화 필드 `source`에 싣는다. 몬스터 상점 경로는 `'merchant'`를 넘긴다. 방 상점 로그 메시지는 지금 문구 그대로다. 두 경로의 로그가 구분됨을 테스트로 고정한다.
2. **G2 `liveWorldWiring.ts` 분할.** 묶음 계약(`LiveWorldWiringBundle`·`LiveWorldLogger`)을 `ws/liveWorldWiringBundle.ts`로, 진입 전투상태 래퍼를 `ws/liveEntryWiring.ts`로 옮겨 600줄 이하(예상 약 560줄)로 만든다. 기존 import 경로는 재내보내기로 유지한다. `tickHandlerWiring.ts`의 타입 import를 새 모듈로 바꿔 기존 순환 경고 1건을 없앤다.
3. **G3 `GameCommandDeps` 문서.** `transport-protocol.md` 예시를 `router.ts`의 20필드와 같은 순서·이름으로 고친다.
4. **G4 `sessionFsm.ts` 분할.** 모델(상태·상수·progress·context 타입)을 `ws/fsm/sessionModel.ts`로, 1층 decider와 생성 스키마를 `ws/fsm/sessionDeciders.ts`로 옮긴다. `sessionFsm.ts`에는 2층 핸들러·3층 연결과 재내보내기만 남겨 600줄 이하(예상 약 420줄)로 만든다. export 30개는 이름·종류 그대로 `sessionFsm.ts`에서 계속 나간다.

## 3. Architecture

### 3.1 분할 후 구조

```
ws/liveWorldWiringBundle.ts (신규, 타입)      ws/fsm/sessionModel.ts (신규)
   ▲            ▲                                  ▲             ▲
   │            │ import type                      │             │
ws/tickHandlerWiring.ts   ws/liveWorldWiring.ts ──▶ ws/liveEntryWiring.ts (래퍼 추가)
                          (팩토리 + 재내보내기)
                                                ws/fsm/sessionDeciders.ts (신규, 1층)
                                                   ▲             │
                                                   │             ▼ (sessionModel)
                                                ws/fsm/sessionFsm.ts (2·3층 + 재내보내기)
```

화살표는 import 방향이다. 새 모듈은 아래쪽(타입·모델)으로만 의존하고 위쪽(팩토리·FSM)을 import하지 않는다.

### 3.2 G1 — `applyBuy` 로그 문맥

```ts
/** 구입 호출 경로 — 로그 문맥 구분용. */
export type BuySource = 'shop' | 'merchant'

export interface ApplyBuyOptions {
  /** 소유 문서 플래그 전이. 기본 `buyTransition`(방 상점). 몬스터 상점은 항등 `purchaseTransition`. */
  readonly transition?: FlagTransition
  /** 호출 경로. 기본 `'shop'`. */
  readonly source?: BuySource
}

export function applyBuy(
  deps: ShopTradeDeps,
  live: LiveCharacter,
  purchase: { readonly stockItem: ItemInstance; readonly goldAfter: number },
  now: number,
  correlationId?: string,
  options: ApplyBuyOptions = {},
): ShopApplyResult
```

- 6번째 위치 인자 `transition`을 옵션 객체로 바꾼다(D1). 호출부 변경은 `merchantCommand.ts:160-167` 한 곳이다: `{ transition: purchaseTransition, source: 'merchant' }`. `shopCommand.ts:184`는 5인자 호출이라 그대로다. 기존 테스트의 `applyBuy` 직접 호출(`shopTrade.test.ts` 6곳)은 모두 4~5인자라 바뀌지 않는다.
- 변환 실패 로그:

| source | 메시지 | 구조화 필드 |
|---|---|---|
| `'shop'` | `사 소유 문서 변환 실패` (지금과 같음) | `{ err, actorId, itemInstanceId, source: 'shop' }` |
| `'merchant'` | `몬스터 상점 구입 소유 문서 변환 실패` | `{ err, actorId, itemInstanceId, source: 'merchant' }` |

- 메시지는 `source`별 상수 표(`Record<BuySource, string>`) 하나에 둔다.
- 클라이언트 응답(`error{internal, '산 물건을 소지품으로 옮길 수 없습니다'}`)·상태·마킹 순서는 바뀌지 않는다.

| 파일 | 변경 |
|---|---|
| `ws/handlers/shopTrade.ts` | `BuySource`·`ApplyBuyOptions`, 옵션 인자, 로그 문구 표 |
| `ws/handlers/merchantCommand.ts` | 호출 인자를 옵션 객체로 |
| `ws/handlers/shopTrade.test.ts` | 테스트 추가(기존 `it` 무변경) |
| `ws/handlers/merchantCommand.buy.test.ts` | 테스트 추가(기존 `it` 무변경) |

### 3.3 G2 — `liveWorldWiring.ts` 분할

**(a) 묶음 계약 → `ws/liveWorldWiringBundle.ts` (신규, 타입 전용)**

- 옮기는 것: `LiveWorldLogger`(:108-109), `LiveWorldWiringBundle`(:111-248)과 필드별 JSDoc을 글자 그대로 옮긴다. 상점 전용 묶음 필드 `objectTemplates?`(:160-166)도 여기 들어간다.
- 새 모듈의 import는 `shared`·`world/`·`items/`·`save/` 타입뿐이다(`Character`·`ObjectInstance`·`RoomNode`, `EntryLogger`, `LiveCharacterRegistry`, `InstanceIdAllocator`·`SpawnTemplateIndex`, `CarryRoller`·`CreatureRng`, `ObjectTemplateIndex`, `OnCombatTick`·`OnCreatureRemoved`, `HealthPulseHandler`, `UpDmgExpiryHandler`, `OnRoomChanged`, `MoveActor`, `RawMarkDirty`). `ws/`를 import하지 않는다.
- `liveWorldWiring.ts`는 `export type { LiveWorldLogger, LiveWorldWiringBundle } from './liveWorldWiringBundle.js'`로 다시 내보낸다. `app.ts:9`·`index.ts:31`·`plugin.ts`·테스트와 `*.testutil.ts`의 import는 바꾸지 않는다.
- `tickHandlerWiring.ts:17`의 `import type { LiveWorldWiringBundle }`만 새 모듈 경로로 바꾼다. 이 한 줄로 `liveWorldWiring ↔ tickHandlerWiring` 순환 경고가 없어진다.
- 묶음 쪽에서 쓰지 않게 되는 import 약 14줄도 `liveWorldWiring.ts`에서 빠진다.

**(b) 진입 전투상태 래퍼 → `ws/liveEntryWiring.ts`**

```ts
/** 진입 코어를 감싸 배치 직후 전투상태를 등록하고, release에서 정리를 같은 순서로 한다. */
export function wrapLiveEntryWithCombat(
  entryCore: LiveCharacterEntry,
  parts: {
    readonly combatRegistry: CombatRegistry
    readonly now: () => number
    readonly logger: EntryLogger
    /** 세션 종결 적대 정리(G2c) — release의 첫 단계. */
    readonly clearEnmity: (characterId: string) => void
    /** release 마지막에 이 순서대로 `clear`를 부른다(은신 대기 → 두루마리 대기 → 자물쇠 대기). */
    readonly releaseStores: readonly { clear(characterId: string): void }[]
  },
): LiveCharacterEntry
```

- 옮기는 것: `liveWorldWiring.ts:470-532`의 래퍼 본문과 JSDoc(world → combat 역참조를 피하려고 연결 계층에서 감싸는 이유, carry 이어받기, G3 무결성 경고 기준)을 그대로 옮긴다. `composeCharacterFlags`·`assemblePlayerCombatState`·`toCarry`·`reportInventoryIntegrity` import가 함께 옮겨진다.
- `release` 순서는 지금과 같다: `clearEnmity` → `entryCore.release` → `combatRegistry.remove` → `releaseStores` 순서대로 `clear`. 팩토리는 `releaseStores: [hide.hideCooldowns, readCooldowns, pickCooldowns]`를 넘긴다.
- 팩토리 안 호출은 약 10줄이다. `entry` 참조 하나를 `liveWorldBinding`·`lifecyclePort`가 공유하는 것(#3)은 그대로다.
- 진입 모듈에 두는 이유는 D3. `liveEntryWiring.ts`는 62줄 → 약 140줄이 된다.

**(c) 상점 잔여분.** 빈 인덱스 상수 `EMPTY_OBJECT_TEMPLATES`와 `bundle.objectTemplates ?? EMPTY_OBJECT_TEMPLATES`(2줄+1줄)와 산출 필드 `resolveRoomById`·`objectTemplates`는 팩토리와 `LiveWorldWiring`에 남는다(D4). `liveWorldWiring.objectTemplates.test.ts`의 두 단언(참조 그대로, 미지정이면 `size 0`)은 바뀌지 않는다.

**예상 줄 수**

| 파일 | 지금 | 분할 후 |
|---|---|---|
| `ws/liveWorldWiring.ts` | 767 | 약 560 (−141 묶음, −14 import, +3 재내보내기, −63+10 래퍼, −4 import) |
| `ws/liveWorldWiringBundle.ts` | — | 약 165 |
| `ws/liveEntryWiring.ts` | 62 | 약 140 |
| `ws/tickHandlerWiring.ts` | 139 | 139 (import 경로 1줄) |

헤더 주석(:62-106)은 줄이지 않는다. 래퍼가 옮겨 갔다는 한 줄만 고친다.

### 3.4 G3 — `GameCommandDeps` 문서

`transport-protocol.md:621-630` 코드 블록을 `router.ts:98-132`의 필드 20개로 바꾼다. 순서·이름·옵셔널 표기는 코드와 같고, 주석은 지금처럼 한 줄 이내로 단다(`chat` — 등록 여부가 아니라 화자 이름 출처, `itemUse` — `item:use`는 `item`과 함께 있을 때 등록, `bank` — 은행 입력이 있을 때만 실림). 코드 블록 아래에 "필드와 명령의 대응은 `router.ts` `createCommandRegistry`의 `if` 블록이 유일한 출처다"(`router.ts:148-149` JSDoc과 같은 뜻)를 한 문장 더한다. 바로 아래 `transport-protocol.md:644` 불릿("현재 받는 명령 필드는 ...", `itemUse`·`door`·`shop`·`bank`·`merchant`가 빠진 옛 목록)은 코드 블록과 어긋나므로 위 단일 출처 문장을 가리키게 줄인다. 그 밖의 문단은 고치지 않는다.

### 3.5 G4 — `sessionFsm.ts` 분할

**(a) `ws/fsm/sessionModel.ts` (신규) — 상태 모델과 seam 계약**

- 옮기는 것: `sessionFsm.ts:32-204` 전부. `ConnectionState`, 상수 8개, `CreateStep`·`CreateCollected`·`CreateProgress`, `SessionContext`, `FsmContext`, `DeleteProgress`, `StateHandler`. JSDoc은 글자 그대로.
- import: `ServerEvent`(shared), `AccountIdentity`·`SessionAuthPort`(타입, `auth/sessionAuthPort.js`), `SessionLiveWorld`(타입, `./liveWorldEntry.js`).
- 예상 약 190줄.

**(b) `ws/fsm/sessionDeciders.ts` (신규) — 1층 순수 decider**

- 옮기는 것: `sessionFsm.ts:206-395`(선택·삭제 decider, 결정 타입 4개, 생성 스키마 전부)와 `:401-467`(`decideCreateInput`). 생성 스키마(`createNameSchema` 등)는 export하지 않는다(지금도 모듈 비공개다).
- import: `z`, `CHARACTER_NAME_MAX`·`clientCommandSchema`·`containsForbiddenNameChars`(shared), `CreateCharacterInput`(타입), `./sessionModel.js`의 `ConnectionState`와 상수·타입.
- 포트·emit·소켓을 import하지 않는다. 1층 정의(헤더 "포트·emit·소켓 없음")가 파일 경계로 강제된다.
- 예상 약 280줄.

**(c) `ws/fsm/sessionFsm.ts` — 2층·3층과 재내보내기**

- 남는 것: `createFieldPrompt`(:396-399), `sessionStateError`·`enterCommand`·`advanceCreate`, 네 핸들러와 `stateHandlers`, `enterState`·`applyTransition`·`enterInitialState`·`handleSessionFrame`.
- 헤더(:19-30)는 3층이 어느 파일에 있는지 적도록 고친다.
- 재내보내기로 export 30개를 그대로 유지한다.

```ts
export type { SessionLiveWorld } from './liveWorldEntry.js'
export {
  ConnectionState,
  SELECT_CHARACTER_PROMPT_ID,
  CREATE_SENTINEL,
  DELETE_SENTINEL,
  DELETE_SELECT_PROMPT_ID,
  DELETE_CONFIRM_PROMPT_ID,
  DELETE_CONFIRM_VALUE,
  CREATE_CONFIRM_VALUE,
  CREATE_PROMPT_IDS,
  type CreateStep,
  type CreateCollected,
  type CreateProgress,
  type SessionContext,
  type FsmContext,
  type DeleteProgress,
  type StateHandler,
} from './sessionModel.js'
export {
  decideCharacterSelectInput,
  decideDeleteTargetInput,
  decideDeleteConfirmInput,
  decideCreateInput,
  type CharacterSelectDecision,
  type DeleteTargetDecision,
  type DeleteConfirmDecision,
  type CreateDecision,
} from './sessionDeciders.js'
```

- 예상 약 420줄(헤더·import 약 35, 재내보내기 약 35, 본문 약 350).
- 가져다 쓰는 곳(`plugin.ts`·`connection.ts`·`sessionLifecycle.ts`·`liveWorldBinding.ts`, 테스트 6개, `wsTestClient.testutil.ts`)은 고치지 않는다(D7).

| 파일 | 지금 | 분할 후 |
|---|---|---|
| `ws/fsm/sessionFsm.ts` | 817 | 약 420 |
| `ws/fsm/sessionModel.ts` | — | 약 190 |
| `ws/fsm/sessionDeciders.ts` | — | 약 280 |

### 3.6 import 방향과 순환

| 새 의존 | 방향 | 순환 위험 |
|---|---|---|
| `liveWorldWiring` → `liveWorldWiringBundle` | 팩토리 → 타입 | 없음. 새 모듈은 `ws/`를 import하지 않는다 |
| `tickHandlerWiring` → `liveWorldWiringBundle` | 하위 조립 → 타입 | 기존 순환(`liveWorldWiring ↔ tickHandlerWiring`)이 **없어진다** |
| `liveWorldWiring` → `liveEntryWiring`(`wrapLiveEntryWithCombat`) | 이미 있는 방향 | 없음. `liveEntryWiring`은 `liveWorldWiring`을 import하지 않는다(묶음 부분집합 타입 자체 정의 관례 유지). 새로 import하는 `combat/assemblePlayerCombatState`·`character/flags`·`ws/inventoryIntegrityLog`·`combat/combatRegistry`(타입)는 `ws/`의 상위 조립을 import하지 않는다 |
| `sessionFsm` → `sessionModel`·`sessionDeciders`, `sessionDeciders` → `sessionModel` | 단방향 | 없음. 모델을 맨 아래에 두기 때문이다. 상수를 decider 모듈에, `ConnectionState`를 모델 모듈에 두면 `FsmContext`(모델)가 `CreateProgress`(decider)를, decider가 `ConnectionState`(모델)를 import해 타입 순환이 생긴다(D6) |

검증: `pnpm deps:check` 경고가 50건에서 49건으로 줄고, 새 경고는 0건이다(§3.9).

`vi.mock`은 모듈 ID 단위로 적용되고 import하는 쪽과 무관하다. `liveWorldWiring*.test.ts`가 mock하는 모듈(`combatRoundNotifier`·`healthPulseWiring`·`roomChangedNotifier`·`upDmgExpiryWiring`)과 `liveEntryWiring.test.ts`가 mock하는 `world/liveCharacterEntry`는 이동 뒤에도 같은 모듈에서 같은 함수를 제공한다. `sessionFsm`·`shopTrade`를 mock하는 테스트는 없다.

### 3.7 바꾸지 않는 것

- 모든 기존 테스트 파일. G2·G4 커밋은 테스트 파일을 한 줄도 바꾸지 않는다. G1은 새 `it`만 더한다.
- 각 대상 모듈의 export 이름 집합과 종류(값/타입): `sessionFsm.ts` 30개, `liveWorldWiring.ts`(`LiveWorldLogger`·`LiveWorldWiringBundle`·`LiveWorldTransport`·`LiveWorldWiring`·`createLiveWorldWiring`·방 채널 재내보내기 3개). `shopTrade.ts`는 `BuySource`·`ApplyBuyOptions`가 늘고 `applyBuy` 6번째 인자 타입이 바뀐다(G1의 의도된 변경).
- 조립 순서와 인스턴스 공유(#3): 팩토리 안 생성 순서, `entry`·원장·레지스트리 단일 인스턴스.
- `LiveWorldWiring` 산출 계약, `GameCommandDeps` 타입, `commandRegistryDeps.ts`·`shopDeps.ts`·`merchantDeps.ts`.
- 와이어 계약과 `PROTOCOL_VERSION`, 클라이언트, 저장.
- JSDoc 본문. 옮기는 주석은 글자 그대로 옮기고, 위치를 가리키는 문장만 고친다.

### 3.8 병행 토픽과 겹치는 곳

병행 토픽 pvp-spell-debuff-opening(#310)의 변경 파일(`origin/develop...HEAD`, 111개)과 대조했다.

| 이 토픽이 바꾸는 파일 | #310 | 판단 |
|---|---|---|
| `ws/handlers/shopTrade.ts`·`merchantCommand.ts`와 두 테스트 | 없음 | — |
| `ws/liveWorldWiring.ts`·`liveWorldWiringBundle.ts`(신규)·`liveEntryWiring.ts`·`tickHandlerWiring.ts` | 없음 | — |
| `ws/fsm/sessionFsm.ts`·`sessionModel.ts`(신규)·`sessionDeciders.ts`(신규) | 없음 | `sessionAuthFlow.integration.test.ts`는 #310이 바꾸지만 `sessionFsm`을 import하지 않는다 |
| `docs/specs/transport-protocol.md` | **있음** | #310은 버전 문단(:28-34), `events.ts` 문단(:190), `magic:*` 이벤트 절(:363-405), 버전 이력(:741-753)을 바꾼다. 이 토픽은 `GameCommandDeps` 코드 블록(:619-630)만 바꾼다. 서로 다른 hunk라 3-way 병합으로 풀린다. 나중에 병합하는 쪽이 develop을 받을 때 그 절만 확인한다 |

겹침을 줄이려고 고른 것:
- 분할 대상에서 #310이 바꾸는 `ws/handlers/combatHandlerDeps.ts`·`castOffensive.ts`·`attack.ts`·`itemUse*.ts`와 `combatCommandDeps.ts` 주변을 건드리지 않는다. `liveWorldWiring.ts` 안에서도 전투 명령 조립(`assembleCombatCommands` 호출)과 사망 seam 조립은 옮기지 않는다(D2).
- `assembleDeathSeams.ts`(737줄)는 #310이 테스트 5개를 바꾸고 있어 범위에서 뺀다(§5).
- 기준 문서 갱신(문서화 단계)에서 `combat.md`·`magic.md`는 고치지 않는다(#310이 바꾸는 중). 고칠 문서는 `live-world-foundation.md`(:26-27 파일 표, :47 래퍼 위치), `auth-session.md`·`session-entry.md`·`account-character.md`(세션 FSM 파일 경로), `transport-protocol.md`, 상점 구입 로그를 적는 문서다.

### 3.9 테스트·검증 전략

**동작 불변 (G2·G4).**

1. **기존 테스트 무변경 통과**: `pnpm --filter server test`가 통과하고, 분할 커밋 범위의 `git diff --stat <기준>..HEAD -- '*.test.ts' '*.testutil.ts'`가 비어 있다. `sessionFsm.test.ts`(1950줄)·`createNameRule.cross.test.ts`·`liveWorldWiring*.test.ts` 13개·`liveEntryWiring.test.ts`가 대상이다.
2. **export 표면 비교**: 분할 전 커밋과 분할 후에 대해 TypeScript 컴파일러 API(`program.getTypeChecker().getExportsOfModule`)로 `sessionFsm.ts`·`liveWorldWiring.ts`의 export 이름과 종류(값·타입)를 뽑아 비교한다. 두 목록이 같아야 한다. 일회성 스크립트이고 저장소에 커밋하지 않는다. 런타임 값 export는 빌드(`pnpm --filter server build`) 산출물을 `import()`해 `Object.keys`를 비교하는 것으로 보강한다.
3. **타입·린트**: `pnpm type-check`, `pnpm lint` 통과.
4. **순환**: `pnpm deps:check` 경고 수가 50 → 49이고, 사라진 1건이 `liveWorldWiring ↔ tickHandlerWiring`이며 새 경고가 없다.
5. **knip**: `pnpm knip`의 새 미사용 export가 0건이다(재내보내기는 소비처가 있다).
6. **줄 수**: `wc -l`로 `liveWorldWiring.ts` ≤ 600, `sessionFsm.ts` ≤ 600, 새 파일 각 ≤ 400.
7. **커버리지**: 새 모듈은 기존 테스트가 덮는다. 서버 커버리지 임계값(80%)을 유지한다.

**G1 (새 테스트).**

- `shopTrade.test.ts`: 변환 실패(`stockItem({ type: 99 })`)에서 (a) 옵션 없음 → 메시지 `사 소유 문서 변환 실패`, 필드 `source: 'shop'`, (b) `{ source: 'merchant' }` → 메시지 `몬스터 상점 구입 소유 문서 변환 실패`, 필드 `source: 'merchant'`. 두 메시지가 서로 다름을 단언한다. (c) `{ transition: purchaseTransition }`만 주면 플래그가 항등으로 남는다(옵션 객체로 바뀐 전이 경로 회귀).
- `merchantCommand.buy.test.ts`: 소유 문서 변환이 실패하는 템플릿(type 99)으로 구입하면 로그 필드가 `source: 'merchant'`이고 응답이 `error{internal}`이며 상태·마킹이 없다. 핸들러가 `'merchant'`를 넘기는지 고정한다.
- 기존 `it`는 바꾸지 않는다.

**G3.** 문서 예시의 필드 이름 목록과 `router.ts` `GameCommandDeps` 필드 목록을 비교해(`grep`) 같음을 리뷰에서 확인한다. 문서 테스트는 더하지 않는다.

**권장 커밋 단위** (계획 단계에서 확정): G1 → G2(a) → G2(b) → G4 → G3. G2·G4 커밋은 각각 위 1~6을 통과한 상태로 남긴다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 로그 문맥 전달 | `applyBuy`의 6번째 위치 인자 `transition`을 옵션 객체 `{ transition?, source? }`로 바꾼다. 기본값은 방 상점(`buyTransition`, `'shop'`) | 위치 인자 7번째를 더하면 `correlationId`·`transition`이 비는 호출에서 `undefined` 자리표가 생긴다. `purchaseTransition` 참조로 경로를 추론하면 전이와 로그가 암묵 결합한다. 6번째 인자를 쓰는 호출부가 `merchantCommand.ts` 한 곳뿐이라 바꾸는 범위가 작다 |
| D1a 방 상점 로그 문구 | 지금 문구(`사 소유 문서 변환 실패`)를 유지하고 `source` 필드만 더한다 | 방 상점 경로의 로그 검색어를 바꾸지 않는다. 구분은 몬스터 상점 문구와 구조화 필드로 충분하다 |
| D2 `liveWorldWiring` 분할 단위 | 묶음 계약(타입)과 진입 전투상태 래퍼 두 개를 뺀다. 전투 명령·사망 seam·tick 조립은 그대로 둔다 | 두 단위는 팩토리 지역 변수를 거의 읽지 않아(래퍼는 6개 값, 묶음은 0개) 옮겨도 조립 순서를 건드리지 않는다. 묶음 분리는 기존 순환 경고 1건도 없앤다. 사망 seam·전투 명령 근처는 #310 변경과 의미상 가깝고 인스턴스 공유(#3)가 촘촘해 옮길 이득보다 위험이 크다. 두 단위로 약 200줄 여유가 생긴다 |
| D3 래퍼 위치 | 새 파일이 아니라 `ws/liveEntryWiring.ts`에 `wrapLiveEntryWithCombat`로 둔다 | 진입 코어 조립(`assembleLiveEntry`)과 같은 책임(진입 seam 조립)이다. 파일이 62 → 약 140줄로 권장 범위 안이다. `release` 정리 대상은 `releaseStores` 배열로 받아 순서를 호출부가 그대로 정한다 |
| D4 상점 잔여분 | 묶음 필드 `objectTemplates?`는 묶음 타입과 함께 옮기고, 빈 인덱스 기본값과 산출 필드 두 개는 팩토리에 남긴다. 이슈의 "상점·상인 wiring 분리"는 #277·#287에서 `shopDeps.ts`·`merchantDeps.ts`·`commandRegistryDeps.ts`로 이미 이뤄졌음을 PR 본문에 적는다 | 남은 상점 코드는 약 20줄이고, `resolveRoomById`는 공용 리졸버라 상점 모듈이 가지면 책임이 어긋난다. 3줄짜리 기본값을 위해 모듈을 만들면 간접 참조만 는다. 이슈의 수용 기준(상한 안 여유, 동작 불변)은 D2로 채운다 |
| D5 `sessionFsm` 분할 기준 | 헤더가 적은 3층 구조를 따라 모델 / 1층 decider / 2·3층으로 나눈다 | 1층은 포트·emit·소켓이 없는 순수 함수라 파일 경계로 그 규칙을 강제할 수 있다. 2층과 3층은 `stateHandlers`를 함께 쓰고(3층이 표를 조회) 합쳐 약 420줄이라 더 나누지 않는다. 생성 흐름만 떼는 안(생성 상수·스키마·decider를 한 파일)은 `FsmContext`가 `CreateProgress`를 참조해 모델이 생성 모듈을 import해야 하고, 그러면 선택·삭제 decider가 남은 쪽과 순환이 생긴다 |
| D6 모델을 맨 아래에 | `ConnectionState`·상수·progress·context 타입을 한 모듈(`sessionModel.ts`)에 모은다 | `tsPreCompilationDeps: true`라 타입 전용 import도 순환으로 잡힌다. 모델이 다른 FSM 모듈을 import하지 않으면 그래프가 단방향이 된다 |
| D7 기존 import 경로 | `sessionFsm.ts`·`liveWorldWiring.ts`가 옮긴 것을 다시 내보낸다. 가져다 쓰는 곳은 고치지 않는다(`tickHandlerWiring.ts` 한 줄만 예외) | `liveWorldEntry.ts`·`roomChannelPortAssembly.ts` 재내보내기 선례다. 테스트 파일을 한 줄도 바꾸지 않아야 "기존 테스트 무변경 통과"가 동작 불변의 증거가 된다. `tickHandlerWiring.ts`는 순환을 끊으려고 바꾼다 |
| D8 모듈 이름 | `ws/liveWorldWiringBundle.ts`, `ws/fsm/sessionModel.ts`, `ws/fsm/sessionDeciders.ts` | 서버에 `*Types.ts` 관례가 없고, 이름은 내용(묶음 계약, 상태 모델, decider)을 그대로 적는 기존 방식(`combatHandlerDeps.ts`, `liveWorldEntry.ts`, `roomViewSources.ts`)을 따른다 |
| D9 토픽 단위 | 한 PR | §1.3 |
| D10 검증 | 기존 테스트 무변경 통과 + export 표면 비교(컴파일러 API, 일회성) + `deps:check` 경고 비교 + 줄 수 | 테스트는 동작을, export 비교는 공개 API를, `deps:check`는 새 순환이 없음을 본다. 셋이 서로 다른 회귀를 잡는다. 표면 비교 스크립트는 일회성 검증이라 커밋하지 않는다 |
| D11 `GameCommandDeps` 예시 범위 | 이슈가 적은 `shop`·`merchant`만이 아니라 빠진 15필드를 모두 넣는다 | 이슈 수용 기준이 "코드의 `GameCommandDeps`와 일치"다. 일부만 넣으면 다시 어긋난다 |

## 5. Non-goals

- 상한에 가까운 다른 파일 분할. 기록만 한다.

| 파일 | 줄 | 비고 |
|---|---|---|
| `server/src/ws/plugin.ts` | 743 | 후속 이슈 후보 |
| `server/src/ws/assembleDeathSeams.ts` | 737 | #310이 테스트 5개를 바꾸는 중. #310 병합 뒤 후속 이슈 후보 |
| `shared/src/protocol/events.ts` | 723 | #310이 바꾸는 중 |
| `client/src/components/describeEvent.ts` | 712 | #310이 바꾸는 중 |
| `shared/src/protocol/commands.ts` | 702 | — |

- 800줄을 넘는 테스트 파일 분할(`sessionFsm.test.ts` 1950줄 등). 이 토픽은 테스트 파일을 바꾸지 않는 것을 동작 불변의 증거로 쓴다(D7, D10). #260처럼 별도 토픽에서 나눈다.
- 50줄을 넘는 함수 정리(`createLiveWorldWiring` 본문 등). 이번 분할 뒤에도 팩토리 함수는 50줄을 넘는다.
- 남은 depcruise 순환 경고 49건(라우터 ↔ 핸들러 등).
- `GameCommandDeps` 타입 자체 변경, `buildGameCommandDeps`·`shopDeps.ts`·`merchantDeps.ts` 재구성.
- 방 상점 경로의 다른 로그(`상점 규칙 함수 입력 오류` 등)와 몬스터 상점 경로의 다른 로그(`몬스터 상점 규칙 함수 입력 오류`)는 이미 구분되므로 고치지 않는다.

## 6. Open Questions

이 스펙에서 정한 것:

- ~~OQ-A 상점 잔여분을 별도 모듈로 옮길지~~ → **해소**: 옮기지 않는다. 상점 deps는 이미 분리돼 있고 잔여분은 약 20줄이다(D4).
- ~~OQ-B `sessionFsm` 분할 축(흐름별 vs 층별)~~ → **해소**: 층별(D5·D6).
- ~~OQ-C 가져다 쓰는 곳을 새 모듈로 바꿀지~~ → **해소**: 재내보내기로 유지(D7).

리뷰에서 확인할 것 (권장값 있음):

- **OQ1 이슈 #290 작업 항목 해석**: "상점·상인 wiring을 별도 모듈로"를 수용 기준(상한 안 여유) 충족으로 갈음하고 PR 본문에 사정을 적는다(권장, D4). 대안은 `commandRegistryDeps.ts`의 `shop`·`merchant` 두 줄을 `ws/tradeCommandDeps.ts`로 옮기는 것인데, 줄 수 효과가 없고 간접 참조만 는다.
- **OQ2 상한 근접 파일 후속 이슈**: `plugin.ts`·`assembleDeathSeams.ts` 분할 이슈를 #310 병합 뒤 등록할지. 권장: 등록한다.

## 7. Related Documents

- `docs/specs/live-world-foundation.md` — 갱신 대상(:26-27 파일 표에 새 모듈, :47 래퍼 위치)
- `docs/specs/auth-session.md`(:54)·`docs/specs/session-entry.md`(:15)·`docs/specs/account-character.md`(:67) — 세션 FSM 파일 경로·층 구성
- `docs/specs/transport-protocol.md` — 갱신 대상(:619-630 `GameCommandDeps`)
- `docs/specs/shop-commands.md` — 사 상태 변경(`applyBuy`)과 실패 로그
- `docs/specs/items-equipment.md`(:374) — wiring 하위 조립 모듈 목록(#260)
- `.harness/rules/coding-style.md` — 파일 상한
- 코드: `packages/server/src/ws/liveWorldWiring.ts`, `ws/liveEntryWiring.ts`, `ws/tickHandlerWiring.ts`, `ws/commandRegistryDeps.ts`, `ws/shopDeps.ts`, `ws/merchantDeps.ts`, `ws/router.ts:98-132`, `ws/handlers/shopTrade.ts:69-113`, `ws/handlers/shopCommand.ts:167-197`, `ws/handlers/merchantCommand.ts:138-180`, `ws/fsm/sessionFsm.ts`, `ws/fsm/liveWorldEntry.ts`, `.dependency-cruiser.cjs`, `knip.json`
- 이슈: #290(이 토픽), #260(분할 선례), #277·#287(상점·몬스터 상점), #310(병행)
