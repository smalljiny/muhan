# 몬스터 상점 구입·선택 Spec

**Status**: Draft
**Date**: 2026-12-19
**Author**: @mario
**Issue**: #277

> **Scope**: 원본 `command10.c`의 `구입`(purchase, :492-583)과 `선택`(selection, :592-650)을 라이브 세션에 연결한다. MPURIT 몬스터 지목, 판매 목록(`carry[]`) 해석, 판정 순서와 원문 문구, 영속, 관찰 통지, 웹 클라이언트 입력·표시를 다룬다.

## 1. Overview

### 1.1 Background

#203(PR #276)은 방 상점 명령 5종만 연결했고 몬스터 상점은 결정 D1로 뺐다(`docs/specs/shop-commands.md`). 순수 규칙 `economy/shopService.ts`의 `purchase()`(가격 `max(10, value)`, 개수 상한 150)는 있지만 라이브 호출자가 없다. 클라이언트 동사표(`oracleVerbTable.ts:180-181`)의 `구입`·`선택`은 아직 echo로 떨어진다.

실데이터에서 MPURIT(36) 몬스터는 8종이다. 문주(611, 초보 장비 10종), 아가씨(612, 회복약 10종), 장사꾼(607), 한약방 주인(462), 빠텐더(899), 슈퍼마켓 아주머니(900, 12개 방) 등이 판매 목록을 갖고, 장사꾼 605·606은 목록이 비었다. 8종 모두 `carry[]`가 앞에서부터 채워지고 중복이 없다.

살아 있는 몬스터(`CreatureInstance`)는 `carry`를 들고 있지 않다. 템플릿 스폰의 소지품 굴림(`creatureFactory.ts`)만 `carry`를 읽고 버린다.

### 1.2 Purpose

플레이어가 MPURIT 몬스터의 판매 목록을 보고(선택), 그 목록에서 물건을 사게(구입) 한다. 판정 순서와 문구는 원본을 따른다.

### 1.3 Coupling Rationale

선택과 구입은 같은 판매 목록 해석(몬스터 지목 → MPURIT → `carry[]` → 템플릿)을 공유한다. 와이어 계약·서버 핸들러·클라이언트 해석이 한 명령군의 의존 사슬이라, 일부만 병합하면 명령이 echo로 떨어지거나 계약만 남는다. 한 PR로 둔다.

## 2. Goals

1. `CreatureInstance`가 판매 목록 `carry`(objnum 배열, 0 = 빈칸)를 들고 있다. 템플릿 스폰과 방에 박힌 몬스터 두 출처 모두 생성 시 옮긴다.
2. `<몬스터>[ 서수] 선택`이 원본 판정 순서대로 거부하거나, 목록(번호·이름·가격, 해석 실패 칸은 "매진")을 행위자에게 보낸다.
3. `<몬스터>[ 서수] <물건>[ 서수] 구입`이 원본 판정 순서대로 거부하거나, 템플릿으로 새 물건을 만들어 소지품에 넣고 금화를 차감한다. 같은 방 관찰자에게 알린다.
4. 금화·소지품 변경은 기존 write-behind 마킹(`markObjectDirty`·`markCharacterDirty`)으로 영속한다.
5. 웹 클라이언트가 두 명령을 해석해 보내고, 결과 이벤트를 원문 문구로 로그에 쓴다.
6. 기준 문서 `docs/specs/shop-commands.md`(몬스터 상점 절), `economy.md`(`purchase` 판정 순서·연결 표기), `transport-protocol.md`를 갱신한다.

## 3. Architecture

### 3.1 판매 목록

- `CreatureInstance`에 `carry: readonly number[]`를 더한다(콘텐츠, 불변). 템플릿 스폰은 템플릿의 `carry`를, 방에 박힌 몬스터는 방 파일의 `carry`를 옮긴다. 없으면 빈 배열이다.
- 판매 항목은 `carry`에서 0보다 큰 값을 처음 나온 순서대로, 중복을 빼고 모은 목록이다. 원본의 dedupe 루프는 인덱스(`obj_num[i]`·`carry[i]`)를 섞어 쓰는 버그가 있지만, 실데이터 8종 모두 앞부터 채워지고 중복이 없어 결과가 같다(D2).
- 항목마다 아이템 템플릿 인덱스(`loadObjectTemplates`)로 해석한다. 해석에 실패한 항목은 선택에서 "매진"으로 보이고 구입 매칭에서 빠진다(원본 `load_obj < 0`).

