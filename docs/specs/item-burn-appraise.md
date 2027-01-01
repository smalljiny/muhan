# 태워·소각·감정 — 아이템 소각과 도둑 감정 (item-burn-appraise)

입력란 `<물건> [n] 태워`·`<물건> [n] 소각`과 `<물건> [n] 감정`을 원본 `burn`(`legacy/muhan/src/command2.c:1692-1754`)과 `info_obj`(`legacy/muhan/src/command3.c:958-1045`)의 판정 순서·문구대로 처리하는 기준 문서(#343 일부). 태워는 본인 미착용 소지품 하나를 없애고 금화 4냥·경험치 1(행운이면 금화 +100000·경험치 +10 추가)을 주며 2초 대기를 건다. 감정은 도둑(또는 class ≥ INVINCIBLE)이 자기 미착용 소지품 하나의 이름·사용 횟수·종류·타격치/방어력·특성을 본다. `줘`는 [`item-give.md`](item-give.md), `교환`은 [`item-trade.md`](item-trade.md)가 기준이다.

## 개요

| 구성 요소 | 위치 |
|---|---|
| 와이어 명령 `item:incinerate` | `packages/shared/src/protocol/incinerateCommands.ts` |
| 와이어 이벤트 `item:incinerated`·`item:incinerateObserved` | `packages/shared/src/protocol/incinerateEvents.ts` |
| 감정 결과 `appraiseResultSchema`·`appraiseTraitSchema` | `packages/shared/src/protocol/appraiseEvents.ts`(유니온 등록은 `infoEvents.ts`) |
| 비트 상수 `ONOBUN`(48, `mtype.h:524`) | `packages/server/src/items/flags.ts` |
| 태워 순수 판정 `INCINERATE_TEXT`·`judgeIncinerate`·`rollJackpot`·`applyIncinerateReward` | `packages/server/src/items/incinerate.ts` |
| 감정 순수 판정 `APPRAISE_MESSAGES`·`isAppraiser`·`judgeAppraise`, 상점 품목의 종류 `itemKind` | `packages/server/src/info/appraise.ts` |
| deps 조립 `assembleIncinerateDeps(castDeps, itemDeps)` | `packages/server/src/ws/incinerateDeps.ts` |
| 태워 핸들러 `createIncinerateHandler` | `packages/server/src/ws/handlers/incinerate.ts` |
| 감정 핸들러 `runAppraise(scene, command)` | `packages/server/src/ws/handlers/infoAppraise.ts`(`infoCommand.ts` switch가 위임) |
| 등록 | `router.ts`의 `incinerate?` 묶음(있을 때만 `item:incinerate` 등록), `commandRegistryDeps.ts`의 조립 1줄 |
| 입력란 해석 — 태워 `interpretIncinerateCommand`·`INCINERATE_LOCAL_REJECT` | `packages/client/src/commandLine/interpretIncinerateCommand.ts` |
| 입력란 해석 — 감정 `info_obj`·`APPRAISE_NOT_CARRIED` | `packages/client/src/commandLine/interpretInfoCommand.ts` |
| 표시 문구 `describeIncinerateEvent`·`describeAppraise`, 상점 품목 표도 쓰는 종류의 이름 표 `ITEM_KIND_NAMES` | `packages/client/src/components/describeIncinerateEvent.ts`·`describeAppraise.ts` |

## 원본 판정 표

### 태워 — `burn`(command2.c:1692-1754)

| # | 단계 | 줄 | 원문(거부·결과) |
|---|---|---|---|
| 1 | 인자 없음(`cmnd->num < 2`) | :1703-1706 | "무엇을 태우시려구요?"(클라이언트 로컬 거부) |
| 2 | 대기 `ply_burn_time[fd] > t` → `please_wait(남은 초)` | :1707-1711 | "1초만 기다리세요." / "%d초동안 기다리세요."(`misc.c:734-742`) |
| 3 | 은신 해제 — 2 통과 뒤, 아이템이 없어도 풀린다 | :1714 | — |
| 4 | 미착용 소지품에서 못 찾음(OINVIS는 PDINVI만) | :1717-1723 | "당신은 그런것을 갖고 있지 않습니다." |
| 5 | `ONOBUN` — class 무관(DM도 막힌다) | :1724-1727 | "소각할수 없는 아이템입니다." |
| 6 | `questnum && class < SUB_DM && shotscur > 0` | :1729-1732 | "임무 아이템은 태우지 못합니다." |
| 7 | `ONEWEV && class < SUB_DM && shotscur > 0` | :1733-1736 | "이벤트 아이템은 소각할수 없습니다." |
| 8 | 소각 → 본인·방 문구 → 내용물째 해제 | :1737-1741 | §표시 문구 |
| 9 | `gold += 4; experience += 1` | :1742-1744 | "당신은 약간의 상금과 경험을 받았습니다." |
| 10 | 행운 `((time(0) + mrand(1,100)) % 250) == 9` → 금화 +100000·경험치 +10 | :1745-1750 | §표시 문구 |
| 11 | 대기 기록 `t + 2` — 성공했을 때만 | :1751 | — |

- 내용물 검사가 없다. 임무·이벤트 아이템이 든 컨테이너도 태워지고 내용물이 함께 사라진다(`give`와 다르다).
- 임무·이벤트 게이트는 `shotscur > 0`일 때만 막는다. 충전이 0 이하인 임무·이벤트 아이템은 누구나 태운다. 문턱은 SUB_DM(11)이다. `questnum`은 0이 아니면 임무로 본다(음수 포함).
- 행운은 균등 1/250이 아니다. `t mod 250`이 `159..249` 또는 `0..8`인 초에는 1/100, 나머지 150초에는 0이다.
- 문구 원문 표 `INCINERATE_TEXT`의 주석 줄 번호는 실제 `print` 줄(:1704·:1721·:1725·:1730·:1734)이다.

### 감정 — `info_obj`(command3.c:958-1045)

| # | 단계 | 줄 | 원문(거부·출력) |
|---|---|---|---|
| 1 | `class != THIEF(8) && class < INVINCIBLE(9)` — 인자 검사보다 먼저 | :970-973 | "도둑만 물건을 감정할수 있습니다." |
| 2 | 인자 없음 | :975-978 | "무엇을 감정하실려구요?" |
| 3 | 미착용 소지품에서 못 찾음 | :981-987 | "당신은 그런것을 갖고 있지 않습니다."(붙여 씀 — 비교의 "그런 것을"과 다르다) |
| 4 | 이름 | :990 | "이름: %s" |
| 5 | 사용회수 | :993 | "사용회수 %d"(콜론 없음) |
| 6a | 무기(type 0..4) | :995-1011 | "종류: {도·검·봉·창·궁} 무기." / "타격치: %d면%d굴림 더하기 %d" + 보정 ≠ 0이면 " (+%d)" |
| 6b | 그 밖 | :1013-1026 | "종류: " + 방어구(다음 줄 "방어력: %2.2d")·약·주문서·주문걸린 물건·담는 종류·열쇠·광원·모르겠음. MONEY(10)·CONTAINER2(14)는 이름 없이 "종류: " |
| 7 | 특성 | :1028-1043 | "특성 : " + ONOMAG·OGOODO·OEVILO·OENCHA·ONOMAL·ONOFEM 순 항목을 ", "로 잇고 끝 ".", 없으면 "특성 : 특성 없음." |

은신 해제·관찰자 문구·대기·상태 변경이 없는 순수 조회다.

## 서버 흐름

### deps

`assembleIncinerateDeps(castDeps, itemDeps)`는 시전 deps의 `rng`·`wallClockSec`, 아이템 명령 deps의 `liveRegistry`·`resolveRoom`·`now`·`logger`·`resolveCharacterName`·`resolveActorFlags`·`sendToRoom`·`releaseStealth`·`markCharacterDirty`·`markObjectDeleted`를 참조 그대로 싣고, 대기 저장소 `cooldowns = createHideCooldowns()`만 조립마다 새로 만든다(D7). `wallClockSec`는 `castWiring.ts`의 `systemWallClockSec`(`Math.floor(Date.now() / 1000)`, 정수 epoch 초)다.

### `item:incinerate`(`handlers/incinerate.ts`)

거부는 원문 `error{rule_rejected, correlationId: id}` 1건이고 2단계(은신 해제) 밖의 상태를 바꾸지 않는다.

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | `now = deps.now()` → `resolveLiveScope`(라이브·방 없으면 `error{internal}`) | — |
| 1 | `cooldowns.remaining(actor, now) > 0` → `pleaseWaitMessage(남은 초)` | :1707-1711 |
| 2 | `current = releaseStealth(actor) ?? live` — 이후 단계는 이 엔트리를 쓴다 | :1714 |
| 3 | `composeCharacterFlags` → `resolveUnwornTarget(inventory, {kind:'name', query, ordinal?}, flags)` 없음 → 미소지 문구 | :1717-1723 |
| 4 | `judgeIncinerate({object, actorClass})` — ONOBUN → 임무 → 이벤트 | :1724-1736 |
| 5 | `jackpot = rollJackpot(deps.wallClockSec(), deps.rng)` — 성공 경로에서만, 굴림 1회 | :1745 |
| 6 | `applyIncinerateReward(character, jackpot)`(상한 포화 D8) → 스탯 이벤트를 상태 변경 전에 만든다 | :1742-1750 |
| 7 | 한 동기 블록: `register({...current, character, inventory: withoutObject})` → `markCharacterDirty` → `markObjectDeleted(_id)` → `cooldowns.consume(actor, now, 2)` | :1737·:1741·:1751 |
| 8 | 관찰자 `item:incinerateObserved{actor, itemName, jackpot}` — `actorObservedFor`로 본인 제외·투명 행위자를 못 보는 관찰자 건너뜀. 전송은 격리(`isolateCall`)하고, 행위자 이름이 해석되지 않으면 생략한다(`sendItemObservers` 관례) | :1739-1740·:1747 |
| 9 | 본인 반환 `[inventory:removed{ids:[_id]}, item:incinerated{itemName, jackpot}, character:stats]` | :1738·:1744·:1746 |

- 내용물은 소유 문서에 내장된다 — 툼스톤 한 건이 원본 `free_obj`처럼 내용물까지 지운다. `inventory:removed.ids`는 최상위 `_id` 하나다.
- `world:room`은 보내지 않는다(바닥·점유자 목록이 바뀌지 않는다. 은신 해제의 `revealed`는 해제 헬퍼가 보낸다).

### `info:query{action:'appraise'}`(`handlers/infoAppraise.ts`)

| 단계 | 동작 | 원본 |
|---|---|---|
| 1 | `!isAppraiser(class)` → "도둑만 물건을 감정할수 있습니다." | :970-973 |
| 2 | `target === ''` → "무엇을 감정하실려구요?" | :975-978 |
| 3 | `composeCharacterFlags` → `resolveUnwornObject(inventory, target, flags, ordinal)` 없음 → 미소지 문구 | :981-987 |
| 4 | `judgeAppraise(pair)` → 본인에게 `info:result{action:'appraise'}` 1건 | :990-1043 |

`judgeAppraise`는 쌍의 `template`(인스턴스 변환 — 이름·type·주사위·armor·flags는 인스턴스 값)과 `instance.shotscur`를 읽는다. type 0..4는 `weapon`(sharp·thrust·blunt·pole·missile), 5..9는 armor·potion·scroll·wand·container, 10·14와 그 밖의 type은 `none`, 11..13은 key·light·misc다. `dice`는 무기일 때만, `armor`는 방어구일 때만 싣는다. 상점의 품목(`shop:list`)도 같은 type 표로 종류를 정한다. `itemKind(type)`은 무기면 `weaponClass`, 그 밖은 `category`의 값을 주고, `misc`와 `none`은 `null`이다([`shop-commands.md`](shop-commands.md)).

## 마킹 순서

태워는 상점 팔아와 같은 "캐릭터 먼저, 툼스톤 나중"이다(D6, [`save-policy.md`](save-policy.md) 마킹 순서 표).

`register` → `markCharacterDirty(보상 문서)` → `markObjectDeleted(_id)`. 은신 해제 마킹은 그 앞(해제 헬퍼)이다. 내용물은 따로 마킹하지 않는다. 앞 명령이 같은 objects 키를 대기시켜도 툼스톤은 꼬리로 간다. 중단 시 창은 "보상은 저장, 아이템은 남음"(복제 쪽)이다. 회귀 테스트는 `ws/handlers/incinerateMarkOrder.test.ts`다.

감정은 마킹이 없다.

## 와이어

태워(`item:incinerate`와 결과 이벤트)는 이 절이 기준이고, 감정의 `info:query`·`info:result` 공통 계약은 [`protocol-commands.md`](protocol-commands.md)·[`protocol-events.md`](protocol-events.md)가 기준이다. 이 토픽이 `PROTOCOL_VERSION`을 57 → 58로 올렸다(병합 직전 develop 값 + 1, 앞서면 다시 매긴다 — D14).

```
item:incinerate { target: string(1..32), ordinal?: int(1..99), id?: string }   // strict, 이름 지목만
item:incinerated { itemName: string(1..), jackpot: boolean }                    // 본인
item:incinerateObserved { actor: OccupantRef, itemName: string(1..), jackpot: boolean }   // 같은 방 관찰자

info:query { action: 'appraise', target: string(max 32), ordinal?: int(1..99), id?: string }   // 빈 target 허용
info:result { action: 'appraise', item, shotscur: int,
              category: 'weapon'|'armor'|'potion'|'scroll'|'wand'|'container'|'key'|'light'|'misc'|'none',
              weaponClass: 'sharp'|'thrust'|'blunt'|'pole'|'missile'|null,   // weapon일 때만
              dice: { sdice, ndice, pdice, adjustment }|null,                // weapon일 때만
              armor: int|null,                                               // armor일 때만
              traits: ('noMage'|'goodOnly'|'evilOnly'|'enchanted'|'noMale'|'noFemale')[≤6] }   // 원본 순서, 중복 없음
```

- 결과는 상태 이벤트라 correlationId를 싣지 않는다. 거부는 `error{rule_rejected, 원문, correlationId: id}`다.
- `item:incinerated`는 transient 오류를 해제하고 `item:incinerateObserved`는 해제하지 않는다. 둘 다 전투 탭 대상이 아니다. 감정 결과는 기존 `info:result` 분류를 쓴다.
- 기존 `item:burned`(착용·무장 게이트가 아이템을 태운 결과)는 바꾸지 않았다(D3).

## 입력란 해석

동사 표(`oracleVerbTable.ts`)의 `태워`·`소각` → `burn`, `감정` → `info_obj`가 `interpretCommandLine`의 HANDLERS로 이어진다. 두 동사 모두 첫 인자만 `toArgNameForm`(32자 절단·서수 1 생략)으로 접고 둘째 이후 인자는 버린다. `모두`·`모든X`는 이름으로 그대로 보낸다(원본에 전체 지목이 없다).

| 입력 | 결과 | 원본 |
|---|---|---|
| `태워`·`소각`(인자 없음) | 로컬 거부 "무엇을 태우시려구요?" | c2:1704 |
| `사과 0 태워`(서수 1..99 밖) | 로컬 거부 "당신은 그런것을 갖고 있지 않습니다." | c2:1721 |
| `사과 태워`·`사과 2 소각` | `item:incinerate{target, ordinal?}` | — |
| `감정`(인자 없음) | `info:query{action:'appraise', target:''}` — 서버가 직업 검사 뒤 판정 | c3:970-978 |
| `칼 0 감정`(서수 밖) | 로컬 거부 `APPRAISE_NOT_CARRIED` "당신은 그런것을 갖고 있지 않습니다." | c3:985 |
| `칼 감정`·`칼 2 감정` | `info:query{action:'appraise', target, ordinal?}` | — |

감정 로컬 거부 문구는 `INFO_LOCAL_REJECT` 표가 아니라 별도 상수 `APPRAISE_NOT_CARRIED`다 — 기존 테스트가 그 표 전체를 고정하고, 비교 문구("그런 것을")와 원문도 다르다.

## 표시 문구

| 이벤트 | 문구 |
|---|---|
| `item:incinerated` | `당신은 <물건>을/를 태웠습니다. 당신은 약간의 상금과 경험을 받았습니다.` + 행운이면 ` 신이 당신의 정성이 갸륵해서 경험치와 돈벼락을 내립니다.` |
| `item:incinerateObserved` | `<이름>님이 <물건>을/를 태웠습니다.` + 행운이면 ` 신이 <이름>님에게 경험치와 돈벼락을 내립니다.` |
| `info:result{appraise}` | 아래 줄을 `\n`으로 이은 한 행(`info:result` pre-wrap) |

```
이름: <item>
사용회수 <shotscur>
종류: <도|검|봉|창|궁> 무기.                                   ← weapon
타격치: <sdice>면<ndice>굴림 더하기 <pdice>[ (+<adjustment>)]  ← weapon, 보정 ≠ 0일 때만
종류: 방어구 / 방어력: <%2.2d>                                  ← armor (5 → 05, 0 → 00, -5 → -05)
종류: <약|주문서|주문걸린 물건|담는 종류|열쇠|광원|모르겠음|>    ← 그 밖, none은 "종류: "(끝 공백 보존)
특성 : <항목, 항목>. | 특성 : 특성 없음.
```

태워 문구는 원본의 `\n` 구분 대신 한 행에 공백으로 잇는다(두 이벤트는 `GameLogRow.tsx`의 pre-wrap 대상이 아니다). 음수 보정은 원본처럼 `(+-3)`이 된다.

## 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 대기 저장 단위 | fd 슬롯 — 같은 fd의 다음 접속자에게 남는다 | 캐릭터 id별 비영속 저장소. 세션 종료에도 지우지 않는다(최대 2초, D7) |
| 대기·행운 시계 | `time(0)` 하나 | 대기는 월드 틱 `now`, 행운은 벽시계 `wallClockSec`(D5·D7) |
| 즉시 반영 | 라이브 구조체 직접 변경, 주기 저장 | write-behind, 캐릭터 먼저·툼스톤 나중(D6) |
| 금화·경험치 넘침 | 검사 없음 | `Number.MAX_SAFE_INTEGER`에서 포화(D8) |
| 투명 행위자 관찰 | 못 보는 사람에게 `누군가` | 투명 행위자를 못 보는 관찰자는 건너뛴다 |
| 태워 문구 줄바꿈 | 문구마다 `\n` | 한 행에 공백으로 잇는다 |
| 서수 0·100 이상 | 대기·은신 해제(태워)·직업 검사(감정) 뒤 미소지 문구 | 클라이언트가 같은 문구로 로컬 거부해 그 단계를 건너뛴다 |
| 인자 절단 | `str[]` 20바이트 | 32자(UTF-16, 기존 지목 규칙) |
| 특성 판정 | `strlen(str) > 11`(EUC-KR 바이트) | `traits.length > 0` — "특성 : " 7바이트, 가장 짧은 항목 11바이트라 동치(D11, 테스트로 고정) |
| 이름 표시 | `%M`(볼 수 있는 투명 사람 `(*)`) | `님`만, `(*)` 표지 없음 |

## 범위 밖

- `줘`는 [`item-give.md`](item-give.md), `교환`(trade)은 [`item-trade.md`](item-trade.md).
- UI 버튼·id 지목 — 세 동사는 입력란 전용이다.
- 기존 `item:burned`·`item:observed` 정리, 원본 쿼크 보정(내용물 미검사, `shotscur ≤ 0` 소각 허용, 시각 창 행운 확률), 대기 영속, DM 투명·`(*)` 표지.

## 유효한 결정

| 항목 | 결정 | 근거 |
|---|---|---|
| D2 태워 와이어 | 명령 `item:incinerate{target, ordinal?, id?}`와 이벤트 둘을 새 파일에. 이름 지목만 | 원본에 전체·id 지목이 없다. 새 파일은 `commands.ts`·`events.ts` 상한 때문이다 |
| D3 이름 `incinerate` | `item:burn` 대신. 기존 `item:burned`(착용 소각)는 그대로 | `item:burned`가 착용 게이트 결과라 오인된다 |
| D4 문구 | 원문 그대로·끝 마침표 보존. 사람 이름에 `님`, 아이템 조사는 [받침으로 고른다](transport-shell.md#이름-뒤-조사). 태워는 한 행 공백 연결, 감정은 `\n` 연결 | #343 안 일관성(줘와 같은 규칙). 줄 연결은 pre-wrap 대상 여부를 따른다 |
| D5 행운 식 | `(wallClockSec() + rng(1,100)) % 250 === 9`를 원본 그대로, 성공 경로에서 굴림 1회 | 원본 이식. 굴림·시계를 주입해 결정적으로 테스트한다 |
| D6 영속 순서 | 한 동기 블록에서 `register` → `markCharacterDirty` → `markObjectDeleted`. 트랜잭션 없음 | 상점 팔아와 같은 모양. 중단 시 복제 쪽 창이 소실보다 덜 해롭다 |
| D7 대기 저장소 | `assembleIncinerateDeps`가 `createHideCooldowns()` 하나를 만든다. 캐릭터 id별·비영속·성공 때만 2초 | 다른 대기처럼 세션이 끝나도 비우지 않는다(#426). 남는 항목은 2초 뒤 의미가 없다 |
| D8 보상 넘침 | `Number.MAX_SAFE_INTEGER`에서 포화, 거부하지 않는다 | 생기는 돈이라 보존 법칙이 없다. 저장 스키마만 지킨다 |
| D9 감정 와이어 | `info:query` action `appraise`와 `info:result{action:'appraise'}` | 원본이 감정·비교를 같은 명령 번호 96으로 묶었다. 정보 유니온은 action만 늘린다 |
| D10 감정 문구 위치 | 서버는 값만, 종류 이름·`%2.2d`·특성 줄은 클라이언트 `describeAppraise.ts` | "문구는 클라이언트" 선례 |
| D11 특성 판정 | 원본 순서 `traits` 배열, 비면 "특성 없음." | 바이트 길이 비교와 동치이고 테스트로 고정한다 |
| D12 입력란 | 태워는 인자 없음·서수 밖만, 감정은 서수 밖만 로컬 거부 | 감정의 인자 없음은 직업 검사 뒤라 서버가 판정한다 |
| D13 응답·관찰 | 원본 방 문구 둘(태움·행운)을 관찰 이벤트 하나의 `jackpot`으로. 감정은 관찰자 통지 없음 | 수신자가 같고 행운 문구는 태움 문구 뒤에만 온다 |
| D14 와이어 번호 | 병합 직전 develop 값 + 1. 앞서면 develop 병합 뒤 다시 매긴다 | 우편·게시판·가·줘와 같은 규칙 |
| D17 ONOBUN | `items/flags.ts`에 48을 두고 판정에 넣는다 | 원본 데이터에 해당 아이템은 0개지만 비트 카탈로그는 원본 정의를 따른다 |
| D18 감정 대체값 | `describeAppraise.ts`의 `??` 대체값을 그대로 둔다. 와이어 타입을 종류별 유니온으로 나누지 않는다 | 스키마 검증을 지난 값에서는 쓰이지 않아 유니온으로 바꿔도 얻는 것이 없다 |
