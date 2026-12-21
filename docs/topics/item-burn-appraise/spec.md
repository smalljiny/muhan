# 태워·소각·감정 — 물건 소각과 도둑 감정 Spec

**Status**: Draft
**Date**: 2026-12-21
**Author**: mario
**Issue**: #343 (partial)

> **Scope**: 이슈 #343 "물건 명령 — 줘·교환·태워·감정"의 두 번째 부분 토픽이다. **`태워`·`소각`(원본 `burn`, `command2.c:1692-1754`)과 `감정`(원본 `info_obj`, `command3.c:958-1045`)** 을 옮긴다. 태워는 본인 미착용 소지품 하나를 없애고 금화 4냥·경험치 1(행운이면 금화 +100000·경험치 +10)을 주며 2초 대기를 건다. 감정은 도둑(또는 class ≥ INVINCIBLE)이 자기 소지품 하나의 이름·사용회수·종류·타격치/방어력·특성을 본다. 태워는 새 명령 `item:incinerate`와 이벤트 `item:incinerated`·`item:incinerateObserved`로, 감정은 비교(`compare`)와 같은 `info:query` action `appraise`와 `info:result{action:'appraise'}`로 싣는다(D2·D3·D9). 태워의 영속은 상점 팔아와 같은 "캐릭터 먼저, 툼스톤 나중"이다(D6). `PROTOCOL_VERSION`은 브랜치 merge-base develop 값 + 1이다(D14). `줘`는 병행 토픽 item-give-command(PR 직전, 57), `교환`은 후속 토픽이다(§1.3, §5). 기준 문서는 새 `docs/specs/item-burn-appraise.md`다(D16).

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:191-192`에 `태워`·`소각`→`burn`, `:207`에 `감정`→`info_obj`가 있고 `packages/client/src/commandLine/interpretCommandLine.ts`의 `HANDLERS`에는 두 handler 행이 없어 passthrough(`debug:echo`)로 간다. `docs/specs/command-line-verbs.md:130` 남는 passthrough 표가 두 handler를 #343에 배정했다. 서버 핸들러·와이어 명령이 없다.

**명령 테이블**(`legacy/muhan/src/global.c`, EUC-KR — `iconv -f euc-kr -t utf-8 -c`): `{ "태워", 83, burn }`(:369), `{ "소각", 83, burn }`(:370), `{ "감정", 96, info_obj }`(:385). `감정`은 바로 다음 줄 `{ "비교", 96, obj_compare }`(:386)와 **같은 명령 번호 96**을 쓴다 — 원본이 둘을 한 갈래(소지품 물건 살펴보기)로 묶었다. 파서(`command1.c:505-580`)는 마지막 단어를 동사로, 앞 단어를 인자로 둔다(`사과 2 태워` → `str[1]="사과"`·`val[1]=2`). 포트 토크나이저가 같은 규칙을 이미 옮겼다(`ParsedArg.ordinal`). `감정`은 `감정표현`(:390, action)보다 앞이라 정확 일치로 `info_obj`에 풀린다.

#### 1.1.1 원본 판정 표 — `burn`(command2.c:1692-1754)

| # | 단계 | 줄 | 원문(거부·결과) |
|---|---|---|---|
| 1 | 인자 없음(`cmnd->num < 2`) | :1703-1706 | "무엇을 태우시려구요?" |
| 2 | 대기 `ply_burn_time[fd] > t`(`t = time(0)`) → `please_wait(fd, 남은 초)` | :1707-1711 | "1초만 기다리세요." / "%d초동안 기다리세요."(`misc.c:734-742`) |
| 3 | 은신 해제 `F_CLR(PHIDDN)` — 2 통과 뒤, 물건이 없어도 풀린다 | :1714 | — |
| 4 | `find_obj(first_obj, str[1], val[1])` 실패(미착용 소지품만, OINVIS는 PDINVI만) | :1717-1723 | "당신은 그런것을 갖고 있지 않습니다." |
| 5 | `ONOBUN`(48) — **class 무관**(DM도 막힌다) | :1724-1727 | "소각할수 없는 아이템입니다." |
| 6 | `questnum && class < SUB_DM && shotscur > 0` | :1729-1732 | "임무 아이템은 태우지 못합니다." |
| 7 | `ONEWEV && class < SUB_DM && shotscur > 0` | :1733-1736 | "이벤트 아이템은 소각할수 없습니다." |
| 8 | `del_obj_crt` → 본인 문구 → 방 문구(본인 제외 `broadcast_rom`) → `free_obj`(내용물째 해제) | :1737-1741 | "당신은 %1i%j 태웠습니다."(`"3"` 을/를) · "\n%M%j %1i%j 태웠습니다."(`"1"` 이/가) |
| 9 | `gold += 4; experience += 1` → 본인 문구 | :1742-1744 | "\n당신은 약간의 상금과 경험을 받았습니다." |
| 10 | 행운 `((time(0) + mrand(1,100)) % 250) == 9` → 본인·방 문구, `gold += 100000; experience += 10` | :1745-1750 | "\n신이 당신의 정성이 갸륵해서 경험치와 돈벼락을 내립니다." · "\n신이 %M에게 경험치와 돈벼락을 내립니다." |
| 11 | 대기 기록 `ply_burn_time[fd] = t + 2` — 성공했을 때만 | :1751 | — |

- 내용물 검사가 없다 — `give`(command8.c:97-108)와 달리 임무·이벤트 물건이 든 컨테이너도 태워지고 내용물이 함께 사라진다.
- 임무·이벤트 게이트는 `shotscur > 0`일 때만 막는다. 원본 데이터에서 임무 물건 12개 중 1개(`빛나는 막대` #88, shotscur 0)와 ONEWEV 물건 3개 중 1개(`투명 보따리` #530, 컨테이너, shotscur 0)는 누구나 태울 수 있고, 충전을 다 쓴 임무 막대도 태울 수 있다. 문턱은 `give`의 DM(12)이 아니라 SUB_DM(11)이다.
- 대기는 fd 슬롯 배열이라 같은 fd를 이어받은 다음 접속자에게 남고, 실패한 시도는 대기를 쓰지 않는다.
- 행운 판정은 균등 1/250이 아니다. 굴림 범위 `t+1..t+100`이 250 주기에서 잔여 9를 지나는 초(`t mod 250 ∈ {159..249, 0..8}`, 100초)에는 1/100, 나머지 150초에는 0이다. 시간 평균만 1/250이다.
- 원본 데이터(`data/world/objects.json` 709개)에 ONOBUN 물건은 0개다.

#### 1.1.2 원본 판정 표 — `info_obj`(command3.c:958-1045)

| # | 단계 | 줄 | 원문(거부·출력) |
|---|---|---|---|
| 1 | `class != THIEF(8) && class < INVINCIBLE(9)` — **인자 검사보다 먼저** | :970-973 | "도둑만 물건을 감정할수 있습니다." |
| 2 | 인자 없음 | :975-978 | "무엇을 감정하실려구요?" |
| 3 | `find_obj(first_obj, str[1], val[1])` 실패 | :981-987 | "당신은 그런것을 갖고 있지 않습니다."(띄어쓰기 없음 — 비교의 "그런 것을"과 다르다) |
| 4 | 이름 | :990 | "이름: %s" |
| 5 | 사용회수(모든 종류) | :993 | "사용회수 %d"(콜론 없음) |
| 6a | 무기(`type <= MISSILE`, 0..4) | :995-1011 | "종류: " + 도·검·봉·창·궁 + " 무기." / "타격치: %d면%d굴림 더하기 %d"(sdice·ndice·pdice) + `adjustment ≠ 0`이면 " (+%d)" |
| 6b | 그 밖 | :1013-1026 | "종류: " + 방어구(+ 줄바꿈 "방어력: %2.2d")·약·주문서·주문걸린 물건·담는 종류·열쇠·광원·모르겠음. MONEY(10)·CONTAINER2(14)는 이름 없이 "종류: " |
| 7 | 특성 — "특성 : " 뒤에 ONOMAG·OGOODO·OEVILO·OENCHA·ONOMAL·ONOFEM 순으로 "도술사 불제자 거부, "·"선한 사람용, "·"악한 사람용, "·"빙의 되있음, "·"남성 금지, "·"여성 금지, "를 잇고, `strlen > 11`이면 끝 ", "를 "."로, 아니면 "특성 없음."을 붙인다 | :1028-1043 | "특성 : 선한 사람용, 빙의 되있음." / "특성 : 특성 없음." |

- 은신 해제·관찰자 문구·대기·상태 변경이 없는 순수 조회다.
- `strlen > 11`은 EUC-KR 바이트 길이다. "특성 : "가 7바이트이고 가장 짧은 항목 "남성 금지, "가 11바이트라, 결과는 "항목이 하나 이상"과 같다.
- 방어력 `%2.2d`는 최소 두 자리 0 채움이다(방어력 5 → `05`). 원본 데이터 방어구 200개 중 142개가 10 미만이다.

#### 1.1.3 포트 현황 (develop 31de9e67, `PROTOCOL_VERSION` 56)

| 재사용 대상 | 위치 | 쓰임 |
|---|---|---|
| 미착용 소지품 해석(`find_obj` 1단, OINVIS 게이트, 접두·서수) | `packages/server/src/items/drop.ts` `resolveUnwornTarget`, `packages/server/src/items/carriedTargetResolver.ts` `resolveUnwornObject`(비교가 쓴다) | 태워 4행, 감정 3행 |
| 은신 해제 | `packages/server/src/ws/stealthRelease.ts` `ReleaseStealth` — 아이템 명령 deps `releaseStealth`(반환 엔트리를 이후 단계에서 쓴다) | 태워 3행 |
| 대기 저장소 | `packages/server/src/ws/hideCooldowns.ts` `createHideCooldowns`(`remaining`·`consume`·`clear`, `pickCooldowns.ts`가 같은 구현을 인스턴스만 따로 쓴다) | 태워 2·11행 |
| 대기 문구 | `packages/server/src/ws/castGates.ts` `pleaseWaitMessage` | 태워 2행 |
| 굴림·벽시계 | 시전 deps `rng`(`CombatRng`, mrand 관례)·`wallClockSec`(epoch 초) | 태워 10행 |
| 금화 가산·툼스톤 마킹 순서 | `packages/server/src/ws/handlers/shopTrade.ts` `applySell`(register → `markCharacterDirty` → `markObjectDeleted`) | 태워 8·9행, D6 |
| 행위자 관찰 통지 | `packages/server/src/ws/observerBroadcast.ts` `actorObservedFor`(투명 행위자를 못 보는 관찰자 건너뜀) | 태워 8·10행 관찰자 |
| 스탯 통지 | `packages/server/src/ws/characterStatsEvent.ts`(gold·experience 포함) | 태워 9행 |
| 비트 상수 | `packages/server/src/items/flags.ts`(ONOMAG·OGOODO·OEVILO·OENCHA·ONOMAL·ONOFEM·ONEWEV 있음, **ONOBUN 없음**), `packages/server/src/combat/constants.ts`(THIEF·INVINCIBLE·SUB_DM) | 태워 5~7행, 감정 1·7행 |
| 비교 선례 | `packages/server/src/ws/handlers/infoCommand.ts` `runCompare`, `packages/shared/src/protocol/infoEvents.ts` `compareResultSchema`, `packages/client/src/commandLine/interpretInfoCommand.ts`(빈 target·서수 로컬 거부), `packages/client/src/components/describeInfoEvent.ts` | 감정 전체, D9 |
| 봐 물건 무기 종류 열거 | `packages/server/src/info/lookItem.ts` `LookWeaponClass`(`sharp`·`thrust`·`blunt`·`pole`·`missile`) | 감정 6a행 |
| 입력란 이름 지목 | `packages/client/src/commandLine/argForms.ts` `toArgNameForm`(32자 절단·서수 1 생략) | 두 동사 |

기존 `item:burned`(`packages/shared/src/protocol/equipEvents.ts:65`)는 착용·무장 게이트가 물건을 태운 결과(action `wear`·`wield`)다. 이 토픽은 그 이벤트를 바꾸지 않는다(D3).

### 1.2 Purpose

입력란 `<물건> 태워`·`<물건> 소각`·`<물건> 감정`(각 인자에 서수 가능)이 원본 `burn`·`info_obj`의 판정 순서·문구로 동작하게 한다. 태워는 물건 소멸과 금화·경험치 보상이 라이브와 저장소 모두에서 맞고, 사라진 물건의 참조가 어디에도 남지 않게 한다. 감정은 상태를 바꾸지 않는다.

### 1.3 결합 근거와 분할 (Mergeable Unit Check)

이슈의 네 동사 분할은 item-give-command 스펙 §1.3이 정했다 — `줘`(첫 토픽, 구현 완료·PR 직전), **이 스펙(후속 A)**, `교환`(후속 B, 캐릭터 임무 비트 스키마 공백 때문에 선행 결정 필요).

이 스펙 안의 두 목표(태워 G1, 감정 G2)는 서로 독립 배포 가능하다. 분할 신호(독립 목표 3개 이상)에는 해당하지 않고, 한 PR로 두는 근거는 검증 비용이다 — 둘 다 단일 캐릭터의 소지품 물건 하나를 지목하는 명령이라 지목 경로·입력란 거부 문구("당신은 그런것을 갖고 있지 않습니다.")·원본 대조 방식이 같고, 나누면 프로토콜 번호 상향·전송 계약 문서·입력란 해석·실소켓 통합 하네스를 두 번 한다.

| 기준 | 판정 |
|---|---|
| 독립 배포 | 이 토픽만 병합해도 동작한다(새 명령·이벤트, `info:query` action 하나, 동사 행 둘. 기존 경로 동작 불변) |
| 독립 되돌림 | 되돌리면 `태워`·`소각`·`감정`이 다시 passthrough가 되고 다른 기능은 영향 없다. 이미 저장된 소각 결과(툼스톤·보상)는 일반 저장 데이터라 되돌림과 무관하다 |
| 다른 PR과 독립 | item-give-command·#344 도둑·탐색과 코드 삽입 자리가 겹치지 않는다(§3.6). 겹치는 것은 프로토콜 번호(D14)와 `docs/specs/command-line-verbs.md` 남는 passthrough 표의 #343 행 한 줄뿐이고, 나중에 병합하는 쪽이 develop을 병합해 해소한다 |

## 2. Goals

- **G1 태워·소각**: `item:incinerate`를 §1.1.1 2~11행 순서·문구로 처리한다. 물건(내용물 포함)은 objects 툼스톤 한 건으로, 보상은 캐릭터 마킹으로 영속하고 순서는 "캐릭터 먼저, 툼스톤 나중"이다. 행운 판정은 원본 식을 주입 가능한 굴림·벽시계로 옮긴다.
- **G2 감정**: `info:query{action:'appraise'}`를 §1.1.2 1~3행 순서·문구로 판정하고, 4~7행의 값을 `info:result{action:'appraise'}`로 보낸다. 줄은 클라이언트가 원본 형식으로 그린다.
- **G3 와이어**: 태워 명령 1개·이벤트 2개를 새 파일에, 감정 action·결과를 기존 정보 유니온에 더하고 `PROTOCOL_VERSION`을 merge-base + 1로 올린다.
- **G4 입력란·표시**: `HANDLERS`에 `burn`·`info_obj`를 더하고 두 이벤트와 감정 결과의 문구를 그린다.
- **검증 가능 완료 기준**: 원본 줄 번호를 단 판정·문구 표 테스트가 §1.1.1 1~10행과 §1.1.2 1~7행을 덮고, 행운 식 테스트가 `(t + roll) % 250 === 9` 경계(잔여 창 안·밖)를 고정하고, 소멸 property(임의 소지품·명령에서 성공이면 그 `_id`가 라이브 소지품에서 빠지고 툼스톤이 정확히 한 번, 거부면 엔트리가 참조까지 그대로)와 입력란 property(임의 인자 + 동사 줄이 로컬 거부 문구이거나 `clientCommandSchema.safeParse` 성공 — `bad_payload` 없음)가 통과하고, 마킹 순서 테스트가 D6 순서를 고정하며, 실소켓 통합 테스트가 본인·관찰자 이벤트·저장 뒤 툼스톤·보상과 감정 결과를 확인하고, 동결 파일 diff가 0이다.

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 | 변경 |
|---|---|---|
| `itemIncinerateCommandSchema` | 새 `packages/shared/src/protocol/incinerateCommands.ts`(< 40) | 새 스키마, 머리말에 지목 규칙 |
| `itemIncineratedEventSchema`·`itemIncinerateObservedEventSchema` | 새 `packages/shared/src/protocol/incinerateEvents.ts`(< 70) | 새 스키마, 머리말에 응답 순서 |
| `appraiseResultSchema`·`appraiseTraitSchema` | 새 `packages/shared/src/protocol/appraiseEvents.ts`(< 90) | `info:result{action:'appraise'}` 멤버(`infoSheetEvents.ts` 선례) |
| union 등록 | `packages/shared/src/protocol/commands.ts`·`events.ts`·`infoEvents.ts` | import·variant 추가만(§3.6) |
| export·버전 | `packages/shared/src/protocol/index.ts`·`version.ts` | 새 export 블록 2개, merge-base + 1과 이력 주석 |
| 비트 상수 | `packages/server/src/items/flags.ts` | `ONOBUN = 48` 추가 |
| 순수 판정 — 태워 | 새 `packages/server/src/items/incinerate.ts`(< 150) | `INCINERATE_TEXT`, `judgeIncinerate`(§1.1.1 5~7행), `rollJackpot`(10행), `applyIncinerateReward`(9·10행 가산) |
| 순수 판정 — 감정 | 새 `packages/server/src/info/appraise.ts`(< 150) | `APPRAISE_MESSAGES`(1~3행), `isAppraiser`(1행), `judgeAppraise`(4~7행 값) |
| deps 조립 | 새 `packages/server/src/ws/incinerateDeps.ts`(< 90) | `assembleIncinerateDeps(castDeps, itemDeps)` — 대기 저장소 1개를 여기서 만든다(D7) |
| 핸들러 — 태워 | 새 `packages/server/src/ws/handlers/incinerate.ts`(< 220) | `createIncinerateHandler` |
| 핸들러 — 감정 | 새 `packages/server/src/ws/handlers/infoAppraise.ts`(< 80), `packages/server/src/ws/handlers/infoCommand.ts` | `runAppraise(scene, command)`, switch `case 'appraise'` |
| 등록 | `packages/server/src/ws/router.ts`·`packages/server/src/ws/commandRegistryDeps.ts` | `incinerate?` 필드·등록 블록, 조립 1줄 |
| 입력란 | 새 `packages/client/src/commandLine/interpretIncinerateCommand.ts`(< 50), `packages/client/src/commandLine/interpretInfoCommand.ts`, `packages/client/src/commandLine/interpretCommandLine.ts` | `INCINERATE_LOCAL_REJECT`·해석 함수, 정보 해석에 `info_obj`, `HANDLERS` 2행 | `interpretInfoCommand.ts`는 `InfoHandler` 유니온과 함께 `TARGETED_SPECS` 값 타입의 `TargetedAction` 유니온(`compare|status|look`)에도 `appraise`를 더한다(두 타입 모두 한 줄 유니온이라 기존 줄 수정 동반).
| 표시 | 새 `packages/client/src/components/describeIncinerateEvent.ts`(< 60)·`describeAppraise.ts`(< 100), `packages/client/src/components/describeEvent.ts`·`describeInfoEvent.ts` | 문구, 위임 분기 |
| 이벤트 분류 표 | `packages/client/src/transport/errorLifetime.ts`·`packages/client/src/components/combatLogFilter.ts` | `Record<ServerEvent['type'], boolean>` 2행씩(감정은 기존 `info:result` 행을 쓴다) | 값: `CLEARS_TRANSIENT_ERROR`는 `item:incinerated` true·`item:incinerateObserved` false, `COMBAT_LOG_TYPES`는 둘 다 false.

### 3.2 와이어 계약 (프로토콜 merge-base + 1)

```ts
// packages/shared/src/protocol/incinerateCommands.ts — 태워·소각
export const itemIncinerateCommandSchema = z.strictObject({
  type: z.literal('item:incinerate'),
  ...targetOrdinalPayloadSchema.shape,   // target 필수(1..32, 물건 이름 접두), ordinal 1..99 선택
  id: z.string().optional(),
})

