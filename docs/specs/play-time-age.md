# 누적 접속 시간과 나이 (play-time-age)

캐릭터가 접속해 있던 시간을 초로 누적하는 선택 필드 `playedSeconds`와, 그 값에서 원본 나이를 얻는 규칙의 기준 문서(#347 일부). 원본의 `lasttime[LT_HOURS].interval`에 대응한다. 나이는 `18 + floor(playedSeconds / 86400)`이다. 하루를 접속하면 한 살이 는다.

## 개요

- 라이브 캐릭터의 `playedSeconds`가 진실이다. 나이를 읽는 코드는 이 필드만 읽고 `ageFromPlayedSeconds`로 바꾼다.
- 접속 중에는 벽시계 경과를 플레이어마다 20초 주기로 더하고, 세션 종료에서 남은 초를 정산한다. 접속하지 않은 시간은 세지 않는다.
- 값을 바꾸는 경로는 누적·정산과 특수 물약 둘(주안과·노안과)뿐이다.

### 모듈

| 파일 | 패키지 | 역할 |
|---|---|---|
| `progression/playTime.ts` | shared | 상수 `AGE_BASE_YEARS`(18)·`SECONDS_PER_AGE_YEAR`(86,400)·`PLAYED_SECONDS_MAX`·`VOTING_AGE`(21), 순수 함수 `ageFromPlayedSeconds`·`addPlayedSeconds`. 배럴 노출 |
| `schema/character.ts` | shared | 선택 필드 `playedSeconds` |
| `ws/playTimeWiring.ts` | server | 누적 원장 `createPlayTimeLedger` — `tick`(누적)·`settle`(정산) |
| `world/playTimeBinding.ts` | server | 1Hz 지연 바인딩 슬롯 `playTime`. 계약은 `world/lateBinding.ts`에 있다 |
| `ws/liveSessionLifecycleAdapter.ts` | server | 세션 종료에서 `settlePlayTime` 호출 |
| `ws/handlers/itemUseSpecialPotion.ts` | server | 특수 물약 pdice 1·3 |

## 원본

| 위치 | 동작 |
|---|---|
| `player.c:121-126`(`init_ply`) | 로그인 때 기준 시각을 옮겨 접속하지 않은 시간을 세지 않는다 |
| `player.c:348-358`(`update_ply`) | `interval += t - ltime; ltime = t`(벽시계 초) |
| `update.c:49-50·83-103`(`update_users`) | 20초마다 접속한 플레이어에 `update_ply`. DM은 건너뛴다 |
| `player.c:325`(`uninit_ply`) | 종료 때 한 번 더 정산한다. DM도 여기서 따라잡는다 |
| `magic1.c:540-553` | 주안과는 하루 감소(하루 미만이면 0), 노안과는 하루 증가 |

## 저장 필드 `playedSeconds`

`z.int().min(0).max(2_147_483_647).optional()`, 단위는 초. 키가 없으면 0초(18세)다. `schemaVersion` 변경과 backfill이 없다. 상한은 원본 32비트 `long`이다.

- `addPlayedSeconds(current, delta)`는 결과를 `[0, PLAYED_SECONDS_MAX]` 정수로 자른다. 넘치지 않고 포화한다.
- **저장**: 기존 지연 저장(write-behind)에 실린다. 즉시 저장을 더하지 않는다([`save-policy.md`](save-policy.md)).
- **쓰기 양**: 누적할 때마다 캐릭터를 마킹하므로, 아무것도 하지 않는 접속자의 문서도 저장 주기(기본 120초)마다 한 번 쓰인다.
- **되돌리기**: 필드를 모르는 빌드의 strict 스키마가 이 키를 거부한다. 현재 서버를 **내린 뒤**, 되돌린 빌드를 띄우기 **전에** `db.characters.updateMany({}, {$unset: {playedSeconds: ''}})`를 실행한다. 서버가 떠 있으면 누적과 종료 정산이 키를 다시 만든다.

## 누적 — `tick`

원장은 캐릭터마다 마지막 누적 기준 시각(벽시계 ms)만 메모리에 갖는다. 월드 시계의 `playTime` 슬롯이 1초마다 `tick`을 부르고, 등록 순서는 `healthPulse` 뒤, 싸움 상태 검사(`combatState`) 앞이다.

1. 레지스트리에 없는 캐릭터의 기준점을 지운다. 처음 보는 캐릭터는 기준점만 세우고 더하지 않는다.
2. 기준점에서 20초가 지나지 않았으면 건너뛴다.
3. 지난 시간을 초 단위로 내림해 더한다. 1초 미만으로 남는 ms는 다음 누적으로 넘긴다.
4. 라이브 캐릭터를 다시 읽고, 등록 전투상태가 있으면 `applyVitals`로 현재 hp·mp를 얹은 문서에 초를 더해 등록·마킹한다. 되쓰지 않으면 낡은 문서 hp가 저장된다.

| 상황 | 처리 |
|---|---|
| 벽시계가 뒤로 감 | 0초를 더하고 기준점을 지금으로 다시 세운다 |
| 한 번에 300초 초과 | 300초만 더하고 기준점을 지금으로 다시 세운다 |
| 한 플레이어에서 예외 | error 로그를 남기고 그 플레이어만 건너뛴다. 기준점은 확정 전에 옮겨 같은 로그가 매초 반복되지 않는다 |

## 정산 — `settle`

`onSessionEnd`는 전투상태 되쓰기 → **정산** → 라이브 등록 → 마킹 → `release` 순서다. 종료 사유를 가리지 않으므로 graceful shutdown도 정산한 뒤 flush한다.

- 기준점이 있으면 같은 규칙(역행 0, 상한 300초)으로 남은 초를 더하고 기준점을 지운다. 20초 미만도 더한다. 더할 초가 0이면 받은 문서를 그대로 돌려줘 `playedSeconds` 키를 만들지 않는다(기준점은 지운다).
- 기준점이 없으면 문서를 그대로 돌려준다. 키를 만들지 않는다.
- `tick`과 `settle`은 같은 원장 인스턴스를 써야 한다. 갈리면 마지막 누적 뒤의 초가 빠진다.
- 라이브 월드 묶음의 `bindPlayTime?`이 없는 조립은 누적하지 않는다. `wallNowMs?`는 테스트가 벽시계를 바꾸는 자리이고 기본값은 `systemWallClockMs`다.

## 특수 물약

| 물약 | pdice | 효과 |
|---|---|---|
| 주안과(558) | 1 | 하루(86,400초) 감소. 하루 미만이면 0 |
| 노안과(950) | 3 | 하루 증가. 상한에서 멈춘다 |

확정은 다른 특수 물약과 같은 `commitCharacter`이고 본인에게 `character:stats`를 보낸다. 나이를 알리는 문구는 원본에도 없다([`items-equipment.md`](items-equipment.md)).

## 나이를 읽는 곳

| 소비자 | 원본 | 상태 |
|---|---|---|
| 투표 21세 | `command11.c:197` | [`vote-ballot.md`](vote-ballot.md) |
| 결혼·청혼 25세 | `command11.c:1134·1169` | [`marriage.md`](marriage.md) |
| 정보 접속시간 줄 | `command4.c:270-276` | [`info-commands.md`](info-commands.md) PT-1 |
| 사용자검색 나이 열 | `command5.c:535` | [`info-commands.md`](info-commands.md) W4 |

## 원본과의 알려진 차이

- 필드가 생기기 전의 접속 시간은 없다. 기존 캐릭터는 모두 18세에서 시작한다.
- DM도 다른 직업과 같은 주기로 누적한다. 원본은 종료 때 한 번에 따라잡아 총량이 같다.
- link-dead 여유(기본 30초) 동안도 누적된다.
- 라이브 값은 최대 20초 늦다. 읽기 직전에 정산하지 않는다. 원본도 `update_users` 주기만큼 늦다.
- 크래시는 마지막 저장 뒤의 누적을 잃는다. 중복 로그인으로 밀려난 세션의 마지막 정산(최대 20초)은 새 세션이 그 전 스냅샷을 읽어 잃을 수 있다.

## 결정

| 결정 | 근거 |
|---|---|
| 필드는 초 단위 정수 선택 필드이고 키가 없으면 0이다 | 원본 `interval`과 단위가 같아 식을 그대로 쓴다. 기존 문서를 고치지 않는다 |
| 스냅샷 스탬프가 아니라 라이브 값에 누적한다 | 스탬프 방식은 라이브 값이 세션 내내 낡아, 나이를 읽는 모든 곳이 원장을 거쳐야 한다 |
| 월드 틱이 아니라 벽시계로 잰다 | 틱은 이벤트 루프 지연만큼 늦게 쌓여 하루 단위 나이에 오차가 남는다 |
| 한 번에 300초까지만 더한다 | 시계 점프나 프로세스 정지 뒤 큰 값이 한 번에 붙는 것을 막는다. 정상 주기의 15배라 평소에는 닿지 않는다 |
| 판정 직전에 정산하지 않는다 | 최대 20초의 이득보다 명령 핸들러가 원장에 묶이는 비용이 크다 |
| 물약의 하한·상한도 `addPlayedSeconds` 하나로 정한다 | 필드의 쓰기 규칙을 한곳에 둔다 |
| 이 문서를 투표와 나눈다 | 결혼·정보·사용자검색이 투표 문서를 거치지 않고 참조한다 |

## 테스트 위치

| 파일 | 고정하는 것 |
|---|---|
| `packages/shared/src/progression/playTime.test.ts`·`.property.test.ts` | 나이 경계, 포화, 단조성 |
| `packages/shared/src/schema/character.playedSeconds.test.ts` | 저장 필드의 경계와 선택성 |
| `packages/server/src/ws/playTimeWiring.test.ts`·`.property.test.ts` | 주기·남는 ms·역행·상한·예외 격리, 누적과 정산의 합 |
| `packages/server/src/world/playTimeBinding.test.ts`·`registerWorldSlots.test.ts` | 지연 바인딩, 슬롯 순서 |
| `packages/server/src/ws/liveSessionLifecycleAdapter.playTime.test.ts`·`liveWorldWiring.playTime.test.ts` | 종료 순서, 조립의 원장 공유 |
| `packages/server/src/ws/playTimeLiveWorld.integration.test.ts` | 실소켓·실 Mongo: 접속 → 누적 → 종료 정산 → 저장 → 재접속 |
| `packages/server/src/ws/handlers/itemUseDrink.special.test.ts`·`itemUseSpecialPotion.ageData.test.ts` | 물약 증감·경계, 실데이터의 pdice |

## 관련 문서

- [`vote-ballot.md`](vote-ballot.md) — 첫 소비자
- [`persistence.md`](persistence.md) — 캐릭터 필드 표
- [`save-policy.md`](save-policy.md) — 스냅샷·지연 저장
- [`session-lifecycle.md`](session-lifecycle.md) — 종료 사유·link-dead 여유
- [`user-finger.md`](user-finger.md) — 마지막 접속 시각 `lastSeenAtMs`