### 3.2 판정 순서

| 명령 | 판정 순서 → 거부 문구 | 성공 |
|---|---|---|
| 선택 c10:592 | 몬스터 인자 없음 "누구의 물건을 봅니까?" → 몬스터 미해석 "그런 사람은 없습니다." → MPURIT 아님 "{M}는 아무것도 없습니다." → 판매 항목 없음 "{M}은 팔 물건이 없습니다." | 목록 이벤트 |
| 구입 c10:492 | 인자 없음 "무엇을 구입하시려구요?" → 물건 인자 없음 "사용법: <괴물이름> <물건> 구입" → 몬스터 미해석 "그것은 여기 없습니다." → MPURIT 아님 "당신은 {m}에게서 물건을 구입할 수 없습니다." → 판매 항목 없음 "{M}이(가) 팔 물건을 갖고 있지 않습니다." → 물건 미해석 "{M}이(가) \"미안합니다. 그런 물건은 갖고 있지 않습니다.\"라고 말합니다." → 무게 초과 또는 개수 > 150 "당신은 더이상 가질 수 없습니다." → 금화 부족 "{M}이(가) \"{amt}냥입니다. 깎아줄순 없습니다.\"라고 말합니다." | 금화 차감, 새 물건 소지, 관찰 통지 |

- 몬스터 해석은 기존 `resolveRoomCreature`(관찰자 플래그로 MINVIS 등 게이트)를 쓴다. 원본 `find_crt(first_mon)`과 같다.
- 물건 매칭은 판매 항목 템플릿 중 이름(별칭 포함)이 일치하고, 관찰자에게 PDINVI가 없으면 OINVIS가 아닌 것을 순서대로 세어 서수번째를 고른다(원본 `EQUAL` + OINVIS 게이트).
- 개수는 `count_inv(-1)`(기존 `carryState`의 개수), 무게는 `weight_ply + 무게(새 물건) > max_weight`이다. 개수·무게 판정이 금화 판정보다 먼저다(원본 순서). 기존 `shopService.purchase()`는 금화를 먼저 보므로, 핸들러 판정 표가 원본 순서를 정하고 `purchase()`의 판정 순서를 원본에 맞게 고친다(D4).
- 금화 부족은 원본에서 몬스터 대사이고 상태를 바꾸지 않는다. 포트는 다른 거부와 같이 `error{rule_rejected, 원문}`으로 보낸다(방 상점 "돈도 없으면서..." 선례).
- 은신 해제는 없다. 원본 두 함수 모두 PHIDDN을 건드리지 않는다.
- 가격은 `mobBuyPrice(value)` = `max(10, value)`다. 선택 목록 가격도 같다.

### 3.3 새 물건과 영속

- 새 물건은 템플릿에서 소유 문서로 만든다(원본 `load_obj` → `add_obj_crt`). 방 상점의 `buyTransition`(OPERM2·OPERMT·OTEMPP 해제)은 원본 구입에 없으므로 적용하지 않는다. 내용물은 넣지 않는다.
- 라이브 상태는 인벤 삽입과 금화 차감을 한 번에 register하고, `markObjectDirty(새 문서)` → `markCharacterDirty` 순서로 마킹한다(방 상점 사와 같다). 두 문서의 DB 기록 순서는 보장하지 않으며, 이 위험은 #278이 다룬다.
- 이벤트: 구입 성공 시 `inventory:added`, `character:stats`, 결과 이벤트를 보낸다.

### 3.4 와이어 계약 (프로토콜 v34)

```ts
// 명령
{ type: 'item:merchant', action: 'list' | 'buy',
  merchant?: string, merchantOrdinal?: number, target?: string, ordinal?: number, id?: string }
// 선택 결과 — 행위자에게 1건
{ type: 'merchant:list', merchant: string, items: ({ name: string, price: number } | null)[] }
// 구입 결과 — 행위자에게 1건
{ type: 'merchant:result', merchant: string, item: string, amount: number }
// 관찰 — 본인을 뺀 같은 방 점유자에게 1건씩
{ type: 'merchant:observed', actor: OccupantRef, merchant: string, item: string, amount: number }
```