// packages/shared/src/protocol/incinerateEvents.ts
itemIncineratedEventSchema = z.strictObject({        // 본인
  type: z.literal('item:incinerated'),
  itemName: z.string().min(1),
  jackpot: z.boolean(),                               // §1.1.1 10행 행운 여부
})
itemIncinerateObservedEventSchema = z.strictObject({  // 같은 방 관찰자(본인 제외)
  type: z.literal('item:incinerateObserved'),
  actor: z.strictObject(occupantRefShape),            // item:observed 선례
  itemName: z.string().min(1),
  jackpot: z.boolean(),
})

// packages/shared/src/protocol/commands.ts — info:query 유니온에 action 하나
z.strictObject({ action: z.literal('appraise'), ...infoTargetShape })   // 빈 target 허용(서버가 원문으로 거부)

// packages/shared/src/protocol/appraiseEvents.ts — info:result 멤버
appraiseTraitSchema = z.enum(['noMage', 'goodOnly', 'evilOnly', 'enchanted', 'noMale', 'noFemale'])  // 원본 strcat 순서
appraiseResultSchema = z.strictObject({
  type: z.literal('info:result'),
  action: z.literal('appraise'),
  item: z.string().min(1),
  shotscur: z.int(),
  category: z.enum(['weapon', 'armor', 'potion', 'scroll', 'wand', 'container', 'key', 'light', 'misc', 'none']),
  weaponClass: z.enum(['sharp', 'thrust', 'blunt', 'pole', 'missile']).nullable(),
  dice: z.strictObject({ sdice: z.int(), ndice: z.int(), pdice: z.int(), adjustment: z.int() }).nullable(),
  armor: z.int().nullable(),
  traits: z.array(appraiseTraitSchema).max(6),
}).refine(…)  // weaponClass·dice는 category 'weapon'일 때만 non-null, armor는 'armor'일 때만 non-null,
              // traits는 중복 없이 enum 순서대로(오름차순)
