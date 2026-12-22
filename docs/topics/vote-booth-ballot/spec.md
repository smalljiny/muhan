# 투표 — 투표소의 안건 투표와 누적 접속 시간(나이) Spec

**Status**: Draft
**Date**: 2026-12-22
**Author**: @mario
**Issue**: #347 (partial)

> **Scope**: 원본 `투표`(`vote`·`vote_cmnd`, `legacy/muhan/src/command11.c:184-388`) 한 명령과 그 선행 조건인 **누적 접속 시간 필드**. 투표소 방(RELECT 34)에서 21세 이상(또는 무적 이상 직업)의 캐릭터가 운영자가 올린 안건의 문항마다 a~g 중 하나를 고르고, 그 선택이 플레이어별 투표 문서로 저장된다. 다루는 것: 캐릭터 선택 필드 `playedSeconds`와 그 누적 처리기·세션 종료 정산, 나이 계산 순수 함수, 같은 필드를 쓰는 원본 특수 물약 주안과·노안과(pdice 1·3), 안건·투표 MongoDB 저장소, 안건 등록·마감·집계 운영 스크립트(저장소의 첫 운영 CLI), 와이어 명령 2·이벤트 2, composer `vote` 갈래와 입력란·표시. #347의 남은 갈래는 대화(`monster-keyword-talk`, 병행)다.

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:185`에 `투표`→`vote`가 있고 `interpretCommandLine.ts`의 `HANDLERS`에 행이 없어 passthrough(`debug:echo`)로 간다. 원본 명령 표는 `{ "투표", 79, vote }`(`global.c:363`)다. `docs/specs/command-line-verbs.md:149·155`의 남는 passthrough 표 #347 행에 `vote`가 있다. 이슈 #347 진행 표는 이 갈래를 "원본 안건 파일(ISSUE) 없음, 나이 판정용 누적 접속 시간 필드 없음, 여러 단계 입력(composer 갈래)"으로 막아 두었고, 2026-12-22 결정 코멘트가 셋을 정했다(나이 필드 추가, 안건은 MongoDB 문서 1건·투표는 플레이어별 문서·운영 스크립트, 안건 없음 문구).

#### 1.1.1 원본 판정 표 — `vote`(command11.c:184-249)·`vote_cmnd`(:252-388)

원문은 `iconv -f euc-kr -t utf-8 -c`로 읽은 실제 줄이다. 판정은 위에서 아래 순서다. 문구는 앞뒤 `\n`을 뺐다.

| # | 원본 | 판정·동작 | 원문 |
|---|---|---|---|
| V1 | :197-201 | `(18 + lasttime[LT_HOURS].interval/86400) < 21 && class < INVINCIBLE(9)` | "당신은 투표할 나이가 아닙니다." |
| V2 | :202-205 | `!F_ISSET(parent_rom, RELECT)`(방 플래그 34) | "투표소가 아닙니다." |
| V3 | :207-212 | `fopen(POSTPATH/ISSUE)` 실패 — 안건 파일 없음 | "투표할 안건이 없네요." |
| V4 | :214-218 | 첫 줄 `fgets(tmp, 256)` 뒤 `feof` — 파일이 비었거나 첫 줄에 줄바꿈이 없다. **`fclose` 없이 return**(파일 핸들 누수) | "현재 투표할 안건이 없습니다." |
| V5 | :221-223 | 첫 줄을 `sscanf("%d %s")`로 문항 수 `number`와 둘째 낱말로 나누고 낱말을 소문자화 | — |
| V6 | :224-241 | **주석 처리된** 블록: 문항 수를 못 읽으면 "투표시간이 아닙니다.", 둘째 낱말이 직업 이름이고 내 직업과 다르면 "당신은 투표할수 없습니다." — 도달하지 않는다 | (죽은 문구 둘) |
| V7 | :242-247 | 문항 수 `MIN(79, number)`를 `char`에 담고 현재 문항 0, PREADI(줄 입력 모드) 세우고 `vote_cmnd(0)` | — |
| **`vote_cmnd`** | | | |
| C0a | :266-287 | 투표 파일 `PLAYERPATH/vote/<이름>_v` 없음 → ISSUE를 다시 열어 둘째 줄(1번 문항)을 찍고 질문, 현재 문항 1 → 단계 2 | "\n<1번 문항>" + "당신의 선택은? : " |
| C0b | :288-296 | 투표 파일 있음 → 단계 1 | "당신은 이미 투표를 했습니다." + "당신의 선택을 바꾸시겠습니까? (y/n): " |
| C1a | :297-317 | 줄 첫 글자 `y`·`Y` → **기존 투표 파일을 즉시 `unlink`**(:300), 1번 문항 질문 → 단계 2 | "\n<1번 문항>" + "당신의 선택은? : " |
| C1b | :318-323 | 그 밖(빈 줄 포함) | "중단합니다." |
| C2a | :326-331 | `low(str[0])`이 `a`~`g`가 아님(빈 줄 포함) → 중단. 이미 모은 선택은 버린다 | "잘못된 선택입니다. 중단합니다." |
| C2b | :332-337 | 선택을 `up(c)`로 대문자로 담고, 현재 문항 ≥ 문항 수면 단계 3 | — |
| C2c | :338-370 | 아니면 ISSUE를 **처음부터 다시 읽어** 다음 문항 줄을 찍고 질문. 그 줄 다음 `fgets`가 EOF면 문항 수를 현재 문항으로 줄인다(:364-366) | "\n<다음 문항>" + "당신의 선택은? : " |
| C3 | :374-387 | 선택 문자열(문항 수 바이트)을 `open(O_CREAT\|O_RDWR)`(**`O_TRUNC` 없음**)으로 쓰고 끝 | "투표를 하였습니다." |

- **집계 명령이 없다.** 원본에는 안건 등록·집계 명령이 없고 운영자가 `ISSUE`를 손으로 쓰고 `vote/*_v` 파일을 직접 읽었다. 저장소에는 `ISSUE`·`vote/` 데이터가 없다.
- **안건 파일 형식**: 첫 줄 `<문항 수>[ <직업 이름>]`, 둘째 줄부터 한 줄에 문항 하나. 선택지 문구는 문항 줄 안에 운영자가 적는다(`a)…  b)…`) — 판정은 a~g 문자만 본다.
- **원본 결함**(포트가 재현하지 않는 것, §4 D2·D13·D15):
  - C1a는 다시 고르기 전에 기존 투표를 지운다 — `y` 뒤 잘못 고르거나 끊기면 투표가 사라진다.
  - V4 문구는 첫 줄에 줄바꿈이 없는 파일에서만 나온다. 머리 줄만 있고 줄바꿈이 있으면 C0a가 두 번째 `fgets` 실패로 남은 **머리 줄 자체를 1번 문항으로 찍는다**.
  - 마지막 문항 줄에 줄바꿈이 없으면 C2c의 미리 읽기가 EOF를 만나 그 문항을 묻지 않고 저장한다(첫 문항이 마지막이면 이 검사가 없어 묻는다).
  - `number`가 0 이하이면 첫 선택 뒤 바로 저장하고, 실제 문항 줄이 `number`보다 적으면 마지막 문항을 다시 찍는다.
  - C3는 자르지 않고 덮어써 예전 투표가 더 길면 꼬리가 남는다(C1a가 먼저 지우므로 보통 드러나지 않는다).

#### 1.1.2 원본 접속 시간 누적 — `lasttime[LT_HOURS].interval`

| 위치 | 동작 |
|---|---|
| `player.c:121-126`(`init_ply`) | 로그인 때 모든 `lasttime[i].ltime`을 `t - lasttime[LT_HOURS].ltime`만큼 민다 — **접속하지 않은 시간은 세지 않는다** |
| `player.c:219`·`:348-358`(`update_ply`) | `interval += t - ltime; ltime = t` — 벽시계 초를 그대로 더한다 |
| `update.c:49-50`·`:83-103`(`update_users`) | **20초마다** 접속한 모든 플레이어에 `update_ply`. DM은 건너뛴다(:93) |
| `player.c:325`(`uninit_ply`), `command5.c:1093`(끝) | 종료 때 `update_ply` — 마지막 20초 미만도 정산된다. DM도 여기서 한 번에 따라잡는다 |
| `magic1.c:540-553`(특수 물약) | pdice 1 주안과: `interval < 86400`이면 0, 아니면 −86400. pdice 3 노안과: +86400 |
| 나이를 읽는 곳 | 투표(:197, 21세), 결혼·청혼(:1134·:1169, 25세), 사용자검색 나이 열(`command5.c:535`), 정보 접속시간 줄(`command4.c:270-276`) |

`interval`은 32비트 `long`이다. 나이 = `18 + interval/86400`(정수 나눗셈) — 하루(86,400초) 접속이 한 살이다.

#### 1.1.3 포트 현황 (develop 0b717d9f, `PROTOCOL_VERSION` 70)

- **캐릭터 스키마** v8(`packages/shared/src/schema/character.ts` 227줄)에 누적 접속 시간 필드가 없다. 선택 필드 추가 선례(`schemaVersion` 유지·backfill 없음)는 성격 플래그·`upDmg`·`selfBuffs`·`trapPrepare`·`aliases`·`title`/`description`·`hpMaxBonus`/`mpMaxBonus`·`lastSeenAtMs` 여덟 번이다. 마지막 필드는 `lastSeenAtMs`(224행)다.
- **스냅샷**: `createMarkCharacterDirty(markDirty, now?, wallNowMs?)`(`world/markCharacterDirty.ts:211-230`)가 스냅샷마다 `lastSeenTick`·`lastSeenAtMs`를 찍는다. 정수 스칼라 필드는 `snapshotCharacter` 복사 목록을 바꾸지 않는다.
- **정확 일치 키 가드**(전수 grep, `EXPECTED_KEYS`·`SNAPSHOT_KEYS`·`toEqual([` 계열): `world/markCharacterDirty.test.ts:574-622` `EXPECTED_KEYS` = `Object.keys(characterSchema.shape).sort()` — 필드를 더하면 **반드시** 고친다. `ws/reconnectRevert.testutil.ts:123-142` `SNAPSHOT_KEYS` — 실 스냅샷의 키 집합이라 하니스가 새 키를 싣게 될 때만 고친다(§3.2.5). `world/registerWorldSlots.test.ts:29-35·57` — 슬롯 이름·인스턴스 순서. `client/.../composer.test.ts:286-287` — 시작 표·갈래 표 키. `client/.../combatLogFilter.test.ts:136·604`, `streamChannel.test.ts:60`, `transport/errorLifetime.test.ts:65` — 이벤트 전수 표.
- **세션 종료**: `ws/liveSessionLifecycleAdapter.ts`(148줄)의 `onSessionEnd`가 전투상태 되쓰기(`applyVitals`) → 라이브 등록 → `markCharacterDirty` → `release` 순서로 돈다. 사유(`evictedByNewLogin`·`graceExpired`·`idleTimeout`·`shutdown`·`quit`)를 가리지 않는다. graceful shutdown은 `worldClock.stop()` → `converge()`(모든 세션 `onSessionEnd`) → `saveEngine.shutdown()`(flush) 순서다(`index.ts:259-283`).
- **1Hz 플레이어 처리기 선례**: health-pulse·잠력격발 만료는 월드 시계 슬롯 + 지연 바인딩(`world/healthPulseBinding.ts`·`world/upDmgExpiryBinding.ts`)으로 꽂고, 처리기는 처음 보는 플레이어를 기준 시각으로 등록하고 레지스트리에서 사라진 플레이어를 지운다(`ws/healthPulseWiring.ts:111-127`). 등록 순서는 `world/registerWorldSlots.ts`가 소유한다.
- **방 플래그**: `world/roomFlags.ts`(90줄)에 RELECT(34)가 없다. 비트 판정은 `world/door.ts:80`의 `hasFlag(flags, bit)`. 기준 월드에서 RELECT 방은 **1999 `투표소` 하나**다(`data/world/rooms.json` flags `[0,0,0,0,4,0,0,0]`, 실측).
- **특수 물약**: `ws/handlers/itemUseSpecialPotion.ts`(214줄) D6이 pdice 1·3을 "효과 없음(나이 필드 없음)"으로 두었다. 데이터에 558 `주안과`(pdice 1)·950 `노안과`(pdice 3)가 있다(OSPECI). `itemUseDrink.special.test.ts:63-75`가 효과 없음을 고정한다.
- **나이 표시**: 정보(`describeStatusSheet.ts:106`)는 접속시간 줄을 빼고(info-commands H-D5), 사용자검색은 나이 열을 뺐다(info-commands W4 "포트 캐릭터에 누적 접속 시간 필드가 없다").
- **여러 단계 입력**: 원본 PREADI는 composer 갈래가 맡는다 — 우편·게시판·대장간·직업전환(`client/.../composer.ts` 122줄, 시작 표 4행·갈래 4개). 서버는 대화 상태를 갖지 않고 확정 명령 때 게이트를 다시 본다([`mail.md`](../../specs/mail.md) §composer 계약, [`smithy-forge.md`](../../specs/smithy-forge.md) D2). 갈래의 `notice` effect는 `client.rejectLocally`(오류 배너)로 나가고(`App.tsx:114`), 단계 질문은 입력란 `hint`로 낸다(대장간 선례).
- **비동기 저장소 명령 선례**: 사용자정보(`ws/handlers/finger.ts`·`ws/fingerDeps.ts`)·메모가 캐릭터별 직렬 레인(`createBankLane`, 진행 1 + 대기 4)에서 저장소를 읽고 `sendToCharacter`로 결과를 보낸다. 저장소는 라이브 월드 묶음의 선택 필드로 주입하고 없으면 명령을 등록하지 않는다.
- **운영 스크립트**: 선례가 **없다**. `packages/server/package.json` scripts는 `dev`·`build`·`type-check`·`lint`·`test`뿐이고 `packages/server/scripts/`가 없다. 루트 `scripts/`는 `verify-turbo-hash.mjs` 하나다. 부팅 env 스키마(`config/env.ts`)는 `WS_ALLOWED_ORIGINS`를 필수로 요구해 CLI가 그대로 쓰기 어렵다. DB 연결은 `db/connection.ts`의 `connectMongo(uri, dbName)`이다.

### 1.2 Purpose

입력란 `투표`가 원본 판정 순서·문구대로 투표소에서 안건 문항을 차례로 묻고 선택을 저장한다. 운영자는 서버 패키지의 운영 스크립트로 안건을 올리고 마감하고 집계한다. 그 전제로 캐릭터가 접속해 있는 동안 벽시계 시간을 누적해 원본 나이(18 + 누적 일수)를 얻고, 같은 필드를 바꾸는 원본 물약 둘이 효과를 낸다.

### 1.3 Mergeable Unit Check

#### #347 갈래 상태

| 갈래 | 동사 | 상태 |
|---|---|---|
| 도움말·?·환영 | help, welcome | 완료(PR #372, PROTOCOL 60) |
| 사용자정보 | pfinger | 완료(PR #393, PROTOCOL 69) |
| **투표(이 토픽)** | vote | 이 스펙 |
| 대화 | talk | 병행 토픽 `monster-keyword-talk` |

#### 목표와 결합 근거

목표는 G1(투표 판정·흐름), G2(누적 접속 시간·나이), G3(안건·투표 저장과 운영 스크립트), G4(입력란·composer·표시), G5(주안과·노안과)다.

- **G1·G3·G4는 의존 사슬이다.** G1은 G3의 안건이 없으면 V3에서 끝나 검증할 수 없고, G3만 병합하면 읽는 명령이 없는 컬렉션이 생기며, G4 없이 G1은 입력란에서 닿지 않는다.
- **G2는 혼자 배포될 수 있다**(분할 신호). 그래도 한 단위로 둔다. ① 사용자 결정이 "투표 토픽에서 필드를 넣는다"이다. ② G2만 병합하면 필드를 읽는 코드가 물약 둘뿐이라 누적이 맞는지 판정 경로(V1)로 확인할 수 없고, 투표가 따로 오면 실소켓 통합 시나리오(나이 경계 + 투표소 + 안건)를 두 번 만든다. ③ G2를 먼저 병합하면 누적이 며칠 일찍 시작되는 이점이 있으나, 기존 캐릭터가 모두 0에서 시작하는 결정(투표권까지 72시간 접속)이라 며칠 차이가 판정을 바꾸지 않는다.
- **G5는 G2의 쓰기 경로다.** 원본에서 이 필드를 바꾸는 경로는 누적(`update_ply`)과 물약 둘뿐이다. 하한(0)·상한 포화 규칙을 한 순수 모듈(`shared/progression/playTime.ts`)에 두고 두 쓰기 경로를 같은 PR에서 고정한다. 변경은 `case` 두 줄 + 테스트 갱신이다.
- 나이를 **읽기만** 하는 표시(정보 접속시간 줄, 사용자검색 나이 열)와 결혼(#37)은 넣지 않는다(D1). 기존 이벤트(`info:result`)의 형태를 바꾸는 다른 기준 문서의 결정이라 혼자 배포되는 후속이다.

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 명령 2·이벤트 2·컬렉션 2·선택 필드 1·슬롯 1을 더한다. 안건이 없으면 투표는 V3으로 끝나고 다른 명령은 바뀌지 않는다. 구버전 클라이언트는 `PROTOCOL_VERSION` 불일치로 핸드셰이크에서 막힌다 |
| 독립 되돌림 | 된다. 단, 되돌린 빌드의 strict `characterSchema`는 모르는 키 `playedSeconds`를 거부하므로 **서버를 내린 뒤, 되돌린 빌드를 띄우기 전에** `db.characters.updateMany({}, {$unset: {playedSeconds: ''}})`를 실행한다(`lastSeenAtMs` 선례 — 서버가 떠 있으면 세션 종료 정산이 키를 다시 만든다). `voteAgendas`·`voteBallots` 컬렉션은 되돌린 빌드가 읽지 않으니 남겨도 된다 |
| 다른 PR과 독립 | 된다. 병행 `monster-keyword-talk`(#347 대화)·`follow-group-commands`(#37 추종·그룹)와는 같은 등록 파일의 다른 줄이 겹친다(§3.10). 세 토픽이 모두 PROTOCOL 71로 진행하고 나중에 병합하는 쪽이 develop + 1로 다시 매긴다 |

## 2. Goals

- G1 `투표`: V1~V4, C0~C3의 판정 순서·원문을 재현한다. 서버는 대화 상태를 갖지 않고, 열기(`vote:open`)와 확정(`vote:cast`) 두 명령에서 같은 게이트(V1·V2·V3·V4)를 본다. 원본 결함(1.1.1 끝)은 D2·D13·D15로 정한다.
- G2 누적 접속 시간: 캐릭터 선택 필드 `playedSeconds`(초, 정수)를 더하고, 접속해 있는 동안 벽시계 초를 20초 주기로 라이브 캐릭터에 더하며 세션 종료에서 남은 초를 정산한다. 나이 = `18 + floor(playedSeconds / 86400)`. 기존 캐릭터는 키 부재 = 0(18세), `schemaVersion` 8 유지·backfill 없음.
- G3 안건·투표 저장: 안건은 `voteAgendas` 문서 1건, 투표는 캐릭터마다 `voteBallots` 문서 1건. 운영 스크립트 `ops:vote`가 안건 등록·교체·마감·재개·삭제·조회·집계를 한다. 게임 안 명령은 새로 두지 않는다.
- G4 입력란 `투표`가 `vote:open`을 보내고, composer `vote` 갈래가 원본 질문 순서(이미 투표 → y/n → 문항별 a~g)대로 줄을 받아 확정 명령 하나를 보낸다. 정상 입력란 줄은 `bad_payload`를 만들지 않는다.
- G5 특수 물약 주안과(pdice 1)는 누적을 하루 줄이고(하한 0), 노안과(pdice 3)는 하루 늘린다(상한 포화).

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 | 새/수정 |
|---|---|---|
| 나이·누적 순수 함수 `AGE_BASE_YEARS`(18)·`SECONDS_PER_AGE_YEAR`(86400)·`PLAYED_SECONDS_MAX`·`ageFromPlayedSeconds`·`addPlayedSeconds` | `packages/shared/src/progression/playTime.ts` | 새(< 50줄) |
| 저장 필드 `playedSeconds` | `packages/shared/src/schema/character.ts` — `lastSeenAtMs`(224) 뒤 | 수정(+4) |
| 배럴 노출 | `packages/shared/src/index.ts` — `prestige` 재노출(105) 뒤 | 수정(+3) |
| 누적 원장·처리기 `createPlayTimeLedger`·`createPlayTimeHandler`·`assembleAndBindPlayTime` | `packages/server/src/ws/playTimeWiring.ts` | 새(< 160줄) |
| 지연 바인딩 슬롯 `createPlayTimeBinding` | `packages/server/src/world/playTimeBinding.ts` | 새(< 60줄, `upDmgExpiryBinding.ts` 복제) |
| 슬롯 등록 순서 | `packages/server/src/world/registerWorldSlots.ts` — `healthPulse` 뒤 `playTime` | 수정(+4) |
| 세션 종료 정산 | `packages/server/src/ws/liveSessionLifecycleAdapter.ts` — 선택 dep `settlePlayTime?` | 수정(+≤12) |
| 주안과·노안과 | `packages/server/src/ws/handlers/itemUseSpecialPotion.ts` — `case 1`·`case 3` | 수정(+≤8) |
| 투표소 방 상수 `RELECT = 34` | `packages/server/src/world/roomFlags.ts` — `RPMEXT`(78) 뒤, `RFORGE` 앞 | 수정(+3) |
| 원문 표 `VOTE_TEXT`, 한도 상수, 명령 스키마 `voteOpenCommandSchema`·`voteCastCommandSchema` | `packages/shared/src/protocol/voteCommands.ts` | 새(< 90줄) |
| 이벤트 스키마 `voteComposingEventSchema`·`voteRecordedEventSchema` | `packages/shared/src/protocol/voteEvents.ts` | 새(< 50줄) |
| 안건 텍스트 해석 `parseAgendaText` | `packages/server/src/vote/agendaText.ts` | 새(< 120줄) |
| 저장소 `VoteRepository`(안건·투표 두 컬렉션), 저장소 seam `VoteStore` | `packages/server/src/repo/voteRepository.ts` | 새(< 220줄) |
| 순수 판정 `judgeVoteGate`·`judgeAgenda`·`judgeCast` | `packages/server/src/vote/voteRules.ts` | 새(< 90줄) |
| 흐름 `openVote`·`castVote` | `packages/server/src/vote/voteService.ts` | 새(< 140줄) |
| 핸들러 `createVoteOpenHandler`·`createVoteCastHandler` | `packages/server/src/ws/handlers/vote.ts` | 새(< 110줄) |
| deps·전용 레인 `assembleVoteDeps` | `packages/server/src/ws/voteDeps.ts` | 새(< 50줄) |
| 운영 env `parseOpsEnv` | `packages/server/src/ops/opsEnv.ts` | 새(< 40줄) |
| 운영 명령 `runVoteAgendaCli(argv, deps)` | `packages/server/src/ops/voteAgendaCli.ts` | 새(< 250줄) |
| 운영 진입점(연결·실행·종료) | `packages/server/src/ops/voteAgendaMain.ts` | 새(< 40줄, 커버리지 제외) |
| 주입·등록 | `liveWorldWiringBundle.ts`(`voteStore?`·`bindPlayTime?`), `liveWorldWiring.ts`(원장·정산·처리기·패스스루), `commandRegistryDeps.ts`, `router.ts`, `index.ts` | 수정 |
| 입력란 `interpretVoteCommand()` | `packages/client/src/commandLine/interpretVoteCommand.ts` | 새(< 20줄) |
| composer 갈래 `VoteComposerState`·`startVoteComposer`·`voteComposerBranch` | `packages/client/src/commandLine/composerVote.ts` | 새(< 110줄) |
| 표시 `describeVoteEvent` | `packages/client/src/components/describeVoteEvent.ts` | 새(< 40줄) |

### 3.2 누적 접속 시간 `playedSeconds`

#### 3.2.1 필드와 순수 함수

```ts
// character.ts — lastSeenAtMs 뒤
// 누적 접속 시간(선택, 초) — 오라클 lasttime[LT_HOURS].interval. 접속 중 벽시계 초를 20초마다 더하고
// 세션 종료에서 정산한다. 나이 = 18 + floor(값/86400). 키 부재 = 0. backfill·스키마 버전 변경 없음.
playedSeconds: z.int().min(0).max(PLAYED_SECONDS_MAX).optional(),
```

```ts
// packages/shared/src/progression/playTime.ts — 의존 없음(schema를 import하지 않는다)
export const AGE_BASE_YEARS = 18                 // command11.c:197 등의 18
export const SECONDS_PER_AGE_YEAR = 86_400       // 하루 접속 = 한 살
export const PLAYED_SECONDS_MAX = 2_147_483_647  // 원본 32비트 long 상한
export const VOTING_AGE = 21                     // command11.c:197
export function ageFromPlayedSeconds(seconds: number | undefined): number   // 18 + floor(max(0, s)/86400)
export function addPlayedSeconds(current: number | undefined, delta: number): number  // [0, MAX]로 포화, 정수
```

- `addPlayedSeconds`는 `current ?? 0`에 `delta`를 더해 0과 `PLAYED_SECONDS_MAX` 사이로 자른다. 주안과의 "86400 미만이면 0"(magic1.c:543-545)은 하한 포화와 같다.
- 결혼(#37, 25세)·정보 화면·사용자검색이 나중에 이 두 함수를 쓴다. `VOTING_AGE`만 투표 전용이다.

#### 3.2.2 누적 원장과 처리기 — `ws/playTimeWiring.ts`

원장은 캐릭터마다 **마지막 누적 기준 시각**(벽시계 ms)만 갖는 `Map<characterId, number>`이다. 라이브 객체가 진실이다 — 누적은 라이브 캐릭터의 `playedSeconds`를 바꾸고 등록·마킹한다.

```ts
export const PLAY_TIME_ACCRUAL_INTERVAL_SEC = 20   // update.c:49-50
export const PLAY_TIME_STEP_MAX_SEC = 300          // 한 번에 더하는 상한(벽시계 점프 방어, D4)
export interface PlayTimeLedger {
  /** 처리기 1Hz 호출 — 도래한 플레이어를 누적한다. */
  tick(): void
  /** 세션 종료 정산 — 기준점이 있으면 남은 초를 더한 문서를 돌려주고 기준점을 지운다. 없으면 같은 문서. */
  settle(characterId: string, character: Character): Character
}
export function createPlayTimeLedger(deps: {
  liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register' | 'list'>
  combatRegistry: Pick<CombatRegistry, 'get'>
  markCharacterDirty: MarkCharacterDirty
  wallNowMs: () => number
  logger: EntryLogger
}): PlayTimeLedger
```

`tick()`(월드 시계 1Hz 슬롯이 부른다):

1. **정리·등록**: 레지스트리에 없는 id의 기준점을 지운다. 처음 보는 id는 기준점 = 지금(누적하지 않음). 로그인 전 시간은 세지 않는다(원본 `init_ply`의 ltime 이동과 같은 효과). health-pulse `dueCharacterIds` 구조를 따른다.
2. **도래 판정**: `elapsedMs = now - anchor`. 음수(벽시계 역행)면 기준점 = 지금, 누적 없음. `elapsedMs < 20_000`이면 건너뜀.
3. **누적**: `seconds = min(floor(elapsedMs/1000), 300)`. 기준점은 `anchor + floor(elapsedMs/1000)*1000`(남는 ms 보존)으로 옮기되 300초 상한에 걸렸으면 지금으로 맞춘다.
4. **확정**: 라이브를 다시 읽고, 등록 전투상태가 있으면 `applyVitals`로 hp·mp를 얹은 문서에 `addPlayedSeconds`를 적용해 `liveRegistry.register({...live, character})` 후 `markCharacterDirty(id, character)`. 전투상태 되쓰기는 세션 중 hp·mp의 진실이 전투상태라 낡은 문서 hp가 저장되지 않게 하려는 것이다(물약 문서 확정 선례). 전투 파생값과 무관한 필드라 전투상태 재조립은 하지 않는다.
5. 예외는 플레이어 단위로 격리해 `{err, characterId}` error 로그를 남기고 다음으로 간다(health-pulse 7단계와 같다).

`settle(characterId, character)`(세션 종료):

- 기준점이 없으면(처리기가 아직 보지 못했거나 바인딩이 없는 조립) `character`를 그대로 돌려준다 — 키를 만들지 않는다.
- 있으면 위 3과 같은 규칙(음수 0, 상한 300)으로 초를 더한 새 문서를 돌려주고 기준점을 지운다. 20초 미만도 정산한다(원본 `uninit_ply`).

#### 3.2.3 세션 종료 정산 — `liveSessionLifecycleAdapter.ts`

`LiveSessionLifecycleAdapterDeps`에 선택 필드를 하나 더한다.

```ts
/** 누적 접속 시간 정산(선택) — 기준점이 있으면 남은 초를 더한 문서. 없으면 정산하지 않는다(테스트 조립). */
readonly settlePlayTime?: (characterId: string, character: Character) => Character
```

`onSessionEnd` 순서: (1) 전투상태 되쓰기 → **(1.5) `settlePlayTime`** → (2) 라이브 등록 → (3) `markCharacterDirty` → (4) `release`. 되쓰기 뒤에 두는 것은 정산이 hp를 바꾸지 않기 때문이고, 등록 앞에 두는 것은 라이브와 스냅샷이 같은 값을 갖게 하려는 것이다. 사유를 가리지 않는다 — `shutdown`도 같은 경로라 graceful shutdown은 정산 → flush 순서가 된다.

#### 3.2.4 조립

- `world/playTimeBinding.ts`: `upDmgExpiryBinding.ts`와 같은 계약(바인딩 전 no-op, 2회 바인딩 throw, 슬롯 참조 안정). 슬롯 이름 `playTime`, `intervalSec: 1`.
- `world/registerWorldSlots.ts`: `WorldSlotSources`에 `playTime: WorldTickSlot`, `healthPulse` 뒤에 등록. 순서 근거: 누적은 다른 슬롯이 읽지 않는 필드라 순서 제약이 없고, 끝에 두면 기존 순서 단언(upDmgExpiry < creatureTick < healthPulse)이 그대로다.
- `liveWorldWiringBundle.ts`: `bindPlayTime?: (handler: PlayTimeHandler) => void`(`bindRoomChanged` 뒤). 같은 자리에 테스트 seam `wallNowMs?: () => number`(기본값 `systemWallClockMs`)를 둔다 — §3.11 실소켓 통합 6번("가짜 벽시계를 주입한 조립")이 `mongoSocketHarness.testutil.ts`에서 이 seam을 쓴다.
- `liveWorldWiring.ts`: 수명 어댑터 생성(383) **앞**에 `const playTime = createPlayTimeLedger({..., wallNowMs: bundle.wallNowMs ?? systemWallClockMs, ...})`, 어댑터에 `settlePlayTime: playTime.settle`, `assembleAndBindHealthPulse`(528-536) 뒤에 `bundle.bindPlayTime?.(() => playTime.tick())`. 원장은 처리기와 어댑터가 **같은 인스턴스**를 공유한다(공유하지 않으면 정산이 처리기가 이미 더한 구간을 다시 더한다).
- `index.ts`: `createPlayTimeBinding()`을 다른 지연 바인딩 뒤에 1회 만들고, 묶음에 `bindPlayTime`, 슬롯 등록에 `playTime: playTimeBinding.slot`.

#### 3.2.5 영속·키 가드

- 누적은 기존 지연 저장(write-behind)에 실린다. 접속한 플레이어마다 20초에 한 번 마킹하므로 저장 주기(기본 120초)마다 접속자 문서가 한 번씩 쓰인다(health-pulse가 이미 주기 마킹을 하므로 새 부하 성격이 아니다). 즉시 저장을 더하지 않는다.
- `markCharacterDirty.ts`·`snapshotCharacter`는 바꾸지 않는다(정수 스칼라). `markCharacterDirty.test.ts` `EXPECTED_KEYS`에 `'playedSeconds'`를 `'noTells'`(603)와 `'race'`(604) 사이에 더한다.
- `reconnectRevert.testutil.ts` `SNAPSHOT_KEYS`: 그 하니스가 `bindPlayTime`을 주지 않으면 기준점이 생기지 않아 정산이 키를 만들지 않으므로 **바꾸지 않는다**. 구현 Story는 `reconnectRevert.regression.test.ts`를 돌려 확인하고, 하니스가 운영 조립(`index.ts`)과 같은 바인딩을 쓰는 것으로 드러나면 `'playedSeconds'`를 `'name'`(136)과 `'race'`(137) 사이에 더한다.
- hydrate overlay는 `characterPatchSchema`(`partial()` 파생)라 고칠 것이 없다.

### 3.3 안건·투표 저장 — `repo/voteRepository.ts`

| 컬렉션 | 문서 | 인덱스 |
|---|---|---|
| `voteAgendas` | `{_id: 'current', schemaVersion: 1, revision: int≥1, open: boolean, questions: string[1..79](각 1..500자), updatedAt: Date}` — 늘 0건 또는 1건 | 없음(`_id` 자연키) |
| `voteBallots` | `{_id: characterId, schemaVersion: 1, revision: int≥1, choices: /^[A-G]{1,79}$/, castAt: Date}` — 캐릭터마다 0건 또는 1건 | `{revision: 1}`(집계·정리) |

```ts
export interface VoteAgenda { revision: number; open: boolean; questions: readonly string[] }
export interface VoteBallot { revision: number; choices: string; castAt: Date }
export interface VoteStore {                       // 게임 서버가 쓰는 면
  readAgenda(): Promise<VoteAgenda | null>
  readBallot(characterId: string): Promise<VoteBallot | null>
  writeBallot(characterId: string, revision: number, choices: string): Promise<void>  // replaceOne upsert
}
// VoteRepository는 VoteStore를 구현하고, 운영 스크립트용으로 아래를 더한다.
replaceAgenda(questions: readonly string[]): Promise<{ revision: number; removedBallots: number }>
setAgendaOpen(open: boolean): Promise<boolean>     // 안건이 없으면 false
removeAgenda(): Promise<{ removed: boolean; removedBallots: number }>
listBallots(revision: number): Promise<readonly VoteBallot[]>
init(): Promise<void>                              // {revision:1} 인덱스 보장
```

- 저장 경계는 서버 전용 Zod 스키마(`memoRepository.ts` 선례)로 읽기·쓰기 모두 검증한다. 필터에는 검증한 서버 값(`characterId` 비지 않은 문자열, `revision` 정수)만 넣는다.
- 쓰기는 SaveEngine 밖 **즉시 쓰기**다(메모·우편 선례). 투표는 캐릭터 문서를 바꾸지 않으므로 dirty 마킹이 없다(D21).
- `replaceAgenda`: 현재 `revision`(없으면 0) + 1로 `replaceOne({_id:'current'}, …, {upsert:true})`(open: true) 뒤 `deleteMany({revision: {$ne: 새 revision}})`. 두 쓰기는 트랜잭션이 아니다 — 사이에 들어온 옛 revision 투표는 다음 교체·삭제가 지우고, 그 전까지는 판정·집계가 revision으로 거른다(D10).
- 게임 서버는 안건을 **캐시하지 않는다** — `vote:open`·`vote:cast`마다 읽는다. 운영 스크립트의 변경이 서버 재시작 없이 다음 명령에 반영된다. 투표는 드문 명령이라 조회 비용이 작다.
- 삭제된 캐릭터의 투표 문서는 지우지 않고 집계에 넣는다(원본도 자살 뒤 `vote/` 파일이 남았다, D26).

### 3.4 운영 스크립트 — `ops:vote`

저장소의 첫 운영 CLI다. 위치·형태를 선례로 정한다(D25).

- **실행**: 개발 `pnpm --filter server ops:vote <하위 명령> [인자]` — `package.json` scripts `"ops:vote": "tsx --env-file-if-exists=../../.secrets/dev/.env src/ops/voteAgendaMain.ts"`(`dev` 스크립트와 같은 env 파일 관례). 운영 배포는 빌드 산출물 `node --env-file=<env 파일> packages/server/dist/ops/voteAgendaMain.js <하위 명령>`.
- **env**: `ops/opsEnv.ts`의 `parseOpsEnv(process.env)` = `EnvSchema.pick({MONGODB_URI, MONGODB_DB_NAME})` 파싱. 게임 서버 전용 필수 값(`WS_ALLOWED_ORIGINS` 등)을 요구하지 않는다. 실패는 필드 이름만 stderr에 쓰고(값은 쓰지 않는다) 종료 코드 2.
- **구조**: `voteAgendaMain.ts`는 env → `connectMongo` → `new VoteRepository(db)`·`init()` → `runVoteAgendaCli(argv, {repo, readFile, out, err})` → 연결 닫기 → `process.exitCode`만 한다(커버리지 제외, `index.ts` 선례). 모든 분기는 `runVoteAgendaCli`에 있고 출력은 주입한 `out(line)`·`err(line)`(`process.stdout.write`·`process.stderr.write` 래퍼)로 낸다 — `console.log`를 쓰지 않는다.
- 게임 서버가 떠 있는 동안 실행해도 된다(서버는 안건을 캐시하지 않는다, 3.3).

| 하위 명령 | 동작 | 출력(한국어 한 줄 이상) | 종료 코드 |
|---|---|---|---|
| `set <파일> --yes` | 원본 `ISSUE` 형식 UTF-8 파일을 `parseAgendaText`로 해석해 안건을 등록·교체한다. 새 revision, `open: true`, 이전 revision 투표 삭제 | `안건 revision <n> 등록 — 문항 <m>개, 지운 투표 <k>건` + 해석 경고 줄들 | 0 |
| `set <파일>`(`--yes` 없음) | 해석만 하고 쓰지 않는다(미리 보기). 문항 목록과 지워질 투표 수를 찍는다 | `미리 보기 — --yes를 붙이면 등록합니다` | 1 |
| `show` | 현재 안건(revision·진행 여부·문항) | 없으면 `안건 없음` | 0 |
| `close` / `open` | `open` 값을 바꾼다. 투표는 그대로 둔다 | `안건 revision <n>: 마감` / `진행` | 안건 없음이면 1 |
| `tally` | 현재 revision 투표를 문항별 A~G로 센다 | 아래 형식 | 안건 없음이면 1 |
| `remove --yes` | 안건 문서와 모든 투표 문서를 지운다 | `안건 삭제 — 지운 투표 <k>건` | 0(`--yes` 없으면 미리 보기 후 1) |
| 그 밖 | 사용법 | 사용법 여러 줄(stderr) | 1 |
| DB 오류 | — | `DB 오류: <메시지>`(stderr) | 2 |

집계 출력:

```
안건 revision 3 (진행 중) — 투표 12명
1. 새 사냥터를 열까요? a) 연다 b) 미룬다
   A 7  B 5  C 0  D 0  E 0  F 0  G 0