- 문자열 필드는 `COMMAND_TARGET_MAX` 상한, 서수는 1..99이고 대응 이름이 있을 때만 허용한다. 인자가 비면 서버가 원문으로 거부한다.
- `items`의 `null`은 매진 칸이다.
- `list`는 `target`·`ordinal`을 무시한다(`item:shop`의 list 선례).
- 거부는 모두 `error{rule_rejected, 원문}`이고 `id`를 `correlationId`로 반향한다.

### 3.5 관찰 통지

원문 "{M}이 {m}에게 {i}를 구입할 돈 {amt}냥을 줍니다."를 클라이언트가 "{M}이(가) {m}에게 {I}을(를) 구입할 돈 {amt}냥을 줍니다."로 조사를 병기해 그리고(방 상점 선례), 서버는 방 상점 관찰(`notifyShopObservers`) 선례대로 보낸다. 투명한 행위자를 보지 못하는 관찰자에게는 보내지 않고, 한 관찰자 실패가 나머지를 막지 않는다. 선택은 관찰 통지가 없다.

### 3.6 클라이언트

- 입력: `<몬스터>[ n] 선택`, `<몬스터>[ n] <물건>[ n] 구입`. 와이어가 받지 못하는 서수는 보내지 않고 원문으로 로컬 거부한다(선택 "그런 사람은 없습니다.", 구입 "그것은 여기 없습니다.", D6).
- 표시: 선택은 머리 "{M}의 물건들:" 뒤 행 "{n}) {이름 %-22s}    {가격}냥" 또는 "{n}) 매진."을 줄바꿈으로 잇고 `pre-wrap`으로 보존한다(방 상점 품목 선례, 이름 칸은 EUC-KR 바이트 폭 22). 구입 결과는 "당신은 {m}에게 {amt}냥을 줍니다." + "{M}이(가) \"고맙습니다. 여기 {I}이(가) 있습니다.\"라고 말합니다." 조사는 병기한다(방 상점 선례).
- `merchant:list`·`merchant:result`는 transient 오류를 해제하고 `merchant:observed`는 해제하지 않는다. 전투 로그 대상이 아니다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 판매 목록 보관 | `CreatureInstance.carry`를 생성 시 옮긴다 | 방에 박힌 몬스터는 `templateId=null`이라 재조회할 수 없다(전투 스탯·주문 필드 선례) |
| D2 dedupe 인덱스 버그 | 이식하지 않고 "0 초과·첫 등장 순서·중복 제거"로 둔다 | 실데이터 8종 모두 결과가 같고, 버그를 재현하면 데이터가 바뀔 때만 차이가 난다 |
| D3 명령 분리 | 방 상점 `item:shop`과 별도 명령 `item:merchant`와 이벤트 셋을 둔다 | 몬스터 지목·매진 칸·문구가 달라 `item:shop` 판별 유니온을 넓히면 action별 필드 제약이 복잡해진다 |
| D4 판정 순서 | 개수·무게 → 금화(원본) 순서로 판정하고 `purchase()`도 맞춘다 | 거부 문구가 순서에 따라 달라진다 |
| D5 금화 부족 표현 | `error{rule_rejected}`로 몬스터 대사 원문을 보낸다 | 상태 불변 거부를 한 채널로 다루는 방 상점 선례 |
| D6 클라이언트 물건 서수 범위 밖 | 1..99 밖이면 로컬 거부 "그것은 여기 없습니다."를 쓴다 | 원문은 몬스터 이름이 들어간 대사라 클라이언트가 만들 수 없다. 방 상점·가르쳐 명령의 로컬 거부 선례 |
| D7 새 물건 플래그 | `buyTransition`을 적용하지 않는다 | 원본 구입은 `load_obj` 결과를 그대로 준다 |
| D8 프로토콜 버전 | 33 → 34 | 새 명령·이벤트 추가 |

## 5. Non-goals

- 교환(trade, MTRADE) 명령.
- 몬스터 판매 재고 소진. 원본은 템플릿을 무한 복제한다.
- 금화·물건 문서 기록 순서 보장(#278).
- 받침 판정에 따른 조사 선택(방 상점과 같이 병기).

## 6. Open Questions

없음.

## 7. Related Documents

- `docs/specs/shop-commands.md`, `docs/specs/economy.md`, `docs/specs/transport-protocol.md`
- 원본 `legacy/muhan/src/command10.c:484-650`, `global.c:358-359`
- #203, PR #276, #278
