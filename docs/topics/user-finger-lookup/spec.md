# 사용자정보 — 접속하지 않은 캐릭터까지 찾는 정보 조회 Spec

**Status**: Draft
**Date**: 2026-12-22
**Author**: @mario
**Issue**: #347 (partial)

> **Scope**: 원본 `사용자정보`(`pfinger`, `legacy/muhan/src/command11.c:394-467`) 한 명령. 이름 하나로 접속 중이거나 접속하지 않은 캐릭터의 이름·종족·직업, 마지막 접속 시각(또는 "현재 접속 중"), 그 캐릭터 우편함의 가장 최근 편지 도착 시각을 보여 준다. 벽시계 마지막 접속 시각을 담는 캐릭터 선택 필드 하나와 그 스탬프, 캐릭터·우편 저장소 조회 메서드 각 하나, 와이어 명령 1·이벤트 1, 입력란·표시 연결을 다룬다. #347의 남은 갈래는 투표·대화다.

## 1. Overview

### 1.1 Background

**동사는 클라이언트 동사 표에만 있다.** `packages/client/src/commandLine/oracleVerbTable.ts:186`에 `사용자정보`→`pfinger`가 있고 `interpretCommandLine.ts`의 `HANDLERS`에 행이 없어 passthrough(`debug:echo`)로 간다. 명령 테이블은 `{ "사용자정보", 80, pfinger }`(`global.c:364`)다. `docs/specs/command-line-verbs.md:148·154`의 남는 passthrough 표 #347 행에 `pfinger`가 있다. `docs/specs/help-welcome.md:177`과 `docs/specs/mail.md:13`이 이 토픽을 "벽시계 마지막 접속 필드 신설 여부가 선행 결정", "`MailStore`에 가장 최근 편지 시각 조회를 더한다"로 예약했다.

#### 1.1.1 원본 판정 표 — `pfinger`(command11.c:394-467, EUC-KR)

원문은 `iconv -f euc-kr -t utf-8 -c`로 읽었다. 판정은 위에서 아래 순서다. 문구는 앞뒤 `\n`을 뺐다.

| # | 원본 | 판정·동작 | 원문 |
|---|---|---|---|
| F1 | :403-406 | `cmnd->num < 2`(인자 없음) | "누구의 정보를 보고 싶으세요?" |
| F2 | :407-408 | 인자 첫 바이트를 `up()`으로 대문자화하고 `find_who`(`player.c:1291-1304`)로 **접속 중** 플레이어를 이름 `strcmp` 정확 일치로 찾는다(`fd >= 0`인 연결만) | — |
| **비접속 갈래**(F2 실패) | | | |
| F3 | :412-415 | `load_ply(name)` 실패 — 플레이어 파일 없음 | "그런 사용자는 없습니다." |
| F4 | :417-420 | `ply_ptr->class < DM(12) && player->class == DM` — DM만 숨긴다. SUB_DM(11)·DM 투명(PDMINV)은 보지 않는다 | "당신은 그 사용자의 정보를 볼 수 없습니다." |
| F5 | :422-426 | `stat(PLAYERPATH/<첫글자>/<이름>)` 실패 | "그런 사용자는 없습니다." |
| F6 | :428-429 | 머리 줄 `printf("%s %+25s %s\n", name, race_str[race], class_str[class])` — 이름, 종족(오른쪽 맞춤 25바이트. `+`는 문자열에 효과 없음), 직업 | — |
| F7 | :430 | `"마지막 접속시간: %s", ctime(&f_stat.st_ctime)` — 플레이어 **파일의 inode 변경 시각** = 마지막 `save_ply` 시각(로그아웃 저장 `io.c:866` 등) | "마지막 접속시간: <ctime>" |
| F8 | :431-433 | `F_ISSET(player, SUICD)`(자살 신청) | "그 사용자는 자살신청한 사용자입니다." |
| **접속 갈래**(F2 성공) | | | |
| F9 | :436-441 | `ply_ptr->class < SUB_DM && F_ISSET(player, PDMINV) && player->class == SUB_DM` — 투명 SUB_DM을 **비접속처럼 위장**: 머리 줄 + "마지막 접속시간: ctime(&f_stat.st_ctime)"을 찍고 `return`(편지 줄 없음). 이 갈래의 `f_stat`은 **초기화되지 않은 스택 변수**다 | 머리 줄 + "마지막 접속시간: <쓰레기 값>" |
| F10 | :442-447 | `F_ISSET(player, PDMINV) && (ply_ptr->class < SUB_DM \|\| (ply_ptr->class == SUB_DM && player->class == DM))` | "당신은 그 사용자의 정보를 볼 수 없습니다." |
| F11 | :449-451 | 머리 줄 + 접속 중 | "현재 접속 중 입니다." |
| **편지 줄**(F8·F11 뒤 공통) | | | |
| F12 | :457-461 | `stat(POSTPATH/<입력 이름>)` 실패 — 우편 파일 없음 | "받은 편지가 없습니다." |
| F13 | :463-464 | `st_atime > st_ctime`(마지막 쓰기 뒤에 읽힘) | "읽지 않은 편지가 도착한 날짜: <ctime(atime)>" |
| F14 | :465-466 | 그 밖 | "새 편지가 도착한 날짜: <ctime(ctime)>" |

- `race_str`·`class_str`은 `global.c:63-68`이고 포트 `packages/shared/src/naming/characterLabels.ts`의 `RACE_LABELS`·`CLASS_LABELS`가 원문 그대로 옮겨 두었다.
- 실명·방·전투·대기 판정이 없다. 자기 자신도 조회된다(접속 갈래 F11).
- 원본 우편은 받는 사람 파일에 이어 쓰고(`post.c`), `편지받기`는 `view_file`로 읽기만 해 atime이 오르며, `편지삭제`가 파일을 지운다. 그래서 F13은 "쓴 뒤 읽혔다"는 뜻인데 문구는 "읽지 않은"이다 — **원문의 갈래 문구가 뒤바뀌어 있다**.

#### 1.1.2 포트 현황 (develop 0abe8435, `PROTOCOL_VERSION` 68)

