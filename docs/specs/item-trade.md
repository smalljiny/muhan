# 교환 — 몬스터와 아이템 물물교환 (item-trade)

입력란 `<아이템> <몬스터> 교환`을 원본 `trade`(`legacy/muhan/src/command10.c:664-790`)의 판정 순서·문구대로 처리하는 기준 문서(#343의 마지막 갈래). 같은 방의 교역 몬스터(MTRADE)에게 미착용 소지 아이템 하나를 내고, 몬스터 `carry` 원하는 칸 i와 짝인 보상 칸 i+5의 템플릿으로 새 아이템을 받는다. 보상이 임무 아이템이면 처음 한 번만 주고 완료를 기록한다([`quests.md`](quests.md)). `줘`는 [`item-give.md`](item-give.md), `태워`·`소각`·`감정`은 [`item-burn-appraise.md`](item-burn-appraise.md)가 기준이다.

## 개요

| 구성 요소 | 위치 |
|---|---|
| 와이어 명령 `item:trade`, 원문 문구 표 `TRADE_TEXT` | `packages/shared/src/protocol/tradeCommands.ts` |
| 와이어 이벤트 `item:traded`·`item:tradeObserved` | `packages/shared/src/protocol/tradeEvents.ts` |
| 순수 판정 `isTrader`·`isWornOut`·`findTradeSlot`·`judgeTrade` | `packages/server/src/items/trade.ts` |
| deps 조립 `assembleTradeDeps(castDeps, itemDeps, objectTemplates)` | `packages/server/src/ws/tradeDeps.ts` |
| 핸들러 `createTradeHandler` | `packages/server/src/ws/handlers/trade.ts` |
| 등록 | `router.ts`의 `trade?` 묶음(있을 때만 `item:trade` 등록), `commandRegistryDeps.ts`의 조립 1줄 |
| 입력란 해석 `interpretTradeCommand`·`TRADE_LOCAL_REJECT` | `packages/client/src/commandLine/interpretTradeCommand.ts` |
| 표시 문구 `describeTradeEvent` | `packages/client/src/components/describeTradeEvent.ts` |

데이터는 이미 변환돼 있던 값만 쓴다. 몬스터 `CreatureInstance.carry`(0~4 원하는 칸, 5~9 보상 칸)와 부팅 때 로드한 `ObjectTemplateIndex`다. 캐릭터 스키마는 바꾸지 않았다.

## 원본 판정 표 — `trade`(command10.c:664-790)

위에서 아래 순서로 판정한다. 원본은 SOV라 `str[1]`이 아이템, `str[2]`가 몬스터다.

| # | 단계 | 줄 | 원문(거부·결과) |
|---|---|---|---|
| T1 | 인자 없음 | :677-680 | "누구와 교환하시려구요?" |
| T2 | 인자 하나 | :682-685 | "사용법: <물건> <괴물이름> 교환" |
| T3 | 몬스터를 못 찾음(사람은 찾지 않는다) | :687-693 | "그것은 여기 없습니다." |
| T4 | MTRADE(37) 없음 | :695-699 | "당신은 %M%j 교역할 수 없습니다." + 디버그 줄 |
| T5 | 미착용 소지품에서 못 찾음(OINVIS는 PDINVI만) | :701-707 | "당신은 그런 물건을 갖고 있지 않습니다." |
| T6 | ONAMED(47, 명명한 아이템) | :709-712 | "교역할 수 있는 물건이 아닙니다." |
| T7 | `carry[0..4]`에 양수가 없음 | :714-731 | "%M%j 교역할 물건을 갖고있지 않습니다." |
| T8 | 이름과 첫 별칭이 모두 같은 첫 원하는 칸을 찾음. 템플릿이 없는 칸은 건너뜀 | :733-741 | — |
| T9 | 일치 칸이 없거나 닳음(`shotscur <= shotsmax/10`이고 MISC 아님) | :743-744 | "%M%j \"난 그런거 필요없어요!\"라고 말합니다." |
| T10 | 짝 칸이 0 — 내놓은 아이템만 사라짐 | :746-755 | §표시 |
| T11 | 짝 칸 템플릿 없음 — 무응답, 상태 변화 없음 | :756 | — |
| T12 | 보상이 임무 아이템이고 이미 완수 | :758-761 | "당신은 이미 임무를 완수했습니다." |
| T13 | 내놓은 아이템 제거(몬스터에게 넘기지 않음), 보상 새 인스턴스 추가 | :762-772 | §표시 |
| T14 | 임무 보상이면 비트 설정·경험치·`add_prof` | :776-785 | 임무 완수 문구 세 줄 |

은신·실명·전투·대기·무게·개수 판정이 없고 은신을 풀지 않는다. 몬스터는 보상을 소모하지 않아 교환을 거듭할 수 있다.

## 순수 판정(`items/trade.ts`)

`judgeTrade({ creature, object, templates, isQuestDone })`는 T4 → T6 → T7 → T8·T9 → T10 → T11 → T12 순서로 다음 가운데 하나를 낸다: `not-trader`, `named`, `no-stock`, `not-wanted`, `no-reward`, `reward-missing{rewardObjnum}`, `quest-reward`(이미 완료한 임무일 때만), `reward{template}`. 입력을 바꾸지 않고 굴림과 시계를 쓰지 않는다. 가시성은 핸들러의 해석기가 이미 처리해 관찰자 플래그를 받지 않는다.

- **일치 칸**: `findTradeSlot`은 칸 0..4를 순서대로 보아 양수이고 템플릿이 있으며 이름과 첫 별칭(`keys[0] ?? ''`)이 같은 첫 칸 i를 돌려준다. 보상은 칸 i+5다(D5). 기준이 템플릿 번호가 아니므로 이름과 첫 별칭이 같은 다른 템플릿의 아이템도 받는다. 템플릿의 첫 별칭이 비었으면 종류(`type`)도 같아야 한다. 포트가 더한 위조 방지다(D18).
- **닳음**: `isWornOut`은 `shotscur <= Math.trunc(shotsmax / 10) && type !== MISC`다. 충전이 0/0인 MISC 밖 아이템도 닳은 것으로 본다.
- **임무 보상**: `questnum > 0`(드롭·줍기·은행·줘와 같은 관례).

## 서버 흐름(`handlers/trade.ts`)

거부는 원문 `error{rule_rejected, correlationId: id}` 1건이고 상태와 마킹을 바꾸지 않는다. 판정 거부 → 문구는 `Record`로 빠짐없이 강제한다.

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | `now` → `resolveLiveScope`(라이브·방 없으면 `error{internal}`) → 행위자 flags 1회 합성 | — |
| 1 | `resolveRoomCreature(room, trader, flags, traderOrdinal)` 없음 → `notHere` | :687-693 |
| 2 | `isTrader` 아님 → `notTrader`(아이템 해석보다 먼저) | :695-699 |
| 3 | `resolveUnwornTarget(inventory, {kind:'name', query, ordinal?}, flags)` 없음 → `notCarried` | :701-707 |
| 4 | `judgeTrade` → `named`·`noStock`·`notWanted`·`questReward` 거부. `reward-missing`은 로그 1건 + `error{internal}` | :709-761 |
| 5 | 보상이면 `instantiateObjectTemplate` → `toOwnedObject`로 새 소유 문서를 만들어 검증. 실패하면 로그 1건 + `error{internal}`, 상태 불변 | :756·:765 |
| 6 | 한 동기 블록: `register`(소지품 교체) → `markObjectDirty(보상)` → `markObjectDeleted(내놓은 _id)`. 임무 보상이면 보상과 툼스톤 사이에 캐릭터를 꼬리 이동으로 마킹하고 마지막에 전투상태를 재조립한다([`quests.md`](quests.md) §확정 단계) | :747·:762·:765 |
| 7 | 관찰자 `item:tradeObserved` — 본인 제외, 투명 행위자를 못 보는 관찰자는 건너뜀. 전송은 격리하고 행위자 이름이 해석되지 않으면 생략 | :753·:771 |
| 8 | 본인 `[inventory:removed, inventory:added(보상 있을 때만), item:traded]`. 임무 보상이면 뒤에 `quest:completed`, `character:stats` | :750-752·:767-770 |

`world:room`은 보내지 않는다. 바닥과 몬스터 목록이 바뀌지 않기 때문이다. 내놓은 아이템이 컨테이너면 내장된 내용물도 툼스톤 한 건으로 함께 사라진다.

## 마킹 순서

[`save-policy.md`](save-policy.md)의 "더하는 쪽 먼저"를 따른다(D6): `markObjectDirty(보상)` → `markObjectDeleted(내놓은 아이템)`. 보상이 없으면 툼스톤 1건이다. 소지품은 `object.owner`에서 파생돼 일반 교환은 캐릭터 문서가 바뀌지 않으므로 마킹하지 않는다. 임무 보상만 보상과 툼스톤 사이에 캐릭터를 꼬리 이동으로 마킹한다([`quests.md`](quests.md) §확정 단계).

- **명령 하나 안**: 두 write 사이에 중단되면 내놓은 아이템과 보상이 모두 남는다(복제 창). 소실 창은 없다. 앞 명령이 같은 키를 대기시켜도 툼스톤은 꼬리로 간다.
- **같은 flush의 연쇄 교환(잔여 위험)**: X를 내고 R을 받은 뒤 곧바로 R을 내고 S를 받으면 R의 upsert가 툼스톤으로 바뀌어 꼬리로 가므로 순서가 `X 툼스톤 → S → R 툼스톤`이 된다. X 툼스톤 뒤에 중단되면 X·R·S가 모두 없다. 실데이터에서는 마을 장로 → 국왕, 계석치무 → 허준, 소녀 → 할아범, 켈러 → 손 → 새러 하딩 교환이 이 모양이다. 상점 팔아 → 사와 같은 종류로, `save-policy.md` 보장 범위가 받아들인 위험이다. `ws/handlers/tradeMarkOrder.test.ts`가 이 경계를 고정한다.

## 와이어

메시지 형태는 이 절이 기준이고, 번호 이력은 [`transport-protocol.md`](transport-protocol.md)에 있다. 이 토픽이 `PROTOCOL_VERSION`을 69 → 70로 올렸다(D11).

```
item:trade         { target: string(1..32), ordinal?: int(1..99), trader: string(1..32), traderOrdinal?: int(1..99), id?: string }
item:traded        { traderName: string(1..), itemName: string(1..), rewardName: string(1..)|null }   // 본인, null = 줄 것 없음
item:tradeObserved { actor: OccupantRef, traderName: string(1..), itemName: string(1..) }              // 관찰자, itemName = 내놓은 아이템
```

세 스키마 모두 strict다. 결과는 상태 이벤트라 correlationId를 싣지 않는다. `item:traded`는 transient 오류를 해제하고 `item:tradeObserved`는 해제하지 않는다. 둘 다 전투 탭 대상이 아니며 스트림 채널은 기본값 `game`이다.

`TRADE_TEXT`는 서버 거부 문구와 클라이언트 표시 문구의 단일 출처다. 원문에서 앞뒤 `\n`만 뺐다.

| 키 | 문구 | 원본 |
|---|---|---|
| `noArgs` | 누구와 교환하시려구요? | :678 |
| `usage` | 사용법: <물건> <괴물이름> 교환 | :683 |
| `notHere` | 그것은 여기 없습니다. | :691 |
| `notTrader(m)` | 당신은 ${m}과/와 교역할 수 없습니다. | :696 |
| `notCarried` | 당신은 그런 물건을 갖고 있지 않습니다. | :705 |
| `named` | 교역할 수 있는 물건이 아닙니다. | :710 |
| `noStock(m)` | ${m}은/는 교역할 물건을 갖고있지 않습니다. | :729 |
| `notWanted(m)` | ${m}이/가 "난 그런거 필요없어요!"라고 말합니다. | :744 |
| `questReward` | 당신은 이미 임무를 완수했습니다. | :758-761, 이미 완료한 임무일 때만([`quests.md`](quests.md)) |
| `thanksNoReward(m, i)` | ${m}이/가 "고맙습니다! ${i}이/가 필요했는데 잘됐군요. | :750 |
| `nothingToGive` | 그런데 당신에게 줄게 없는데.."라고 말합니다. | :752 |
| `thanks(m, i)` | ${m}이/가 "고맙습니다. 절 위해 ${i}을/를 찾아주시다니.. | :767 |
| `repay(r)` | 당신에게 ${r}으로/로 보답을 하고싶습니다."라고 말합니다. | :769 |
| `gives(m, r)` | ${m}이/가 당신에게 ${r}을/를 줍니다. | :770 |
| `observed(a, m, i)` | ${a}님이 ${m}에게 ${i}을/를 교환합니다. | :753·:771 |

이름 뒤 조사는 원본이 `%j`로 고르던 자리도, 고정으로 쓴 자리(`가`·`를`·`로`)도 [이름의 받침으로 고른다](transport-shell.md#이름-뒤-조사). 띄어쓰기는 원문대로 둔다.

## 입력란 해석

동사 표의 `교환` → `trade`가 `HANDLERS`로 이어진다. 동사는 접두 일치라 `교` 한 글자는 앞 항목 `교란`으로 풀린다. 두 인자를 `toArgNameForm`(32자 절단·서수 1 생략)으로 접고 셋째 이후 인자와 동사 값은 버린다. `모두`·냥 형식은 이름으로 보낸다(원본에 전체 지목·금화 갈래가 없다).

| 입력 | 결과 |
|---|---|
| `교환` | 로컬 거부 `noArgs` |
| `사과 교환` | 로컬 거부 `usage` |
| `사과 상인 0 교환`(몬스터 서수 1..99 밖) | 로컬 거부 `notHere` — 아이템 서수보다 먼저 본다 |
| `사과 0 상인 교환`(아이템 서수 1..99 밖) | 로컬 거부 `notCarried` |
| `사과 2 상인 교환` | `item:trade{target, ordinal?, trader, traderOrdinal?}` |

## 표시

| 이벤트 | 문구 |
|---|---|
| `item:traded`, `rewardName` null | `thanksNoReward` + `nothingToGive` |
| `item:traded`, `rewardName` 있음 | `thanks` + `repay` + `gives` |
| `item:tradeObserved` | `observed` |

원본의 줄들을 한 행에 공백으로 잇는다(`GameLogRow.tsx`의 pre-wrap 대상이 아니다, 태워와 같다). 대사의 큰따옴표가 두 줄에 걸쳐 있어 순서를 바꾸면 안 된다.

## 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| T4 디버그 줄 | 몬스터 flag 값을 플레이어에게 출력(:697) | 출력하지 않는다 |
| 원하는 칸 목록 구성 | 쓰기 색인과 읽기 색인이 달라, 빈칸이나 중복 뒤에 새 번호의 칸이 있으면 초기화하지 않은 값을 읽는다 | 칸 i 일치 → 보상 칸 i+5. 배치된 몬스터에서는 결과가 같다 |
| T11 보상 템플릿 없음 | 무응답 | 로그 + `error{internal}`, 상태 불변. 배치된 몬스터에서는 도달하지 않는다 |
| T12~T14 임무 보상 | 완수면 거부, 아니면 비트·경험치·숙련 | 같다. 완수면 `questReward` 문구로 거부하고 상태를 바꾸지 않는다. 숙련은 마법 영역과 무기를 함께 올린다([`quests.md`](quests.md) D4) |
| 임무 판정 부호 | `questnum != 0` | `> 0`. 음수 템플릿은 0건이다 |
| 일치 조건 | 이름과 첫 별칭 | 별칭이 빈 원하는 아이템은 종류(`type`)도 같아야 한다(D18). 월드에 놓인 정품의 결과는 같다 |
| 첫 별칭 비교 | `key[0]` 원문 | 위생 처리한 `keys[0] ?? ''` |
| 서수 0·100 이상 | `find_*` 실패 문구 | 클라이언트가 같은 문구로 로컬 거부. 아이템 서수는 T4보다 먼저 거부된다 |
| 투명 행위자 관찰 | 못 보는 사람에게 `누군가` | 못 보는 관찰자는 건너뛴다 |
| 인자 절단 | 20바이트 | 32자(UTF-16) |
| 저장 시점 | 다음 주기 저장 | write-behind(§마킹 순서) |
| 줄바꿈·색 | 줄마다 `\n` | 한 행에 공백으로 이음, 색 없음 |

## 범위 밖

- **임무 체계**: 캐릭터 임무 비트, `quest_exp` 표, `add_prof`(무기 숙련·마법 영역 저장), 줍기 임무 갈래([`items-equipment.md`](items-equipment.md) #222 D5), 대화 행동 4, 정보 화면 임무 줄. #396이 이식했고 기준은 [`quests.md`](quests.md)이다. 선녀·제갈공명·동탁·루이스 도지슨의 임무 보상은 번호마다 한 번 받는다. 몬스터 처치 임무만 남았다.
- 몬스터 소지품에 내놓은 아이템 넣기(원본도 하지 않는다), 교환 횟수 제한·재고, UI 버튼·id 지목.
- 월드 데이터의 누락 보상 템플릿(410 `해골 병사`의 749, 494 `Jahred the Chairman`의 384) 수정. 두 몬스터 모두 배치되지 않았다.

## 유효한 결정

| 항목 | 결정 | 근거 |
|---|---|---|
| D3 임무 보상(#396의 [`quests.md`](quests.md)로 대체됨) | 임무 필드를 더하지 않고 `questnum > 0` 보상은 포트 전용 문구로 거부 | 교환만 비트를 쓰면 줍기와 갈라지고 숙련을 저장할 곳이 없다. 그냥 주면 한 번만 주는 아이템을 무한히 얻는다 |
| D4 문구 | 원문 그대로, 이름 뒤 조사는 받침으로 고른다, 사람 이름에 `님` | 몬스터 상점·줘와 같은 규칙 |
| D5 일치 칸 | 칸 i 일치 → 보상 칸 i+5 | 원본의 의도를 정의된 동작으로 옮겼다 |
| D6 영속 순서 | `register` → 보상 upsert → 내놓은 툼스톤. 보상 검증은 register 전 | 중단 시 복제 쪽이 소실보다 덜 해롭다 |
| D7 T11 | 로그 + `error{internal}` | 무응답은 요청에 응답이 없는 상태를 만든다 |
| D8 와이어 | 결과는 한 이벤트의 `rewardName` null 여부로 가르고 관찰은 따로 | 태워·몬스터 상점 선례 |
| D9 deps | 은신 해제·rng를 싣지 않는다. 캐릭터 마킹과 전투상태 레지스트리는 임무 보상의 완료 확정만 쓴다(#396) | 원본에 해당 동작이 없다 |
| D10 은신·무게·개수 | 판정하지 않는다 | 원본 `trade`·`add_obj_crt`에 없다 |
| D11 와이어 번호 | 병합 직전 develop 값 + 1. 앞서면 다시 매긴다 | 줘·태워와 같은 규칙 |
| D12 입력란 | 인자 부족과 서수 밖만 로컬 거부, 몬스터 먼저 | 원본 T3이 T5보다 먼저다 |
| D13 관찰 | 본인을 뺀 방 사람에게 `item:tradeObserved`, 투명 행위자를 못 보는 관찰자는 건너뛴다. `world:room`은 보내지 않는다 | 원본 `broadcast_rom(fd, …)`과 태워 선례. 바닥과 몬스터 목록이 바뀌지 않는다 |
| D16 골든 fixture | 두지 않는다 | 새 수식이 없다 |
| D18 위조 방지 | 별칭이 빈 원하는 아이템은 종류도 본다 | 대장간([`smithy-forge.md`](smithy-forge.md))은 무기 이름을 플레이어가 정하고 ONAMED를 켜지 않는다. 별칭이 빈 `지룡의 이빨`·`용사의 증표`는 이름만 맞춘 무기로 교환할 수 있었다. 원본에도 있는 허점이지만 재현하지 않는다. 대장간 무기는 type 0~4, 두 아이템은 5다. 별칭이 있는 아이템은 위조할 수 없고, 3419번 방 쓰레기통과 3511번 방 천룡 소지품의 `용의 팔찌`처럼 종류가 템플릿과 다른 정품이 있어 종류를 보지 않는다 |

## 테스트

- 판정: `items/trade.test.ts`(원본 줄 번호 대조 표), `items/trade.property.test.ts`(원본 직역과 비교, 입력 불변), `items/trade.realData.test.ts`(대장간 위조품 거부, 방과 몬스터 소지품에 놓인 정품 일치). 위조품 검사는 원하는 아이템 22종을 하나씩 칸에 넣고 본다. 교역 칸이 다섯이라 여러 종을 한 번에 넣으면 앞 다섯 종만 검사되고, 지키려는 `지룡의 이빨`(832)·`용사의 증표`(863)가 빠진다
- 핸들러: `ws/handlers/trade.test.ts`, `trade.property.test.ts`(소지품 보존), `tradeMarkOrder.test.ts`(실 `DirtyTracker`)
- 조립·통합: `ws/tradeDeps.test.ts`, `ws/router.trade.test.ts`, `ws/tradeLiveWorld.integration.test.ts`(실소켓·실 Mongo, 저장·재접속)
- 와이어·클라이언트: `protocol/tradeCommands.test.ts`·`tradeEvents.test.ts`·`tradeWire.test.ts`, `interpretTradeCommand.test.ts`·`.property.test.ts`, `describeTradeEvent.test.ts`