2. ...
```

선택 길이가 문항 수와 다른 투표 문서(정상 경로로는 생기지 않음)는 세지 않고 `형식이 맞지 않는 투표 <k>건` 줄을 더한다.

**안건 텍스트 해석**(`vote/agendaText.ts`, 순수, 서버 패키지 — CLI와 테스트가 쓴다):

| 입력 | 결과 |
|---|---|
| 줄 끝 `\r\n`·`\n` | 줄바꿈으로 나눈다. 각 줄의 끝 `\r`을 지운다 |
| 첫 줄이 `^\s*[+-]?\d+`로 시작하지 않음 | 오류 "첫 줄에 문항 수가 없습니다"(원본 V6 `n < 1`은 주석이라 쓰레기 값으로 진행했다) |
| 문항 수 ≤ 0 | 오류 "문항 수는 1 이상이어야 합니다"(원본은 한 문항을 묻고 저장했다) |
| 첫 줄 둘째 낱말(직업 이름) | 무시하고 경고 "직업 제한은 원본에서도 쓰이지 않아 무시합니다"(V6) |
| 파일 끝의 빈 줄들 | 버린다 |
| 문항 = 둘째 줄부터 `min(문항 수, 79, 남은 줄 수)`줄 | 문항 수 > 79면 경고 "79문항까지만 씁니다", 문항 수 > 줄 수면 경고 "문항 줄이 <k>개뿐이라 <k>문항으로 줄입니다", 줄 수 > 문항 수면 경고 "뒤의 <k>줄은 쓰지 않습니다" |
| 쓰는 문항 중 빈 줄(공백만 포함) | 오류 "<i>번 문항이 비었습니다" |
| 문항 500자 초과 | 오류 "<i>번 문항이 500자를 넘습니다" |
| 문항 0개 | 오류 "문항이 없습니다"(원본은 머리 줄을 문항으로 찍었다) |
| 제어 문자(탭 제외 U+0000-U+001F·U+007F) | 오류 "<i>번 문항에 제어 문자가 있습니다" |

결과는 `{ok: true, questions, warnings} | {ok: false, error}`이고 던지지 않는다. 문항 앞뒤 공백은 보존한다(원본이 줄을 그대로 찍었다).

### 3.5 판정과 서버 흐름

#### 3.5.1 순수 판정 — `vote/voteRules.ts`

```ts
type VoteGateRejection = 'tooYoung' | 'notBooth'
judgeVoteGate(character: { class: number; playedSeconds?: number }, roomFlags: readonly number[] | undefined): VoteGateRejection | null
// ① ageFromPlayedSeconds(playedSeconds) < VOTING_AGE && class < INVINCIBLE → 'tooYoung'  (V1)
// ② roomFlags === undefined || !hasFlag(roomFlags, RELECT) → 'notBooth'                  (V2)
type AgendaRejection = 'noAgenda' | 'closed'
judgeAgenda(agenda: VoteAgenda | null): AgendaRejection | null     // null → noAgenda(V3), !open → closed(V4)
judgeCast(agenda: VoteAgenda, revision: number, choices: string): 'agendaChanged' | null
// agenda.revision !== revision || choices.length !== agenda.questions.length → agendaChanged
```

`INVINCIBLE`은 `combat/constants.ts`, `RELECT`은 `world/roomFlags.ts`, `hasFlag`은 `world/door.ts`에서 가져온다. 나이는 라이브 캐릭터 값으로 판정한다 — 처리기 누적 주기만큼(최대 20초) 늦을 수 있고 원본도 `update_users` 주기만큼 늦었다(D6).

#### 3.5.2 `vote:open` — 열기

1. **동기**: 라이브 없음 → `error{internal, VOTE_TEXT.internal}`. `judgeVoteGate` → `tooYoung`·`notBooth`이면 `error{rule_rejected, 원문}`(V1 → V2 순서). 통과하면 캐릭터별 투표 레인에 넣고 `undefined`. 레인 포화 → `error{rule_rejected, VOTE_TEXT.busy}`.
2. **레인 차례** `openVote(deps, characterId, correlationId)`:
   1. 라이브를 다시 읽는다. 없으면(세션 종료) 아무것도 보내지 않는다.
   2. `store.readAgenda()` → `judgeAgenda`: `noAgenda` → "투표할 안건이 없네요."(V3), `closed` → "현재 투표할 안건이 없습니다."(V4). 거부는 `sendToCharacter`로 `error{rule_rejected, 원문, correlationId}`.
   3. `store.readBallot(characterId)` → `alreadyVoted = ballot !== null && ballot.revision === agenda.revision`(C0a/C0b 분기 입력).
   4. `vote:composing{revision, questions, alreadyVoted}`를 본인에게 보낸다.
3. 저장소 오류: error 로그(`characterId`·`type`만) + `error{internal}`.

V1·V2를 레인 밖 동기 단계에서 보는 것은 원본 순서(나이 → 방 → 파일)를 지키면서 DB를 읽기 전에 끝나는 거부를 즉시 돌려주기 위해서다. 레인 차례에서 V1·V2를 다시 보지 않는다 — 확정이 다시 본다.

#### 3.5.3 `vote:cast` — 확정

1. **동기**: 라이브 없음 → internal. `judgeVoteGate` 재검사 → V1·V2 원문 거부. 통과하면 같은 레인에 넣는다(포화 → busy).
2. **레인 차례** `castVote(deps, characterId, {revision, choices}, correlationId)`:
   1. 라이브 재조회, 없으면 송신 없음.
   2. `readAgenda` → `judgeAgenda`(V3·V4 원문).
   3. `judgeCast` → `agendaChanged`이면 `error{rule_rejected, VOTE_TEXT.agendaChanged}`("투표 안건이 바뀌었습니다. 다시 투표하세요.").
   4. `writeBallot(characterId, revision, choices)` — 같은 캐릭터의 기존 문서를 통째로 바꾼다(원본 `O_TRUNC` 없는 덮어쓰기 결함은 재현하지 않는다).
   5. 본인에게 `vote:recorded{}` — 표시 "투표를 하였습니다."(C3).
3. 저장소 오류는 열기와 같다. 쓰기 실패면 `vote:recorded`를 보내지 않는다.

거부는 모두 명령 `id`를 `correlationId`로 반향한다. 성공 이벤트(`vote:composing`·`vote:recorded`)는 상태 통지라 `correlationId`가 없다(`forge:composing`·`finger:result` 선례).

#### 3.5.4 레인

`ws/voteDeps.ts`의 `assembleVoteDeps(castDeps, store, resolveRoomById)`가 투표 전용 `createBankLane` 인스턴스(진행 1 + 대기 4)를 한 번 만든다. 열기와 확정이 같은 레인을 쓰므로 한 캐릭터의 열기·확정은 직렬이다. `store`가 없으면 `undefined`(명령 미등록 → `unknown_type`). 방 플래그는 `resolveRoomById(live.character.currentRoom)?.flags`로 읽는다.

### 3.6 와이어 — PROTOCOL 70 → 71

**명령**(`protocol/voteCommands.ts`, strict):

| 명령 | 필드 |
|---|---|
| `vote:open` | `id?` |
| `vote:cast` | `revision: int ≥ 1`, `choices: string`(`/^[A-G]{1,79}$/`), `id?` |

**이벤트**(`protocol/voteEvents.ts`, strict):

```ts
vote:composing { revision: int>=1; questions: string[](1..79, 각 1..500자); alreadyVoted: boolean }
vote:recorded  { }
```

`questions` 원소는 길이만 검증한다(운영자가 쓴 저장 값 — 금지 문자 검사를 하지 않는다, `finger:result.name` 선례). 한도 상수 `VOTE_QUESTION_MAX = 79`·`VOTE_QUESTION_TEXT_MAX = 500`·`VOTE_CHOICES = 'ABCDEFG'`는 `voteCommands.ts`에 두고 서버 저장 경계·해석기도 같은 상수를 쓴다.

**문구 표** `VOTE_TEXT`(항목마다 원본 줄 번호 주석):

| 키 | 문구 | 출처 |
|---|---|---|
| `tooYoung` | 당신은 투표할 나이가 아닙니다. | :199 |
| `notBooth` | 투표소가 아닙니다. | :203 |
| `noAgenda` | 투표할 안건이 없네요. | :210 |
| `closed` | 현재 투표할 안건이 없습니다. | :216 |
| `alreadyVoted` | 당신은 이미 투표를 했습니다. | :290 |
| `changePrompt` | 당신의 선택을 바꾸시겠습니까? (y/n): | :291 |
| `choicePrompt` | 당신의 선택은? : | :281·:313·:360 |
| `aborted` | 중단합니다. | :320 |
| `invalidChoice` | 잘못된 선택입니다. 중단합니다. | :328 |
| `recorded` | 투표를 하였습니다. | :384 |
| `agendaChanged` | 투표 안건이 바뀌었습니다. 다시 투표하세요. | 포트(D10) |
| `busy` | 투표를 처리하고 있습니다. 잠시 후 다시 하세요. | 포트(사용자정보 레인 문구 형식) |
| `internal` | 투표를 처리할 수 없습니다 | 포트(`FINGER_TEXT.internal` 형식) |

프롬프트 두 개(`changePrompt`·`choicePrompt`)는 원문 끝 공백까지 그대로 둔다.

**번호**: `PROTOCOL_VERSION` 71(병합 직전 develop 70 + 1). 판별 union variant를 더하면 구버전이 거부해 올린다. 병행 `monster-keyword-talk`·`follow-group-commands`도 71로 진행하므로 **나중에 병합하는 쪽이 develop + 1로 다시 매긴다**. 고칠 곳:

- `packages/shared/src/protocol/version.ts`: 값 71, 머리 주석 변경 이력 목록(70 항목 뒤)에 "71 — vote-booth-ballot: 투표 명령 vote:open·vote:cast와 이벤트 vote:composing·vote:recorded. 판별 union variant 넷 추가로 구버전이 거부한다. 병합 직전 develop 값(70) + 1이며, 앞서면 develop + 1로 다시 매긴다(D18)." 단락을 더한다. 기존 항목은 지우지 않는다.
- `version.test.ts`: 테스트 이름 "…버전은 71이다"와 `toBe(71)`. `index.test.ts:97`: `toBe(71)`.
- `docs/specs/transport-protocol.md` `version.ts` 단락: 값 71. 기존 "직전 bump(69 → 70 …)" 행의 **맨 앞 단어만** "그 전 bump"로 바꾸고, 그 **위에** 새 행 "직전 bump(70 → 71, 프로토콜 v71)는 #347 `투표`의 명령 `vote:open`·`vote:cast`와 이벤트 `vote:composing`·`vote:recorded` 신설이다(`protocol/voteCommands.ts`·`protocol/voteEvents.ts`). 판별 union variant를 더하면 구버전이 거부해 올렸고, 번호는 병합 직전 develop(70) + 1이며 상세는 [`vote-ballot.md`](vote-ballot.md)가 소유한다."를 더한다. 아래 행들은 보존한다.
- 재번호 때(나중 병합 쪽): 위 숫자 네 곳(`version.ts` 값·이력 단락의 번호와 "develop 값", `version.test.ts` 이름·단언, `index.test.ts`, `transport-protocol.md` 값·새 행)을 develop + 1로 바꾸고, 먼저 병합된 쪽 행을 "그 전 bump"로 내린 뒤 이 토픽 행을 그 위에 둔다.

### 3.7 입력란·composer·표시

**입력란**(`interpretVoteCommand`): 원본 `vote`는 `cmnd` 인자를 읽지 않는다. 인자를 모두 버리고 로컬 거부 없이 `vote:open{}`을 보낸다(대장간 `interpretForgeCommand` 선례). `HANDLERS`에 `['vote', interpretVoteCommand]` 한 행.

**composer `vote` 갈래**(`composerVote.ts`):

```ts
type VoteComposerState =
  | { kind: 'vote'; stage: 'change'; revision: number; questions: readonly string[] }
  | { kind: 'vote'; stage: 'choose'; revision: number; questions: readonly string[]; index: number; choices: string }
