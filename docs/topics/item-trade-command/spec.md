# 교환 — 몬스터와 아이템 물물교환 Spec

**Status**: Draft
**Date**: 2026-12-22
**Author**: @mario
**Issue**: #343

> **Scope**: 원본 `교환`(`trade`, `legacy/muhan/src/command10.c:664-790`) 한 명령. 같은 방의 교역 몬스터(MTRADE)에게 미착용 소지 아이템 하나를 내고, 몬스터 판매 목록(`carry[10]`)의 짝 칸 템플릿으로 새 아이템을 받는다. 와이어 명령 1·이벤트 2, 순수 판정, 핸들러·deps, 입력란·표시, 기준 문서 `docs/specs/item-trade.md`를 다룬다. 임무(Q_SET) 체계는 이 토픽에 넣지 않고, 보상이 임무 아이템인 교환은 포트 전용 문구로 거부한다(D3). 이 토픽이 #343의 마지막 갈래다.

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:182`에 `교환`→`trade`가 있고 `interpretCommandLine.ts`의 `HANDLERS`에 행이 없어 passthrough(`debug:echo`)로 간다. `docs/specs/command-line-verbs.md:147` 남는 passthrough 표의 #343 행에 `trade`(교환)만 남아 있다. 동사 해석은 접두 일치라 `교`는 앞 항목 `교란`(`circle`, `oracleVerbTable.ts:148`)으로 풀린다 — `교환`은 두 글자를 다 쳐야 한다(포트 `resolveVerb.ts`와 같다).

**이슈 진행 표의 선행 조건 정정**: #343 진행 표는 "캐릭터 스키마에 임무 비트(`Q_SET`)가 없어 먼저 정해야 함"이라 적었다. 원본을 읽은 결과 임무 비트는 교환의 **보상이 임무 아이템일 때만**(`trd_ptr->questnum != 0`, :758·:777-785) 쓰이고, 같은 비트를 줍기(`command2.c:778-802`)와 대화 행동 4번(`command8.c:988-1000`)도 읽고 쓰며, 정보 화면 임무 줄(`command4.c:378-380`)이 읽는다. 포트는 이미 임무 아이템 줍기를 `not-yet`으로 막아 두었다(#222 D5, `items-equipment.md:175·206`). 교환만 비트를 쓰면 체계가 갈라진다(§1.1.4, D3).

#### 1.1.1 원본 판정 표 — `trade`(command10.c:664-790, EUC-KR)

판정은 위에서 아래 순서다. 원본 SOV라 `str[1]` = 아이템, `str[2]` = 몬스터다(`cmnd->num`은 동사 포함 단어 수).

| # | 원본 | 판정·동작 | 원문 |
|---|---|---|---|
| T1 | :677-680 | `num < 2`(인자 없음) | "누구와 교환하시려구요?" |
| T2 | :682-685 | `num < 3`(인자 하나) | "사용법: <물건> <괴물이름> 교환" |
| T3 | :687-693 | `find_crt(first_mon, str[2], val[2])` 실패 — 몬스터만, 사람은 찾지 않는다 | "그것은 여기 없습니다." |
| T4 | :695-699 | `!MTRADE`(37) | "당신은 %M%j 교역할 수 없습니다."(조사 코드 `"2"` = 과/와) + **디버그 줄** `"%x %d %d %d"`(flags[4]·F_ISSET 36·37·38) |
| T5 | :701-707 | `find_obj(first_obj, str[1], val[1])` 실패 — 미착용 소지품만(OINVIS는 PDINVI만) | "당신은 그런 물건을 갖고 있지 않습니다." |
| T6 | :709-712 | `ONAMED`(47, 명명한 아이템) | "교역할 수 있는 물건이 아닙니다." |
| T7 | :714-731 | `carry[0..4]` 중 `> 0`인 칸이 없음(중복 제거 뒤 `maxitem == 0`) | "%M%j 교역할 물건을 갖고있지 않습니다."(`"0"` = 은/는) |
| T8 | :733-741 | 원하는 칸 탐색 — 칸마다 `load_obj(carry[i])`(실패 칸은 건너뜀) 뒤 `key[0]`과 `name`이 둘 다 `strcmp` 일치하는 첫 칸 | — |
| T9 | :743-744 | 일치 칸 없음 **또는** `shotscur <= shotsmax/10 && type != MISC(13)`(닳은 아이템, C 정수 나눗셈) | "%M%j \"난 그런거 필요없어요!\"라고 말합니다."(`"1"` = 이/가) |
| T10 | :746-755 | 짝 칸 `carry[i+5] == 0` — 내놓은 아이템만 사라진다 | "%M%j \"고맙습니다! %i%j 필요했는데 잘됐군요."(둘 다 `"1"`) / "그런데 당신에게 줄게 없는데..\"라고 말합니다." / 방: "%M이 %m에게 %i를 교환합니다." |
| T11 | :756 | 짝 칸 `load_obj` 실패 — **아무 출력도 상태 변화도 없다** | — |
| T12 | :758-761 | 보상 `questnum && Q_ISSET(questnum-1)` | "당신은 이미 임무를 완수했습니다." |
| T13 | :762-772 | 내놓은 아이템 제거(몬스터에게 넘기지 않는다 — :763 주석 "교환한 물건을 몹이 가지고 있을 이유 없음"), 보상 새 인스턴스를 소지품에 | "%M가 \"고맙습니다. 절 위해 %i를 찾아주시다니.." / "당신에게 %i로 보답을 하고싶습니다.\"라고 말합니다." / "%M가 당신에게 %i를 줍니다." / 방: "%M이 %m에게 %i를 교환합니다."(내놓은 아이템 이름) |
| T14 | :776-785 | 보상 `questnum != 0`이면 Q_SET, 경험치 += `quest_exp[n-1]`, `add_prof`(무기 숙련 5·마법 영역 4에 1/9씩) | "임무를 완수했습니다! 버리지 마십시요!" / "당신은 버리면 그걸 다시 주울 수 없습니다." / "당신은 경험치 %ld 를 얻었습니다." |

- 은신·실명·전투·대기·무게·개수 판정이 없다. 은신을 풀지 않는다. `add_obj_crt`는 무게·개수를 보지 않는다(대장간 선례와 같다).
- `%M`은 사람이면 `이름님`, 몬스터면 이름이다(`misc.c:128-146` `crt_str`, 소문자 `%m`은 `CAP`라 `님`을 붙이지 않는다). 방 문구 "%M이 %m에게"는 행위자가 사람이라 `<이름>님이 <몬스터>에게`다. `%M가`·`%M이`·`%i를`·`%i로`는 원문이 조사를 고정으로 쓴 문구라 그대로 둔다.
- 교환은 반복된다. 몬스터는 보상을 소모하지 않고(`load_obj`가 매번 템플릿에서 새로 만든다) 내놓은 아이템은 어디에도 남지 않는다.
- 일치 기준은 템플릿 번호가 아니라 **이름과 첫 별칭**이다. 같은 이름·첫 별칭을 가진 다른 템플릿의 아이템도 받는다.

#### 1.1.2 원본 목록 구성의 결함(T7·T8)

```c
for (i=0;i<5;i++) if (carry[i] > 0) {
  found = 0; for (j=0;j<maxitem;j++) if (carry[i] == obj_list[j][0]) found = 1;
  if (!found) { maxitem++; obj_list[i][0] = carry[i]; obj_list[i][1] = carry[i+5]; }   // 쓰기는 i, 읽기는 0..maxitem-1
}
… crt_ptr->carry[found+4] …  obj_list[found-1][1] …                                     // found = 압축 색인 + 1
```

쓰기 색인(`i`)과 읽기 색인(`0..maxitem-1`)이 다르다. 원하는 칸이 0번부터 빈칸·중복 없이 이어져 있으면 두 색인이 같아 "칸 i가 일치하면 보상은 칸 i+5"가 된다. 빈칸 뒤에 칸이 있거나 중복이 있으면 초기화하지 않은 스택 값을 읽는다(정의되지 않은 동작).

#### 1.1.3 데이터 실측 (develop 0abe8435)

- 변환은 이미 끝나 있다. 몬스터 `carry[10]`은 `CreatureInstance.carry`(`packages/shared/src/worldGraph.ts:184-193`, 템플릿 스폰·방에 박힌 몬스터 모두 인스턴스 생성 때 복사)이고, 아이템 `questnum`·`shotscur`·`shotsmax`·`type`·`keys`·`flags`는 `ObjectProperties`(`worldGraph.ts:40-77`)에 있다. MTRADE는 `packages/server/src/world/hexFlags.ts:53`, ONAMED는 `packages/server/src/items/renameRemember.ts:15`, MISC는 `packages/server/src/items/taxonomy.ts:35`. 템플릿 인덱스(`ObjectTemplateIndex`)는 몬스터 상점·대장간이 이미 받는다(`ws/merchantDeps.ts`·`forgeDeps.ts`). **변환기(`packages/port`)·`data/world/**` 변경이 필요 없다.**
- MTRADE 몬스터: 템플릿 24, 방에 박힌 몬스터 20. 모든 원하는 칸이 0번부터 이어지고 중복은 템플릿 494(`Jahred the Chairman`, `503,503,524`) 하나뿐인데 494는 어느 방에도 배치되지 않는다. 그래서 §1.1.2의 결함은 실데이터에서 드러나지 않는다.
- 짝 칸이 0인 원하는 칸(T10)은 실데이터에 없다. 템플릿이 없는 칸: 410 `해골 병사`(원하는 748·보상 749 모두 없음 → 늘 T9), 494(보상 384 없음, 미배치).
- 보상이 임무 아이템인 교환: 선녀(334 낙석비전, 임무 5), 제갈공명(606 독수리 목걸이, 임무 11), 동탁(607 암흑 방패, 임무 11), 루이스 도지슨(585 약병, 임무 12). 606·607은 같은 임무 번호라 원본에서는 둘 중 하나만 받는다. 음수 `questnum` 템플릿은 0건(709건 중).
- 연쇄 교환이 있다: 마을 장로(지룡의 이빨 → 용사의 증표) → 국왕(용사의 증표 → 레인의 탑 열쇠).

#### 1.1.4 임무 체계 현황

| 경로 | 원본 | 포트 |
|---|---|---|
| 캐릭터 임무 비트 `quests[16]`(128비트) | `mstruct.h:198`, `Q_SET`·`Q_ISSET`(`mtype.h:574-576`) | 필드 없음(스키마 v8) |
| 임무 경험치 `quest_exp[]` | `global.c:110-` | 없음 |
| `add_prof`(숙련·영역 분배) | `command10.c:376-396` | 무기 숙련·마법 영역 저장 필드 없음(정보 화면 숙련은 늘 0%, `info-commands.md` H-D5) |
| 줍기의 임무 아이템 | 완수면 거부, 아니면 Q_SET + 경험치 | `not-yet` 거부(#222 D5) |
| 정보 화면 임무 줄 | `while(Q_ISSET(i)) i++` | "당신은 현재 달성한 임무가 없습니다." 고정(H-D5) |
| 대화 행동 4(아이템 주기) | 같은 Q_SET 갈래 | 대화(`talk`) 미이식(#347) |

임무 하나를 제대로 이식하려면 저장 필드, 경험치 표, 숙련·영역 저장(add_prof), 줍기·교환·대화 세 경로, 정보 화면을 함께 바꿔야 한다. 교환만 비트를 쓰면 같은 임무 아이템을 줍기로는 못 얻고 교환으로만 얻는 비대칭이 생기고, add_prof는 저장할 곳이 없다.

### 1.2 Purpose

입력란 `<아이템> <몬스터> 교환`이 원본 판정 순서·문구대로 동작하고, 교환한 아이템의 소실·복제 없이 소지품이 저장된다. 이 PR로 #343의 네 동사(줘·교환·태워·감정)가 모두 이식된다.

### 1.3 Mergeable Unit Check

#### #343 갈래 상태

| 갈래 | 동사 | 상태 |
|---|---|---|
| 1 item-give-command | 줘 | 완료(PR #367, PROTOCOL 57) |
| 2 item-burn-appraise | 태워·소각·감정 | 완료(PR #368, PROTOCOL 58), 후속 #369 |
| **3 item-trade-command(이 토픽)** | 교환 | 이 스펙 |

#### 목표와 결합 근거

목표는 G1(판정·교환 적용), G2(영속 순서), G3(입력란·표시)이다. 셋은 의존 사슬이다 — G2 없이 G1은 저장되지 않는 교환을 만들고, G3 없이 G1은 입력란에서 닿을 수 없다(버튼도 없다). 한 단위로 둔다. 임무 체계는 §1.1.4의 다섯 경로를 함께 바꾸는 별개 단위라 떼어 낸다(D3).

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 새 명령 하나·이벤트 둘을 더하고 기존 명령·스키마·데이터는 그대로다. 캐릭터 스키마를 바꾸지 않는다. 구버전 클라이언트는 `PROTOCOL_VERSION` 불일치로 핸드셰이크에서 막힌다 |
| 독립 되돌림 | 된다. 저장 형태가 새로 생기지 않는다(받은 보상은 기존 objects 문서, 내놓은 아이템은 툼스톤). 되돌려도 DB 정리 절차가 없다 |
| 다른 PR과 독립 | 된다. 병행 `user-finger-lookup`(#347 사용자정보)과 겹치는 것은 프로토콜 번호와 공유 등록 파일의 삽입 줄뿐이다(§3.8). 캐릭터 스키마·`markCharacterDirty.test.ts`·`persistence.md`는 이 토픽이 건드리지 않는다 |

## 2. Goals

- G1 `교환`: T1~T13 판정 순서·문구를 원문대로 재현한다(T4 디버그 줄·T11 무응답·T12~T14 임무 갈래는 §3.9의 정한 차이). 일치 칸 탐색은 §1.1.2의 의도된 동작(칸 i 일치 → 보상 칸 i+5)으로 정의한다.
- G2 내놓은 아이템과 받은 보상이 한 동기 블록에서 소지품을 바꾸고, 저장은 "더하는 쪽 먼저" 순서(`markObjectDirty(보상)` → `markObjectDeleted(내놓은 아이템)`)라 어느 중단에서도 아이템이 사라지지 않는다. 캐릭터 문서는 바뀌지 않는다.
- G3 입력란 `<아이템> <몬스터> 교환`이 와이어 명령을 보내고, 결과가 본인·방 관찰자에게 원문 문구로 보인다. 정상 입력란 줄은 `bad_payload`를 만들지 않는다.

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 | 새/수정 |
|---|---|---|
| 명령 스키마 `itemTradeCommandSchema`, 원문 문구 표 `TRADE_TEXT` | `packages/shared/src/protocol/tradeCommands.ts` | 새(< 90줄) |
| 이벤트 스키마 `itemTradedEventSchema`·`itemTradeObservedEventSchema` | `packages/shared/src/protocol/tradeEvents.ts` | 새(< 60줄) |
| 순수 판정 `judgeTrade`·`findTradeSlot`·`isWornOut` | `packages/server/src/items/trade.ts` | 새(< 160줄) |
| 핸들러 `createTradeHandler` | `packages/server/src/ws/handlers/trade.ts` | 새(< 200줄) |
| deps 조립 `assembleTradeDeps(castDeps, itemDeps, objectTemplates)` | `packages/server/src/ws/tradeDeps.ts` | 새(< 60줄) |
| 등록 | `router.ts` 선택 묶음 `trade?`, `commandRegistryDeps.ts` 조립 1줄 | 수정 |
| 입력란 `interpretTradeCommand`·`TRADE_LOCAL_REJECT` | `packages/client/src/commandLine/interpretTradeCommand.ts` | 새(< 60줄) |
| 표시 `describeTradeEvent` | `packages/client/src/components/describeTradeEvent.ts` | 새(< 50줄) |
| 분류 | `combatLogFilter.ts`·`errorLifetime.ts` 각 2행 | 수정 |
| 기준 문서 | `docs/specs/item-trade.md` | 새(< 220줄) |

### 3.2 순수 판정 — `items/trade.ts`

```text
judgeTrade({ creature, object, templates })
  → { kind: 'not-trader' }                         // T4  !MTRADE
  | { kind: 'named' }                              // T6  ONAMED
  | { kind: 'no-stock' }                           // T7  carry[0..4] 모두 0 이하
  | { kind: 'not-wanted' }                         // T9  일치 칸 없음 또는 닳음
  | { kind: 'no-reward' }                          // T10 짝 칸 0 — 내놓기만
  | { kind: 'reward-missing', rewardObjnum }       // T11 짝 템플릿 없음
  | { kind: 'quest-reward' }                       // T12 자리, 보상 questnum > 0 (D3)
  | { kind: 'reward', template }                   // T13
```

- 호출 전제: 몬스터(T3)·아이템(T5)은 핸들러가 이미 해석했다. 판정은 T4 → T6 → T7 → T8·T9 → T10 → T11 → T12 순서다. T4가 T5보다 먼저인 원본 순서는 핸들러가 지킨다(§3.5).
- `findTradeSlot(carry, object, templates)`: 칸 `i = 0..4`를 순서대로 본다. `carry[i] > 0`이고 앞 칸에서 본 번호가 아닌 칸만 후보다. 템플릿이 없는 칸은 건너뛴다(:735-736). `object.name === template.name && (object.keys[0] ?? '') === (template.keys[0] ?? '')`인 첫 칸의 `i`를 돌려준다. 보상은 `carry[i + 5]`(D5).
- `isWornOut(object) = object.shotscur <= Math.trunc(object.shotsmax / 10) && object.type !== MISC` — C 정수 나눗셈(0 쪽 절단). `shotsmax` 0·`shotscur` 0인 MISC 밖 아이템도 닳은 것으로 본다(원본과 같다).
- `no-stock`은 중복 제거 전 "양수 칸이 하나라도 있는가"와 같다(중복 제거는 개수만 줄인다).
- 임무 판정 `> 0`은 포트 관례(드롭·줍기·은행·줘)를 따른다. 원본 `questnum != 0`과 실데이터에서 같다(음수 0건).
- 입력을 바꾸지 않는다. rng·시계를 쓰지 않는다.

### 3.3 와이어

```text
item:trade        { target, ordinal?, trader, traderOrdinal?, id? }   // 이름 1..32자, 서수 1..99 (item:give와 같은 형태)
item:traded       { traderName, itemName, rewardName: string | null }  // 본인. null = T10(줄 것 없음)
item:tradeObserved{ actor: occupantRef, traderName, itemName }         // 방 관찰자(본인 제외). itemName = 내놓은 아이템
```

- 거부는 `error{rule_rejected, 원문, correlationId: id}` 1건이고 상태·마킹이 없다. 라이브 미등록·저장 문서 변환 실패·T11은 `error{internal}`(T11은 로그 1건, D7).
- 성공 응답 순서: 본인 `[inventory:removed{ids:[내놓은 _id]}, inventory:added{item, index}(보상 있을 때만), item:traded]`. 관찰자 `item:tradeObserved`는 확정 뒤 격리 전송, 투명 행위자를 못 보는 관찰자는 건너뛴다(`actorObservedFor`, #259 D1).
- `world:room`은 보내지 않는다 — 바닥·몬스터 목록이 바뀌지 않는다(몬스터 `inventory`에 넣지 않는다, T13 :763 주석).
- 클라이언트 분류: `CLEARS_TRANSIENT_ERROR` `item:traded` true·`item:tradeObserved` false, `COMBAT_LOG_TYPES` 둘 다 false, 스트림 채널 `game`(희소 표 기본값, `streamChannel.ts` 불변).
- 상태 이벤트라 correlationId가 없다. 이름 필드는 `z.string().min(1)`(몬스터 상점·줘 이벤트와 같다, 이름 금지 문자 refine을 걸지 않는다).
- 판별 union variant 셋을 더해 `PROTOCOL_VERSION`을 68 → 69로 올린다(D11).

`TRADE_TEXT`(원문, 앞뒤 `\n`만 뺀다, 조사 병기는 `과(와)`·`은(는)`·`이(가)` — `merchantGates.ts`·`doorGates.ts` 선례):

| 키 | 문구 | 원본 |
|---|---|---|
| `noArgs` | 누구와 교환하시려구요? | :678 |
| `usage` | 사용법: <물건> <괴물이름> 교환 | :683 |
| `notHere` | 그것은 여기 없습니다. | :691 |
| `notTrader(m)` | 당신은 ${m}과(와) 교역할 수 없습니다. | :696 |
| `notCarried` | 당신은 그런 물건을 갖고 있지 않습니다. | :705 |
| `named` | 교역할 수 있는 물건이 아닙니다. | :710 |
| `noStock(m)` | ${m}은(는) 교역할 물건을 갖고있지 않습니다. | :729 |
| `notWanted(m)` | ${m}이(가) "난 그런거 필요없어요!"라고 말합니다. | :744 |
| `questReward` | 아직 교환할 수 없는 물건입니다. | 포트 전용(D3, #222 D5 문구 계열) |
| `thanksNoReward(m, i)` / `nothingToGive` | ${m}이(가) "고맙습니다! ${i}이(가) 필요했는데 잘됐군요. / 그런데 당신에게 줄게 없는데.."라고 말합니다. | :750-752 |
| `thanks(m, i)` / `repay(r)` / `gives(m, r)` | ${m}가 "고맙습니다. 절 위해 ${i}를 찾아주시다니.. / 당신에게 ${r}로 보답을 하고싶습니다."라고 말합니다. / ${m}가 당신에게 ${r}를 줍니다. | :767-770 |
| `observed(a, m, i)` | ${a}님이 ${m}에게 ${i}를 교환합니다. | :753·:771 |

서버는 거부 문구를, 클라이언트는 성공·관찰 문구를 같은 표에서 가져온다(단일 출처). 서버 거부 사유 → 문구는 `Record`로 빠짐없이 강제한다.

### 3.4 deps — `ws/tradeDeps.ts`

`TradeHandlerDeps = Pick<CastHandlerDeps, 'liveRegistry' | 'resolveRoom' | 'now' | 'sendToRoom' | 'resolveCharacterName' | 'resolveActorFlags' | 'logger'> & Pick<ShopItemDeps, 'markObjectDirty' | 'markObjectDeleted' | 'newObjectId'> & { objectTemplates }`. `assembleTradeDeps`는 받은 인스턴스를 참조 그대로 싣는다(`assembleMerchantDeps` 선례). 캐릭터 마킹·`releaseStealth`·rng는 싣지 않는다 — 캐릭터 문서가 바뀌지 않고 원본이 은신을 풀지 않으며 굴림이 없다. `liveWorldWiring.ts`·`itemCommandDeps.ts`는 바뀌지 않는다(`wiring.objectTemplates`가 이미 있다).

### 3.5 서버 흐름 — `createTradeHandler`

> 동결 해석기의 실제 시그니처: `resolveRoomCreature(room, query, observerFlags, ordinal?)`(`roomTargetResolvers.ts` — `observerFlags`가 셋째, `ordinal`이 넷째), `resolveUnwornTarget(inventory, selector, observerFlags)`(`items/drop.ts` — `selector`는 `DropSelector` `{ kind: 'name', query, ordinal? }`). 아래 의사코드의 인자 표기는 이 시그니처를 따른다. 가시성은 1·3단계에서 처리하므로 `judgeTrade`는 관찰자 플래그를 받지 않는다.

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | narrow → `now` 1회 → `resolveLiveScope`(없으면 `error{internal}`) → 행위자 flags 1회 합성 | — |
| 1 | `resolveRoomCreature(room, trader, traderOrdinal, flags)` 없음 → `notHere` | :687-693 |
| 2 | `judgeTrade`의 T4만 먼저 — 아이템 해석보다 앞(원본 순서) → `notTrader` | :695-699 |
| 3 | `resolveUnwornTarget(inventory, {name, ordinal}, flags)` 없음 → `notCarried` | :701-707 |
| 4 | `judgeTrade` 나머지 → `named`·`noStock`·`notWanted`·`questReward` 거부, `reward-missing`은 로그 + `error{internal}` | :709-761 |
| 5 | 보상이면 `instantiateObjectTemplate` → `toOwnedObject({...item, contains: []}, 행위자, newObjectId(), purchaseTransition)`. 실패 → 로그 + `error{internal}`, 상태 불변 | :756·:765 |
| 6 | 한 동기 블록: `register({...live, inventory: insertByInventoryOrder(withoutObject(inv, 내놓은), 보상)})` → `markObjectDirty(보상 문서)`(보상 있을 때) → `markObjectDeleted(내놓은 _id)` | :747·:762·:765 |
| 7 | 관찰자 `item:tradeObserved`(격리) | :753·:771 |
| 8 | 본인 `[inventory:removed, inventory:added?, item:traded]` | :750-752·:767-770 |

2단계를 1단계 뒤·3단계 앞에 두려고 `judgeTrade`는 `isTrader(creature)`를 따로 내보내고 핸들러가 먼저 부른다(판정 함수는 T4부터 다시 보아도 결과가 같다). 은신·대기·무게·개수 판정이 없다.

### 3.6 입력란 — `interpretTradeCommand.ts`

> `TRADE_LOCAL_REJECT`의 문구는 문자열 리터럴로 다시 쓰지 않고 `packages/shared/src/protocol/tradeCommands.ts`의 `TRADE_TEXT`에서 참조한다(§3.3 단일 출처).

| 입력 | 결과 |
|---|---|
| 인자 0개 | 로컬 거부 `noArgs`(T1) |
| 인자 1개 | 로컬 거부 `usage`(T2) |
| 몬스터 서수 범위 밖(0·100 이상) | 로컬 거부 `notHere` — 원본 순서상 몬스터가 먼저(T3) |
| 아이템 서수 범위 밖 | 로컬 거부 `notCarried`(T5) |
| 정상 | `item:trade{target, ordinal?, trader, traderOrdinal?}` |

- `HANDLERS`에 `['trade', interpretTradeCommand]`를 `['burn', interpretIncinerateCommand]` 뒤에 둔다. 두 인자를 `toArgNameForm`(32자 절단·서수 1 생략)으로 접는다. 셋째 이후 인자·동사 값은 버린다(원본은 `str[1]`·`str[2]`만 읽는다). `모두`·냥 형식도 이름으로 보낸다(원본 `trade`에 전체 지목·금화 갈래가 없다).
- 토크나이저·동사 표·`argForms.ts`는 바꾸지 않는다.

### 3.7 표시 — `describeTradeEvent.ts`

| 이벤트 | 문구(줄 단위, `TRADE_TEXT`) |
|---|---|
| `item:traded` rewardName null | `thanksNoReward` 첫 줄 / `nothingToGive` |
| `item:traded` rewardName 있음 | `thanks` / `repay` / `gives` |
| `item:tradeObserved` | `observed(actor.name, traderName, itemName)` |

`describeEvent.ts`는 import 1줄 + 분기 2줄만 더한다(본문 739줄, 분리 파일 패턴).

### 3.8 공유 파일 자리·동결·줄 수

공유 파일 삽입 자리는 **태워·소각(incinerate) 항목 바로 뒤**다(같은 #343 아이템 명령 묶음). 병행 `user-finger-lookup`은 최근 항목(향상 `statUpgrade`) 뒤에 둘 가능성이 커서 자리가 떨어진다. 행 번호는 develop 0abe8435 실측이고 착수 때 다시 잰다.

| 파일 | 이 토픽 자리 |
|---|---|
| `packages/shared/src/protocol/commands.ts` | import `itemIncinerateCommandSchema`(:23) 뒤 1줄, union `itemIncinerateCommandSchema,`(:567) 뒤 주석 1 + 1줄 |
| `packages/shared/src/protocol/events.ts` | import `incinerateEvents`(:40) 뒤 1줄, union `itemIncinerateObservedEventSchema,`(:634) 뒤 주석 1 + 2줄 |
| `packages/shared/src/protocol/index.ts` | `} from './incinerateEvents.js'`(:222) 뒤 export 블록 둘 |
| `packages/shared/src/protocol/version.ts` | 이력 주석 69 문단 + `PROTOCOL_VERSION = 69` |
| `packages/server/src/ws/router.ts` | import `IncinerateHandlerDeps`(:51) 뒤 2줄, 필드 `incinerate?`(:181-182) 뒤 주석 1 + 1줄, 등록 `incinerate` 블록(:351-353) 뒤 3줄 |
| `packages/server/src/ws/commandRegistryDeps.ts` | import `assembleIncinerateDeps`(:9) 뒤 1줄, `incinerate:`(:113) 뒤 1줄 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | import `interpretIncinerateCommand`(:25) 뒤 1줄, `HANDLERS` `['burn', …]`(:59) 뒤 1행 |
| `packages/client/src/components/describeEvent.ts` | import `describeIncinerateEvent`(:162) 뒤 1줄, `incinerateText` 분기(:264-265) 뒤 2줄 |
| `packages/client/src/components/combatLogFilter.ts` | `'item:incinerateObserved': false,`(:152) 뒤 주석 1 + 2행 |
| `packages/client/src/transport/errorLifetime.ts` | `'item:incinerateObserved': false,`(:80) 뒤 주석 1 + 2행 |

**기존 테스트 파일 수정 예외** — 아래만 허용하고, 수정한 파일과 사유를 PR 본문에 적는다.
- 버전 숫자: `version.test.ts`(:5-6 이름·단언 2줄), `index.test.ts`(:97 숫자 1줄).
- 이벤트 타입 전수 표: `combatLogFilter.test.ts` `EXPECTED`(:119 뒤 2행)·`FIXTURES`(`'item:incinerateObserved'` 객체 :569-574 뒤 두 객체), `streamChannel.test.ts` `EXPECTED`(:81 뒤 2행 `'game'`), `errorLifetime.test.ts` 갱신 목록(`'item:incinerated',` :57 뒤 `'item:traded'` 1행)·비갱신 목록(`'item:incinerateObserved',` :166 뒤 `'item:tradeObserved'` 1행).
- 그 밖의 기존 테스트는 고치지 않는다.

**동결 파일(merge-base 대비 diff 0)**: `packages/shared/src/schema/**`(캐릭터·objects 스키마), `packages/shared/src/worldGraph.ts`, `packages/server/src/world/markCharacterDirty.ts`·`markCharacterDirty.test.ts`·`hexFlags.ts`·`roomTargetResolvers.ts`·`creatureFactory.ts`, `packages/server/src/repo/**`, `packages/server/src/save/**`, `packages/server/src/items/drop.ts`·`objectTemplate.ts`·`toOwnedObject.ts`·`inventoryOrder.ts`·`flagTransitions.ts`·`renameRemember.ts`·`taxonomy.ts`·`get*.ts`·`give.ts`·`incinerate.ts`, `packages/server/src/ws/liveWorldWiring.ts`·`liveWorldWiringBundle.ts`·`itemCommandDeps.ts`·`merchantDeps.ts`·`merchantGates.ts`·`giveDeps.ts`·`incinerateDeps.ts`·`observerBroadcast.ts`·`mongoSocketHarness.testutil.ts`·`wsTestClient.testutil.ts`, `packages/server/src/ws/handlers/itemHandlerCommon.ts`·`shopTrade.ts`·`merchantCommand.ts`·`give.ts`·`incinerate.ts`·`get.ts`, `packages/server/src/combat/**`, `packages/port/**`, `data/world/**`, `packages/client/src/commandLine/oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`argForms.ts`·`interpretGiveCommand.ts`, `packages/client/src/components/streamChannel.ts`·`describeStatusSheet.ts`·`EventLog.tsx`, `packages/client/src/transport/wsClient.ts`, `docs/specs/persistence.md`.

**기존 파일 줄 수 상한**(B = merge-base 줄 수, 아래는 develop 0abe8435 실측, 코드 상한 800):

| 파일 | B | 상한 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 767 | B + 3 |
| `packages/shared/src/protocol/events.ts` | 776 | B + 4 |
| `packages/shared/src/protocol/index.ts` | 429 | B + 16 |
| `packages/shared/src/protocol/version.ts` | 96 | B + 4 |
| `packages/shared/src/protocol/version.test.ts`·`index.test.ts` | 13·129 | B + 0 |
| `packages/server/src/ws/router.ts` | 559 | B + 7 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 143 | B + 2 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 174 | B + 2 |
| `packages/client/src/components/describeEvent.ts` | 739 | B + 3 |
| `packages/client/src/components/combatLogFilter.ts` | 201 | B + 3 |
| `packages/client/src/components/combatLogFilter.test.ts` | 667 | B + 16 |
| `packages/client/src/components/streamChannel.test.ts` | 332 | B + 2 |
| `packages/client/src/transport/errorLifetime.ts` | 284 | B + 3 |
| `packages/client/src/transport/errorLifetime.test.ts` | 248 | B + 2 |
| `docs/specs/transport-protocol.md` | 961 | B + 2 |
| `docs/specs/command-line-verbs.md` | 194 | B + 0 (#343 행 삭제) |
| `docs/specs/save-policy.md` | 328 | B + 1 |
| `docs/specs/items-equipment.md`·`item-give.md`·`item-burn-appraise.md` | 610·171·201 | 각 B + 0 (문장 정정) |
| `docs/glossary.md` | 173 | B + 1 |

800줄에 가까운 `commands.ts`(767)·`events.ts`(776)·`describeEvent.ts`(739)는 본문을 새 파일에 두고 등록 몇 줄만 더한다. 끝나도 770·780·742다. 새 파일은 테스트 파일 포함 모두 400줄 미만이다.

**병행 `user-finger-lookup`(#347 사용자정보)과 겹치는 지점**

| 파일 | 그 토픽(예상) | 이 토픽 | 처리 |
|---|---|---|---|
| `packages/shared/src/schema/character.ts`·`markCharacterDirty.test.ts` `EXPECTED_KEYS`·`docs/specs/persistence.md` | 마지막 접속 시각 선택 필드 + 키 1행 + 필드 행 | 건드리지 않음(동결) | 겹침 없음 |
| `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md` | 68 → 69 | 68 → 69 | **나중에 병합하는 쪽**이 develop을 병합한 뒤 70으로 재번호한다 — `transport-protocol.md` 상단 "직전 bump" 행은 맨 앞 단어만 "그 전 bump"로 바꾸고 새 행을 그 위에 더하며, `version.ts` 이력은 두 문단을 모두 남기고, `version.test.ts`는 이름·단언 2줄, `index.test.ts` 1줄 |
| `commands.ts`·`events.ts`·`index.ts`·`router.ts`·`commandRegistryDeps.ts`·`describeEvent.ts`·`combatLogFilter.ts`(.test)·`errorLifetime.ts`(.test)·`streamChannel.test.ts` | 새 명령·이벤트 등록 | 태워·소각 항목 뒤 | 자리가 떨어져 줄 충돌이 나지 않는다. 충돌하면 두 쪽을 모두 남긴다 |
| `interpretCommandLine.ts` | `pfinger` 행 | `['burn', …]` 뒤 `trade` 행 | 자리가 떨어져 있다 |
| `docs/specs/command-line-verbs.md` 남는 passthrough 표 | #347 행(:148)에서 `pfinger` 삭제 | #343 행(:147) 삭제 | **인접 줄** — 줄 충돌이 날 수 있다. 나중 병합 쪽이 두 삭제를 모두 반영하고, :153 "#347 가운데 … 남는다" 문장은 그 토픽 몫이다 |
| `docs/glossary.md` | 용어 행 가능 | `교환` 행 1줄(있을 때) | 충돌하면 두 행 모두 남긴다 |

### 3.9 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| T4 디버그 줄 | `flags[4]`와 비트 36·37·38을 플레이어에게 출력(:697) | 출력하지 않는다 — 개발 잔재이고 내부 flag 값을 노출한다 |
| 목록 구성(§1.1.2) | 쓰기 색인 `i`·읽기 색인 압축 → 빈칸 뒤·중복이 있으면 정의되지 않은 동작 | "칸 i 일치 → 보상 칸 i+5", 앞 칸과 같은 번호는 건너뜀. 실데이터(배치된 몬스터)에서는 결과가 같다 |
| T11 보상 템플릿 없음 | 출력·상태 변화 없음 | 로그 + `error{internal}`, 상태 불변. 배치된 몬스터에서는 도달하지 않는다(§1.1.3) |
| T12~T14 임무 보상 | 완수면 거부, 아니면 Q_SET·경험치·add_prof | 보상 `questnum > 0`이면 "아직 교환할 수 없는 물건입니다."로 거부, 상태 불변(D3) |
| 임무 판정 부호 | `questnum != 0` | `> 0`(포트 관례). 음수 템플릿 0건 |
| 첫 별칭 비교 | `key[0]` 원문 `strcmp`(빈 문자열 포함) | 위생 처리한 `keys[0] ?? ''`. 빈 첫 슬롯을 버리는 리더 때문에 둘째 별칭끼리 비교될 수 있으나 같은 템플릿 출신이면 양쪽이 같다 |
| 서수 0·100 이상 | `find_*` 실패 문구 | 클라이언트가 같은 문구로 로컬 거부. 아이템 서수가 범위 밖이면 T4(MTRADE) 판정보다 먼저 거부된다(줘 선례) |
| 인자 절단 | 20바이트 | 32자(UTF-16) |
| 즉시 저장 | 없음(다음 저장 시점) | write-behind(§3.5 6단계, D6) |
| 줄바꿈·색 | 각 줄 `\n` | 줄 단위 이벤트 문구, 색 없음 |

### 3.10 테스트 계획

**원본 줄 번호 대조 표**(`items/trade.test.ts`, `it.each`, 행 이름에 `// command10.c:<줄>`. 핸들러 테스트 `ws/handlers/trade.test.ts`는 같은 표에서 응답·마킹을 단언한다):

| 행 | 원본 | 입력·상태 | 기대 |
|---|---|---|---|
| T3 | :687-693 | 몬스터 없음 / 같은 이름 사람만 있음 / MINVIS + PDINVI 없음 | `notHere` |
| T4 | :695-699 | MTRADE 없는 몬스터, 아이템도 없음 | `notTrader` — T5보다 먼저, 디버그 줄 없음 |
| T5 | :701-707 | 착용 중 아이템만 일치 / OINVIS + PDINVI 없음 | `notCarried` |
| T6 | :709-712 | ONAMED 아이템(원하는 아이템과 이름 같음) | `named` — T7보다 먼저 |
| T7 | :714-731 | `carry` 전부 0 / 음수만 / `carry` 키 부재 | `noStock` |
| T8 | :733-741 | 원하는 칸 [템플릿 없음, A] + A 보유 / 이름 같고 첫 별칭 다름 / 첫 별칭 같고 이름 다름 / 다른 템플릿 번호지만 이름·첫 별칭 같음 | 칸 1 일치 / 불일치 / 불일치 / 일치 |
| T9 | :743-744 | 불일치 / `shotscur` = `trunc(shotsmax/10)`(10/100) / 11/100 / 0/0 비MISC / 0/0 MISC | `notWanted` / `notWanted` / 통과 / `notWanted` / 통과 |
| T10 | :746-755 | 짝 칸 0 | 내놓은 아이템만 사라짐, `item:traded{rewardName:null}`, 관찰 1건 |
| T11 | :756 | 짝 템플릿 없음 | `error{internal}`, 로그 1건, 상태·마킹 0 |
| T12 자리 | :758-761 | 보상 `questnum` 5 | `questReward`, 상태·마킹 0 |
| T13 | :762-772 | 정상 | `[inventory:removed, inventory:added, item:traded{rewardName}]`, 관찰 `item:tradeObserved{itemName: 내놓은}` |
| 중복 칸 | §1.1.2 | `carry` [A, A, B, 0, 0, R1, R2, R3, …] + B 보유 | 보상 R3(칸 2 + 5) |

**경계**: 서수 1·99, `carry` 길이 10 미만(누락 칸 0 취급), 원하는 칸 5개 모두 사용, 같은 아이템 두 개 중 서수 2 지목, 보상 삽입 위치(`insertByInventoryOrder`), 내놓은 아이템이 내용물 있는 컨테이너(툼스톤 1건으로 함께 사라짐).

**fast-check property**:
- 아이템 보존(`items/trade.property.test.ts`·`ws/handlers/trade.property.test.ts`): 임의 소지품·`carry`·템플릿·지목에 대해 거부면 소지품 참조 동일·register 0·마킹 0, 성공이면 새 소지품 = 이전 − 내놓은 1건 + (보상 0|1건), 다른 항목 참조 동일, `_id` 중복 없음, 보상 `_id`는 `newObjectId` 값.
- 마킹 순서: 성공이면 `markObjectDirty(보상)` 최대 1회가 `markObjectDeleted(내놓은)` 1회보다 앞, 캐릭터 마킹 0회. `markObjectDirty` 문서 = register된 소지품의 보상 문서.
- `findTradeSlot`: 중복·빈칸 없는 임의 `carry`에서 원본 알고리즘 직역(테스트 안 참조 구현)과 결과가 같다.
- 입력란: 동사가 `교환`인 임의 줄(임의 유니코드·공백·서수 섞음)은 로컬 거부이거나 `clientCommandSchema`를 통과하는 `item:trade`다 — `bad_payload` 없음.

**마킹 순서**(`ws/handlers/tradeMarkOrder.test.ts`, 실 `DirtyTracker`): 앞 명령이 같은 키를 대기시켜도 보상 upsert → 내놓은 툼스톤 순서(꼬리 이동). 보상 없는 T10은 툼스톤 1건.

**deps·라우터**: `tradeDeps.test.ts`(참조 그대로 싣기), `router.trade.test.ts`(묶음이 있을 때만 `item:trade` 등록).

**스키마**: `tradeCommands.test.ts`·`tradeEvents.test.ts`·`tradeWire.test.ts` — strict, 여분 키 거부, 이름 길이·서수 범위, `rewardName` null 허용, `TRADE_TEXT` 원문 대조.

**실소켓 통합**(`ws/tradeLiveWorld.integration.test.ts`, `buildMongoSocketApp`의 `rooms`·`objectTemplates` 인자 — 하네스 동결, `classChangeLiveWorld.integration.test.ts`·`forgeLiveWorld.integration.test.ts` 선례): 방에 MTRADE 몬스터 '허준'(`carry` [원하는 A, 원하는 B, 0, 0, 0, 보상 R, 0, …]), 임무 보상 몬스터 '선녀'(원하는 C → 보상 Q, `questnum` 5), MTRADE 없는 '문지기'를 둔다. ① A·B 접속, A가 아이템 A를 '허준'에게 교환 → A 응답 세 이벤트, B가 `item:tradeObserved` 1건. ② 아이템 B 교환 → `rewardName: null`. ③ C를 '선녀'에게 → `questReward`, 소지품 불변. ④ '문지기' → `notTrader`. ⑤ A 연결을 닫고 objects 컬렉션: 내놓은 A·B 문서 없음, R 문서 owner = A, C 문서 그대로 → 재접속 소지품이 같다.

**입력란·표시**: `interpretTradeCommand.test.ts`(인자 0·1·2·3개, 서수 범위 밖 두 종, 순서), `describeTradeEvent.test.ts`(세 갈래 문구가 `TRADE_TEXT`와 같음).

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위 | 원본 `교환` 한 명령. 임무 체계(비트·경험치·숙련·줍기·대화·정보 줄)는 범위 밖 | #343 마지막 갈래. 임무는 다섯 경로를 함께 바꾸는 별개 단위다(§1.1.4) |
| D2 데이터 출처 | 몬스터 `CreatureInstance.carry`(0~4 원하는 칸, 5~9 보상 칸)와 부팅 때 로드한 `ObjectTemplateIndex`. 변환기·`data/world` 변경 없음 | 이미 변환돼 있다(§1.1.3). 몬스터 상점·대장간이 같은 인덱스를 쓴다 |
| D3 임무 비트 | 캐릭터 스키마에 임무 필드를 더하지 않는다. 보상 템플릿 `questnum > 0`이면 T12 자리에서 포트 전용 문구 "아직 교환할 수 없는 물건입니다."로 거부하고 상태를 바꾸지 않는다. 임무 체계는 새 후속 이슈로 넘긴다(PR 때 생성, §6 Q1) | 교환만 비트를 쓰면 줍기(#222 D5 `not-yet`)와 갈라지고, `add_prof`는 숙련·영역 저장 필드가 없어 옮길 수 없다. 보상을 임무 없이 주면 원본이 한 번만 주는 임무 아이템(606·607은 서로 배타)을 무한히 얻는다. 거부는 되돌리기 쉽고 영향은 배치된 몬스터 4종(§1.1.3)이다. 선택 필드 추가 선례(v8 유지 여섯 번)는 임무 체계 토픽이 그대로 쓸 수 있다 |
| D4 판정 순서·문구 | T1~T13 원문 그대로. 조사 코드는 병기(`과(와)`·`은(는)`·`이(가)`), 원문 고정 조사(`%M가`·`%i를`·`%i로`)는 그대로, 사람 `%M`은 `이름님`. `"갖고있지"`·`"하고싶습니다"`·`"줄게"` 띄어쓰기 원문 | 완료 기준이 원본 판정·문구다. `merchantGates.ts`·줘 D4 선례 |
| D5 일치 칸 정의 | 칸 0..4 순서, 양수·앞 칸과 다른 번호·템플릿 있음, 이름과 첫 별칭 일치인 첫 칸 i → 보상 칸 i+5 | 원본의 의도(빈칸·중복 없는 경우의 결과)를 정의된 동작으로 옮긴다. 결함 경로는 배치 데이터에 없다 |
| D6 영속·원자성 | 한 동기 블록에서 register 1회 → `markObjectDirty(보상)` → `markObjectDeleted(내놓은)`(꼬리 이동). 캐릭터 마킹 없음. 보상 문서는 register 전에 `toOwnedObject`로 검증 | save-policy #224 D8 "더하는 쪽 먼저" — 두 write 사이 중단은 내놓은 아이템이 남는 복제 창(1건)이고 소실 창은 없다. 소지품은 `object.owner`에서 파생돼 캐릭터 문서가 바뀌지 않는다. 검증 실패가 상태를 바꾸지 않게 `applyBuy` 선례를 따른다 |
| D7 T11 처리 | 보상 템플릿이 없으면 로그 + `error{internal}`, 상태 불변 | 원본 무응답은 클라이언트가 응답을 기다리게 한다. 데이터 오류라 forge의 템플릿 없음 처리와 같게 둔다. 배치 몬스터에서는 도달하지 않는다 |
| D8 와이어 | 명령 `item:trade{target, ordinal?, trader, traderOrdinal?, id?}`, 이벤트 `item:traded{traderName, itemName, rewardName|null}`·`item:tradeObserved{actor, traderName, itemName}` | 줘(`item:give`)와 같은 두 지목 형태. 본인 결과·관찰 분리는 태워·몬스터 상점 선례. `rewardName` null로 T10·T13을 한 이벤트로 가른다 |
| D9 deps | 새 `tradeDeps.ts`의 `assembleTradeDeps(castDeps, itemDeps, objectTemplates)`, 라우터 `trade?` 묶음, `commandRegistryDeps.ts` 1줄 | 몬스터 상점 조립 선례. 필요한 seam이 모두 있어 `liveWorldWiring.ts`·`itemCommandDeps.ts`를 고치지 않는다 |
| D10 은신·무게·개수 | 판정하지 않는다 | 원본 `trade`·`add_obj_crt`에 없다. 대장간(#345)도 같은 이유로 두지 않았다 |
| D11 프로토콜 번호 | 68 → 69. 병합 직전 develop + 1, 앞서면 다시 매긴다. `version.ts` 이력 문단, `transport-protocol.md` 상단 새 "직전 bump" 행(기존 행 맨 앞 단어를 "그 전 bump"로), `version.test.ts` 이름·단언 2줄, `index.test.ts` 1줄 | 판별 union variant 셋이 구버전 거부를 만든다. 병행 `user-finger-lookup`도 69라 나중 병합 쪽이 70으로 재번호한다(#383·#385·#390 규칙) |
| D12 입력란 | `HANDLERS` `trade` 행, 인자 부족·서수 범위 밖만 로컬 거부(몬스터 서수 먼저), `모두`·냥은 이름 | 줘 D12 선례. 원본 순서상 T3이 T5보다 먼저다 |
| D13 관찰 | 본인 제외 `item:tradeObserved`, 투명 행위자를 못 보는 관찰자는 건너뛴다. `world:room`을 보내지 않는다 | 원본 `broadcast_rom(fd, …)`. #259 D1·태워 선례. 바닥·몬스터 목록이 바뀌지 않는다 |
| D14 공유 파일 자리 | 태워·소각 항목 바로 뒤 | 같은 #343 묶음이고, 병행 토픽의 예상 자리(향상 뒤)와 떨어져 줄 충돌을 줄인다 |
| D15 기준 문서 | 새 `docs/specs/item-trade.md`(개요·원본 판정 표·서버 흐름·마킹 순서·와이어·입력란·표시·알려진 차이·범위 밖·유효한 결정). `command-line-verbs.md` 남는 표 #343 행 삭제, `save-policy.md` 마킹 순서 표 1행, `items-equipment.md:605` "거래는 보류" → 링크, `item-give.md`·`item-burn-appraise.md` 범위 밖 문장의 교환 → 링크, `transport-protocol.md` 번호 행, glossary `교환` 1행 | 줘·태워가 갈래별 기준 문서를 가진 선례 |
| D16 골든 fixture | 두지 않는다 | 새 수식이 없다 — 원본 줄 번호 표·보존 property·마킹 순서·실소켓 통합으로 고정한다(줘 D18 선례) |
| D17 Closes | PR 본문에 `Closes #343`, `Refs #206`. 임무 체계 후속 이슈를 새로 만들어 링크한다. #343 진행 표 3행을 완료로 고친다 | 네 동사가 모두 원본 판정·문구와 대조 표 테스트를 갖춘다. 남는 임무 갈래는 #343 밖 체계(줍기 #222 D5와 같은 공백)라 새 이슈가 추적한다. #369는 별도 이슈로 열려 있다. #206은 에픽이라 Refs |

## 5. Non-goals

- 임무 체계 전체: 캐릭터 임무 비트 필드, `quest_exp` 표, `add_prof`(무기 숙련·마법 영역 저장), 줍기 임무 갈래(#222 D5 해제), 대화 행동 4, 정보 화면 임무 줄. → 새 후속 이슈.
- 같은 파일의 몬스터 상점 선택·구입(이미 이식, `shop-commands.md`), 사람끼리의 교환(원본에 없다).
- 몬스터 소지품에 내놓은 아이템 넣기(원본이 주석 처리했다), 교환 횟수 제한·몬스터 재고.
- 변환기·월드 데이터 수정(410·494의 템플릿 누락 포함).
- 새 화면·행동 막대 버튼·확인 대화, 색.
- 캐릭터 스키마·`persistence.md` 변경.

## 6. Open Questions

모두 결정으로 닫았다.

| # | 질문 | 결정 | 근거 |
|---|---|---|---|
| Q1 | 임무 비트를 선택 필드(예: 완료 임무 번호 배열)로 더해 교환에서 쓸지, 범위에서 뺄지 | 뺀다. 임무 보상 교환은 포트 전용 문구로 거부(D3) | 비트를 쓰는 경로가 다섯이고 `add_prof`의 저장 대상이 없다. 교환만 이식하면 줍기와 비대칭이 생긴다. 영향은 배치 몬스터 4종이다 |
| Q2 | 임무 보상을 임무 처리 없이 그냥 줄지 | 주지 않는다(D3) | 원본은 완수 뒤 다시 주지 않고(T12) 606·607은 서로 배타다. 그냥 주면 반복 획득이 열려 나중에 임무 체계를 붙일 때 되돌릴 수 없다 |
| Q3 | 원본 목록 구성 결함을 재현할지 | 의도된 동작으로 정의(D5) | 결함은 초기화하지 않은 스택 읽기라 재현 대상이 없다. 배치 데이터에서는 결과가 같다 |
| Q4 | 변환기 확장이 필요한가 | 필요 없다(D2) | `carry`·`questnum`·`shots*`·`keys`가 이미 인스턴스와 템플릿에 있다 |
| Q5 | 영속 순서 | 보상 upsert → 내놓은 툼스톤(D6) | save-policy #224 D8. 소실 창이 없다 |
| Q6 | T11 무응답을 재현할지 | `error{internal}`(D7) | 무응답은 와이어 요청에 응답이 없는 상태를 만든다. 실데이터에서 도달하지 않는다 |
| Q7 | `Closes #343`이 맞는가 | 맞다(D17) | 네 동사 이식 완료. 임무 갈래는 별도 체계로 새 이슈가 추적한다 |
| Q8 | 병행 `user-finger-lookup`과 번호·파일 충돌 | 나중 병합 쪽 재번호, 삽입 자리 분리(D11·D14, §3.8) | 지난 토픽들의 재번호 규칙 |

## 7. Related Documents

- `docs/specs/item-give.md`·`docs/specs/item-burn-appraise.md` — #343 앞 갈래 기준 문서(판정 표·마킹 순서·와이어 형식)
- `docs/specs/shop-commands.md` — 몬스터 상점(`carry`·`ObjectTemplateIndex`·`applyBuy`)
- `docs/specs/smithy-forge.md` — 템플릿으로 새 아이템 만들기·무게 검사 없음 선례
- `docs/specs/items-equipment.md` — 줍기 임무 `not-yet`(#222 D5), 소지품 이동·텍스트 입력
- `docs/specs/save-policy.md` — #224 D8 마킹 순서 표
- `docs/specs/info-commands.md` — 정보 화면 임무 줄(H-D5)
- `docs/specs/transport-protocol.md` — `PROTOCOL_VERSION` 이력
- `docs/specs/command-line-verbs.md` — 남는 passthrough 표
- 이전 토픽 스펙: `git show 726a040c:docs/topics/stat-upgrade-purchase/spec.md`
- 원본: `legacy/muhan/src/command10.c:664-790`(`trade`)·`:376-396`(`add_prof`), `command2.c:770-805`(줍기 임무), `command8.c:960-1005`(대화 행동 4), `command4.c:378-380`(정보 임무 줄), `mtype.h:131·448·523·574-576`, `mstruct.h:132·198`, `global.c:110-`(`quest_exp`), `io.c:604-690`(`print`·조사), `misc.c:128-146`(`crt_str`)
- 이슈: #343, #206, #222(D5), #369, 병행 #347(`user-finger-lookup`)