```

- 세 결과는 상태 이벤트라 correlationId를 싣지 않는다. 거부는 `error{rule_rejected, 원문, correlationId: id}`다(비교·버리기 선례).
- `category` `none`은 MONEY(10)·CONTAINER2(14)다 — 원본이 종류 이름을 찍지 않는다(§1.1.2 6b행). 소유 문서 `type`은 0..14다(`packages/shared/src/schema/object.ts` `objectTypeSchema`).
- 이름·`님`·조사는 클라이언트가 붙인다(D4). 감정 값의 문구 조립(종류 이름·0 채움·특성 줄)은 클라이언트가 한다(D10).
- 하위 비호환: 판별 union variant와 `info:query`·`info:result` action 추가로 구버전이 거부한다 — 버전을 올려 핸드셰이크에서 막는다.

### 3.3 서버 흐름

**deps**(`assembleIncinerateDeps`): 시전 deps에서 `rng`·`wallClockSec`, 아이템 명령 deps에서 `liveRegistry`·`resolveRoom`·`now`·`logger`·`resolveCharacterName`·`resolveActorFlags`·`sendToRoom`·`releaseStealth`·`markCharacterDirty`·`markObjectDeleted`를 **참조 그대로** 싣고(`assembleGiveDeps`·`assembleDoorDeps` 선례, liveWorldWiring 불변식 #3), 대기 저장소 `cooldowns = createHideCooldowns()`만 새로 만든다(D7).

**`item:incinerate`**(`handlers/incinerate.ts`) — 거부는 원문 `error{rule_rejected}` 1개이고 2단계(은신 해제) 밖의 상태를 바꾸지 않는다.

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | narrow → `now = deps.now()` → `resolveLiveScope`(라이브·방 없으면 `error{internal}`) | — |
| 1 | `cooldowns.remaining(actor, now) > 0` → `pleaseWaitMessage(남은 초)` | :1707-1711 |
| 2 | `current = releaseStealth(actor) ?? live` — 이후 단계는 이 엔트리를 쓴다 | :1714 |
| 3 | flags = `composeCharacterFlags(current.character, now)` → `resolveUnwornTarget(current.inventory, {kind:'name', query: target, ordinal}, flags)` 없음 → "당신은 그런것을 갖고 있지 않습니다." | :1717-1723 |
| 4 | `judgeIncinerate({object, actorClass})` — ONOBUN → 임무 → 이벤트 | :1724-1736 |
| 5 | `jackpot = rollJackpot(deps.wallClockSec(), deps.rng)` — 성공 경로에서만 굴린다(굴림 1회) | :1745 |
| 6 | `character = applyIncinerateReward(current.character, jackpot)`(금화 +4/+100004, 경험치 +1/+11, 상한 포화 D8) → 스탯 이벤트를 상태 변경 전에 만든다 | :1742-1750 |
| 7 | 한 동기 블록: `register({...current, character, inventory: withoutObject})` → `markCharacterDirty(character)` → `markObjectDeleted(object._id)` → `cooldowns.consume(actor, now, 2)` | :1737·:1741·:1751 |
| 8 | 관찰자 `sendToRoom(room, actorObservedFor(resolveActorFlags, item:incinerateObserved{actor, itemName, jackpot}, actorId)` — 스냅샷 flags를 쓰면 `actorObservedForFlags(resolveActorFlags, observed, actorId, flags)`, 실제 시그니처는 `packages/server/src/ws/observerBroadcast.ts`, exclude: 본인)` | :1739-1740·:1747 |
| 9 | 본인 반환 `[inventory:removed{ids:[_id]}, item:incinerated{itemName, jackpot}, character:stats]` | :1738·:1744·:1746 |

- 내용물은 소유 문서에 내장된다(`ContainedObject`) — 툼스톤 한 건이 원본 `free_obj`처럼 내용물까지 지운다. `inventory:removed.ids`는 최상위 `_id` 하나다.
- 응답 순서는 상점 팔아(`inventory:removed` → `character:stats`)와 버리기(제거 델타 → 결과)를 합친 것이다.
- `world:room`은 보내지 않는다(바닥·점유자 목록이 바뀌지 않는다. 은신 해제의 `revealed`는 해제 헬퍼가 보낸다).

**`info:query{action:'appraise'}`**(`handlers/infoAppraise.ts` `runAppraise`, `infoCommand.ts`가 위임) — 부수효과가 없다.

| 단계 | 동작 | 원본 |
|---|---|---|
| 1 | `!isAppraiser(live.character.class)`(`class !== THIEF && class < INVINCIBLE`) → "도둑만 물건을 감정할수 있습니다." | :970-973 |
| 2 | `target === ''` → "무엇을 감정하실려구요?" | :975-978 |
| 3 | flags 합성 → `resolveUnwornObject(inventory, target, flags, ordinal)` 없음 → "당신은 그런것을 갖고 있지 않습니다." | :981-987 |
| 4 | `judgeAppraise(pair)` — 이름은 `template.name`, 사용회수는 `instance.shotscur`, 종류·무기 종류·주사위·방어력·특성 | :990-1043 |
| 5 | 본인 반환 `info:result{action:'appraise', …}` 1건 | — |

### 3.4 입력란 해석

**태워·소각**(`interpretIncinerateCommand.ts`)

| 입력 | 결과 | 원본 |
|---|---|---|
| 인자 0개 (`태워`, `소각`) | 로컬 거부 "무엇을 태우시려구요?" | :1703-1706 |
| 첫 인자 서수 범위 밖 (`사과 0 태워`) | 로컬 거부 "당신은 그런것을 갖고 있지 않습니다." | :1720-1723 |
| 정상 (`사과 태워`, `사과 2 소각`) | `item:incinerate{target, ordinal?}` | — |

**감정**(`interpretInfoCommand.ts`에 `info_obj` — 비교와 같은 대상 지목 규칙)

| 입력 | 결과 | 원본 |
|---|---|---|
| 인자 0개 (`감정`) | `info:query{action:'appraise', target:''}` — 서버가 직업 검사 뒤 "무엇을 감정하실려구요?" | :970-978 |
| 첫 인자 서수 범위 밖 | 로컬 거부 "당신은 그런것을 갖고 있지 않습니다."(`INFO_LOCAL_REJECT.appraiseNotCarried`) | :984-987 |
| 정상 (`칼 감정`, `칼 2 감정`) | `info:query{action:'appraise', target, ordinal?}` | — |

- 두 동사 모두 첫 인자만 `toArgNameForm`(32자 절단·서수 1 생략)으로 접고 둘째 이후 인자와 동사 값은 버린다. `모두`·`모든X`는 이름으로 그대로 보낸다 — 원본에 전체 지목이 없다.
- 감정은 인자 없음을 로컬로 거부하지 않는다 — 원본이 직업 검사를 먼저 하므로 도둑이 아닌 사람은 "도둑만…"을 받아야 한다(비교의 빈 target 선례).

### 3.5 표시 문구

| 이벤트 | 문구 |
|---|---|
| `item:incinerated` | `당신은 <물건>을(를) 태웠습니다. 당신은 약간의 상금과 경험을 받았습니다.` + 행운이면 ` 신이 당신의 정성이 갸륵해서 경험치와 돈벼락을 내립니다.` |
| `item:incinerateObserved` | `<이름>님이 <물건>을(를) 태웠습니다.` + 행운이면 ` 신이 <이름>님에게 경험치와 돈벼락을 내립니다.` |
| `info:result{appraise}` | 아래 줄들을 `\n`으로 이은 한 행(`info:result` pre-wrap) |

감정 줄(원본 §1.1.2 4~7행):

```
이름: <item>
사용회수 <shotscur>
종류: <도|검|봉|창|궁> 무기.                     ← weapon
타격치: <sdice>면<ndice>굴림 더하기 <pdice>[ (+<adjustment>)]   ← weapon, adjustment ≠ 0일 때만 괄호
종류: 방어구                                      ← armor
방어력: <armor를 %2.2d로>                          ← armor
종류: <약|주문서|주문걸린 물건|담는 종류|열쇠|광원|모르겠음|(빈 문자열)>   ← 그 밖, none은 "종류: "(끝 공백 보존)
특성 : <항목, 항목>. | 특성 : 특성 없음.
```

- `%2.2d`는 C 의미대로 절댓값을 두 자리 0 채움하고 음수면 `-`를 앞에 둔다(원본 데이터에 음수 방어력은 없다). `(+%d)`는 음수 보정이면 원본처럼 `(+-3)`이 된다(원본 데이터에 음수 보정 무기는 없다).
- 태워 문구는 원본의 `\n` 구분 대신 한 행에 공백으로 잇는다 — 두 이벤트 타입은 `EventLog.tsx`의 pre-wrap 대상이 아니고 그 파일을 바꾸지 않는다(버리기 제물 문구 `joinSentences` 선례).

### 3.6 파일 상한·병행 토픽

**병행 토픽**:
- **item-give-command**(#343 첫 토픽, 브랜치 `feature/item-give-command` aa6cb4c7 — develop 31de9e67 병합 완료, 로컬 커밋 11개, `PROTOCOL_VERSION` 57). 공유 파일에서 쓰는 자리: `commands.ts` import `turnCooldownSkillCommandSchema` 줄 뒤·union `bankCommandSchema,` 뒤, `events.ts` import `inventoryItemView` 줄 뒤·union `itemConsumedEventSchema,` 뒤, `index.ts` `bankEvents` 블록 뒤, `router.ts` `createUseHandler` import 뒤·`merchant?` 필드 뒤·`item:merchant` 등록 뒤, `commandRegistryDeps.ts` `assembleDoorDeps` import 뒤·`door:` 줄 뒤, `interpretCommandLine.ts` `interpretEquipCommand` import 뒤·`['drop', …]` 뒤, `describeEvent.ts` `describeItemEvent` import 뒤·`itemText` 분기 뒤, `errorLifetime.ts`·`combatLogFilter.ts` `'item:consumed'` 행 뒤, `worldGraph.ts` 머리말, 문서 `command-line-verbs.md`(매핑 1행·#343 행), `transport-protocol.md`, `save-policy.md`(상점 수리 행 뒤), `economy.md`, `items-equipment.md`.
- **#344 도둑·탐색**(훔쳐·엿봐·검색·추적, 스펙 작성 중). 이 토픽은 정보 유니온 안에서 **비교(compare) 바로 뒤** 자리만 쓴다(`commands.ts` info 유니온 `compare` variant 뒤, `infoEvents.ts` `compareResultSchema,` 뒤, `infoCommand.ts` `case 'compare'` 뒤, `interpretInfoCommand.ts` `obj_compare` 항목 뒤, `describeInfoEvent.ts` compare 분기 뒤, `HANDLERS` `['obj_compare', …]` 뒤). 엿봐(`peek`)가 정보 유니온에 들어가면 그 토픽은 이 자리를 피한다(예: `info` variant 뒤).

이 토픽은 아래 자리에 항목 추가만 한다 — 기존 줄을 바꾸거나 지우지 않는다(D15, 문서의 명시 행 제외). 모든 자리는 item-give-command 삽입 지점과 변경되지 않은 줄 하나 이상으로 떨어져 있다.

| 파일 | 이 토픽 자리 |
|---|---|
| `packages/shared/src/protocol/commands.ts` | import: `import * as boardCommands from './boardCommands.js'` 바로 뒤 1줄. union: `type: z.literal('item:dropGold')`가 든 `z.strictObject({…}),` 블록 바로 뒤 주석 1줄 + 1줄. info 유니온: `z.strictObject({ action: z.literal('compare'), ...infoTargetShape }),` 바로 뒤 주석 1줄 + 1줄 |
| `packages/shared/src/protocol/events.ts` | import: `} from './equipEvents.js'` 줄 바로 뒤 1줄. union(`serverEventSchema` 안): `itemBurnedEventSchema,` 바로 뒤 주석 1줄 + 2줄 |
| `packages/shared/src/protocol/infoEvents.ts` | import: `import { healthResultSchema, infoSheetResultSchema } from './infoSheetEvents.js'` 바로 뒤 1줄. union: `compareResultSchema,` 바로 뒤 1줄 |
| `packages/shared/src/protocol/index.ts` | `export { itemUseVerbSchema, type ItemUseVerb } from './inventoryItemView.js'` 바로 뒤 새 블록 2개 |
| `packages/shared/src/protocol/version.ts` | 상수·이력(번호는 D14, 나중 병합 쪽이 다시 매긴다) |
| `packages/server/src/items/flags.ts` | `export const OEVENT = 46` 바로 뒤 주석 1줄 + 1줄 |
| `packages/server/src/ws/router.ts` | import: `import type { ShopHandlerDeps } from './shopDeps.js'` 바로 뒤 2줄. 필드: `shop?` 필드 바로 뒤 주석 + 필드. 등록: `item:shop` 등록 블록 바로 뒤 새 `if (deps?.incinerate …)` 블록 |
| `packages/server/src/ws/commandRegistryDeps.ts` | import: `import { assembleMerchantDeps } from './merchantDeps.js'` 바로 뒤. 조립: `merchant: assembleMerchantDeps(…)` 줄 바로 뒤 |
| `packages/server/src/ws/handlers/infoCommand.ts` | import: `import { runLook } from './infoLook.js'` 바로 뒤. switch: `case 'compare'` 두 줄 바로 뒤 2줄. 머리말 단계 목록 끝에 1줄 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | import: `import { interpretItemCommand } from './interpretItemCommand.js'` 바로 뒤. `HANDLERS`: `['equipment', …]` 행 바로 뒤 `['burn', …]`, `['obj_compare', …]` 행 바로 뒤 `['info_obj', …]` |
| `packages/client/src/commandLine/interpretInfoCommand.ts` | 머리 주석 끝 1~2줄, `INFO_LOCAL_REJECT` `compareNotCarried` 뒤 1줄, `InfoHandler` 유니온에 `'info_obj'`, `TARGETED_SPECS` `obj_compare` 뒤 1줄 |
| `packages/client/src/components/describeInfoEvent.ts` | import: `describeLookEvent` import 바로 뒤. 분기: `if (event.action === 'compare')` 바로 뒤. 머리 주석 1줄 |
| `packages/client/src/components/describeEvent.ts` | import: `import { describeEquipEvent } from './describeEquipEvent'` 바로 뒤. 분기: `if (equipText !== undefined) return equipText` 바로 뒤 2줄 |
| `packages/client/src/transport/errorLifetime.ts`·`packages/client/src/components/combatLogFilter.ts` | `'item:burned'` 행 바로 뒤 주석 1줄 + 2행 |

**동결 파일(diff 0)**: `packages/server/src/ws/plugin.ts`(748), `packages/server/src/ws/liveWorldWiring.ts`, `packages/server/src/ws/liveWorldWiringBundle.ts`, `packages/server/src/ws/itemCommandDeps.ts`, `packages/server/src/ws/observerBroadcast.ts`, `packages/server/src/ws/stealthRelease.ts`, `packages/server/src/ws/hideCooldowns.ts`, `packages/server/src/ws/pickCooldowns.ts`, `packages/server/src/ws/castGates.ts`, `packages/server/src/ws/castWiring.ts`, `packages/server/src/ws/infoDeps.ts`, `packages/server/src/ws/handlers/infoLook.ts`·`infoSheetCommand.ts`·`infoWhoCommand.ts`·`shopTrade.ts`·`equipCommon.ts`·`drop.ts`, `packages/server/src/info/messages.ts`·`compare.ts`·`lookItem.ts`·`statusSheet.ts`, `packages/server/src/items/drop.ts`·`carriedTargetResolver.ts`·`objectPairing.ts`, `packages/server/src/save/markObjectDeleted.ts`, `packages/server/src/combat/constants.ts`·`dice.ts`, `packages/shared/src/protocol/equipEvents.ts`(`item:burned` 불변)·`itemEvents.ts`·`infoSheetEvents.ts`·`payloads.ts`, `packages/shared/src/schema/object.ts`, `packages/client/src/commandLine/oracleVerbTable.ts`·`tokenizeCommandLine.ts`·`resolveVerb.ts`·`argForms.ts`·`interpretItemCommand.ts`·`interpretCommandLine.property.test.ts`, `packages/client/src/components/describeItemEvent.ts`·`describeEquipEvent.ts`·`describeLookEvent.ts`·`describeStatusSheet.ts`·`EventLog.tsx`, item-give-command가 만든 모든 `give*` 파일, 기존 테스트 `packages/server/src/ws/handlers/infoCommand.*.test.ts`·`shop*.test.ts`·`drop*.test.ts`·`packages/server/src/ws/itemCommandMarkOrder.test.ts`·`packages/client/src/commandLine/interpretInfoCommand.test.ts`, `legacy/muhan`, `data/world`, `packages/port`.

기존 테스트 파일 수정은 버전 숫자 단언(`version.test.ts`·`index.test.ts`)과, 이벤트 타입·action을 망라하는 기존 표 테스트에 새 항목을 더하는 경우만 허용하고, 수정한 파일과 사유를 PR 본문에 적는다(#349 선례).

**기존 파일 상한**(B = 브랜치 merge-base 값, develop 31de9e67 참고값. item-give-command가 먼저 병합되면 B가 그만큼 늘어난다):

| 파일 | 참고 B | 상한 |
|---|---|---|
| `packages/shared/src/protocol/commands.ts` | 712 | B + 5 |
| `packages/shared/src/protocol/events.ts` | 727 | B + 4 |
| `packages/shared/src/protocol/infoEvents.ts` | 220 | B + 2 |
| `packages/shared/src/protocol/index.ts` | 270 | B + 12 |
| `packages/shared/src/protocol/version.ts` | 52 | B + 4 |
| `packages/shared/src/protocol/version.test.ts`·`index.test.ts` | — | 버전 숫자 단언만 |
| `packages/server/src/items/flags.ts` | 178 | B + 2 |
| `packages/server/src/ws/router.ts` | 480 | B + 9 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 125 | B + 2 |
| `packages/server/src/ws/handlers/infoCommand.ts` | 144 | B + 4 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 146 | B + 3 |
| `packages/client/src/commandLine/interpretInfoCommand.ts` | 63 | B + 6 |
| `packages/client/src/components/describeInfoEvent.ts` | 97 | B + 4 |
| `packages/client/src/components/describeEvent.ts` | 709 | B + 3 |
| `packages/client/src/transport/errorLifetime.ts` | 243 | B + 3 |
| `packages/client/src/components/combatLogFilter.ts` | 162 | B + 3 |
| `docs/specs/command-line-verbs.md` | 179 | B + 3 |
| `docs/specs/transport-protocol.md` | 915 | B + 4 |
| `docs/specs/save-policy.md` | 322 | B + 1 |
| `docs/specs/info-commands.md` | 392 | B + 4 |

**새 파일은 모두 400줄 미만**(테스트 포함): §3.1의 개별 상한, 각 테스트 파일 < 400, 실소켓 통합 < 350, 새 기준 문서 `docs/specs/item-burn-appraise.md` < 300.

### 3.7 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 대기 저장 단위 | fd 슬롯(`ply_burn_time[fd]`) — 같은 fd의 다음 접속자에게 남는다 | 캐릭터 id별 비영속 저장소. 세션 종료에도 지우지 않는다(최대 2초라 남아도 무해, D7) |
| 대기 시계 | `time(0)` 하나로 대기와 행운을 같이 본다 | 대기는 월드 틱 `now`(초), 행운은 벽시계 `wallClockSec`(epoch 초). 부팅 틱이 epoch 초로 시드돼 값은 같고, 두 시계를 섞지 않는 D8(#232) 원칙을 따른다(D5·D7) |
| 즉시 반영 | 라이브 구조체 직접 변경, 저장은 주기 저장 | write-behind. 캐릭터 먼저·툼스톤 나중(D6) |
| 금화·경험치 넘침 | 검사 없음(`long` 넘침) | `Number.MAX_SAFE_INTEGER`에서 포화(D8) |
| 투명 행위자 관찰 | `broadcast_rom`이 모두에게, 못 보는 사람에게는 `누군가` | 투명한 행위자를 못 보는 관찰자는 건너뛴다(`actorObservedFor`, give D17·#259 D1 선례) |
| 태워 문구 줄바꿈 | 문구마다 `\n` | 한 행에 공백으로 잇는다(§3.5) |
| 서수 0·100 이상 | `find_obj` 매치 실패 문구(태워는 대기 검사·은신 해제 뒤, 감정은 직업 검사 뒤) | 와이어가 1..99만 받아 클라이언트가 같은 문구로 로컬 거부한다. 태워는 대기·은신 해제를, 감정은 직업 검사를 건너뛴다(#264 D6·비교 P6 선례) |
| 인자 절단 | `str[]` 20바이트 | 32자(UTF-16, 기존 지목 규칙) |
| 특성 판정 | `strlen(str) > 11`(EUC-KR 바이트) | `traits.length > 0` — §1.1.2의 바이트 계산으로 동치(테스트로 고정, D11) |
| 이름 표시 | `%M`(사람 `님`, 볼 수 있는 투명 사람 `(*)`) | `님`만, `(*)` 표지 없음(기존 이름 표시 관례) |

### 3.8 테스트 전략

- **원본 대조 표 테스트**
  - `packages/server/src/items/incinerate.test.ts`: `INCINERATE_TEXT` 행마다 `// command2.c:<줄>` 주석과 리터럴 기대값, `Object.keys` 개수 단언. 판정 순서 — ONOBUN + 임무면 ONOBUN, 임무 + 이벤트면 임무. 문턱 — class 10(CARETAKER)은 임무·이벤트 거부, 11(SUB_DM)·12(DM)는 통과, ONOBUN은 12도 거부. `shotscur` 0·음수 임무·이벤트 물건은 통과, 1은 거부. 임무 물건이 든 컨테이너는 통과(내용물 검사 없음).
  - `packages/server/src/info/appraise.test.ts`: `APPRAISE_MESSAGES` 행마다 `// command3.c:<줄>`. 직업 — 8(THIEF)·9(INVINCIBLE)·12 통과, 0~7 거부. type 0..14 전부의 `category`·`weaponClass`, 특성 6비트의 순서 조합, 동치 증명(EUC-KR 바이트: `"특성 : "` 7, 가장 짧은 항목 11 → 항목이 하나면 > 11).
  - `packages/client/src/components/describeAppraise.test.ts`: 무기(보정 0·양수·음수), 방어구(방어력 5 → `05`, 15, 0 → `00`, -5 → `-05`), 약~모르겠음, `none` → `종류: `(끝 공백), 특성 없음·하나·여섯.
- **행운 경계** `incinerate.test.ts`: `rollJackpot(t, rng)`가 `(t + roll) % 250 === 9`일 때만 참 — `t = 159, roll = 100` 참, `t = 158, roll = 100` 거짓, `t = 8, roll = 1` 참, `t = 9, roll = 1..100` 전부 거짓, `rng`가 `(1, 100)`으로 한 번만 불린다. 보상 — 금화 +4·경험치 +1, 행운이면 +100004·+11, 포화 경계(`MAX_SAFE_INTEGER - 3`).
- **핸들러** `packages/server/src/ws/handlers/incinerate.test.ts`(테스트 유틸은 `itemHandler.testutil.ts` 재사용): 대기 — 성공 직후 같은 틱 "2초동안 기다리세요.", +1틱 "1초만 기다리세요.", +2틱 통과, 거부된 시도는 대기를 쓰지 않음. 은신 — 대기 거부면 유지, 물건 없음이면 해제. 응답 순서(§3.3 표), 관찰자 이벤트와 투명 행위자 건너뜀, 거부 시 register·마킹·전송 0회(은신 해제 제외), 행운 시 본인·관찰자 `jackpot: true`.
- **마킹 순서** 새 `packages/server/src/ws/handlers/incinerateMarkOrder.test.ts`(`shopMarkOrder.test.ts` 모양): `markCharacterDirty`(보상 문서)가 `markObjectDeleted(_id)`보다 먼저, 툼스톤 1회, 내용물은 따로 마킹하지 않음, 앞 명령이 같은 objects 키를 대기시켜도 툼스톤이 꼬리로 간다.
- **소멸 property** 새 `packages/server/src/items/incinerate.property.test.ts`·`packages/server/src/ws/handlers/incinerate.property.test.ts`(fast-check, `itemArbitraries.testutil.ts` 재사용): 임의 소지품·class·명령에 대해 성공이면 그 `_id`가 라이브 소지품에서 빠지고 다른 항목은 참조까지 그대로이며, 툼스톤이 그 `_id`로 정확히 한 번, 금화·경험치 차이가 `{4,1}` 또는 `{100004,11}`(포화 전)이다. 거부면 엔트리가 참조까지 그대로(은신 해제 제외)다.
- **감정 핸들러** 새 `packages/server/src/ws/handlers/infoCommand.appraise.test.ts`(`infoCommand.testutil.ts` 재사용): 직업 검사가 빈 target보다 먼저, 착용품만 이름이 맞으면 "당신은 그런것을 갖고 있지 않습니다.", 사용회수는 인스턴스 `shotscur`, register·마킹·전송 0회. 실데이터 `packages/server/src/info/appraise.realData.test.ts`: `data/world/objects.json`의 소유 가능 type(0..14) 템플릿 전부가 `appraiseResultSchema`를 통과한다.
- **입력란** 새 `packages/client/src/commandLine/interpretIncinerateCommand.test.ts`(§3.4 태워 표 전 행, `소각` 동형, 절단·서수 1 생략, `모두 태워` → `target:'모두'`)와 `interpretIncinerateCommand.property.test.ts`(임의 인자 + `태워` 줄은 `INCINERATE_LOCAL_REJECT` 문구이거나 `clientCommandSchema.safeParse` 성공). 새 `packages/client/src/commandLine/interpretInfoCommand.appraise.test.ts`(§3.4 감정 표, `칼 감정`이 감정표현 갈래로 가지 않음, 같은 property).
- **표시** 새 `packages/client/src/components/describeIncinerateEvent.test.ts`: §3.5 표 전 칸(행운 유무).
- **스키마** 새 `packages/shared/src/protocol/incinerateWire.test.ts`(빈·33자 이름, 서수 0·100, 알 수 없는 키, union 소속 — `giveWire.test.ts` 선례)·`appraiseEvents.test.ts`(category와 weaponClass·dice·armor 불일치 거부, traits 중복·역순·7개 거부, `info:query` appraise 빈 target 허용).
- **등록·조립** 새 `packages/server/src/ws/router.incinerate.test.ts`·`incinerateDeps.test.ts`: `incinerate` 묶음이 있을 때만 등록, 조립이 받은 인스턴스를 참조 그대로 싣고 대기 저장소는 조립마다 새로 만든다.
- **실소켓 통합 1개** 새 `packages/server/src/ws/incinerateLiveWorld.integration.test.ts`(< 350, `getLiveWorld.save.integration.test.ts`·`giveLiveWorld.integration.test.ts` 모양): 같은 방 X(도둑)·Z(관찰자). `item:incinerate{target:'사과'}` → X `inventory:removed`·`item:incinerated`·`character:stats`, Z `item:incinerateObserved`. 같은 틱 재시도 → `error{rule_rejected, '2초동안 기다리세요.', correlationId}`. 저장 flush 뒤 objects 문서가 없고 캐릭터 금화 +4·경험치 +1이며 X 재접속 `inventory:snapshot`에 없다. `info:query{action:'appraise', target:'칼'}` → X `info:result{appraise}`, Z 전송 0. 도둑이 아닌 Z의 감정 → "도둑만 물건을 감정할수 있습니다.". 행운 경로는 `defaultCombatRng` 모듈 mock(`autoFleeLiveWorld.integration.test.ts` 선례)과 `Date`만 가짜로 둔 시각으로 1건.
- **회귀**: 동결 테스트 파일 diff 0 + 통과, 클라이언트 `interpretCommandLine*.test.ts` 통과(`태워`·`감정` passthrough 단언 없음 확인).

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 범위 | `태워`·`소각`(burn)과 `감정`(info_obj)만. `줘`는 item-give-command, `교환`은 후속 B(§1.3) | item-give-command §1.3 분할을 따른다. 두 동사는 단일 캐릭터 소지품 명령이라 검증 비용을 한 번으로 줄인다 |
| D2 와이어: 태워 | 명령 `item:incinerate{target, ordinal?, id?}` 하나와 이벤트 `item:incinerated`(본인)·`item:incinerateObserved`(관찰자)를 새 파일 둘에. 이름 지목만, target 필수 | 원본 `burn`에 전체·id 지목이 없고 입력란 전용이다(UI 버튼 없음, §5). 인자 부족은 원본 첫 검사라 로컬 거부가 원본과 같다. 새 파일은 `events.ts`·`commands.ts` 상한 때문이다(`giveCommands.ts` 선례) |
| D3 이름 `incinerate` | `item:burn`·`item:burned` 대신 `item:incinerate`·`item:incinerated`. 기존 `item:burned`(착용 소각)는 바꾸지 않는다 | `item:burned`는 착용·무장 게이트 결과(action `wear`·`wield`)라 `item:burn`의 결과로 오인된다. 확장하면 `equipEvents.ts`·`describeEquipEvent.ts`·착용 핸들러 테스트를 건드린다. `소각`의 직역이다 |
| D4 문구 | 원문 그대로, 끝 마침표 보존. 사람 이름에 `님`(원본 `crt_str`), 물건 조사는 `을(를)` 병기. 태워 문구는 한 행 공백 연결, 감정은 `\n` 연결 한 행 | give D4와 같은 규칙(#343 안 일관성). 기존 `item:observed`(버리기 관찰)는 `이(가)`로 `님`을 쓰지 않지만 그 파일은 이 토픽 밖이다. 줄 연결은 `EventLog` pre-wrap 대상 여부를 따른다(`info:result`만 대상) |
| D5 행운 식 | `(wallClockSec() + rng(1, 100)) % 250 === 9`를 원본 그대로, 성공 경로에서 굴림 1회. 균등 1/250으로 바꾸지 않는다 | 원본 이식 원칙. 시각 창에 따라 1/100 또는 0인 동작도 원본이다. 굴림·시계를 deps로 주입해 결정적으로 테스트한다(`rng`는 공격·숨어와 같은 mrand seam, `wallClockSec`는 시전 deps의 epoch 초 seam — 지금까지 일일 판정 전용이던 쓰임에 행운 판정을 더한다) |
| D6 영속·원자성 | 한 동기 블록에서 `register` → `markCharacterDirty(보상 문서)` → `markObjectDeleted(_id)`. 은신 해제 마킹은 그 앞(해제 헬퍼). 트랜잭션 없음 | 상점 팔아와 같은 모양이다(금화가 생기는 쪽 먼저, 지우는 쪽은 꼬리 이동 툼스톤 — `save-policy.md` #224 D8). 중단 시 창은 "보상은 저장, 물건은 남음"(복제 쪽)이라 소실보다 덜 해롭다. 내용물은 소유 문서 내장이라 툼스톤 한 건으로 끝난다 |
| D7 대기 저장소 | `createHideCooldowns()` 인스턴스 하나를 `assembleIncinerateDeps`에서 만든다. 캐릭터 id별, 비영속, 성공 때만 `consume(now, 2)`, 월드 틱 `now` 기준. 세션 종료에 지우지 않는다 | `pickCooldowns`가 같은 구현을 인스턴스만 달리 쓴다. 세션 종료 정리(`releaseStores`)에 넣으려면 동결 파일 `liveWorldWiring.ts`를 고쳐야 한다. 남는 항목은 캐릭터당 숫자 하나이고 최대 2초 뒤 의미가 없어진다 — 원본 fd 배열도 접속 종료로 지우지 않았다 |
| D8 보상 넘침 | 금화·경험치 가산을 `Number.MAX_SAFE_INTEGER`에서 포화한다. 거부하지 않는다 | 태워 보상은 옮기는 돈이 아니라 생기는 돈이라 보존 법칙이 없다(give D9의 거부와 다르다). 저장 스키마(`z.int()`)를 벗어나지 않게만 한다. 실제로 도달할 수 없는 경계다 |
| D9 와이어: 감정 | `info:query` action `appraise`와 `info:result{action:'appraise'}`. 새 이벤트 타입을 만들지 않는다 | 원본이 `감정`과 `비교`를 같은 명령 번호 96으로 묶었고 둘 다 소지품 하나를 보는 본인 전용 조회다. `info:result`는 이미 pre-wrap·오류 해제·전투 로그 분류가 있어 `events.ts`·`errorLifetime.ts`·`combatLogFilter.ts` 변경이 없다. 정보 유니온의 "action만 늘린다" 규칙(info-commands D3)을 따른다 |
| D10 감정 문구 위치 | 서버는 값(이름·사용회수·category·weaponClass·주사위·방어력·traits)만, 종류 이름·`%2.2d`·특성 줄은 클라이언트 `describeAppraise.ts` | W7·H-D2 선례("문구는 클라이언트"). 무기 종류 열거는 봐 결과의 `weaponClass`와 같은 값이다 |
| D11 특성 판정 | 원본 순서의 `traits` 배열, 비어 있으면 "특성 없음." | `strlen > 11`(EUC-KR 바이트)은 §1.1.2 계산으로 "항목 하나 이상"과 동치다. 바이트 길이를 포트에서 재현할 이유가 없고 동치는 테스트로 고정한다 |
| D12 입력란 | 태워: 인자 0개와 서수 범위 밖만 로컬 거부. 감정: 서수 범위 밖만 로컬 거부, 인자 0개는 빈 target. 둘째 이후 인자 버림, `모두`는 이름 | 로컬 거부 경계는 #264 D6·비교 P6 선례(와이어가 받지 못하는 형태와 원본 첫 검사). 감정의 인자 없음은 직업 검사 뒤라 서버가 판정해야 한다 |
| D13 응답·관찰 | §3.3 표의 순서. 태워 관찰자는 `actorObservedFor`로 본인을 빼고 투명 행위자를 못 보는 관찰자를 건너뛴다. 감정은 관찰자 통지 없음. `world:room` 없음 | 원본 방 문구 두 개(태움·행운)를 이벤트 하나의 `jackpot`으로 싣는다 — 수신자가 같고 행운 문구는 태움 문구 뒤에만 온다 |
| D14 와이어 번호 | `PROTOCOL_VERSION` = 브랜치 merge-base의 develop 값 + 1(`BASE_V + 1`). 이 문서 시점 develop 56, item-give-command가 57을 쓰므로 그쪽이 먼저 병합되면 58. 병합 직전 develop이 앞서 있으면 develop을 병합한 뒤 develop 값 + 1로 다시 매긴다. 고칠 곳: `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md`·`item-burn-appraise.md` | 우편 D11·게시판 D14·go D13·give D14와 같은 규칙. 완료 기준은 숫자 대신 계산식으로 대조한다 |
| D15 병행 토픽 경계 | §3.6 자리만 쓰고 기존 줄을 바꾸거나 지우지 않는다(문서 명시 행 제외). 동결 파일 diff 0. 정보 유니온은 비교 바로 뒤 자리만 | item-give-command 삽입 지점과 변경되지 않은 줄로 떨어진 자리를 골라 텍스트 충돌이 없다. #344 엿봐가 정보 유니온을 쓸 가능성이 있어 비교 인접 자리로 한정한다 |
| D16 문서 | 새 기준 문서 `docs/specs/item-burn-appraise.md`(판정 표·흐름·마킹·알려진 차이·결정). `info-commands.md`는 모듈 표·와이어 요약·개요에 감정 행과 링크(B+4), `save-policy.md` 마킹 순서 표 `상점 팔아` 행 뒤 1행, `command-line-verbs.md` 매핑 2행과 남는 표 #343 행에서 `burn`·`info_obj` 제거, `transport-protocol.md` 명령 1줄·bump 이력 | `item-give.md`는 제목·범위가 `줘` 전용이고 교환이 별도로 정한다. 감정 상세를 `info-commands.md`(392)에 넣으면 #344와 같은 문서를 두고 다툰다. `items-equipment.md`(610)·`economy.md`는 건드리지 않는다 |
| D17 ONOBUN 상수 | `items/flags.ts`에 `ONOBUN = 48`(mtype.h:524)을 더하고 판정에 넣는다 | 원본 데이터에 해당 물건이 0개지만 비트 카탈로그는 원본 정의를 따른다. 빼면 데이터가 늘었을 때 조용히 달라진다 |
| D18 골든 fixture 없음 | 원본 줄 번호 표 테스트·행운 경계·소멸 property·마킹 순서·실소켓 통합으로 고정한다 | 새 수식은 행운 식 하나이고 입력이 정수 두 개라 표 테스트로 충분하다 |

## 5. Non-goals

- **`줘`** — item-give-command. **`교환`** — 후속 B(임무 비트 스키마 공백, item-give-command §5 메모).
- **UI 버튼·id 지목** — 세 동사는 입력란 전용이다.
- **기존 `item:burned`·`item:observed` 정리** — 착용 소각 이벤트 이름과 버리기 관찰의 `님` 부재는 그대로 둔다(D3·D4).
- **원본 쿼크 보정** — 컨테이너 내용물 미검사, `shotscur ≤ 0` 임무·이벤트 물건 소각 허용, 시각 창 행운 확률은 원본 그대로 옮긴다(보정하지 않는다).
- **대기 영속** — 대기는 라이브 전용이다(D7).
- **DM 투명(`PDMINV`)·`(*)` 표지** — DM 트랙·이름 표시 공통 규칙의 몫.

## 6. Open Questions

없음 — 이름 충돌(D3), 행운 식(D5), 영속 순서(D6), 대기 저장소(D7), 감정 와이어(D9), 문서 위치(D16)를 결정으로 닫았다.

## 7. Related Documents

- 기준 문서(신설): `docs/specs/item-burn-appraise.md`
- `docs/specs/info-commands.md`(비교 선례·W7·D3 action 확장 규칙), `docs/specs/items-equipment.md`(소지품 해석·착용 소각 `item:burned`), `docs/specs/save-policy.md`(#224 D8 마킹 순서·꼬리 이동 툼스톤), `docs/specs/shop-commands.md`(팔아 금화 가산·툼스톤), `docs/specs/name-matching.md`, `docs/specs/command-line-verbs.md`(남는 passthrough 표·로컬 거부 경계), `docs/specs/transport-protocol.md`
- 병행 토픽: 브랜치 `feature/item-give-command`(`docs/specs/item-give.md`, `git show dd8b09b0:docs/topics/item-give-command/spec.md`), 이슈 #344(도둑·탐색)
- 원본: `legacy/muhan/src/command2.c:1685-1754`(burn), `command3.c:958-1045`(info_obj), `global.c:369-370·385-386`, `misc.c:734-742`(please_wait), `mtype.h:101-139·486-526`