startVoteComposer(event) // alreadyVoted ? 'change' : 'choose'(index 0, choices '')
```

| 상태 | 입력 줄 | 결과 | 원본 |
|---|---|---|---|
| (시작) | `vote:composing{alreadyVoted: true}` | `change` | C0b |
| (시작) | `vote:composing{alreadyVoted: false}` | `choose`, index 0 | C0a |
| `change` | 첫 글자 `y`·`Y` | `choose`, index 0, effect 없음 | C1a(기존 투표는 지우지 않는다, D15) |
| `change` | 그 밖(빈 줄·앞 공백 포함) | idle + notice "중단합니다." | C1b |
| `choose` | 첫 글자를 ASCII 소문자로 바꾼 값이 `a`~`g` 아님(빈 줄·앞 공백·전각 포함) | idle + notice "잘못된 선택입니다. 중단합니다." | C2a |
| `choose` | 유효, `index + 1 < questions.length` | `index + 1`, `choices + 대문자` | C2b·C2c |
| `choose` | 유효, 마지막 문항 | idle + send `vote:cast{revision, choices: choices + 대문자}` | C2b → C3 |

- 자리표시(`prompt`): `change` → `VOTE_TEXT.changePrompt`, `choose` → `VOTE_TEXT.choicePrompt`(원본 프롬프트 원문).
- 힌트(`hint`): `change` → `''`(질문 문장은 이벤트 로그에 있다), `choose` → `questions[index]`(현재 문항). 원본은 문항을 스크롤에 찍었지만 composer에는 로그 줄 effect가 없고 `notice`는 오류 배너로 나가므로 2번째 이후 문항은 힌트로만 보인다(D20).
- 공통 규칙(새 시작 이벤트가 진행 중 갈래를 덮음, 연결·세션·캐릭터 변화 때 초기화, 활성 중 줄은 별칭·대기열·해석을 거치지 않음, 확정 거부 때 초안 없음)은 `useComposer`의 것을 그대로 쓴다([`mail.md`](../../specs/mail.md) §composer 계약).
- `composer.ts`: `ComposerState` 합집합·`ComposerStartType`에 `'vote:composing'`, 시작 표에 `'vote:composing': (event) => startVoteComposer(event)` 행, 갈래 표에 `vote: voteComposerBranch`를 `classChange` 행 뒤에 더한다. 머리 주석의 "더할 자리" 목록에 한 줄.

**표시**(`describeVoteEvent`):

| 이벤트 | 로그 행 |
|---|---|
| `vote:composing{alreadyVoted: false}` | `questions[0]`(원본 C0a의 1번 문항 줄) |
| `vote:composing{alreadyVoted: true}` | "당신은 이미 투표를 했습니다."(C0b. y/n 질문은 자리표시) |
| `vote:recorded` | "투표를 하였습니다." |

- `EventLog` `MULTILINE_EVENT_TYPES`에 `'vote:composing'`을 더한다(문항의 앞·사이 공백을 보존한다).
- 분류: `combatLogFilter` 둘 다 `false`(비전투), `errorLifetime` 둘 다 `true`(본인 명령의 결과 — `forge:composing`·`finger:result` 선례), `streamChannel`은 희소 표 기본값 `'game'`이라 소스는 바꾸지 않고 테스트 EXPECTED만 더한다.

### 3.8 주안과·노안과 — `itemUseSpecialPotion.ts`

```ts
case 1:
  // :542-545 — 누적 접속 시간 하루 감소(하한 0).
  return commitCharacter(deps, input, (c) => ({ ...c, playedSeconds: addPlayedSeconds(c.playedSeconds, -SECONDS_PER_AGE_YEAR) }))
