# 줘 — 아이템·금화 주기 (item-give)

입력란 `<물건> <사람> 줘`·`<금액>냥 <사람|몬스터> 줘`를 원본 `give`·`give_money`(`legacy/muhan/src/command8.c:28-193`)의 판정 순서·문구대로 처리하는 기준 문서(#343 일부). 같은 방 사람에게 미착용 소지품 하나를, 같은 방 사람이나 몬스터에게 금화를 건넨다. `교환`은 [`item-trade.md`](item-trade.md), `태워`·`소각`·`감정`은 [`item-burn-appraise.md`](item-burn-appraise.md)가 기준이다.

## 개요

| 구성 요소 | 위치 |
|---|---|
| 와이어 명령 `item:give`·`item:giveGold` | `packages/shared/src/protocol/giveCommands.ts` |
| 와이어 이벤트 `item:given`·`item:received`·`item:giveObserved` | `packages/shared/src/protocol/giveEvents.ts` |
| 순수 판정 `judgeGiveObject`·`judgeGiveGold`·문구 표 `GIVE_TEXT` | `packages/server/src/items/give.ts` |
| deps 조립 `assembleGiveDeps(castDeps, itemDeps)` | `packages/server/src/ws/giveDeps.ts` |
| 핸들러 `createGiveHandler`·`createGiveGoldHandler` | `packages/server/src/ws/handlers/give.ts`·`giveGold.ts` |
| 등록 | `router.ts`의 `give?` 묶음(있을 때만 두 명령 등록), `commandRegistryDeps.ts`의 조립 1줄 |
| 입력란 해석 `interpretGiveCommand`·`GIVE_LOCAL_REJECT` | `packages/client/src/commandLine/interpretGiveCommand.ts` |
| 표시 문구 `describeGiveEvent` | `packages/client/src/components/describeGiveEvent.ts` |

## 원본 판정 표

### 아이템 — `give`(command8.c:28-134)

| # | 단계 | 줄 | 원문(거부·결과) |
|---|---|---|---|
| 1 | 인자 2개 미만 | :42-45 | "누구에게 주시려구요?"(클라이언트 로컬 거부) |
| 2 | 첫 인자가 `냥`으로 끝남 → 금화 | :47-51 | (§금화) |
| 3 | 미착용 소지품에서 못 찾음(OINVIS는 PDINVI만) | :53-59 | "당신은 그런것을 갖고 있지 않습니다." |
| 4 | 은신 해제 — 3 통과 뒤, 이후 거부돼도 풀린 채 | :61 | — |
| 5 | 같은 방 사람 없음 | :63-75 | "그런 사람은 여기 없어요!" |
| 6 | 대상이 자신 | :77-80 | "자신에게는 물건을 줄 수 없습니다." |
| 7 | 대상이 몬스터 | :81-84 | "그런 사람은 여기 없어요!" |
| 8 | `questnum && class < DM` | :86-89 | "임무에 관련되는 물건은 타인에게 줄 수 없습니다." |
| 9 | `ONEWEV && class < DM`, 단 `keys[2] === '이벤트'`면 통과 | :90-95 | "이벤트 아이템은 타인에게 줄 수 없습니다." |
| 10 | 내용물 한 단계를 앞에서부터, 항목마다 임무 → ONEWEV(이벤트 열쇠 예외 없음), `class < DM` | :97-108 | "임무에 관련되는 물건이 들어있으면 타인에게 줄 수 없습니다." / "이벤트 아이템이 들어있으면 타인에게 줄 수 없습니다." |
| 11 | 받는 사람 무게 초과 또는 개수 > 150 | :110-117 | "<이름>은/는 더이상 가질 수 없습니다." |
| 12~14 | 이동, 본인·받는 사람·관찰자 통지 | :119-130 | §표시 문구 |

8~10행은 DM(12) 이상이면 통과하고 SUB_DM(11)은 막힌다. 11행은 DM도 막힌다. 무게·개수는 `carryState(받는 사람, 받는 사람 flags)` + `canCarry(…, toWeightNode(object), 'give')`이고(둘 다 strict `>`), 최상위 OWTLES 아이템도 자기 무게를 센다.

### 금화 — `give_money`(command8.c:143-193)

| # | 단계 | 줄 | 원문 |
|---|---|---|---|
| 1 | `amt < 1` | :155-158 | "돈의 단위는 음수가 될수 없습니다."(클라이언트 로컬 거부, 스키마도 막는다) |
| 2 | `amt > gold` | :160-163 | "당신은 그만큼의 돈을 가지고 있지 않습니다." |
| 3 | 같은 방 사람이 없거나 **자신**이면 같은 질의·서수로 몬스터 → 없음 | :165-177 | "그런 사람은 여기 없어요!" |
| 3′ | 받는 쪽 가산이 `isAddableAmount` 밖(포트 전용) | — | "<이름>은/는 더이상 가질 수 없습니다." |
| 4 | `crt->gold += amt; ply->gold -= amt` | :179-180 | — |

금화에는 은신 해제·무게·개수·임무 검사가 없다. 2행은 받는 쪽 찾기보다 먼저라 `judgeGiveGold`는 받는 쪽 찾기 전에 `recipientGold` 없이 한 번(1~2행), 찾은 뒤 넣어서 한 번(3′행) 부른다.

`GIVE_TEXT`는 위 문구 11개다("그런 사람은 여기 없어요!"는 :72·:82·:174 공용). 표 테스트 `items/give.test.ts`가 행마다 `// command8.c:<줄>`을 달아 고정한다.

## 서버 흐름

**deps**: `assembleGiveDeps`가 시전 deps의 `resolveRoomPlayer`·`resolveRoomCreature`·`sendToCharacter`와 아이템 명령 deps의 라이브 레지스트리·방 해석·이름·flags·전송·`releaseStealth`·마킹 seam(`markObjectDirty`·`markCharacterDirty`·`markCharacterDirtyRelocating`)·방 뷰 입력을 **참조 그대로** 싣는다(은행 조립 선례, 재생성 없음). `plugin.ts`·`liveWorldWiring.ts`·`itemCommandDeps.ts`는 바뀌지 않는다.

**플래그**: 주는 사람 flags는 명령당 한 번 `composeCharacterFlags(live.character, now)`로 합성해 소지품 지목과 방 리졸버에 같이 쓴다. 받는 사람 소지 상태는 받는 사람 flags(`resolveActorFlags`)로 본다.

### `item:give`(`handlers/give.ts`)

| 단계 | 동작 |
|---|---|
| 0 | `resolveLiveScope`(라이브·방 없으면 `error{internal}`) |
| 1 | `resolveUnwornTarget` 없음 → 3행 문구 |
| 2 | `releaseStealth` — 이후 단계는 해제된 엔트리를 쓴다 |
| 3 | `resolveRoomPlayer` 없음 → 5행 문구. 몬스터는 찾지 않는다(원본도 같은 문구로 거부, D5) |
| 4 | 받는 사람 = 본인 → 6행 문구 |
| 5 | 받는 사람 라이브 엔트리 없음 → `error{internal}` |
| 6 | `judgeGiveObject` → 8~11행 문구 |
| 7 | owner 교체 문서를 `objectSchema`로 검증(실패 → `error{internal}`, 아무것도 바꾸지 않음) |
| 8 | 한 동기 블록: 주는 사람 register → 받는 사람 register(`insertByInventoryOrder`) → `markObjectDirty(교체 문서)` 1회 |
| 9 | 받는 사람: `inventory:added{item, index}` → `item:received` |
| 10 | 관찰자: `item:giveObserved`(`alsoExclude`·`subjectIds`에 받는 사람) |
| 11 | 본인 반환 `[inventory:removed{ids}, item:given]` |

거부는 원문 `error{rule_rejected, correlationId: id}` 1개이고 2단계(은신 해제) 밖의 상태를 바꾸지 않는다.

### `item:giveGold`(`handlers/giveGold.ts`)

| 단계 | 동작 |
|---|---|
| 0~1 | `resolveLiveScope`, `judgeGiveGold`(1~2행) |
| 2 | 사람(본인 제외) → 없으면 `resolveRoomCreature` → 없음이면 3행 문구 |
| 3 | `judgeGiveGold`(가산 범위) → 3′행 문구 |
| 4a 사람 | `giveMoney` → 두 `character:stats`를 상태 변경 전에 만든 뒤 두 register → `markCharacterDirty(받는 사람)` → `markCharacterDirtyRelocating(주는 사람)` |
| 4b 몬스터 | 주는 사람 register → `creature.gold`에 in-place 가산 → `markCharacterDirtyRelocating(주는 사람)` |
| 5 | (사람) 받는 사람: `item:received` → `character:stats` |
| 6 | 관찰자: `item:giveObserved`(사람이면 받는 사람 제외·`subjectIds`) |
| 7 | 본인 반환 `[item:given, character:stats]` |

은신은 어떤 결과에도 풀지 않는다.

## 마킹 순서

- **아이템(D7)**: objects 문서 한 건의 owner 교체 `markObjectDirty` 1회다. 캐릭터 문서는 소지품을 저장하지 않고(인벤은 `object.owner`에서 파생) 문서 한 건 write라 저장소에 중간 상태(사라짐·복제)가 없다. 툼스톤·캐릭터 마킹이 없다(은신 해제 헬퍼의 캐릭터 마킹은 별개). 같은 키의 옛 스냅샷은 키별 LWW가 밀어낸다(은행 보관·받아 선례).
- **금화(D8)**: [save-policy.md](save-policy.md) #224 D8 "더하는 쪽 먼저, 빠지는 쪽 꼬리 이동"을 따른다 — `markCharacterDirty(받는 쪽)` → `markCharacterDirtyRelocating(주는 쪽)`. 앞 명령이 같은 키를 대기시켜도 받는 쪽 write가 먼저다. 두 write 사이 중단은 복제 창(받은 금화만 저장)이고 트랜잭션은 쓰지 않는다.
- **잔여 위험(은행 fence)**: 받는 쪽에 은행 fence가 열려 있으면 그 마킹이 해제 때까지 보류돼 주는 쪽 차감이 먼저 써질 수 있다. 그 사이 중단 시 금화가 사라진다. fence 구간(은행 트랜잭션 수 ms)과 중단이 겹쳐야 해 받아들인다.
- 회귀 테스트: `ws/handlers/giveMarkOrder.test.ts`(실 `DirtyTracker`).

## 몬스터 금화(D10)

같은 방 몬스터 인스턴스의 `gold`에 in-place로 더한다(객체 교체는 전투·적대 목록의 참조를 끊는다). `worldGraph.ts` 머리말의 라이브 가변 목록에 적혀 있다. 영속하지 않고, 더한 금화는 처치 드롭(`combat/deathDistribution.ts`)으로 돌아온다.

## 와이어

- 명령: `item:give{target, ordinal?, recipient, recipientOrdinal?, id?}`, `item:giveGold{amount(1..MAX_SAFE_INTEGER), recipient, recipientOrdinal?, id?}`. 이름은 `targetOrdinalPayloadSchema`와 같은 1..32자, 서수 1..99.
- 이벤트: `item:given{recipientName, recipientKind, itemName, amount}`(본인), `item:received{giverName|null, itemName, amount}`(받는 사람, null = 못 보는 투명한 주는 사람), `item:giveObserved{giverName, recipientName, recipientKind, itemName, amount}`(관찰자). `itemName`과 `amount` 중 정확히 하나가 null이 아니고, 아이템이면 `recipientKind`는 `player`만이다(refine). 상태 이벤트라 correlationId가 없다.
- 클라이언트 분류: `CLEARS_TRANSIENT_ERROR`는 `item:given`만 true, 세 이벤트 모두 전투 탭 대상이 아니다.
- **번호**: 프로토콜 v57(병합 직전 develop 56 + 1, status-health-info-commands가 56을 먼저 썼다). develop이 다시 앞서면 develop을 병합한 뒤 develop 값 + 1로 다시 매기고 `version.ts`·`version.test.ts`·`index.test.ts`·[transport-protocol.md](transport-protocol.md)·이 문서를 고친다.

## 입력란 해석

| 입력 | 결과 |
|---|---|
| 인자 0·1개 | 로컬 거부 "누구에게 주시려구요?" |
| 첫 인자 냥, 금액 < 1 / > MAX_SAFE_INTEGER | 로컬 거부 "돈의 단위는 음수가 될수 없습니다." / "당신은 그만큼의 돈을 가지고 있지 않습니다." |
| 금화 + 받는 쪽 서수 범위 밖 | 로컬 거부 "그런 사람은 여기 없어요!" |
| 금화 정상 | `item:giveGold{amount, recipient, recipientOrdinal?}` |
| 아이템 서수 범위 밖 / 받는 사람 서수 범위 밖 | 로컬 거부 "당신은 그런것을 갖고 있지 않습니다." / "그런 사람은 여기 없어요!" |
| 아이템 정상 | `item:give{target, ordinal?, recipient, recipientOrdinal?}` |

두 인자 모두 `toArgNameForm`(32자 절단·서수 1 생략)으로 접고, 냥 판정은 잘린 첫 인자로 한다. `모두`·`모든X`는 이름으로 그대로 보낸다(원본 `give`에 전체 지목이 없다). 셋째 이후 인자와 동사 값은 버린다.

## 표시 문구

| 이벤트 | 아이템 | 금화 |
|---|---|---|
| `item:given` | `당신은 <받는이>에게 <물건>을/를 줍니다.` | `당신은 <받는이>에게 <N>냥을 주었습니다.` |
| `item:received` | `<주는이>님이 당신에게 <물건>을/를 줍니다.` | `<주는이>님이 당신에게 <N>냥을 주었습니다.` |
| `item:giveObserved` | `<주는이>님이 <받는이>에게 <물건>을/를 줍니다.` | `<주는이>님이 <받는이>에게 <N>냥을 주었습니다.` |

`<받는이>`는 사람이면 `<이름>님`, 몬스터면 이름 그대로다. `giverName: null`이면 `누군가가`다.

## 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 즉시 저장 | `NODUPLE`이면 두 사람 즉시 저장(:122-125·:182-185) | write-behind(§마킹 순서) |
| 아이템을 몬스터에게 | 몬스터를 찾은 뒤 같은 문구로 거부 | 몬스터 탐색 없이 같은 문구 |
| 투명 당사자 관찰 | 못 보는 사람에게 `누군가` | 두 당사자 중 하나라도 못 보는 관찰자는 건너뛴다. 받는 사람에게는 `giverName: null` |
| 투명 표지 | 볼 수 있는 투명 사람은 `이름(*)님` | `(*)` 표지 없음 |
| 받는 쪽 금화 넘침 | 검사 없음(`long` 넘침) | 가산 범위 밖이면 소지 한도 문구로 거부 |
| 서수 0·100 이상 | `find_*` 실패 문구 | 클라이언트가 같은 문구로 로컬 거부. 은신을 풀지 않는다 |
| 인자 절단 | 20바이트 | 32자(UTF-16) |
| 무게 판정식 | 연산자 우선순위상 `(사람 && 무게 초과) \|\| cnt > 150` | 대상이 늘 사람이라 같다 — `canCarry` 그대로 |
| 음수 `questnum` | 0이 아니면 임무 | `> 0`만 임무(드롭·줍기·은행 관례) |
| 받는 사람 개수 | `count_inv(-1)`(command8.c:111)은 착용품을 세지 않는다 | `carryState`(줍기 기준)를 재사용해 착용품 수도 포함한다(D9) |

## 범위 밖

- `태워`·`소각`·`감정`은 [`item-burn-appraise.md`](item-burn-appraise.md), `교환`은 [`item-trade.md`](item-trade.md). 남는 passthrough는 [command-line-verbs.md](command-line-verbs.md) §남는 passthrough 동사.
- 아이템을 몬스터에게 주기(원본도 거부), UI 버튼·id 지목(입력란 전용), DM 투명(`PDMINV`).

## 유효한 결정

| 결정 | 근거 |
|---|---|
| D1 범위·분할: `줘`(아이템·금화)만 이 문서, `태워`·`소각`·`감정`·`교환`은 후속 | 네 동사가 독립 배포 가능하다. 두 갈래는 같은 동사라 함께 둔다 |
| D11 deps·핸들러 배치: `giveDeps.ts` 조립, 라우터 `give?` 묶음, 핸들러 `give.ts`·`giveGold.ts`, 순수 판정 `items/give.ts` | 은행·몬스터 상점 조립 선례. 필요한 seam이 이미 있어 `liveWorldWiring.ts`·`plugin.ts`·`itemCommandDeps.ts`를 고치지 않는다 |
| D12 입력란: `['give', …]`를 `['drop', …]` 뒤에, 와이어가 못 받는 형태와 인자 부족만 로컬 거부, `모두`는 이름 | #264 D6·`interpretDropMoney` 선례, 원본 `give`에 전체 지목이 없다 |
| D13 응답·관찰: §서버 흐름 표의 순서, `world:room`은 보내지 않는다 | 바닥·방 목록이 바뀌지 않는다. `item:drop`·`item:dropGold`·은행 받아 순서 선례 |
| D2·D3 와이어: 명령 2개·시점별 이벤트 3개, `item:observed`를 확장하지 않는다 | `item:drop`·`item:dropGold` 분리와 teach·board 시점별 이벤트 선례. `item:observed`에는 받는 사람 필드가 없다 |
| D4 문구: 원문 그대로, 사람 이름에 `님`, 아이템·몬스터 조사는 [받침으로 고른다](transport-shell.md#이름-뒤-조사), 한도 문구는 `<이름>은/는` | 원본 `%M`(crt_str) 출력과 `%S`(님 없음) |
| D5 받는 사람 해석: 아이템은 사람만, 금화는 사람(본인 제외) → 몬스터 | 원본 :63-84·:165-177. 리졸버는 시전·teach와 같은 인스턴스 |
| D6 은신: 아이템은 아이템을 찾은 뒤 해제, 금화는 유지 | 원본 :61 위치와 `give_money`에 없음 |
| D7·D8 원자성: §마킹 순서 | 단일 스레드 동기 블록 + 문서 한 건 write / save-policy #224 D8 |
| D9 소지 한도: `canCarry(…, 'give')`, 금화 넘침은 같은 문구로 거부 | 상한 절단은 금화를 없애 보존 법칙을 깬다 |
| D10 몬스터 금화: in-place 가산, 비영속 | 참조 유지, 처치 드롭으로 회수 |
| D14 번호: merge-base develop 값 + 1, 앞서면 다시 매김 | 우편·게시판·go와 같은 규칙 |
| D17 투명: 받는 사람에게 null, 못 보는 관찰자는 건너뜀 | teach·아이템 관찰 선례 |
| D18 골든 fixture 없음 | 새 수식이 없다 — 원본 줄 번호 표 테스트·보존 property·마킹 순서·실소켓 통합(`ws/giveLiveWorld.integration.test.ts`)으로 고정 |
