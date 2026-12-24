# 사용자정보 — 접속하지 않은 캐릭터까지 찾는 정보 조회 (user-finger)

입력란 `<이름> 사용자정보`를 원본 `pfinger`(`legacy/muhan/src/command11.c:394-468`)의 판정 순서·문구대로 처리하는 기준 문서(#347 일부). 이름 하나로 접속 중이거나 접속하지 않은 캐릭터의 이름·종족·직업, 마지막 접속 시각(또는 "현재 접속 중 입니다."), 가장 최근 편지 도착 시각을 보여 준다.

## 개요

부수효과가 없는 조회다. 성공하면 본인에게 `finger:result` 1건을 보내고, 거부하면 `error{rule_rejected, 원문}`으로 답한다. 대상에게는 알리지 않는다. 실명·방·전투·대기 검사가 없고 자기 자신도 조회된다.

- 접속 중인 대상은 라이브 레지스트리에서, 접속하지 않은 대상은 캐릭터 저장소에서 찾는다.
- 비접속 대상의 시각은 캐릭터 선택 필드 `lastSeenAtMs`(벽시계 epoch ms)에서 읽는다.
- 저장소를 읽는 비동기 명령이라 `info:query` action이 아니라 별도 명령 `finger:lookup`을 쓴다.

### 모듈

| 파일 | 패키지 | 역할 |
|---|---|---|
| `protocol/fingerCommands.ts` | shared | `FINGER_TEXT`(문구 표), `fingerLookupCommandSchema`. 배럴 노출 |
| `protocol/fingerEvents.ts` | shared | `fingerResultEventSchema`. 배럴 노출 |
| `schema/character.ts` | shared | 선택 필드 `lastSeenAtMs` |
| `world/markCharacterDirty.ts` | server | `createMarkCharacterDirty`의 셋째 인자 `wallNowMs?`가 스냅샷에 `lastSeenAtMs`를 찍는다 |
| `repo/characterRepository.ts` | server | `findFingerProfileByName` — 이름 후보 규칙은 `findActiveByName`과 비공개 도우미로 공유 |
| `repo/mailRepository.ts` | server | `latestSentAt` — 받는 사람 앞 가장 최근 편지의 보낸 시각 |
| `finger/fingerStore.ts` | server | 조회 저장소 묶음 `FingerStore`·`createFingerStore(characters, mails)` |
| `finger/fingerRules.ts` | server | 순수 판정 `judgeFingerOnline`·`judgeFingerOffline`·`resolveLastSeenAt` |
| `finger/fingerService.ts` | server | 조회 흐름 `lookupFinger` — 결과를 돌려주기만 하고 송신은 핸들러가 한다 |
| `ws/handlers/finger.ts`·`ws/fingerDeps.ts` | server | 핸들러(공통 단계는 `ws/handlers/laneSteps.ts`), deps·전용 레인 조립 `assembleFingerDeps` |
| `commandLine/interpretFingerCommand.ts` | client | 입력란 해석 |
| `components/describeFingerEvent.ts`·`components/legacyPad.ts` | client | 결과 줄 조립, 오른쪽 맞춤 `padLegacyStart` |

## 원본 판정 표

줄 번호는 `command11.c`를 `iconv -f euc-kr -t utf-8 -c`로 읽은 실제 줄이다. 판정은 위에서 아래 순서다.

| # | 원본 | 판정·동작 | 원문 | 이식 |
|---|---|---|---|---|
| F1 | :405-408 | 인자 없음 | "누구의 정보를 보고 싶으세요?" | 그대로 |
| F2 | :409-410 | 접속 중 플레이어를 이름으로 찾는다 | — | 라이브 레지스트리, ASCII 대소문자 무시 |
| F3 | :414-417 | 비접속 — 플레이어 파일 없음 | "그런 사용자는 없습니다." | 그대로(삭제된 캐릭터 포함) |
| F4 | :419-422 | 비접속 — 관찰자가 DM 미만이고 대상이 DM | "당신은 그 사용자의 정보를 볼 수 없습니다." | 그대로 |
| F5 | :424-428 | 비접속 — 파일 `stat` 실패 | "그런 사용자는 없습니다." | F3과 합침 |
| F6 | :430-431 | 비접속 — 머리 줄 `%s %+25s %s`(이름, 종족 25바이트 오른쪽 맞춤, 직업) | — | 그대로 |
| F7 | :432 | 비접속 — 플레이어 파일의 `st_ctime`(마지막 저장 시각) | "마지막 접속시간: <ctime>" | `lastSeenAtMs` |
| F8 | :433-435 | 비접속 — 자살 신청 중 | "그 사용자는 자살신청한 사용자입니다." | 하지 않음 |
| F9 | :439-444 | 접속 — 관찰자가 SUB_DM 미만이고 대상이 투명 SUB_DM이면 비접속처럼 위장하고 편지 줄 없이 끝낸다 | 머리 줄 + "마지막 접속시간: …" | 시각은 직전 접속 시각 |
| F10 | :445-450 | 접속 — 대상이 DM 투명이고, (관찰자가 SUB_DM 미만이거나 관찰자가 SUB_DM이면서 대상이 DM) | "당신은 그 사용자의 정보를 볼 수 없습니다." | 그대로 |
| F11 | :452-454 | 접속 — 머리 줄 | "현재 접속 중 입니다." | 그대로 |
| F12 | :457-461 | 우편 파일 없음 | "받은 편지가 없습니다." | 편지 0통 |
| F13 | :463-464 | 마지막 쓰기 뒤에 읽힘 | "읽지 않은 편지가 도착한 날짜: …" | 하지 않음 |
| F14 | :465-466 | 그 밖 | "새 편지가 도착한 날짜: <ctime>" | 가장 최근 `sentAt` |

접속 갈래는 DM 투명(`dmInvisible`)만, 비접속 갈래는 직업만 본다. 그래서 투명하지 않은 DM은 접속 중일 때 보이고 접속하지 않았을 때 가려진다(원본과 같은 비대칭). 투명 주문·은신·관찰자 실명은 보지 않는다.

## 저장 필드 `lastSeenAtMs`

`z.int().min(0).optional()`, 벽시계 epoch ms. 키가 없으면 아래 규칙대로 `lastSeenTick`으로 근사한다. `schemaVersion` 변경과 backfill이 없다.

- **찍는 시점**: characters 스냅샷마다. `lastSeenTick`과 같은 소유 규칙이라 갓 만든 스냅샷에만 대입하고 라이브 객체는 바꾸지 않는다. 라이브에는 hydrate가 읽은 직전 세션 값이 남고, F9 위장이 이 값을 쓴다.
- **시계**: 프로덕션 조립 두 곳(`ws/liveWorldWiring.ts`·`ws/itemCommandDeps.ts`)이 `systemWallClockMs`를 넘긴다. 셋째 인자가 없는 조립은 키를 만들지 않는다.
- **뜻**: 세션 종료 경로가 마지막 스냅샷을 뜨므로 저장값은 로그아웃 시각이다. 크래시로 종료 저장이 없으면 마지막 저장 시각이 남는다.
- **저장**: 기존 지연 저장(write-behind)에 실린다. 즉시 저장을 더하지 않는다([`save-policy.md`](save-policy.md)).
- **되돌리기**: 필드를 모르는 빌드의 strict 스키마가 이 키를 거부한다. 현재 서버를 **내린 뒤**, 되돌린 빌드를 띄우기 **전에** `db.characters.updateMany({}, {$unset: {lastSeenAtMs: ''}})`를 실행한다. 서버가 떠 있으면 스냅샷마다(종료 저장 포함) 키가 다시 생긴다.

표시할 시각은 `resolveLastSeenAt`이 고른다.

1. `lastSeenAtMs`가 있으면 그 값.
2. 없고 `lastSeenTick >= 1_765_000_000`(2025-12-06)이면 `lastSeenTick × 1000`. 필드 도입 전 문서를 위한 근사값이다.
3. 둘 다 아니면 `null` — "마지막 접속시간: 기록 없음".

## 조회 저장소

`FingerStore`는 두 조회를 묶는다. 저장소 오류는 그대로 던진다.

| 메서드 | 위임 | 결과 |
|---|---|---|
| `findProfileByName(name)` | `CharacterRepository.findFingerProfileByName` | 삭제되지 않은 캐릭터의 `{_id, name, class, race, lastSeenAtMs?, lastSeenTick?}` 또는 `null` |
| `latestMailAt(recipientId)` | `MailRepository.latestSentAt` | 가장 최근 `sentAt`(epoch ms) 또는 `null` |

- 이름 후보는 [첫 ASCII 대문자화, 원문, ASCII 소문자화] 순서의 정확 일치다([`mail.md`](mail.md) §받는 사람 찾기와 같다). 프로필은 프로젝션과 같은 키를 고른 스키마로 검증한다.
- `latestSentAt`은 기존 인덱스 `{recipientId, sentAt, _id}`를 역방향으로 읽는다. 새 인덱스가 없다.
- `latestSentAt`은 가장 최근 문서의 `sentAt`을 편지 문서와 같은 날짜 규칙에 "1970년 이후" 조건을 더해 검증한다(`finger:result`의 `at`이 0 이상의 정수다). 날짜가 아니거나 없거나 음수이면 편지가 없는 것으로 보지 않고 던진다. 사용자에게는 다른 저장소 오류처럼 `error{internal}`로 답한다(#394).
- 라이브 월드 묶음의 선택 필드 `fingerStore?`로 주입한다. 없으면 명령을 등록하지 않아 `unknown_type`이다.

## 서버 흐름 — `finger:lookup`

1. **동기**: 라이브 없음 → `error{internal}`. 빈 이름 → F1 거부. 그 밖은 캐릭터별 사용자정보 레인(진행 1 + 대기 4)에 넣는다. 가득 차면 `busy` 거부.
2. **레인 차례**: 관찰자 라이브가 없으면(세션 종료) 아무것도 보내지 않는다.
3. **접속 중 찾기**: `findWhoTarget`으로 레지스트리를 본다(사용자검색과 같은 기준, link-dead 유예 포함). 찾으면 5로.
4. **저장소**: 프로필이 없으면 F3 거부. 있고 그 `_id`가 지금 레지스트리에 있으면(조회 사이 접속) 그 라이브 엔트리로 5를, 없으면 6을 탄다.
5. **접속 갈래** `judgeFingerOnline`: 거부(F10), 위장(F9 — `mail: null`, 편지를 조회하지 않음), 표시(F11 → 7).
6. **비접속 갈래** `judgeFingerOffline`: 거부(F4), 표시(F6·F7 → 7).
7. **편지 줄**: 편지가 없으면 `none`, 있으면 `arrived`. 결과를 본인에게 보낸다.

저장소 오류는 error 로그와 `error{internal}`로 답한다. 로그에는 `characterId`·`type`만 싣고 **조회 이름은 싣지 않는다**. 거부는 명령 `id`를 반향하고, 결과 이벤트에는 `correlationId`가 없다.

## 와이어

| 종류 | 이름 | 필드 |
|---|---|---|
| 명령 | `finger:lookup` | `name`(0~40자, 이름 금지 문자 거부, 빈 문자열은 서버가 F1로 거부), `id?` |
| 이벤트 | `finger:result` | `name`(1~40자, 길이만 검증 — 저장 이름), `race`·`class`(정수 코드), `presence`, `mail` |

- 이름 상한 40은 `CHARACTER_NAME_MAX`(`shared/src/protocol/payloads.ts`) 하나다. 저장 스키마와 클라이언트 입력란 해석도 이 값을 쓴다.
- `presence`: `{kind: 'online'}` 또는 `{kind: 'offline', lastSeenAt: epoch ms | null}`.
- `mail`: `{kind: 'none'}`, `{kind: 'arrived', at: epoch ms}`, 또는 `null`(편지 줄 없음 — F9 위장).

`FINGER_TEXT`에는 원문 문구와 포트 문구 셋이 있다: `lastSeenUnknown` "기록 없음", `busy` "사용자 정보를 찾고 있습니다. 잠시 후 다시 하세요.", `internal` "사용자 정보를 처리할 수 없습니다". 접두 문구(`lastSeenPrefix`·`newMailPrefix`)는 끝 공백 없이 두고 표시 쪽이 한 칸을 붙인다. 프로토콜 번호는 [`transport-protocol.md`](transport-protocol.md)가 소유한다.

## 입력란·표시

첫 인자만 쓴다. 서수와 뒤 인자는 버린다(원본 `str[1]`).

| 입력 | 결과 |
|---|---|
| `사용자정보` | `finger:lookup{name: ''}` → 서버 F1 |
| `철수 사용자정보` | `finger:lookup{name: '철수'}` |
| 이름 금지 문자를 지운 결과가 비거나 40자 초과 | 로컬 거부 "그런 사용자는 없습니다." |

결과는 줄바꿈으로 이은 여러 줄이다. 머리 줄의 맞춤 공백이 접히지 않도록 `GameLogRow`의 여러 줄 이벤트에 든다.

1. `이름 종족 직업` — 종족은 원본 바이트 폭(ASCII 1, 그 밖 2) 25칸 오른쪽 맞춤이고 넘치면 자르지 않는다.
2. "현재 접속 중 입니다." 또는 "마지막 접속시간: <시각>".
3. "받은 편지가 없습니다." 또는 "새 편지가 도착한 날짜: <시각>". `mail`이 `null`이면 줄이 없다.

시각은 `formatCtime`(`Www Mmm dd hh:mm:ss yyyy`, `Asia/Seoul`)으로 그린다. 이벤트는 전투 탭 대상이 아니고, 본인 명령의 성공 결과라 일시 오류를 해제한다.

## 원본과의 알려진 차이

- 로그아웃 스냅샷이 저장되기 전(기본 주기 최대 120초)에 조회하면 그 전에 저장된 시각을 보인다. 그 값은 직전 세션의 것일 수 있다.
- F9 위장의 시각은 원본에서 초기화되지 않은 값이었고, 포트는 라이브에 남은 직전 접속 시각을 보인다. 라이브에 `lastSeenAtMs`가 없으면(필드 도입 전 문서나 새 캐릭터의 첫 접속) hydrate가 맞춘 `lastSeenTick`으로 근사하므로 이번 로그인 시각이 보인다.
- link-dead 유예 중인 캐릭터는 접속 중으로 보인다. 원본은 연결이 살아 있는 플레이어만 접속 중으로 본다.
- 읽은 편지를 구분하지 않는다. 원본 F13은 쓴 뒤 **읽힌** 편지에 "읽지 않은"이라고 적어 문구의 뜻이 뒤집혀 있다.

## 결정

| 결정 | 근거 |
|---|---|
| D1 원본 판정·문구를 순서대로 옮긴다(F8·F13 제외) | #347 완료 기준 |
| D2 마지막 접속 시각은 캐릭터 선택 필드로 저장한다 | `lastSeenTick`은 월드 틱이라 이벤트 루프 지연이 쌓여 벽시계 표시에 맞지 않는다. 별도 컬렉션은 쓰기 경로와 수명 관리를 늘린다 |
| D3 로그인·로그아웃 이벤트가 아니라 스냅샷마다 찍는다 | 원본 `st_ctime`(마지막 저장 시각)과 뜻이 같고 세션 FSM을 바꾸지 않는다 |
| D4 지연 저장 그대로 두고, 조회도 보류 스냅샷을 읽지 않는다 | 표시용 값이라 저장 엔진과 결합할 이득이 작다 |
| D5 값이 없으면 `lastSeenTick`으로 근사하고, 그것도 못 쓰면 "기록 없음" | 배포 직후 모든 캐릭터가 기록 없음이 되는 것을 피한다. 하한은 epoch 초가 아닌 틱을 거른다 |
| D6 `MailStore`를 넓히지 않고 `FingerStore`를 따로 둔다 | 우편 저장소가 없는 조립의 뜻이 바뀌지 않는다 |
| D7 읽은 편지 갈래(F13)를 옮기지 않는다 | 포트 우편에 읽음 기록이 없다 |
| D8 위장 시각은 라이브에 남은 직전 접속 시각이다 | 위장 의도에 맞고 이미 라이브에 있다 |
| D9 노출은 원본 판정 F4·F9·F10만 따른다 | 투명 노출 정책(#332·#336)은 DM 투명 명령을 옮길 때 정한다 |
| D10 레지스트리에 있으면 접속 중이고, 저장소 조회 뒤 `_id`로 다시 본다 | 사용자검색과 기준이 같고, 이름 접기 차이와 조회 중 접속을 함께 덮는다 |
| D11 자살 신청 줄(F8)을 옮기지 않는다 | 포트 자살은 즉시 삭제라 신청 중 상태가 없다 |
| D12 와이어는 epoch ms, 표시는 클라이언트 `formatCtime` | 서버 시간대에 의존하지 않는다 |
| D13 종족·직업은 정수 코드로 보낸다 | 누구·사용자검색 결과와 같은 규칙 |
| D14 별도 명령·이벤트를 쓴다 | `info:query` 핸들러의 동기 계약을 지킨다 |
| D16 전용 레인을 쓴다 | 연타가 DB 조회를 무한히 쌓지 않는다 |
| D17 입력란이 이름을 정리해 정상 줄은 `bad_payload`를 만들지 않는다 | 메모·사용자검색 선례 |
| 손상된 편지 시각은 편지가 없는 것으로 보지 않고 조회를 실패시킨다(#394) | 같은 저장소의 다른 읽기와 같고, 손상을 감추지 않는다 |

## 테스트 위치

| 파일 | 고정하는 것 |
|---|---|
| `packages/shared/src/protocol/fingerCommands.test.ts`·`fingerEvents.test.ts` | 스키마 경계, 원문 문구, `presence`·`mail` 판별 |
| `packages/shared/src/schema/character.lastSeenAtMs.test.ts` | 저장 필드의 경계와 선택성 |
| `packages/server/src/finger/fingerRules.test.ts`·`fingerStore.test.ts` | 원본 조건식과의 전수 대조, 표시 시각 선택, 저장소 위임 |
| `packages/server/src/ws/handlers/finger.test.ts`·`finger.lane.test.ts`·`ws/router.finger.test.ts` | 판정 갈래, 레인 포화·저장소 오류·라이브 없음, 묶음이 있을 때만 등록 |
| `packages/server/src/repo/characterRepository.finger.test.ts` | 실 Mongo: 프로필 조회의 후보·삭제 제외·구버전 문서 |
| `packages/server/src/repo/mailRepository.latestSentAt.test.ts` | 실 Mongo: 가장 최근 편지 시각, 손상·음수 시각의 검증 실패 |
| `packages/server/src/world/markCharacterDirty.test.ts`·`ws/lastSeenAtStamp.test.ts` | 스냅샷 스탬프와 프로덕션 조립의 시계 연결 |
| `packages/server/src/world/liveCharacterEntry.lastSeenAtMs.test.ts` | hydrate가 직전 접속 시각을 라이브에 그대로 남김(F9 위장의 전제) |
| `packages/server/src/ws/fingerLiveWorld.integration.test.ts` | 실소켓·실 Mongo: 접속 → 종료 → 편지 → 구버전 문서 조회 |
| `packages/client/src/commandLine/interpretFingerCommand.test.ts`·`.property.test.ts` | 로컬 거부, 이름 정리, 정상 줄이 명령 스키마를 통과함 |
| `packages/client/src/components/describeFingerEvent.test.ts`·`legacyPad.start.test.ts`·`GameLog.finger.test.tsx` | 줄 조립, 오른쪽 맞춤, 공백·줄바꿈 보존 |

## 범위 밖

- DM 투명 명령, DM 전용 `*사용자정보`(`dm_finger`) — DM·빌더 명령 트랙.
- 편지 읽음 표시, 투명 노출 정책 변경, link-dead 구분 표시.
- `투표`(vote) — [`vote-ballot.md`](vote-ballot.md)가 다룬다.
- `대화`(talk) — [`monster-talk.md`](monster-talk.md)가 다룬다.

## 관련 문서

- [`mail.md`](mail.md) — 우편 저장, 받는 사람 찾기
- [`persistence.md`](persistence.md) — 캐릭터 필드 표
- [`save-policy.md`](save-policy.md) — 스냅샷·지연 저장
- [`info-commands.md`](info-commands.md) — 누구·사용자검색 가시성, 이름 접기
- [`growth-personal-commands.md`](growth-personal-commands.md) §메모 — 비동기 레인·저장소 주입 선례
- [`live-world-foundation.md`](live-world-foundation.md) — `lastSeenTick`과 오프라인 타이머 보정
- [`command-line-verbs.md`](command-line-verbs.md) — 남는 passthrough 동사
- [`help-welcome.md`](help-welcome.md) — #347 첫 갈래
- 원본: `legacy/muhan/src/command11.c:394-468`, `player.c:1291-1304`(`find_who`), `global.c:63-68·364`