case 3:
  // :551-553 — 하루 증가(상한 포화).
  return commitCharacter(deps, input, (c) => ({ ...c, playedSeconds: addPlayedSeconds(c.playedSeconds, SECONDS_PER_AGE_YEAR) }))
```

- 확정은 pdice 2(성향과)와 같은 `commitCharacter`(라이브 재조회 → `applyVitals` → `commitRefreshedCharacter` → 본인 `character:stats`)다. 라이브 엔트리가 없으면 `error{internal}`만 돌려주고 소비·통지하지 않는 규칙도 같다. 원본은 효과 문구 없이 "당신은 <물건>을 먹었습니다."만 찍으므로 새 문구가 없다.
- 머리 표의 pdice 1·3 행을 "누적 접속 시간 ∓1일(`addPlayedSeconds`)"로, `default` 주석을 "pdice 6은 데이터에 없다"로 고친다.
- 누적 처리기와 경합하지 않는다 — 둘 다 동기 구간에서 라이브를 다시 읽고 바꾼 값을 등록한다. 물약이 바꾼 값 위에 다음 누적이 더해진다.

### 3.9 동결·삽입 자리·줄 수

**동결**(바꾸지 않는다): `ws/fsm/sessionFsm.ts`, `ws/plugin.ts`, `world/liveCharacterEntry.ts`(hydrate), `world/worldClock.ts`, `world/markCharacterDirty.ts`, `ws/healthPulseWiring.ts`, `ws/tickHandlerWiring.ts`, `world/door.ts`(`hasFlag` import만), `combat/constants.ts`(import만), `client/.../oracleVerbTable.ts`(행이 이미 있다), `client/.../useComposer.ts`, `client/App.tsx`, `config/env.ts`(`EnvSchema` import만), `db/connection.ts`(import만), `ws/infoDeps.ts`(`systemWallClockMs` import만), info 계열(`describeStatusSheet.ts`·`infoCommand.ts`·`whoList.ts`).

**수정 파일 줄 수 기준**(develop 0b717d9f 실측 B, 증가 N). 삽입 자리는 #347 기존 항목(사용자정보 `finger`) 바로 뒤를 우선했고, 그 자리를 병행 `monster-keyword-talk`도 노릴 수 있는 파일은 다른 #347 항목(도움말·환영) 뒤를 골랐다(§3.10).

| 파일 | B | 삽입 자리 | N |
|---|---|---|---|
| `packages/shared/src/schema/character.ts` | 227 | `lastSeenAtMs`(224) 뒤 + import 1줄(4행 뒤) | +5 |
| `packages/shared/src/index.ts` | 144 | `prestige` 재노출(105) 뒤 | +3 |
| `packages/shared/src/protocol/commands.ts` | 773 | import: `fingerLookupCommandSchema` import(33) 뒤 / union: `fingerLookupCommandSchema,`(583) 뒤 | +4 (777, 800 미만) |
| `packages/shared/src/protocol/events.ts` | 783 | import: `fingerEvents`(64) 뒤 / union: `fingerEvents.fingerResultEventSchema,`(655) 뒤 | +4 (787, 800 미만 — 병행 두 토픽이 같은 크기로 더해도 795) |
| `packages/shared/src/protocol/index.ts` | 442 | `fingerEvents` 재노출(293) 뒤 | +≤12 |
| `packages/shared/src/protocol/version.ts`·`version.test.ts`·`index.test.ts` | 102·13·129 | 값·이력·단언 | +3·±0·±0 |
| `packages/server/src/world/roomFlags.ts` | 90 | `RPMEXT`(78) 뒤, `RFORGE`(80) 앞 | +3 |
| `packages/server/src/world/registerWorldSlots.ts` | 37 | `WorldSlotSources.healthPulse`(12) 뒤, 등록 `healthPulse`(36) 뒤, 머리 주석 | +4 |
| `packages/server/src/world/registerWorldSlots.test.ts` | 60 | 정확 일치 목록 두 곳(29-35·57)에 `playTime` 끝, `sources()` 픽스처 | +≤6 |
| `packages/server/src/ws/liveSessionLifecycleAdapter.ts` | 148 | deps `combatRegistry`(111) 뒤, `onSessionEnd` (1)(129-130) 뒤, 머리 주석 | +≤12 |
| `packages/server/src/ws/handlers/itemUseSpecialPotion.ts` | 214 | 머리 표(27·29), `switch`(101-105) | +≤8 |
| `packages/server/src/ws/handlers/itemUseDrink.special.test.ts` | 303 | 63-75 `it.each([1,3])` 효과 없음 → 감소·증가·경계 단언으로 교체 | +≤40 |
| `packages/server/src/world/markCharacterDirty.test.ts` | 690 | `EXPECTED_KEYS` `'noTells'`(603) 뒤 | +1 |
| `packages/server/src/ws/liveWorldWiringBundle.ts` | 186 | `fingerStore?`(104) 뒤 `voteStore?`, `bindRoomChanged?`(185) 뒤 `bindPlayTime?` | +≤10 |
| `packages/server/src/ws/liveWorldWiring.ts` | 583 | import 47 뒤, 출력 타입 `fingerStore`(157) 뒤, 원장 생성 382 앞, 어댑터 dep(387) 뒤, 바인딩 536 뒤, 반환 `fingerStore`(554) 뒤 | +≤14 (597) |
| `packages/server/src/ws/commandRegistryDeps.ts` | 148 | import 14 뒤, Pick `'fingerStore'`(55) 뒤, `finger:`(122) 뒤 | +3 |
| `packages/server/src/ws/router.ts` | 573 | import 62 뒤, 선택 묶음 `finger?`(198) 뒤, 등록 `finger` 블록(381-383) 뒤 | +≤10 |
| `packages/server/src/index.ts` | 313 | import `createFingerStore`(18) 뒤, `memos` 생성(69) 뒤, `memos.init()`(72) 뒤, 바인딩 생성(132) 뒤, `bindRoomChanged`(195) 뒤, `fingerStore`(201) 뒤, 슬롯 `healthPulse`(251) 뒤 | +≤12 |
| `packages/server/src/ws/mongoSocketHarness.testutil.ts` | 291 | 사용자정보 저장소 선택 인자 옆 | +≤6 |
| `packages/server/package.json` | 34 | scripts `test` 뒤 `ops:vote` | +1 |
| `packages/server/vitest.config.ts` | 37 | coverage `exclude` `'src/index.ts'` 뒤 `'src/ops/voteAgendaMain.ts'` | +1 |
| `knip.json` | (실측) | `packages/server` `entry`에 `"src/ops/*Main.ts"` | +0~1 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 178 | import `interpretHelpCommand`(23) 뒤, `HANDLERS` `['welcome', …]`(92) 뒤 | +2 |
| `packages/client/src/commandLine/composer.ts` | 122 | 머리 주석(14) 뒤, import(33) 뒤, 타입 재노출(38) 뒤, 합집합(40)·`ComposerStartType`(60), 시작 표(69) 뒤, 갈래 표(81) 뒤 | +≤10 |
| `packages/client/src/commandLine/composer.test.ts` | 329 | 286-287 정확 일치 목록에 `'vote:composing'`·`'vote'` | ±0 |
| `packages/client/src/components/describeEvent.ts` | 745 | import `describeFingerEvent`(168) 뒤, 위임 `fingerText`(278-279) 뒤 | +3 (748) |
| `packages/client/src/components/EventLog.tsx` | 104 | `'finger:result'`(55) 뒤 | +1 |
| `packages/client/src/components/combatLogFilter.ts` | 206 | `'finger:result'`(171) 뒤 | +3 |
| `packages/client/src/transport/errorLifetime.ts` | 289 | `'finger:result'`(99) 뒤 | +3 |
| `packages/client/src/components/combatLogFilter.test.ts` | 685 | EXPECTED `'finger:result'`(136) 뒤, FIXTURES `finger:result` 블록(604-611) 뒤 | +≤6 |
| `packages/client/src/components/streamChannel.test.ts` | 335 | `'finger:result'`(60) 뒤 | +2 |
| `packages/client/src/transport/errorLifetime.test.ts` | 251 | `'finger:result'`(65) 뒤 | +2 |

- 새 파일은 모두 400줄 미만이고 각 테스트 파일도 400줄 미만으로 나눈다.
- `events.ts`·`commands.ts`가 800줄 상한에 가깝다. 이 토픽은 import 1줄 + 주석 1줄 + 스키마 줄만 더하고 다른 줄을 늘리지 않는다. 병합 뒤 800을 넘게 되는 쪽(나중 병합 토픽)은 자기 스키마를 하위 모듈 재노출로 묶는다.

### 3.10 병행 토픽과 겹치는 곳

| 파일 | 이 토픽 | `monster-keyword-talk`(#347 대화, 예상) | `follow-group-commands`(#37, 예상) | 충돌 성격·조정 |
|---|---|---|---|---|
| `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md` | 71 | 71 | 71 | 나중 병합 쪽이 재번호(§3.6 규칙) |
| `commands.ts`·`events.ts`·`protocol/index.ts`, `router.ts`·`commandRegistryDeps.ts`, `describeEvent.ts`, `EventLog.tsx`, `combatLogFilter.ts`·`errorLifetime.ts`와 세 이벤트 전수 표 테스트 | `finger` 항목 바로 **뒤** | 같은 #347 기준이면 `finger` 항목 바로 **앞**을 권한다 | 자기 #37 앵커 | `finger` 항목(주석 + 스키마 두 줄 이상)이 사이에 남아 변경되지 않은 줄 둘 이상 떨어진다. 대화가 같은 "뒤" 자리를 고르면 나중 병합 쪽이 두 행을 모두 남기는 텍스트 충돌이다 |
| `interpretCommandLine.ts` | `['welcome', …]`(92) 뒤 `HANDLERS` 행, `interpretHelpCommand` import 뒤 | 대화는 인자 해석이라 `pfinger` if 줄(174) 근처일 가능성 | `follow`·`group` 행 | 174와 92는 멀다. import는 서로 다른 앵커 |
| `docs/specs/command-line-verbs.md:149·155` | #347 행에서 `vote`(투표) 제거, 155 문장 갱신 | 같은 행에서 `talk`(대화) 제거 | 151 #37 행 수정 | **149는 같은 줄이라 반드시 텍스트 충돌**한다 — 나중 병합 쪽이 두 동사를 모두 지운다(둘 다 끝나면 #347 행을 지운다). 150 한 줄만 사이에 있는 #37 행(151)도 충돌할 수 있다 |
| `docs/specs/command-line-verbs.md` 상단 "아홉 동사 밖" 표 | `pfinger` 행(31) 뒤 `vote` 행 | `talk` 행 | — | 같은 자리면 충돌, 둘 다 남긴다 |
| `schema/character.ts`·`markCharacterDirty.test.ts` `EXPECTED_KEYS`·`persistence.md` 캐릭터 필드 표 | `lastSeenAtMs` 뒤 `playedSeconds` / 정렬 `'noTells'` 뒤 / `lastSeenAtMs` 행 뒤 | 영향 없음 예상 | 그룹·추종은 라이브 상태라 필드를 더하지 않을 가능성 | 더한다면 끝 자리 텍스트 충돌, 둘 다 남긴다 |
| `composer.ts`·`composer.test.ts:286-287` | `vote` 갈래 | composer를 쓰면 같은 표 | — | 표 행·정확 일치 목록 텍스트 충돌, 둘 다 남긴다 |
| `liveWorldWiringBundle.ts`·`liveWorldWiring.ts`·`index.ts`·`registerWorldSlots.ts` | `voteStore`·`bindPlayTime`·`playTime` 슬롯 | 대화 데이터 주입 가능성 | 그룹 상태 주입 가능성 | 끝 자리 텍스트 충돌, 둘 다 남긴다 |
| 운영 CLI(`packages/server/src/ops/`, `package.json` `ops:*`) | 첫 선례, `opsEnv.ts` | — | 패거리 두목 임명이 같은 "DB 문서 + 운영 CLI" 결정을 받았다 — 그 토픽이 먼저 병합하면 이 토픽이 그 `ops/` 구조·env 도우미를 따르고, 이 토픽이 먼저면 그쪽이 `opsEnv.ts`를 쓴다 | 파일 단위로 겹치지 않게 하위 명령별 파일을 둔다 |

### 3.11 테스트 계획

**원본 대조 표 테스트**(`vote/voteRules.test.ts`, `ws/handlers/vote.test.ts`, `composerVote.test.ts`) — 행마다 원본 줄 번호를 테스트 이름에 싣는다.

| 행 | 원본 | 입력 | 기대 |
|---|---|---|---|
| T1 | :197-201 | class 0, `playedSeconds` 없음 | 동기 `rule_rejected` "당신은 투표할 나이가 아닙니다.", 저장소 호출 0 |
| T2 | :197 | class 0, `3×86400 − 1`초(20세) / `3×86400`초(21세) | 거부 / 통과 |
| T3 | :198 | class 8(초인 전) 20세 / class 9(INVINCIBLE) 18세 / class 12 18세 | 거부 / 통과 / 통과 |
| T4 | :197-205 | 20세이면서 투표소 밖 | 나이 문구(V1이 V2보다 먼저) |
| T5 | :202-205 | 21세, 방 1(RELECT 없음) / 방 1999 | "투표소가 아닙니다." / 통과 |
| T6 | :207-212 | 안건 문서 없음 | "투표할 안건이 없네요." |
| T7 | :214-218 | 안건 `open: false` | "현재 투표할 안건이 없습니다." |
| T8 | :266-287 | 안건 rev 2, 투표 없음 | `vote:composing{revision:2, questions, alreadyVoted:false}` |
| T9 | :288-296 | 안건 rev 2, 투표 rev 2 / 투표 rev 1(교체 전) | `alreadyVoted: true` / `false` |
| T10 | :297-317 | composer `change` + `y`·`Y`·`yes` | `choose` index 0, effect 없음 |
| T11 | :318-323 | composer `change` + `n`·`''`·` y` | idle + notice "중단합니다." |
| T12 | :326-331 | `choose` + `h`·`''`·` a`·`ａ`(전각)·`1` | idle + notice "잘못된 선택입니다. 중단합니다.", send 0 |
| T13 | :332-337 | 3문항에 `a`,`B`,`g` | send `vote:cast{revision, choices:'ABG'}` 1건 |
| T14 | :374-387 | 확정 성공 | 저장 문서 `{_id: characterId, revision, choices}`, 본인 `vote:recorded`, 표시 "투표를 하였습니다." |
| T15 | :384 | 이미 투표(rev 2, 'AAA') 뒤 다시 'BBB' | 문서가 'BBB' 하나(덮어쓰기, 꼬리 없음) |
| T16 | 포트 D15 | `change` + `y` 뒤 `z`로 중단 | 기존 투표 문서 그대로(삭제 호출 0) |
| T17 | 포트 D16 | 열기 뒤 투표소 밖으로 이동, 확정 | "투표소가 아닙니다.", 쓰기 0 |
| T18 | 포트 D10 | 열기(rev 2) 뒤 운영 `set`(rev 3), 확정 rev 2 | "투표 안건이 바뀌었습니다. 다시 투표하세요.", 쓰기 0 |
| T19 | 포트 | 확정 `choices` 길이 ≠ 문항 수 | 같은 `agendaChanged` 거부 |
| T20 | 포트 | 레인 포화(진행 1 + 대기 4 + 1) | 6번째 `busy` |
| T21 | 포트 | 저장소 reject | `error{internal}` + 로그에 `characterId`·`type`만 |
| T22 | 포트 | 레인 차례에 라이브 없음 | 송신 0 |
| T23 | :242 | 문항 79개 안건 / 80줄 파일 | 79문항 전부 묻고 79자 저장 / 해석기 경고 + 79문항 |

- **나이 경계**(`playTime.test.ts`): `ageFromPlayedSeconds` 0·86399·86400·259199·259200·`PLAYED_SECONDS_MAX`·`undefined`·음수(0으로 취급). `addPlayedSeconds` 하한(86399 − 86400 = 0, 원본 :543-545 갈래와 같은 값), 상한 포화, `undefined` + 86400.
- **fast-check property**:
  - `playTime.property.test.ts`: 임의 정수 `s`·`d`에 `addPlayedSeconds` 결과가 `[0, MAX]` 안의 정수, `ageFromPlayedSeconds`가 `s`에 대해 단조 비감소, `age(s) = 18 + floor(s/86400)`(0 ≤ s ≤ MAX).
  - `playTimeWiring.property.test.ts`: 단조 증가하는 벽시계 걸음 열(각 걸음 0~299초)과 임의 tick 시점에서 `tick` 누적 합 + `settle` 정산 = `floor((마지막 − 첫 관측)/1000)`(± 0초, 남는 ms 보존 검증). 역행 걸음이 섞이면 합 ≤ 순방향 걸음 합.
  - `composerVote.property.test.ts`: 임의 문항 수(1~79)·임의 줄 열에서 (a) send는 0 또는 1건, (b) send의 `choices`는 `/^[A-G]+$/`이고 길이가 문항 수, (c) send가 있으면 notice가 없다, (d) 모든 줄의 첫 글자가 `[a-gA-G]`이면 반드시 send. 성공 send의 `command`는 `clientCommandSchema`를 통과한다.
  - `agendaText.property.test.ts`: 임의 문항 목록(1~79, 각 1~500자, 제어 문자 없음, 비공백 포함)을 원본 형식으로 쓴 텍스트를 해석하면 같은 목록(왕복), 임의 문자열 입력에 던지지 않는다.
  - 비-vacuity 카운터는 [`property-testing.md`](../../specs/property-testing.md) 규약을 따른다.
- **누적 처리기**(`playTimeWiring.test.ts`, 가짜 벽시계): 첫 관측은 누적 0, 19.999초 0, 20초 20초, 남는 ms 보존(20.7초 → 20초, 다음 기준점 +20s), 역행 → 0·재기준, 300초 초과 걸음 → 300, 레지스트리 이탈 시 기준점 삭제, 확정 문서가 등록 전투상태 hp를 싣는다, 예외 격리(한 플레이어 throw에도 다른 플레이어 누적), `settle` 기준점 없음 → 같은 참조·키 없음, 있음 → 정산 + 기준점 삭제 + 다음 `tick`이 새로 관측.
- **세션 종료**(`liveSessionLifecycleAdapter.test.ts` 기존 파일에 describe 추가 또는 새 `.playTime.test.ts`): 순서 되쓰기 → 정산 → 등록 → 마킹 → release, `settlePlayTime` 없으면 기존 동작 그대로.
- **슬롯·바인딩**: `playTimeBinding.test.ts`(바인딩 전 no-op, 2회 throw, 슬롯 참조), `registerWorldSlots.test.ts` 정확 일치 목록.
- **특수 물약**(`itemUseDrink.special.test.ts`): pdice 1 — 172800 → 86400, 86399 → 0, 키 없음 → 0. pdice 3 — 키 없음 → 86400, `MAX − 1` → `MAX`. 둘 다 `character:stats` 반환·소비·관찰 통지, 라이브 없음 → internal·소비 0(기존 pdice 2·4 행에 1·3을 더한다). 실데이터(`itemUseSpecialPotion.realData.test.ts`): 558·950이 pdice 1·3인 OSPECI임.
- **저장소 실 Mongo**(`repo/voteRepository.test.ts`, `mongoTestDb.testutil.ts`): 안건 없음 `null`, `replaceAgenda` revision 1 → 2와 옛 투표 삭제 수, `setAgendaOpen` 안건 없음 false, `writeBallot` upsert 덮어쓰기, `listBallots(revision)` 필터, 경계 스키마 위반 문서 읽기 throw, `init` 인덱스 `{revision:1}`, 필터 주입 방지(객체 `characterId` 거부).
- **안건 해석**(`agendaText.test.ts`): 3.4 표 행마다 하나(`\r\n`, 둘째 낱말 경고, 79 초과, 줄 부족·초과, 빈 문항, 500자 경계 500·501, 제어 문자, 머리 줄만, 문항 수 0·음수·숫자 아님).
- **운영 CLI**(`ops/voteAgendaCli.test.ts`, 실 Mongo + 가짜 `readFile`·출력 수집): 하위 명령 표 행마다 출력 줄·종료 코드, `set` `--yes` 없음 → 쓰기 0, `tally` 형식(문항·A~G 열·형식 불일치 줄), 사용법, DB 오류 → 2. `opsEnv.test.ts`: `WS_ALLOWED_ORIGINS` 없이 통과, `MONGODB_URI` 없음 → 실패(값 비노출).
- **와이어**(`voteCommands.test.ts`·`voteEvents.test.ts`): strict(모르는 키 거부), `choices` `''`·`'H'`·`'a'`·80자 거부, `revision` 0 거부, `questions` 0·80개·501자 거부, 버전 71 두 단언.
- **클라이언트**: `interpretVoteCommand`(인자 무시·`vote:open`), `describeVoteEvent` 세 갈래, `composer.test.ts` 표 구조, 이벤트 전수 표 세 테스트, `EventLog.vote.test.tsx`(문항 공백 보존).
- **실소켓·실 Mongo 통합**(`ws/voteLiveWorld.integration.test.ts`, `fingerLiveWorld.integration.test.ts` 하네스):
  1. 저장소로 안건(rev 1, 2문항) 등록, `playedSeconds: 259200` 캐릭터를 방 1999에 넣고 `vote:open` → `vote:composing`, `vote:cast{1,'AB'}` → `vote:recorded`, DB 문서 확인.
  2. 다시 `vote:open` → `alreadyVoted: true`.
  3. `replaceAgenda` 뒤 옛 revision 확정 → `agendaChanged`, 새 `vote:open` → `alreadyVoted: false`.
  4. `playedSeconds` 없는 class 0 캐릭터 → 나이 거부, 방 1에서 21세 → 투표소 거부.
  5. `voteStore` 없는 조립 → `vote:open` `unknown_type`.
  6. **누적**: 가짜 벽시계를 주입한 조립에서 접속 → 처리기 tick(관측) → 벽시계 +45초 → tick(+40초) → 접속 종료(정산 +5초) → flush 뒤 저장 문서 `playedSeconds === 45`, 재접속 hydrate 값 45.
- **회귀 확인**: `reconnectRevert.regression.test.ts`(SNAPSHOT_KEYS, §3.2.5), `markCharacterDirty.test.ts` EXPECTED_KEYS, `registerWorldSlots.test.ts`, 기존 `liveSessionLifecycleAdapter` 테스트가 그대로 통과하는지 구현 Story 완료 기준에 넣는다.

### 3.12 기준 문서 갱신

- 새 `docs/specs/vote-ballot.md` — 투표 판정 표·흐름·와이어·composer·안건/투표 저장·운영 스크립트·원본과의 차이·결정.
- 새 `docs/specs/play-time-age.md` — `playedSeconds` 계약(누적·정산·상한·되돌림), 나이 함수, 주안과·노안과, 나이를 읽는 후속 소비자 목록(결혼 #37, 정보 접속시간 줄, 사용자검색 나이 열). 결혼 토픽이 투표 문서를 거치지 않고 이 문서를 참조하게 한다.
- `docs/specs/persistence.md`: 캐릭터 필드 표 `lastSeenAtMs` 행(50) 뒤 `playedSeconds` 행, 저장소 목록 `findFingerProfileByName`(180) 뒤 `VoteRepository` 항목, 부팅 순서(201)에 `votes.init()`.
- `docs/specs/save-policy.md`: §characters 스냅샷 계약의 `lastSeenAtMs` 줄(109) 뒤에 "누적 접속 시간은 스냅샷 스탬프가 아니라 라이브 누적 + 세션 종료 정산이다" 한 줄.
- `docs/specs/items-equipment.md:507`: pdice 1·3 행 "누적 접속 시간 −1일(하한 0)·+1일(상한 포화)". 509의 "pdice 2·4·5가 캐릭터 문서를 확정할 때"를 "pdice 1~5"로.
- `docs/specs/info-commands.md`: W4·H-D5 근거 문구 "필드가 없다"를 "필드는 [`play-time-age.md`](play-time-age.md)에 있고 표시는 후속"으로.
- `docs/specs/command-line-verbs.md`: "아홉 동사 밖" 표 `pfinger` 행(31) 뒤 `vote` 행, 남는 passthrough 표 #347 행(149)에서 `vote`(투표) 제거, 155 문장에 투표 추가.
- `docs/specs/transport-protocol.md`: §3.6 bump 행.
- `docs/specs/world-view.md` 또는 방 플래그 표를 가진 문서에 RELECT가 있으면 소비자 열 갱신(구현 Story가 grep으로 확인).
- `help-welcome.md`·`user-finger.md` §범위 밖의 "투표 — #347의 남은 갈래"를 "[`vote-ballot.md`](vote-ballot.md)"로.

## 4. Decisions

| # | Item | Decision | Rationale |
|------|------|----------|-----------|
| D1 | 범위 | 투표 + `playedSeconds` 필드·누적·정산 + 주안과·노안과. 정보 접속시간 줄·사용자검색 나이 열·결혼은 넣지 않고 후속으로 둔다 | 물약은 이 필드의 원본 쓰기 경로라 하한·상한 규칙을 같은 PR에서 고정하는 편이 싸다(`case` 두 줄). 두 표시는 `info:result` 형태와 info-commands H-D5·W4 결정을 바꾸는 읽기 전용 변경이라 혼자 배포되는 후속이다. 결혼은 #37 패거리·결혼 트랙이 소유한다 |
| D2 | 판정 순서·문구 | V1(나이) → V2(투표소) → V3(안건 없음) → V4(마감) → 이미 투표면 y/n → 문항별 a~g, 잘못된 선택은 중단 → 저장. 원문 10개를 그대로 쓴다. 원본 파일 형식 결함(머리 줄을 문항으로 찍기, 줄바꿈 없는 마지막 문항 누락, `number ≤ 0`의 한 문항 저장, `O_TRUNC` 없는 덮어쓰기, V4 핸들 누수)은 재현하지 않는다 | 이슈 완료 기준 "원본 판정·문구로 동작". 결함은 파일 입출력 구현에서 나온 것이고 문서 저장에서는 생기지 않는다. 운영 해석기가 그 입력을 오류·경고로 바꾼다(D13) |
| D3 | 필드 | `playedSeconds: z.int().min(0).max(2_147_483_647).optional()`, 키 부재 = 0(18세). `schemaVersion` 8 유지·backfill 없음(선택 필드 아홉 번째) | 사용자 결정. 단위가 원본 `interval`(초)과 같아 원문 식을 그대로 옮긴다. 상한은 원본 32비트 `long`이고 포화로 오버플로를 막는다(원본은 넘치면 음수였다). 값이 커져도 int32라 Mongo 저장·JSON 정밀도 문제가 없다 |
| D4 | 누적 방식 | **벽시계** 경과를 **1Hz 월드 슬롯 + 플레이어별 20초 주기**로 **라이브 캐릭터**에 더하고 등록·마킹한다. 처음 관측 시 기준점만 세운다(접속 전 시간 제외). 남는 ms는 보존한다. 벽시계가 역행하면 0을 더하고 재기준, 한 번에 300초를 넘게 더하지 않는다 | 원본은 `update_users`가 20초마다 `time(0)` 차이를 더했다(update.c:49-50, player.c:356-358). 월드 틱은 이벤트 루프 지연만큼 벽시계보다 늦게 쌓여(user-finger D2) 하루 단위 나이에 오차가 누적되므로 쓰지 않는다. 스냅샷 시점 스탬프(`lastSeenAtMs` 방식)는 라이브 값이 세션 내내 낡아 나이를 읽는 모든 소비자(투표·결혼·물약)가 숨은 원장을 거쳐야 한다 — 라이브 값이 진실이면 소비자는 필드만 읽는다. 300초 상한은 NTP 점프·프로세스 정지 뒤 하루치가 한 번에 붙는 것을 막고, 정상 주기(20초)의 15배라 평상시에는 닿지 않는다. 원본 `update_users`의 5분 무입력 끊김과 같은 크기다 |
| D5 | 종료·재접속·재시작 | 세션 종료(`onSessionEnd`, 모든 사유)에서 남은 초를 정산해 마지막 스냅샷에 싣는다. graceful shutdown은 `converge` → 정산 → flush 순서라 손실이 없다. 크래시는 마지막 flush 이후(최대 저장 주기 + 20초)를 잃는다. link-dead 유예 동안은 레지스트리에 있어 누적된다. 중복 로그인 축출 재접속은 최대 한 주기(20초)를 잃을 수 있다 | 원본 `uninit_ply`가 종료 때 `update_ply`를 불렀다(player.c:325). 크래시 손실은 원본도 같다(`save_ply` 시점 이후 손실). 유예는 `WS_RECONNECT_GRACE_MS`(기본 30초)로 묶여 나이 판정에 의미 있는 차이를 만들지 않고, 세션 계층에 link-dead 구분을 새로 노출할 이득이 없다. 축출 경로는 hydrate가 정산 전 스냅샷을 읽는 기존 순서(`liveSessionLifecycleAdapter.ts` 머리 주석) 때문이고 고치려면 세션 FSM(동결)을 바꿔야 한다 |
| D6 | 나이 계산·판정 시점 | `ageFromPlayedSeconds = 18 + floor(s/86400)`(shared 순수 함수). 투표는 라이브 값으로 판정하고 판정 직전에 정산하지 않는다 | 원본 식 그대로. 원본도 `update_users` 주기만큼 늦은 값을 읽었다. 판정 직전 정산은 원장 접근을 명령 핸들러까지 넓혀 이득(최대 20초)보다 결합이 크다 |
| D7 | 직업 예외 | `class >= INVINCIBLE(9)`(무적·초인·SUB_DM·DM)은 나이를 보지 않는다. 방(V2)은 모든 직업이 본다. 누적은 직업과 무관하게 같은 주기다 | 원본 :198. 원본 `update_users`는 DM을 건너뛰지만(update.c:93) 종료 정산에서 같은 총량을 따라잡으므로 주기만 다르다 — 포트는 한 규칙으로 둔다 |
| D8 | 안건 문서 | 컬렉션 `voteAgendas`, 문서 `_id: 'current'` 하나: `revision`·`open`·`questions`(1~79, 각 1~500자)·`updatedAt`·`schemaVersion: 1`. 인덱스 없음 | 사용자 결정(문서 1건). 원본 `ISSUE`의 문항 수 줄은 배열 길이가 대신한다. 79는 원본 `MIN(79, number)`(:242), 500자는 원본 줄 버퍼 1024바이트(EUC-KR 한글 2바이트 ≈ 511자)를 둥근 값으로 줄인 것이고 `vote:composing` 크기를 수십 KB 안에 묶는다 |
| D9 | 투표 문서 | 컬렉션 `voteBallots`, `_id: characterId`(캐릭터마다 1건), `revision`·`choices`(`/^[A-G]{1,79}$/`)·`castAt`·`schemaVersion: 1`, 인덱스 `{revision:1}`. SaveEngine 밖 즉시 쓰기(`replaceOne` upsert) | 원본 `vote/<이름>_v`(대문자 선택 문자열)의 1:1 대응. 자연키라 "이미 투표" 조회가 `_id` 한 번이다. 이름 대신 `_id`라 이름 접기·삭제 뒤 재사용과 무관하다. 즉시 쓰기는 메모·우편 선례이고 투표는 캐릭터 문서와 묶을 원자성이 없다 |
| D10 | 안건 교체와 기존 투표 | 교체는 `revision + 1`이고 옛 revision 투표를 지운다. "이미 투표"와 집계는 현재 revision 문서만 센다. 열기와 확정 사이에 교체되면 확정을 포트 문구 "투표 안건이 바뀌었습니다. 다시 투표하세요."로 거부한다 | 원본은 운영자가 `ISSUE`와 `vote/`를 손으로 정리했다. revision 표시는 교체와 삭제가 원자적이지 않아도(경합으로 남은 옛 문서) 판정·집계를 틀리게 하지 않는다. 무상태 서버에서 다른 안건의 문항 수로 만든 선택을 받으면 문항 대응이 깨진다 |
| D11 | 안건 없음과 마감 | 문서 없음 → V3 "투표할 안건이 없네요."(운영 `remove`), `open: false` → V4 "현재 투표할 안건이 없습니다."(운영 `close`). 마감은 투표를 보존해 집계할 수 있다 | 원본 두 문구의 뜻("파일 없음", "현재 없음")에 맞춘 운영 상태다. 원본 V4는 사실상 빈 파일에서만 났는데, 포트는 마감이라는 쓸모 있는 상태로 둔다 |
| D12 | 운영 스크립트 | `packages/server/src/ops/voteAgendaCli.ts`(로직)·`voteAgendaMain.ts`(진입점)·`opsEnv.ts`(env). `pnpm --filter server ops:vote set|show|close|open|tally|remove`, 파괴적 명령(`set`·`remove`)은 `--yes`가 없으면 미리 보기만 하고 1로 끝난다. 출력은 주입한 줄 쓰기 함수, 종료 코드 0·1(사용·상태)·2(env·DB) | 사용자 결정(게임 안 명령 신설 없음). 선례가 없어 이 토픽이 형태를 정한다: 서버 패키지 안이라 저장소·스키마를 그대로 쓰고 빌드 산출물로 운영에서도 돈다. 부팅 env 전체를 요구하면 운영자가 웹소켓 설정까지 넣어야 해 두 키만 고른다. 진입점을 얇게 두어 나머지를 실 Mongo로 테스트한다 |
| D13 | 안건 입력 형식 | 원본 `ISSUE` 텍스트(첫 줄 문항 수, 이후 한 줄 한 문항)를 UTF-8로 받는다. 문항 수와 줄 수가 다르면 적은 쪽 + 경고, 79 초과 경고, 빈 문항·500자 초과·제어 문자·문항 0·문항 수 숫자 아님·0 이하는 오류 | 원본 운영 절차(ISSUE 파일 작성)를 그대로 쓸 수 있다. JSON을 새로 정하지 않는다. 원본이 조용히 이상하게 동작한 입력(D2)을 운영 시점 오류로 바꾼다 |
| D14 | 여러 단계 입력 | composer `vote` 갈래. `vote:open` → `vote:composing{revision, questions, alreadyVoted}` → 갈래가 y/n·문항 선택을 모아 확정 `vote:cast{revision, choices}` 하나 → `vote:recorded`. 서버는 대화 상태를 갖지 않는다 | 우편·게시판·대장간·직업전환 선례(PREADI 포트). 문항 텍스트를 열기 응답에 모두 실어 줄마다 서버 왕복이 없고, 끊겨도 반쪽 투표가 없다. 문항 순회는 원본이 매번 파일을 다시 읽던 것을 배열 인덱스로 바꾼 것이다 |
| D15 | `y` 뒤 중단 | 기존 투표를 지우지 않는다. 새 확정이 성공할 때만 바뀐다 | 원본 C1a는 바꾸겠다고 답하는 순간 지워서(:300) 잘못 누르거나 끊기면 투표가 조용히 사라진다. 서버 무상태 설계에서 재현하려면 삭제 명령을 따로 두어야 하고, 규칙이 아니라 구현 부작용이다 |
| D16 | 확정 재검사 | `vote:cast`는 V1·V2(동기)·V3·V4·revision·선택 길이(레인)를 다시 본다 | 원본은 PREADI 동안 다른 명령을 받지 않아 방을 떠날 수 없었다. 포트 composer는 행동 막대·방 패널을 막지 않으므로(대장간 선례) 확정 때 게이트가 필요하다 |
| D17 | 레인 | 투표 전용 `createBankLane` 인스턴스(진행 1 + 대기 4), 열기·확정 공유, 포화 문구는 포트 문구 | 사용자정보·메모 선례. 한 캐릭터의 열기·확정 순서를 보장하고 연타가 DB 조회를 쌓지 않는다 |
| D18 | 와이어·PROTOCOL | 명령 `vote:open`·`vote:cast`, 이벤트 `vote:composing`·`vote:recorded`. 70 → 71. 병행 두 토픽과 경합하면 나중 병합 쪽이 재번호(§3.6) | `vote` 네임스페이스는 원본 handler 이름이고 겹치지 않는다. `*:composing` 이름은 composer 시작 이벤트 관례다. 판별 union variant 추가는 구버전이 거부한다 |
| D19 | 주안과·노안과 | pdice 1은 −86400(하한 0), pdice 3은 +86400(상한 포화), 확정은 `commitCharacter`(본인 `character:stats`) | 원본 magic1.c:542-553. 필드가 생기면 D6("효과 없음")의 근거가 사라진다. pdice 2와 같은 확정 경로라 라이브 없음 처리도 같다 |
| D20 | 문항 표시 | 1번 문항은 `vote:composing` 로그 행, 이후 문항은 composer `hint`, 프롬프트는 원문 자리표시 | composer effect에는 로그 줄 종류가 없고 `notice`는 오류 배너다. 갈래 공통 구조(`useComposer`)를 넓히지 않는다(대장간 단계 질문 선례). 원본처럼 스크롤에 모든 문항이 남지 않는 것은 알려진 차이로 둔다 |
| D21 | 영속 순서·dirty | 투표는 캐릭터 문서를 바꾸지 않아 dirty가 없고 투표 문서만 즉시 쓴다. 누적·정산·물약은 캐릭터 dirty(write-behind)이고 즉시 저장이 없다 | 두 저장 계층이 독립이라 순서 결합이 없다. 나이 값은 손실 허용 범위가 크다(D5) |
| D22 | 직업 제한 | 원본 주석 블록(V6)과 그 두 문구를 이식하지 않는다. 첫 줄 둘째 낱말은 해석기가 경고하고 버린다 | 원본에서 도달하지 않는 코드다. 살리면 원본과 다른 동작이 된다 |
| D23 | 기준 문서 | 새 `docs/specs/vote-ballot.md`(투표)와 `docs/specs/play-time-age.md`(누적 시간·나이). §3.12의 문서를 고친다 | 나이는 결혼·정보·사용자검색이 재사용하므로 투표 문서에 묻으면 후속 토픽이 무관한 문서를 참조해야 한다 |
| D24 | 투표소 판정 | `world/roomFlags.ts`에 `RELECT = 34`를 더하고 `hasFlag(room.flags, RELECT)`로 본다. 방을 찾지 못하면 투표소 아님 | 방 플래그 상수의 단일 정의 자리이고 판정 헬퍼가 이미 있다. 기준 월드의 RELECT 방은 1999 하나다 |
| D25 | 운영 CLI 선례 위치 | `packages/server/src/ops/`에 도메인별 `*Cli.ts`·`*Main.ts`, 공용 `opsEnv.ts`, `package.json` `ops:<도메인>`, `knip.json` entry `src/ops/*Main.ts`, 진입점 커버리지 제외 | 다음 운영 CLI(패거리 두목 임명 등)가 같은 구조를 쓰게 한다. 루트 `scripts/`는 저장소 도구 자리이고 DB 스키마·저장소를 쓰지 않는다 |
| D26 | 삭제된 캐릭터의 투표 | 지우지 않고 집계에 넣는다 | 원본도 자살 뒤 `vote/` 파일이 남아 운영자가 읽었다. 삭제 연쇄를 캐릭터 저장소에 더하지 않는다 |

## 5. Non-goals

- 정보(`info`)의 접속시간 줄(`command4.c:270-276`), 사용자검색 나이 열(`command5.c:535`) — `info:result` 형태 변경, 후속 이슈.
- 결혼·청혼의 25세 판정(`command11.c:1134·1169`) — #37 결혼 트랙이 `ageFromPlayedSeconds`를 쓴다.
- 게임 안 안건 등록·집계·결과 공지 명령, DM 전용 투표 관리 명령.
- 원본 직업 제한(주석 블록), 원본 파일 형식 결함 재현(D2·D15).
- 기존 캐릭터의 누적 시간 backfill(사용자 결정 — 0에서 시작).
- link-dead 구분 누적, 축출 재접속 손실 보정, 판정 직전 정산(D5·D6).
- 투표 익명성 정책 변경 — 원본처럼 운영자가 개인 선택을 볼 수 있다(DB 문서). 집계 출력은 개수만 찍는다.
- composer 공통 구조 확장(로그 줄 effect), 투표 미리 보기·수정.
- 대화(`talk`) — #347 남은 갈래(병행 토픽).

## 6. Open Questions

모두 결정으로 닫았다.

| # | 질문 | 결정 | 근거 |
|---|---|---|---|
| OQ1 | 누적을 스냅샷 스탬프로 할지 라이브 누적으로 할지 | 라이브 누적 + 종료 정산(D4) | 소비자가 필드만 읽게 하고 원본 주기와 같다 |
| OQ2 | 벽시계 vs 월드 틱 | 벽시계(D4) | 틱 지연이 하루 단위로 쌓인다 |
| OQ3 | 정보 화면·사용자검색 나이 표시를 넣을지 | 넣지 않음(D1) | 다른 이벤트·기준 문서의 읽기 전용 변경, 혼자 배포 가능 |
| OQ4 | 주안과·노안과를 넣을지 | 넣음(D19) | 필드의 원본 쓰기 경로, 변경이 작다 |
| OQ5 | 안건 교체 때 기존 투표 | revision + 삭제 + 확정 거부(D10) | 문항 대응 보존 |
| OQ6 | `y` 뒤 중단 때 기존 투표 | 유지(D15) | 원본 부작용, 무상태 설계 |
| OQ7 | 운영 스크립트 형태·env | `ops/` 하위 명령 CLI, 두 env 키(D12·D25) | 선례 없음, 부팅 env 과잉 요구 회피 |
| OQ8 | 문항 2번부터의 표시 | composer hint(D20) | 공통 구조를 넓히지 않는다 |
| OQ9 | 기준 문서를 하나로 둘지 | 둘(D23) | 나이 재사용 |

## 7. Related Documents

- 원본: `legacy/muhan/src/command11.c:184-388`(vote·vote_cmnd), `:1134·:1169`(결혼 나이), `global.c:363`, `player.c:121-126·219·325·348-358`(init_ply·uninit_ply·update_ply), `update.c:49-50·83-103`(update_users), `magic1.c:540-553`(특수 물약), `command4.c:270-276`(정보 접속시간), `command5.c:535`(사용자검색 나이), `mtype.h:189`(LT_HOURS)·`:335`(RELECT)·`:374`(PREADI)·`:102-105`(직업)
- [`docs/specs/user-finger.md`](../../specs/user-finger.md) — #347 직전 갈래, 선택 필드 추가·되돌림 `$unset`·레인 선례
- [`docs/specs/mail.md`](../../specs/mail.md) §composer 계약, [`smithy-forge.md`](../../specs/smithy-forge.md), [`growth-personal-commands.md`](../../specs/growth-personal-commands.md) §직업전환·§메모 — composer 갈래·무상태 확정·비동기 저장소 명령
- [`docs/specs/item-trade.md`](../../specs/item-trade.md) — 직전 PROTOCOL bump(70)
- [`docs/specs/save-policy.md`](../../specs/save-policy.md), [`persistence.md`](../../specs/persistence.md) — 스냅샷·write-behind·캐릭터 필드 표·저장소 목록
- [`docs/specs/session-lifecycle.md`](../../specs/session-lifecycle.md) — 종결 사유·link-dead 유예·shutdown 수렴
- [`docs/specs/items-equipment.md`](../../specs/items-equipment.md) — 특수 물약 pdice 표
- [`docs/specs/info-commands.md`](../../specs/info-commands.md) — H-D5·W4(나이 표시 보류)
- [`docs/specs/transport-protocol.md`](../../specs/transport-protocol.md) — PROTOCOL bump 규칙
- [`docs/specs/command-line-verbs.md`](../../specs/command-line-verbs.md) — 남는 passthrough 표
- [`docs/specs/property-testing.md`](../../specs/property-testing.md) — property 비-vacuity 규약
- 이슈 #347(2026-12-22 결정 코멘트), #37(결혼·추종·그룹), #396(임무 — 대화 토픽 관련)