- **캐릭터 조회**: `CharacterRepository.findActiveByName(name)`(`repo/characterRepository.ts:105-120`)이 후보 [첫 ASCII 대문자화, 원문, ASCII 소문자화]로 삭제되지 않은 캐릭터를 정확 일치로 찾아 `{_id, name}`만 돌려준다. 우편·메모가 쓴다([`mail.md`](../../specs/mail.md) §받는 사람 찾기, [`growth-personal-commands.md`](../../specs/growth-personal-commands.md) §메모). 직업·종족은 돌려주지 않는다.
- **접속 중 찾기**: 사용자검색(whois)은 라이브 레지스트리에서 `findWhoTarget`(`info/whoList.ts`, ASCII 대소문자 무시 완전 일치)로 찾는다. 레지스트리에는 link-dead 유예 중인 엔트리도 있다.
- **자살**: 포트 자살은 확인 대화 뒤 즉시 soft-delete(`status: 'deleted'`)다(`sessionFsm.ts:259`, `characterRepository.softDelete`). 원본 SUICD "신청 중" 상태가 없고, 삭제된 캐릭터는 `findActiveByName`이 찾지 않는다.
- **마지막 접속 시각**: 캐릭터 스키마 v8(`packages/shared/src/schema/character.ts` 224줄)에 `lastSeenTick`(선택)이 있다. 월드 틱 도메인 값이고 스냅샷마다 `createMarkCharacterDirty(markDirty, now)`가 찍는다(`world/markCharacterDirty.ts:217-226`, D4). 월드 틱은 부팅 때 epoch 초로 시작해 1초 `setInterval`마다 1씩 오른다(`world/worldClock.ts`, 커밋 4a8bb64c — `lastSeenTick` 도입 1c8670dd와 같은 날). 실제 시각은 부팅 때 한 번만 읽으므로 **이벤트 루프 지연만큼 틱이 벽시계보다 뒤처지고 가동 기간 동안 누적된다**. 그래서 벽시계 표시에 쓸 필드는 없다(이슈 #347 진행 표 "벽시계 마지막 접속 필드 없음").
- **스냅샷 시점**: 캐릭터는 변이할 때마다(이동·연마·세션 종료 등) 스냅샷을 뜨고(`save-policy.md` §characters 스냅샷 계약), 세션 종료 경로가 마지막으로 마킹한다. 저장은 write-behind(기본 120초 주기)다. 원본 F7의 "마지막 `save_ply` 시각"과 같은 성질의 시각이 스냅샷 시점이다.
- **우편**: `mails` 컬렉션, 문서 `{recipientId, sentAt: Date, …}`, 인덱스 `{recipientId:1, sentAt:1, _id:1}`(`repo/mailRepository.ts:92`). 읽음 표시가 없고(`mail.md` 범위 밖 "읽음 표시"), `편지받기`는 지우지 않으며 `편지삭제`가 받는 사람 앞 편지를 모두 지운다. "가장 최근 편지 시각" 조회는 없다.
- **DM 투명**: `dmInvisible`(PDMINV, 선택 필드)이 있고 `projectPersonalityFlags`가 비트로 합성한다. 켜는 DM 명령은 아직 이식되지 않았다(DM·빌더 트랙). 투명 노출 정책 후속 #332·#336은 "원본과 같음"으로 판정해 열어 두었다.
- **비동기 명령 선례**: 메모(`ws/handlers/memo.ts`, `ws/memoDeps.ts`)가 캐릭터별 직렬 레인(`createBankLane`, 진행 1 + 대기 4)에서 저장소를 읽고 결과를 `sendToCharacter`로 보낸다. 저장소는 라이브 월드 묶음의 선택 필드(`memoStore?`)로 주입하고 없으면 명령이 등록되지 않는다.
- **표시 도우미**: 클라이언트 `formatCtime(epochMs)`(`components/describeMailEvent.ts:24`)가 ctime 형식 `Www Mmm dd hh:mm:ss yyyy`를 `Asia/Seoul`로 조립하고 메모 표시가 재사용한다. `legacyPad.ts`에 원본 바이트 폭 왼쪽 맞춤 `padLegacy`가 있고 오른쪽 맞춤은 없다.

### 1.2 Purpose

입력란 `<이름> 사용자정보`가 원본 판정 순서·문구대로 접속 중·비접속 캐릭터를 보여 주고, 비접속 캐릭터는 벽시계 마지막 접속 시각을, 우편함이 있으면 가장 최근 편지 도착 시각을 보여 준다.

### 1.3 Mergeable Unit Check

#### #347 갈래 상태

| 갈래 | 동사 | 상태 |
|---|---|---|
| 도움말·?·환영 | help, welcome | 완료(PR #372, PROTOCOL 60) |
| **사용자정보(이 토픽)** | pfinger | 이 스펙 |
| 투표 | vote | 미착수 |
| 대화 | talk | 미착수 |

#### 목표와 결합 근거

목표는 G1(판정·출력), G2(마지막 접속 시각 저장), G3(입력란·표시)이다. 셋은 의존 사슬이다 — G1의 F7 줄은 G2의 필드 없이는 정확한 값이 없고, G2만 병합하면 읽는 코드가 없는 필드가 생기며, G3 없이 G1은 입력란에서 닿을 수 없다. 한 단위로 둔다. G2를 G1보다 먼저 따로 병합하면 값이 먼저 쌓이는 이점이 있지만, 이 토픽은 레거시 문서에 `lastSeenTick` 근사 폴백(D5)을 두므로 그 이점이 크지 않고 검증 비용이 두 번 든다.

| 기준 | 판정 |
|---|---|
| 독립 배포 | 된다. 새 명령 하나·이벤트 하나를 더하고, 새 선택 필드는 스냅샷이 찍기만 하며 다른 경로가 읽지 않는다. 구버전 클라이언트는 `PROTOCOL_VERSION` 불일치로 핸드셰이크에서 막힌다 |
| 독립 되돌림 | 된다. 단, 되돌린 빌드의 strict `characterSchema`는 모르는 키 `lastSeenAtMs`를 거부하므로 배포 **전에** `db.characters.updateMany({}, {$unset: {lastSeenAtMs: ''}})`를 한다(향상 `hpMaxBonus` 선례). 우편·캐릭터 저장소에 더한 메서드는 읽기 전용이라 데이터를 바꾸지 않는다 |
| 다른 PR과 독립 | 된다. 병행 `item-trade-command`(#343 교환)와는 같은 파일의 다른 줄이 겹친다(§3.9). 번호 69는 나중에 병합하는 쪽이 develop + 1로 다시 매긴다 |

## 2. Goals

- G1 `사용자정보`: F1~F14의 판정 순서·문구를 재현한다. 판정 입력은 라이브 레지스트리(접속 중)와 캐릭터 저장소(비접속)이고, 편지 줄은 우편 저장소의 가장 최근 `sentAt`이다. 원본에서 도달할 수 없는 갈래·원본 버그는 D3·D7·D8로 정한다.
- G2 벽시계 마지막 접속 시각을 캐릭터 선택 필드 `lastSeenAtMs`(epoch ms)로 저장한다. 스냅샷마다 찍는다(`lastSeenTick`과 같은 소유 규칙). `schemaVersion` 8 유지, backfill 없음. 값이 없는 문서는 D5대로 표시한다.
- G3 입력란 `<이름> 사용자정보`가 와이어 명령을 보내고 결과가 원본 줄 형식(머리 줄 오른쪽 맞춤·ctime)으로 보인다. 정상 입력란 줄은 `bad_payload`를 만들지 않는다.

## 3. Architecture

### 3.1 구성 요소

| 구성 요소 | 위치 | 새/수정 |
|---|---|---|
| 원문 문구 표 `FINGER_TEXT`, 명령 스키마 `fingerLookupCommandSchema` | `packages/shared/src/protocol/fingerCommands.ts` | 새(< 60줄) |
| 이벤트 스키마 `fingerResultEventSchema` | `packages/shared/src/protocol/fingerEvents.ts` | 새(< 50줄) |
| 저장 필드 `lastSeenAtMs` | `packages/shared/src/schema/character.ts` — `lastSeenTick` 뒤 | 수정(+3) |
| 스냅샷 벽시계 스탬프 | `packages/server/src/world/markCharacterDirty.ts` — `createMarkCharacterDirty` 셋째 인자 `wallNowMs?` | 수정(+≤6) |
| 프로덕션 스탬프 연결 | `ws/liveWorldWiring.ts:237`·`ws/itemCommandDeps.ts:90` — 셋째 인자 `systemWallClockMs`(`ws/infoDeps.ts:47`) | 수정(각 +1~2) |
| 이름 → 조회 프로필 `findFingerProfileByName` | `packages/server/src/repo/characterRepository.ts` — 후보 규칙을 비공개 도우미로 빼 `findActiveByName`과 공유 | 수정(+≤30) |
| 가장 최근 편지 시각 `latestSentAt` | `packages/server/src/repo/mailRepository.ts` — `hasLetters` 뒤 | 수정(+≤12) |
| 저장소 묶음 `FingerStore`·`createFingerStore(characters, mails)` | `packages/server/src/finger/fingerStore.ts` | 새(< 50줄) |
| 순수 판정 `judgeFingerOnline`·`judgeFingerOffline`·`resolveLastSeenAt` | `packages/server/src/finger/fingerRules.ts` | 새(< 90줄) |
| 조회 흐름 `lookupFinger` | `packages/server/src/finger/fingerService.ts` | 새(< 110줄) |
| 핸들러 `createFingerHandler` | `packages/server/src/ws/handlers/finger.ts` | 새(< 80줄) |
| deps 조립 `assembleFingerDeps(castDeps, store)` | `packages/server/src/ws/fingerDeps.ts` | 새(< 50줄) |
| 주입·등록 | `liveWorldWiringBundle.ts`(`fingerStore?`), `liveWorldWiring.ts`(패스스루), `commandRegistryDeps.ts`(조립 1줄 + Pick 키), `router.ts`(선택 묶음 `finger?`·등록), `index.ts`(`createFingerStore(characters, mails)`) | 수정 |
| 입력란 `interpretFingerCommand(parsed)` | `packages/client/src/commandLine/interpretFingerCommand.ts` | 새(< 40줄) |
| 오른쪽 맞춤 `padLegacyStart` | `packages/client/src/components/legacyPad.ts` | 수정(+5) |
| 표시 `describeFingerEvent` | `packages/client/src/components/describeFingerEvent.ts` | 새(< 50줄) |

### 3.2 저장 필드와 스탬프

```ts
// character.ts — lastSeenTick 뒤
// 마지막 접속 벽시계(선택, epoch ms) — 원본 사용자정보가 읽은 플레이어 파일 st_ctime(마지막 save_ply 시각) 대응.
// 스냅샷마다 찍는다(lastSeenTick과 같은 소유 규칙). 키 부재 = 기록 없음. backfill·스키마 버전 변경 없음.
lastSeenAtMs: z.int().min(0).optional(),
```

```ts
// markCharacterDirty.ts — createMarkCharacterDirty
export function createMarkCharacterDirty(
  markDirty: RawMarkDirty,
  now?: () => number,
  wallNowMs?: () => number,
): MarkCharacterDirty {
  return (id, character) => {
    const snapshot = snapshotCharacter(character)
    if (now !== undefined) snapshot.lastSeenTick = now()
    if (wallNowMs !== undefined) snapshot.lastSeenAtMs = wallNowMs()
    markDirty(CHARACTERS_COLLECTION, id, snapshot)
  }
}
```

- 정수 스칼라라 `snapshotCharacter` 복사 목록을 바꾸지 않고 `markCharacterDirty.test.ts` `EXPECTED_KEYS`(정렬 목록)에 `'lastSeenAtMs'`를 `'hpMaxBonus'`와 `'lastSeenTick'` 사이에 더한다. `characterPatchSchema`는 `partial()` 파생이라 고칠 것이 없다.
- 라이브 객체는 바꾸지 않는다(D4 `lastSeenTick` 규칙과 같다). 라이브에는 hydrate가 읽은 **직전 세션의** 값이 남는다 — F9 위장 갈래가 이 값을 쓴다(D8).
- 셋째 인자를 주지 않는 테스트 조립(`trainHandler.testutil.ts` 등 6곳)은 스냅샷에 키를 만들지 않아 기존 단언이 그대로다. 프로덕션 조립 두 곳만 `systemWallClockMs`를 넘긴다.
- 세션 종료 경로·hydrate·`sessionFsm.ts`는 바꾸지 않는다. 세션 종료가 이미 마지막 스냅샷을 뜨므로 그 스탬프가 로그아웃 시각이다.

### 3.3 조회 저장소

```ts
// finger/fingerStore.ts
export interface FingerProfile {
  readonly _id: string
  readonly name: string
  readonly class: number
  readonly race: number
  readonly lastSeenAtMs?: number
  readonly lastSeenTick?: number
}
export interface FingerStore {
  /** 이름으로 삭제되지 않은 캐릭터의 조회 프로필. 없으면 null. 후보 규칙은 findActiveByName과 같다. */
  findProfileByName(name: string): Promise<FingerProfile | null>
  /** 받는 사람 앞 가장 최근 편지의 보낸 시각(epoch ms). 편지가 없으면 null. */
  latestMailAt(recipientId: string): Promise<number | null>
}
```

- `CharacterRepository.findFingerProfileByName(name)`: `findActiveByName`의 후보 생성·우선순위 선택을 비공개 도우미(`findByNameCandidates(name, projection)`)로 빼고 둘이 함께 쓴다. `findActiveByName`의 동작·반환은 바이트 단위로 같다(기존 `characterRepository.test.ts`가 지킨다). 프로젝션은 `{_id, name, class, race, lastSeenAtMs, lastSeenTick}`이고 결과는 `characterSchema.pick({...})` 경계 스키마로 검증한다(`lastSeenAtMs`·`lastSeenTick`은 이미 선택이다).
- `MailRepository.latestSentAt(recipientId)`: `recipientId`를 비지 않은 문자열로 검증한 뒤 `findOne({recipientId}, {sort: {sentAt: -1, _id: -1}, projection: {sentAt: 1}})`. 기존 인덱스 `{recipientId:1, sentAt:1, _id:1}`의 역방향 스캔이라 새 인덱스가 없다. `Date`를 `getTime()`으로 돌려준다.
- `FingerStore`는 `MailStore`를 넓히지 않고 따로 둔다(`MemoStore` 선례 — 우편 기능 묶음과 정보 조회 묶음의 수명을 나눈다). `mail.md:13`의 "MailStore에 더한다" 예약은 이 결정으로 바꾸고 기준 문서에 적는다.

### 3.4 판정 — `finger/fingerRules.ts`(순수)

```ts
type OnlineVerdict = 'show' | 'disguise' | 'forbidden'      // F11 / F9 / F10
type OfflineVerdict = 'show' | 'forbidden'                   // F6~F7 / F4
judgeFingerOnline(viewerClass: number, target: { class: number; dmInvisible?: boolean }): OnlineVerdict
judgeFingerOffline(viewerClass: number, targetClass: number): OfflineVerdict
resolveLastSeenAt(c: { lastSeenAtMs?: number; lastSeenTick?: number }): number | null   // D5
```

- `judgeFingerOnline`: ① `viewerClass < SUB_DM && dmInvisible && target.class === SUB_DM` → `disguise` ② `dmInvisible && (viewerClass < SUB_DM || (viewerClass === SUB_DM && target.class === DM))` → `forbidden` ③ `show`. 원본 순서 그대로다(① 뒤에 ②).
- `judgeFingerOffline`: `viewerClass < DM && targetClass === DM` → `forbidden`, 그 밖 `show`. 비접속 갈래는 `dmInvisible`을 보지 않는다(원본 F4).
- PDMINV는 `dmInvisible === true`만으로 정해진다(`personalityFlags.ts:80`). 틱이 필요 없어 `composeCharacterFlags`를 부르지 않는다.
- `SUB_DM`·`DM`은 `combat/constants.ts`에서 가져온다.

### 3.5 서버 흐름 — `finger:lookup`

핸들러는 메모와 같은 구조다(`ws/handlers/memo.ts`).

1. **동기**: 라이브 없음 → `error{internal}`. `name === ''` → `error{rule_rejected, FINGER_TEXT.needName}`(F1, 레인에 넣지 않는다). 그 밖은 캐릭터별 사용자정보 레인에 넣고 `undefined`. 레인 포화 → `error{rule_rejected, FINGER_TEXT.busy}`.
2. **레인 차례** `lookupFinger(deps, viewerId, name)`:
   1. 관찰자 라이브를 다시 읽는다. 없으면(세션 종료) 아무것도 하지 않는다.
   2. **접속 중 찾기**: `findWhoTarget(liveRegistry.list(), name, e => e.character.name)`(F2, whois와 같은 ASCII 대소문자 무시). 찾으면 4로.
   3. 못 찾으면 `store.findProfileByName(name)`. `null` → `FINGER_TEXT.noSuchUser`(F3·F5). 찾았는데 그 `_id`가 지금 레지스트리에 있으면(조회 사이에 접속했거나 이름 접기가 달랐던 경우) 그 라이브 엔트리로 4를 탄다. 없으면 5로.
   4. (접속) `judgeFingerOnline` — `forbidden` → `FINGER_TEXT.forbidden`(F10). `disguise` → 결과 `{presence: {kind:'offline', lastSeenAt: resolveLastSeenAt(라이브 캐릭터)}, mail: null}`을 보내고 끝(F9, 편지 조회 없음). `show` → `presence: {kind:'online'}`, 6으로.
   5. (비접속) `judgeFingerOffline` — `forbidden` → `FINGER_TEXT.forbidden`(F4). `show` → `presence: {kind:'offline', lastSeenAt: resolveLastSeenAt(프로필)}`, 6으로.
   6. **편지 줄**: `store.latestMailAt(대상 _id)` — `null` → `mail: {kind:'none'}`(F12), 값 → `mail: {kind:'arrived', at}`(F14). 결과 이벤트를 `sendToCharacter`로 보낸다.
3. 저장소 오류는 error 로그(`characterId`·`type`만, 조회 이름은 싣지 않는다) + `error{internal}`.
4. 거부는 모두 `error{rule_rejected, 원문}`이고 명령 `id`를 반향한다. 결과 이벤트는 상태 통지라 `correlationId`가 없다(`memo:written`·`info:result` 선례).

레인은 `createBankLane`을 재사용하고 인스턴스를 따로 둔다(진행 1 + 대기 4). 읽기 전용 명령이지만 한 사람이 연타해 DB 조회를 무한히 쌓지 못하게 하는 상한이 목적이다.

### 3.6 와이어 — PROTOCOL 68 → 69

**명령**(`protocol/fingerCommands.ts`, strict):

| 명령 | 필드 |
|---|---|
| `finger:lookup` | `name: string`(0~`CHARACTER_NAME_MAX`(40)자, 빈 문자열 허용 — 서버가 F1로 거부, 이름 금지 문자 거부 refine `containsForbiddenNameChars`), `id?: string` |

**이벤트**(`protocol/fingerEvents.ts`, strict):

```ts
finger:result {
  name: string            // 1~40자, 길이만 검증(저장 이름은 금지 문자 검사를 하지 않는다 — #338, mail:letters.sender 선례)
  race: int
  class: int
  presence: { kind: 'online' } | { kind: 'offline'; lastSeenAt: int>=0 | null }   // kind 판별 union
  mail: { kind: 'none' } | { kind: 'arrived'; at: int>=0 } | null                  // null = 편지 줄 없음(F9 위장)
}
```

**문구 표** `FINGER_TEXT`(항목마다 원본 줄 번호 주석):

| 키 | 문구 | 출처 |
|---|---|---|
| `needName` | 누구의 정보를 보고 싶으세요? | :404 |
| `noSuchUser` | 그런 사용자는 없습니다. | :413·:424 |
| `forbidden` | 당신은 그 사용자의 정보를 볼 수 없습니다. | :418·:445 |
| `lastSeenPrefix` | 마지막 접속시간: | :430·:439 |
| `online` | 현재 접속 중 입니다. | :450 |
| `noMail` | 받은 편지가 없습니다. | :459 |
| `newMailPrefix` | 새 편지가 도착한 날짜: | :466 |
| `lastSeenUnknown` | 기록 없음 | 포트(D5) |
| `busy` | 사용자 정보를 찾고 있습니다. 잠시 후 다시 하세요. | 포트(우편 레인 포화 문구 선례) |
| `internal` | 사용자 정보를 처리할 수 없습니다 | (메모 `MEMO_TEXT.internal` '메모를 처리할 수 없습니다' 형식) 포트 — §3.5 1·3단계 `error{internal}` 문구 출처 |

**번호**: `PROTOCOL_VERSION` 69(병합 직전 develop 68 + 1). 판별 union variant를 더하면 구버전이 거부해 올린다. 병행 `item-trade-command`도 69로 진행하므로 나중에 병합하는 쪽이 develop + 1로 다시 매긴다. 고칠 곳:

- `packages/shared/src/protocol/version.ts`(값), `version.test.ts`(테스트 이름 "…버전은 69이다"·단언 `toBe(69)` 2줄), `index.test.ts:97`(`toBe(69)`).
- `docs/specs/transport-protocol.md` `version.ts` 단락: 값 69. 기존 "직전 bump(67 → 68 …)" 행의 **맨 앞 단어만** "그 전 bump"로 바꾸고, 그 **위에** 새 행 "직전 bump(68 → 69, 프로토콜 v69)는 #347 `사용자정보`의 명령 `finger:lookup`과 이벤트 `finger:result` 신설이다(`protocol/fingerCommands.ts`·`protocol/fingerEvents.ts`). … 상세는 [`user-finger.md`](user-finger.md)가 소유한다."를 더한다.

### 3.7 입력란·표시

**입력란**(`interpretFingerCommand`): SOV, 첫 인자(`parsed.args[0].word`)만 쓴다(서수·뒤 인자 버림 — 원본 `str[1]`).

| 입력 | 결과 |
|---|---|
| `사용자정보` | `finger:lookup{name: ''}` → 서버 F1 |
| `철수 사용자정보` | `finger:lookup{name: '철수'}` |
| 인자에서 이름 금지 문자를 지운 결과가 빔 | 로컬 거부 "그런 사용자는 없습니다."(메모 `noSuchUser` 선례) |
| 지운 결과가 40자 초과 | 로컬 거부 "그런 사용자는 없습니다."(그런 이름은 만들 수 없다 — whois 로컬 거부 선례) |

`interpretCommandLine.ts`에 `if (handlerName === 'pfinger') return interpretFingerCommand(parsed)` 한 줄(메모 행 뒤).

**표시**(`describeFingerEvent`, 줄을 `\n`으로 잇는다):

1. 머리 줄 `${name} ${padLegacyStart(raceLabel(race), 25)} ${classLabel(class)}` — 원본 `%s %+25s %s`. `padLegacyStart`는 원본 바이트 폭(ASCII 1·그 밖 2)으로 왼쪽을 공백으로 채우고 넘치면 자르지 않는다.
2. `presence.online` → "현재 접속 중 입니다." / `offline` → "마지막 접속시간: " + (`lastSeenAt === null` ? "기록 없음" : `formatCtime(lastSeenAt)`).
3. `mail === null` → 줄 없음 / `none` → "받은 편지가 없습니다." / `arrived` → "새 편지가 도착한 날짜: " + `formatCtime(at)`.

여러 줄이므로 `EventLog`의 `MULTILINE_EVENT_TYPES`에 `finger:result`를 더할지는 머리 줄 공백 보존 필요로 정한다 — 오른쪽 맞춤 공백이 접히면 안 되므로 **더한다**.

### 3.8 동결·삽입 자리·줄 수

**동결**(바꾸지 않는다): `ws/fsm/sessionFsm.ts`, `ws/plugin.ts`, `world/liveCharacterEntry.ts`(hydrate), `world/worldClock.ts`, `character/timerShift.ts`, `info/whoList.ts`(import만), `ws/handlers/infoCommand.ts`·`infoWhoCommand.ts`, `ws/mailNoticeWiring.ts`, `mail/mailStore.ts`·`mail/mailService.ts`, `client/.../oracleVerbTable.ts`(행이 이미 있다), `client/.../describeMailEvent.ts`(`formatCtime` import만).

**수정 파일 줄 수 기준**(develop 0abe8435 실측 B, 증가 N):

| 파일 | B | 삽입 자리 | N |
|---|---|---|---|
| `packages/shared/src/schema/character.ts` | 224 | `lastSeenTick`(221) 뒤 | +3 |
| `packages/shared/src/protocol/commands.ts` | 767 | import 31 뒤, union `statUpgradeCommandSchema`(577) 뒤 | +3 |
| `packages/shared/src/protocol/events.ts` | 776 | import 62 뒤, union `statUpgradedEventSchema`(648) 뒤 | +3 |
| `packages/shared/src/protocol/index.ts` | 429 | `statUpgradeEvents` 재노출(280) 뒤 | +≤8 |
| `packages/shared/src/protocol/version.ts`·`version.test.ts`·`index.test.ts` | 96·13·129 | 값·단언 | ±0 |
| `packages/server/src/world/markCharacterDirty.ts` | 265 | `createMarkCharacterDirty`(217-226) | +≤6 |
| `packages/server/src/world/markCharacterDirty.test.ts` | 662 | `EXPECTED_KEYS` `'hpMaxBonus'` 뒤 + 스탬프 describe(477) 뒤 새 describe | +≤30 |
| `packages/server/src/repo/characterRepository.ts` | 175 | `findActiveByName`(105-120) 리팩터 + 새 메서드 | +≤30 |
| `packages/server/src/repo/mailRepository.ts` | 141 | `hasLetters`(125) 뒤 | +≤12 |
| `packages/server/src/ws/liveWorldWiring.ts` | 575 | 237(스탬프), 154 뒤·546 뒤(패스스루) | +≤5 |
| `packages/server/src/ws/itemCommandDeps.ts` | 93 | 90 | +≤2 |
| `packages/server/src/ws/liveWorldWiringBundle.ts` | 183 | `memoStore?`(101) 뒤 | +≤6 |
| `packages/server/src/ws/commandRegistryDeps.ts` | 143 | import 13 뒤, Pick 52 뒤, 117 뒤 | +3 |
| `packages/server/src/ws/router.ts` | 559 | import 58 뒤, 선택 묶음 190 뒤, 등록 369 뒤 | +≤8 |
| `packages/server/src/index.ts` | 311 | import 17 뒤, 199 뒤 | +2 |
| `packages/server/src/ws/mongoSocketHarness.testutil.ts` | (실측) | 메모 저장소 선택 인자 옆 | +≤6 |
| `packages/client/src/commandLine/interpretCommandLine.ts` | 174 | 170 뒤 | +2 |
| `packages/client/src/components/describeEvent.ts` | 739 | `describeMemoEvent` 연결(270) 뒤 | +≤3 (800 미만 유지) |
| `packages/client/src/components/legacyPad.ts` | 30 | 끝 | +5 |
| `packages/client/src/components/EventLog.tsx` `MULTILINE_EVENT_TYPES`(40) | (실측) | 목록 끝 | +1 |
| `packages/client/src/components/combatLogFilter.ts` | 201 | `progress:statUpgraded`(166) 뒤 | +2 |
| `packages/client/src/transport/errorLifetime.ts` | 284 | `progress:statUpgraded`(94) 뒤 | +2 |
| `packages/client/src/components/combatLogFilter.test.ts` | 667 | EXPECTED 133 뒤, FIXTURES 593 뒤(`finger:result` 픽스처 한 개) | +≤10 |
| `packages/client/src/components/streamChannel.test.ts` | 332 | EXPECTED `'forge:composing'`(60) **앞**(정렬) | +1 |
| `packages/client/src/transport/errorLifetime.test.ts` | 248 | 해제 목록 `'progress:statUpgraded'`(63) 뒤 | +1 |

- 이벤트 분류: `combatLogFilter` 값 `false`(비전투 조회 결과), `streamChannel` `'game'`(희소 표 기본값이라 소스는 바꾸지 않고 테스트 EXPECTED만), `errorLifetime` `true`(본인 명령의 결과라 오류를 해제한다 — `progress:statUpgraded` 선례).
- 새 파일은 모두 400줄 미만이고 각 테스트 파일도 400줄 미만으로 나눈다.

### 3.9 병행 토픽 `item-trade-command`(#343 교환)와 겹치는 곳

| 파일 | 이 토픽 | 교환(예상) | 충돌 성격 |
|---|---|---|---|
| `packages/shared/src/schema/character.ts` | 끝(`lastSeenTick` 뒤)에 `lastSeenAtMs` | 임무 비트 선택 필드를 끝에 더할 수 있음 | 같은 끝 자리 텍스트 충돌 — 둘 다 남긴다 |
| `packages/server/src/world/markCharacterDirty.test.ts` `EXPECTED_KEYS` | `'lastSeenAtMs'`(정렬 자리 `hpMaxBonus` 뒤) | 새 키의 정렬 자리 | 키 이름이 인접하면 텍스트 충돌, 아니면 자동 병합 |
| `docs/specs/persistence.md` 캐릭터 필드 표 | `lastSeenTick` 행 뒤에 새 행 | 새 행 | 인접 시 텍스트 충돌 |
| `version.ts`·`version.test.ts`·`index.test.ts`·`transport-protocol.md` | 69 | 69 | 나중 병합 쪽이 70으로 재번호, 상단 행 규칙(§3.6) |
| `commands.ts`·`events.ts`·`index.ts` union 끝, `router.ts`·`commandRegistryDeps.ts` 등록 끝, `interpretCommandLine.ts`, `describeEvent.ts`, 세 이벤트 전수 표 테스트 | 끝에 행 추가 | 끝에 행 추가 | 끝 자리 텍스트 충돌 — 둘 다 남긴다 |
| `docs/specs/command-line-verbs.md:148·154` | `pfinger` 제거 | `trade` 제거(147행) | 인접 행, 자동 병합 가능성 높음 |

교환이 `markCharacterDirty.ts`의 `snapshotCharacter` 복사 목록(가변 컨테이너 필드)을 고치면 이 토픽의 `createMarkCharacterDirty` 수정(217-226)과 다른 함수라 겹치지 않는다.

### 3.10 테스트 계획

**원본 대조 표 테스트**(`finger/fingerRules.test.ts`, `ws/handlers/finger.test.ts`) — 행마다 원본 줄 번호를 이름에 싣는다.

| 행 | 원본 | 입력 | 기대 |
|---|---|---|---|
| T1 | :403-406 | `name: ''` | 동기 `rule_rejected` "누구의 정보를 보고 싶으세요?", 저장소 호출 0 |
| T2 | :412-415 | 없는 이름·삭제된 캐릭터 | "그런 사용자는 없습니다." |
| T3 | :417-420 | 관찰자 class 11, 비접속 대상 class 12 | 볼 수 없음 |
| T4 | :417-420 | 관찰자 class 12, 비접속 대상 class 12 | 표시 |
| T5 | :417 | 관찰자 class 0, 비접속 대상 class 11 + `dmInvisible` | 표시(비접속 갈래는 투명을 보지 않는다) |
| T6 | :428-430 | 비접속 대상 `lastSeenAtMs` 있음 | `presence.offline.lastSeenAt === lastSeenAtMs` |
| T7 | :436-441 | 관찰자 class 10, 접속 대상 class 11 + 투명 | `disguise` — `offline`, `lastSeenAt` = 라이브의 직전 값, `mail: null`, 편지 조회 0 |
| T8 | :442-447 | 관찰자 class 10, 접속 대상 class 12 + 투명 | 볼 수 없음(① 불일치 → ②) |
| T9 | :442-447 | 관찰자 class 11, 접속 대상 class 12 + 투명 | 볼 수 없음 |
| T10 | :442-447 | 관찰자 class 11, 접속 대상 class 11 + 투명 | 표시(online) |
| T11 | :442 | 관찰자 class 0, 접속 대상 class 5 + 투명 | 볼 수 없음 |
| T12 | :449-451 | 관찰자 class 0, 접속 대상 class 12 투명 아님 | 표시(online) — 비접속 DM과 비대칭 |
| T13 | :457-461 | 우편함 비었음 | `mail: {kind:'none'}` |
| T14 | :465-466 | 편지 셋, `sentAt` 서로 다름 | `mail.at` = 가장 큰 `sentAt` |
| T15 | :408 | 저장 이름 `Kim` 접속 중, 입력 `kim` | online(ASCII 접기) |
| T16 | 포트 | 비접속 조회 뒤 결과 정착 전에 대상이 접속 | 접속 갈래로 판정 |

- **전수 대조**: `judgeFingerOnline`·`judgeFingerOffline`을 관찰자 class 0~12 × 대상 class 0~12 × `dmInvisible` 3값(없음·false·true)에 대해 원본 C 조건식을 그대로 옮긴 테스트 오라클과 비교한다(507 + 169 조합). fast-check는 쓰지 않는다(도메인이 작아 전수가 더 강하다).
- **경계**: `resolveLastSeenAt` — `lastSeenAtMs` 0·있음, `lastSeenAtMs` 없고 `lastSeenTick` 하한 −1·하한·있음, 둘 다 없음. `padLegacyStart` — 종족 `Unknown`(7바이트)·`땅귀신족`(8바이트)·25바이트 초과. 이름 40자·41자, 금지 문자만 있는 인자. 레인 포화(대기 4 + 1 → 6번째 `busy`), 레인 차례에 관찰자 라이브 없음 → 송신 0, 저장소 reject → `error{internal}` + 로그에 조회 이름 없음.
- **스냅샷 스탬프**(`markCharacterDirty.test.ts`): `wallNowMs` 주입 시 스냅샷마다 값, 라이브 객체에 키를 만들지 않음, 라이브 기존 값 유지, 미주입 시 키 없음, `EXPECTED_KEYS`.
- **실 Mongo**(`characterRepository.test.ts`·`mailRepository.test.ts`): 후보 우선순위·삭제 제외·프로젝션 키 집합·`lastSeenAtMs` 없는 구버전 문서, `findActiveByName` 회귀 없음. `latestSentAt` — 빈 우편함 `null`, 같은 `sentAt` 두 통에서 `_id` 큰 쪽, 다른 받는 사람 편지 무시, `explain`으로 인덱스 사용 확인.
- **실소켓·실 Mongo 통합**(`ws/fingerLiveWorld.integration.test.ts`, `memoLiveWorld.integration.test.ts` 하네스): ① A 접속, B 접속 → A가 `B 사용자정보` → online + 편지 없음 ② B 접속 종료(저장 완료까지 대기) → A가 조회 → offline, `lastSeenAt`이 종료 전후 벽시계 사이 ③ A가 B에게 편지 → 조회 → `arrived.at` = 그 편지 `sentAt` ④ `lastSeenAtMs` 없이 `lastSeenTick`만 있는 문서 직접 삽입 → `lastSeenTick*1000` ⑤ `finger:lookup` 미등록 조립(`fingerStore` 없음) → `unknown_type`.
- **클라이언트**: `interpretFingerCommand` 표, `describeFingerEvent` 세 갈래 줄 조립(`formatCtime`은 서울 시각), 이벤트 전수 표 세 테스트.
- **와이어**: 스키마 strict(모르는 키 거부), `presence`·`mail` 판별, `name` 금지 문자 refine, 버전 69 두 단언.

## 4. Decisions

| # | Item | Decision | Rationale |
|------|------|----------|-----------|
| D1 | 원본 판정·문구 | F1~F12·F14를 원문 그대로 옮긴다. 판정 순서는 원본처럼 접속 중 먼저, 비접속 다음이다 | 이슈 완료 기준 "원본 판정·문구로 동작" |
| D2 | 마지막 접속 시각 저장 | 캐릭터 선택 필드 `lastSeenAtMs`(epoch ms 정수)를 더한다. `schemaVersion` 8 유지·backfill 없음(선택 필드 추가 선례 일곱 번째 — 성격 플래그·`upDmg`·`selfBuffs`·`trapPrepare`·`aliases`·`title`/`description`·`hpMaxBonus`/`mpMaxBonus`). 별도 컬렉션·세션 기록은 쓰지 않는다 | 기존 `lastSeenTick`은 월드 틱이라 이벤트 루프 지연이 가동 기간만큼 누적돼 벽시계 표시에 쓰기 어렵고, 틱 도메인 계약(재생·타이머 보정)에 표시 의미를 얹으면 두 계약이 묶인다. 별도 컬렉션(`sessions`·`lastSeen`)은 로그아웃 경로에 즉시 쓰기를 하나 더 두고 캐릭터 삭제와의 수명을 따로 관리해야 하며, 조회가 두 컬렉션을 읽는다. 캐릭터 문서 필드는 기존 write-behind에 실려 새 쓰기가 없고 조회는 프로필 한 번에 끝난다. `Date` 대신 정수를 쓴 것은 스칼라라 스냅샷 별칭 문제가 없고(`EXPECTED_KEYS`만 갱신) 와이어 epoch ms(`mail:letters.sentAt`)와 같은 단위이기 때문이다 |
| D3 | 기록 시점 | 로그인·로그아웃 이벤트가 아니라 **스냅샷마다** 찍는다(`createMarkCharacterDirty` 셋째 인자, `lastSeenTick` D4와 같은 소유 규칙). 세션 종료 경로가 마지막 스냅샷을 뜨므로 저장값은 로그아웃 시각이다 | 원본 F7은 파일 ctime = 마지막 `save_ply` 시각이다. 스냅샷 스탬프가 그 의미와 같고, 크래시로 로그아웃 저장이 없어도 마지막 저장 시각이 남는다(원본도 같다). 세션 FSM·hydrate를 바꾸지 않아 동결 범위가 넓다. 로그인 시각 기록은 "마지막 접속" 문구와 맞지 않는다(오래 접속한 사람의 값이 접속 시작으로 남는다) |
| D4 | 영속 정책 | write-behind 대상 그대로다(`save-policy.md` 지연 저장). 즉시 저장(`saveNow`)을 더하지 않는다 | 표시용 값이라 손실 허용 범위가 크다. 로그아웃 직후 조회가 이전 flush의 스탬프(최대 저장 주기 120초 전)를 볼 수 있다 — 알려진 차이로 둔다. 조회가 `peekPending`을 읽게 하면 저장 엔진과 결합이 생겨 얻는 정밀도에 비해 비싸다 |
| D5 | 값이 없는 문서 | `resolveLastSeenAt`: `lastSeenAtMs`가 있으면 그 값, 없고 `lastSeenTick >= 1_765_000_000`(2025-12-06, 월드 틱 epoch 시작 이전 값 배제 하한)이면 `lastSeenTick × 1000`, 둘 다 아니면 `null` → "마지막 접속시간: 기록 없음" | 배포 전 문서는 모두 `lastSeenAtMs`가 없다. `lastSeenTick`은 도입 때부터(같은 날 커밋) epoch 초 기준이라 근사값으로 쓸 수 있다(지연만큼 이른 시각). 이 폴백은 표시에만 쓰고 틱 계약을 바꾸지 않는다. 테스트 조립처럼 틱이 0에서 시작한 값은 하한으로 거른다. 원본은 늘 파일이 있어 빈 값이 없으므로 "기록 없음"은 포트 문구다 |
| D6 | 우편 시각 조회 | `MailRepository.latestSentAt` — 기존 인덱스 역방향 `findOne`. `FingerStore`에 묶고 `MailStore`는 넓히지 않는다 | 새 인덱스·컬렉션 없이 O(log n). 우편 기능 묶음과 조회 묶음을 나눠 `mailStore` 없는 조립의 의미가 바뀌지 않는다 |
| D7 | 읽은 편지 갈래(F13) | 이식하지 않는다. 편지가 있으면 늘 "새 편지가 도착한 날짜: <가장 최근 sentAt>"(F14) | 포트 우편에는 읽음 기록이 없다(`mail.md` 범위 밖). 원본 F13은 atime > ctime(쓴 뒤 읽힘)인데 문구가 "읽지 않은"이라 갈래 의미가 뒤집혀 있어, 읽음 기록을 새로 만들어 재현할 가치가 없다. F14의 ctime(마지막 쓰기) = 가장 최근 도착과 같다 |
| D8 | 투명 SUB_DM 위장(F9) | 원본처럼 머리 줄 + "마지막 접속시간"을 보이고 편지 줄을 생략한다. 시각은 라이브 캐릭터의 `resolveLastSeenAt` — 라이브에 남은 직전 세션 스탬프(D5 폴백이면 hydrate가 맞춘 로그인 틱) | 원본은 초기화되지 않은 `f_stat`(쓰레기 값)을 찍는다. 위장 의도에 맞는 값은 "직전 로그아웃 시각"이고 라이브에 이미 있다. 편지 줄 생략은 원본 출력 모양을 지킨다(위장이 화면상 구별될 수 있는 점도 원본과 같다) |
| D9 | 프라이버시·DM 노출 | 원본 판정 F4·F9·F10을 그대로 따른다. 비접속 갈래는 직업(DM)만, 접속 갈래는 `dmInvisible`만 본다. PINVIS(투명 주문)·은신(PHIDDN)·관찰자 실명은 보지 않는다 | #332·#336의 "원본과 같음" 판정을 따른다. 정책 변경은 DM 투명 명령 이식 때 그 이슈에서 한 번에 정한다 |
| D10 | 접속 중 판정 | 라이브 레지스트리에 있으면 접속 중(link-dead 유예 포함). 이름은 whois와 같은 ASCII 대소문자 무시(`findWhoTarget`). 비접속 조회 결과 `_id`가 정착 시점에 레지스트리에 있으면 접속 갈래로 다시 판정한다 | whois(P4)와 같은 기준이라 두 명령이 같은 사람을 접속 중으로 본다. 원본 `find_who`는 `fd >= 0`만 보지만 포트에 link-dead 구분을 노출할 필요가 없다. `_id` 재확인은 저장소 이름 후보와 접기 규칙 차이·조회 중 접속을 한 번에 덮는다 |
| D11 | 자살 신청 줄(F8) | 이식하지 않는다 | 포트 자살은 즉시 soft-delete라 "신청 중" 상태가 없고, 삭제된 캐릭터는 F3 "그런 사용자는 없습니다."로 간다(원본도 자살 완료 뒤 파일이 옮겨져 같은 문구) |
| D12 | 시간대·표시 형식 | 와이어는 epoch ms, 클라이언트가 `formatCtime`(ctime `Www Mmm dd hh:mm:ss yyyy`, `Asia/Seoul`)으로 그린다 | 우편·메모 표시와 같은 단일 도우미. 서버 시간대에 의존하지 않는다 |
| D13 | 머리 줄 형식 | `name + ' ' + padLegacyStart(race, 25) + ' ' + class`. 직업·종족은 정수 코드로 보내 클라이언트 `CLASS_LABELS`·`RACE_LABELS`로 그린다 | 원본 `%s %+25s %s`(`+`는 `%s`에 효과 없음). 누구·사용자검색 결과가 이미 정수 코드로 보내므로(#202와 응답 형태 맞춤 — 이슈 할 일) 같은 규칙 |
| D14 | 와이어 이름 | 명령 `finger:lookup`, 이벤트 `finger:result`. `info:query` action으로 넣지 않는다 | `info:query` 핸들러(`infoCommand.ts`)는 동기 계약이고 저장소 deps가 없다. 비동기 레인·저장소 주입을 정보 묶음 전체에 퍼뜨리지 않고 메모처럼 새 네임스페이스로 둔다. `finger` 접두는 원본 handler 이름이고 기존 네임스페이스와 겹치지 않는다 |
| D15 | PROTOCOL | 68 → 69. `item-trade-command`와 경합 시 나중 병합 쪽이 재번호하고, 상단 행 규칙(§3.6)을 따른다 | 판별 union variant 추가는 구버전이 거부한다 |
| D16 | 레인 | 사용자정보 전용 `createBankLane` 인스턴스(진행 1 + 대기 4), 포화 문구는 포트 문구 | 메모·우편 선례. 읽기 전용이라도 연타가 DB 조회를 무한히 쌓지 않게 한다 |
| D17 | 입력 정규화 | 클라이언트가 이름 금지 문자를 지우고 비거나 40자를 넘으면 "그런 사용자는 없습니다."로 로컬 거부, 인자 없음은 빈 이름으로 보내 서버가 F1 | 정상 입력란 줄이 `bad_payload`를 만들지 않는다(메모·whois 선례) |
| D18 | 기준 문서 | 새 기준 문서 `docs/specs/user-finger.md`. `help-welcome.md` §범위 밖(177)·관련 문서(190), `mail.md:13`, `command-line-verbs.md:148·154`, `persistence.md` 캐릭터 필드 표(`lastSeenTick` 행 뒤 `lastSeenAtMs` 행), `transport-protocol.md` bump 행을 고친다 | 도움말 문서는 정적 자원 중심이라 저장 계층이 다른 이 명령을 담기 어렵다. #346은 한 문서에 갈래를 모았지만 #347 도움말 문서 제목이 "도움말·환영"이다 |
| D19 | 레거시 우편 데이터 | 없음 — 원본 우편 파일은 저장소에 없다(`mail.md`) | 변환 대상이 없다 |

## 5. Non-goals

- DM 투명 명령(PDMINV 켜기·끄기), DM 전용 `*사용자정보`(`dm_finger`, cmdno 124) — DM·빌더 트랙.
- 편지 읽음 표시(F13 재현), 접속 중 받는 사람 실시간 알림.
- 투명 노출 정책 변경(#332·#336) — 원본과 같게 둔다.
- `lastSeenTick` 계약·월드 틱 지연 보정 — 그대로 둔다.
- 마지막 접속 시각의 즉시 저장(`saveNow`)·`peekPending` 읽기.
- 투표(vote)·대화(talk) — #347 남은 갈래.
- link-dead 구분 표시("연결 끊김").

## 6. Open Questions

모두 결정으로 닫았다.

| # | 질문 | 결정 | 근거 |
|---|---|---|---|
| OQ1 | 필드 vs 별도 컬렉션 vs 세션 기록 | 캐릭터 선택 필드(D2) | 새 쓰기 경로 없음, 조회 1회, 선례 일곱 번째 |
| OQ2 | 로그인 시각 vs 로그아웃 시각 | 스냅샷 스탬프 = 마지막 저장 = 로그아웃(D3) | 원본 st_ctime 의미와 같다 |
| OQ3 | 기존 캐릭터 표시 | `lastSeenTick` 근사 폴백 + "기록 없음"(D5) | 배포 직후 모든 캐릭터가 "기록 없음"이 되는 것을 피한다 |
| OQ4 | F13 "읽지 않은 편지" | 이식하지 않음(D7) | 읽음 기록이 없고 원문 의미가 뒤집혀 있다 |
| OQ5 | F9의 쓰레기 시각 | 라이브의 직전 스탬프(D8) | 위장 의도 재현 |
| OQ6 | `info:query` action으로 넣을지 | 새 네임스페이스(D14) | 동기 정보 핸들러 계약 보존 |
| OQ7 | 기준 문서 위치 | 새 문서 `user-finger.md`(D18) | 저장 계층이 다르다 |

## 7. Related Documents

- 원본: `legacy/muhan/src/command11.c:392-467`(pfinger), `player.c:1291-1304`(find_who), `global.c:63-68·364`, `post.c`(우편 파일), `io.c:866`(로그아웃 저장)
- [`docs/specs/help-welcome.md`](../../specs/help-welcome.md) — #347 첫 갈래, 이 토픽 예약(177)
- [`docs/specs/mail.md`](../../specs/mail.md) — 우편 저장·`findActiveByName`·편지 줄 예약(13)
- [`docs/specs/growth-personal-commands.md`](../../specs/growth-personal-commands.md) §메모 — 비접속 캐릭터 조회·비동기 레인 선례, §향상 — 선택 필드 추가·되돌림 `$unset` 선례
- [`docs/specs/info-commands.md`](../../specs/info-commands.md)·`info/whoList.ts` — 누구·사용자검색 가시성·이름 접기
- [`docs/specs/save-policy.md`](../../specs/save-policy.md) — 스냅샷·write-behind
- [`docs/specs/live-world-foundation.md`](../../specs/live-world-foundation.md) §오프라인 타이머 보정 — `lastSeenTick` D4
- [`docs/specs/persistence.md`](../../specs/persistence.md) — 캐릭터 필드 표
- [`docs/specs/transport-protocol.md`](../../specs/transport-protocol.md) — PROTOCOL bump 규칙
- [`docs/specs/command-line-verbs.md`](../../specs/command-line-verbs.md) — 남는 passthrough 표
- 이슈 #347, #332·#336(투명 노출 정책), #343(병행 교환)
