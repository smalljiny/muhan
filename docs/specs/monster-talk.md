# 대화 — 몬스터 키워드 대화와 대화 행동 (monster-talk)

입력란 `<몬스터> [키워드] 대화`를 원본 `talk`(`legacy/muhan/src/command8.c:798-869`)와 `talk_action`(`command8.c:883-1010`)의 판정 순서·문구대로 처리하는 기준 문서(#347 일부). 키워드 없이 말을 걸면 몬스터의 기본 대화 문구를 듣고, 키워드가 대화 파일의 항목과 맞으면 응답을 들은 뒤 몬스터가 공격·사회 행동·아이템 주기를 한다. 주문(CAST) 행동은 응답 줄까지만 내고(D3), 임무 아이템 주기는 거부한다(D11).

## 개요

| 구성 요소 | 위치 |
|---|---|
| 변환기 `convertTalk`·`loadTalk` | `packages/port/convertTalk.js`(CommonJS, 의존성 없음) |
| 자원 | `data/talk/talk.json`(생성물, 커밋) |
| 자원 경계 스키마 `talkCorpusSchema`·`talkEntrySchema`·`talkActionSchema` | `packages/shared/src/talk/talkCorpus.ts` |
| 와이어 명령 `talk:ask`, 원문 문구 표 `TALK_TEXT` | `packages/shared/src/protocol/talkCommands.ts` |
| 와이어 이벤트 `talk:replied`·`talk:observed` | `packages/shared/src/protocol/talkEvents.ts` |
| 자원 로더·매칭 `loadTalkCorpus`·`talkFileKey`·`findTalkEntries` | `packages/server/src/talk/talkCorpus.ts` |
| 순수 판정 `judgeTalk`·`matchKeyword` | `packages/server/src/talk/judgeTalk.ts` |
| 순수 행동 계획 `planSocial`·`judgeGive` | `packages/server/src/talk/talkActions.ts` |
| 핸들러 `createTalkHandler` | `packages/server/src/ws/handlers/talk.ts` |
| deps 조립 `assembleTalkDeps(castDeps, itemDeps, objectTemplates, corpus?)` | `packages/server/src/ws/talkDeps.ts` |
| 등록 | `router.ts`의 `talk?` 묶음(있을 때만 `talk:ask` 등록), `commandRegistryDeps.ts`의 조립 1줄 |
| 입력란 해석 `interpretTalkCommand`·`TALK_LOCAL_REJECT` | `packages/client/src/commandLine/interpretTalkCommand.ts` |
| 표시 문구 `describeTalkEvent`, 원문 정리 `cleanLegacyText` | `packages/client/src/components/describeTalkEvent.ts`·`legacyText.ts` |

기본 대화 문구는 월드 데이터의 `talk`다. 몬스터 인스턴스의 선택 필드 `CreatureInstance.talk`로 옮기고, 소스에 없으면 `''`다([`creature-spawn.md`](creature-spawn.md)). 비트는 `MTALKS`(23, 키워드 대화 가능)와 `MTLKAG`(26, 대화하면 적대)를 쓴다. 캐릭터 스키마는 바꾸지 않는다.

## 원본 판정 표 — `talk`(command8.c:798-869)

위에서 아래 순서로 판정한다. 원본은 SOV라 `str[1]`이 몬스터, `str[2]`가 키워드다.

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| K1 | :811-814 | 인자 없음 | 본인 `noArgs` |
| K2 | :816-822 | 몬스터를 못 찾음(사람은 찾지 않는다) | 본인 `notHere` |
| K3 | :824 | 은신 해제 | — |
| K4 | :826-842 | 키워드가 없거나 MTALKS가 아님 → 기본 대화 | 방 `talksWith` |
| K4a | :830-835 | 기본 문구가 있음 | 본인 `saysToYou`, 방 `saysTo` |
| K4b | :837-839 | 기본 문구가 빔 | 본인·방 `stares` |
| K4c | :840-841 | MTLKAG면 적 목록에 등록 | — |
| K5 | :845-847 | 대화 파일이 없음 — 무응답으로 끝난다. MTLKAG도 보지 않는다 | — |
| K6 | :849-850 | 대화 파일이 있음 | 방 `asks` |
| K7 | :852-862 | 키가 완전히 같은 첫 항목 → 응답 뒤 행동. MTLKAG를 보지 않는다 | 본인 `saysToYou`, 방 `saysTo` |
| K8 | :865-867 | 일치 없음. MTLKAG면 적 목록에 등록 | 본인·방 `shrugs` |

침묵·실명·전투·대기 판정이 없다. 침묵 상태에서도 대화할 수 있고 물어본 키워드가 방에 보인다(원본 그대로).

## 원본 판정 표 — `talk_action`(command8.c:883-1010)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| A1 공격 | :903-908 | 적 목록에 등록. 공격은 다음 전투 틱이 한다 | 본인 `attacksYou`, 방 `attacks` |
| A2 사회 행동 | :910-927 | 몬스터가 행위자인 `action()` | §사회 행동 |
| A3 주문 | :928-968 | 응답 줄까지만 낸다(D3) | — |
| G2 주기 | :975-976 | 아이템 번호가 0 이하면 아무것도 하지 않는다(변환기가 행동 없음으로 옮긴다) | — |
| G3 | :977·:1007-1008 | 아이템 템플릿 없음 | 본인 `nothingToGive` |
| G4 | :979-980 | ORENCH면 인챈트를 한 번 굴린다. 뒤에서 거부돼도 굴림은 일어난다 | — |
| G5 | :982-986 | 무게 초과 또는 소지 개수 150 초과 | 본인 `cannotCarry` |
| G6 | :988-1001 | 임무 아이템(`questnum > 0`)은 거부한다(D11) | 본인 `questItem` |
| G7 | :1002-1005 | 새 아이템을 소지품에 더한다. 몬스터는 잃는 것이 없어 거듭 받을 수 있다 | 본인 `givesYou`, 방 `gives` |

## 대화 자원

### 원본 적재 규칙 — `load_crt_tlk`·`talk_crt_act`(files3.c:255-374)

- 파일 이름은 `<이름의 공백→_>-<레벨>`이고, 키 줄과 응답 줄이 번갈아 나온다.
- 키 줄은 최대 4단어로 나눈다. 단어 문자는 127보다 큰 바이트, 영숫자, `-`다. 다른 문자를 만나면 그 자리에서 빈 단어가 되고 더 나아가지 않는다. 그래서 `누가?`의 키는 `누가`이고, 플레이어도 `누가`로 물어야 맞는다.
- 둘째 단어가 행동이다. `ATTACK`, `ACTION <행동> [PLAYER]`, `CAST <주문>`, `GIVE <번호>`만 인정하고 대소문자를 구분한다. 그 밖은 응답만 한다.
- 원본 루프는 마지막 줄 뒤에 한 번 더 돌아 직전 키·응답에서 한 바이트를 더 자른 항목을 덧붙인다(유령 항목). 키가 빈 항목도 생긴다. 둘 다 입력과 일치할 수 없어 변환할 때 버린다(D5).

### 변환기

`node packages/port/convertTalk.js [talkDir] [outFile]`. 기본값은 저장소 루트 기준 `legacy/muhan/objmon/talk` → `data/talk/talk.json`이다.

- 내용에 한글 음절이 하나라도 있는 파일만 옮긴다. 91개 가운데 61개다(D2).
- 바이트 단위로 원본 적재를 흉내 낸다. 너무 긴 줄, CR, LF로 끝나지 않는 파일, 잘못된 EUC-KR 바이트는 변환 실패다. `아파트_수위_아저씨-127`의 6번째 줄만 예외 목록에 두고 잘못된 바이트를 지운다.
- 파일 키는 코드 포인트 오름차순, 항목은 파일 안 순서다. 다시 만든 결과가 커밋본과 같은지 테스트가 지킨다.

### 형식

```text
{ generatedFrom, encoding, files: { "<원본 파일 이름>": [{ key, response, action }] } }
action = { kind: 'attack' }
       | { kind: 'social', verb, targetPlayer }
       | { kind: 'cast', spell }
       | { kind: 'give', objectId }
       | null
```

| 항목 | 61개 전체 | 도달 가능한 56개 |
|---|---|---|
| 응답만 | 294 | 258 |
| 공격 | 8 | 7 |
| 사회 행동 | 23 | 23 |
| 주문 | 54 | 54 |
| 주기 | 14 | 14 |
| 합계 | 393 | 356 |

도달 가능한 파일은 이름·레벨이 맞는 몬스터에 MTALKS가 있는 것이다. `1`·`마도승-80`·`화무결-80`·`파수병-68`은 맞는 몬스터가 없고, `아파트_수위_아저씨-127`은 MTALKS가 없다. 원본 데이터는 고치지 않는다.

### 서버 적재와 매칭

`assembleTalkDeps`가 서버 조립 때 자원을 한 번 읽어 스키마로 검증한다. 실패하면 서버가 뜨지 않는다(D6). 몬스터는 인스턴스의 이름과 레벨로 만든 파일 이름과 완전히 같은 키로 찾는다(D9). 방 내장 몬스터와 템플릿 스폰 몬스터가 같은 규칙을 쓴다. 자원에 없으면 K5다.

## 사회 행동

`planSocial`이 몬스터가 행위자인 원본 `action()`(action.c:43-103)의 결과를 고른다. 문구는 감정표현과 같은 표 `SOCIAL_ACTION_PHRASES`를 쓴다([`social-chat.md`](social-chat.md)).

| 조건(앞이 이긴다) | 결과 |
|---|---|
| 몬스터가 MNOCIR(44) | 행동 없음. 원본이 같은 비트를 침묵(PSILNC)으로 읽는다 |
| 대상 단어가 `PLAYER`가 아님 | 대상 없는 문구, 기본 부사 |
| 대상을 찾지 않는 행동(`생각`)이거나 몬스터가 플레이어를 못 봄 | 대상 없는 문구, 부사 자리에 행동 이름(예: "뽀뽀 뽀뽀를 합니다") |
| 대상 문구가 없는 행동(`부끄러`) | 대상 없는 문구, 기본 부사 |
| 그 밖 | 대상 있는 문구, 기본 부사 |

몬스터가 플레이어를 못 보는 경우는 둘이다. 플레이어가 투명(PINVIS)인데 몬스터에 MDINVI가 없거나, CARETAKER 이상이 PDMINV를 켰을 때다. 대상 없는 문구는 본인과 관찰자가 같은 줄을 본다.

## 서버 흐름(`handlers/talk.ts`)

| 단계 | 동작 | 원본 |
|---|---|---|
| 0 | `resolveLiveScope`(라이브·방 없으면 `error{internal}`) → 행위자 flags 1회 합성 | — |
| 1 | `resolveRoomCreature` 없음 → `error{rule_rejected, notHere}`. 은신은 그대로다 | K2 |
| 2 | `releaseStealth` — 은신 중일 때만 풀고 알린다 | K3 |
| 3 | `judgeTalk` → `base`·`silent`·`reply`·`shrug` | K4~K8 |
| 4 | `base`·`shrug`에서 MTLKAG면 `registerEnemy`(중복 등록 없음) | K4c·K8 |
| 5 | `reply`면 행동: 공격은 `registerEnemy`, 사회 행동은 `planSocial`, 주기는 `judgeGive` | A1~A4 |
| 6 | 주기 성공: `toOwnedObject`로 새 소유 문서를 만들어 검증 → 한 동기 블록에서 `register` → `markObjectDirty`. 검증 실패는 로그 1건 + `error{internal}`, 소지품 불변 | G7 |
| 7 | 관찰자 `talk:observed` — 본인 제외, 투명 행위자를 못 보는 관찰자는 건너뜀. `silent`는 보내지 않는다. 전송은 격리한다 | K4·K6~K8 |
| 8 | 본인 `[inventory:added(주기 성공일 때만), talk:replied]` | 같음 |

`world:room`은 보내지 않는다. 방 목록이 바뀌지 않기 때문이다.

**마킹**: 주기 성공은 `markObjectDirty(새 문서)` 1회다. 지우는 아이템이 없어 소실·복제 창이 없다. 소지품은 `object.owner`에서 파생되므로 캐릭터는 마킹하지 않고, 은신 해제만 캐릭터를 마킹한다. 적 목록은 라이브 상태라 저장하지 않는다.

## 와이어

메시지 형태는 이 절이 기준이고, 번호 이력은 [`transport-protocol.md`](transport-protocol.md)에 있다.

```text
talk:ask       { target: string(1..32), ordinal?: int(1..99), keyword?: string(1..32), id?: string }
talk:replied   { creatureName, reply, action? }                      // 본인
talk:observed  { actor: OccupantRef, creatureName, keyword|null, reply, action? }  // 관찰자, null = 기본 대화

reply   = { kind: 'said', text } | { kind: 'stare' } | { kind: 'shrug' } | { kind: 'silent' }   // silent는 본인만
action  = { kind: 'attack' } | { kind: 'given', itemName }
        | { kind: 'social', verb, perspective: 'target'|'observer', modifier? }   // 본인
        | { kind: 'social', verb, targeted: boolean, modifier? }                  // 관찰자
        | { kind: 'giveRefused', reason: 'noTemplate'|'full'|'questItem' }        // 본인만
```

- 스키마는 모두 strict다. 결과는 상태 이벤트라 correlationId를 싣지 않고, 거부 `error`만 `id`를 되돌린다.
- `keyword`는 플레이어가 쓴 글이 방에 보이는 값이라 채팅 본문과 같은 금지 문자를 막는다. `creatureName`·`text`는 원본 데이터라 막지 않는다.
- MTALKS가 없는 몬스터에게 키워드를 물으면 기본 대화이므로 관찰자의 `keyword`는 null이다.
- `talk:replied`는 transient 오류를 해제하고 `talk:observed`는 해제하지 않는다. 둘 다 전투 로그 대상이 아니며 스트림 채널은 기본값 `game`이다.

`TALK_TEXT`는 서버 거부 문구와 클라이언트 표시 문구의 단일 출처다.

| 키 | 문구 | 원본 |
|---|---|---|
| `noArgs` | 누구에게 이야기하시려구요? | :812 |
| `notHere` | 그런 것은 여기 없습니다. | :820 |
| `talksWith(a, m)` | ${a}님이 ${m}과(와) 이야기를 합니다. | :827 |
| `saysTo(m, a, t)` | ${m}이(가) ${a}님에게 "${t}"라고 이야기합니다. | :832·:856 |
| `saysToYou(m, t)` | ${m}이(가) 당신에게 "${t}"라고 이야기합니다. | :834·:858 |
| `stares(m)` | ${m}은(는) 단지 당신을 멍하니 바라봅니다. | :839 |
| `asks(a, m, k)` | ${a}님이 ${m}에게 "${k}"에 관해 물어봅니다. | :849 |
| `shrugs(m)` | ${m}이(가) 어깨를 으쓱 거립니다. | :865 |
| `attacks(m, a)` | ${m}이(가) ${a}님을 공격합니다. | :906 |
| `attacksYou(m)` | ${m}이(가) 당신을 공격합니다. | :907 |
| `givesYou(m, i)` | ${m}이(가) 당신에게 ${i}을(를) 줍니다 | :1003, 원문에 마침표가 없다 |
| `gives(m, a, i)` | ${m}이(가) ${a}님에게 ${i}을(를) 줍니다. | :1005 |
| `cannotCarry` | 당신은 더이상 가질 수 없습니다. | :984 |
| `nothingToGive(m)` | ${m}는 당신에게 줄 물건을 아무것도 가지고 있지 않습니다. | :1008 |
| `questItem` | 아직 받을 수 없는 물건입니다. | 포트 전용(D11) |

## 입력란 해석

| 입력 | 결과 |
|---|---|
| `대화` | 로컬 거부 `noArgs` |
| `포졸 0 대화`(서수 1..99 밖) | 로컬 거부 `notHere` |
| `포졸 대화`, `포졸 2 대화` | `talk:ask{target, ordinal?}` — 숫자는 앞 인자의 서수라 기본 대화다 |
| `포졸 열쇠 대화` | `talk:ask{target, keyword}` |

키워드는 둘째 인자의 단어만 쓴다. 금지 문자를 지우고 32자로 자르며, 남는 글자가 없으면 기본 대화다. 둘째 인자의 서수와 셋째 이후 인자는 버린다.

## 표시

한 이벤트의 줄들을 한 행에 공백으로 잇는다. 본인 행은 응답 → 행동, 관찰자 행은 `talksWith` 또는 `asks` → 응답 → 행동 순서다. `silent`는 행을 그리지 않는다.

몬스터 이름·대사·물건 이름은 `cleanLegacyText`로 푼다. ANSI 제어열과 제어 문자를 지우고, 백스페이스는 원본 터미널처럼 앞 글자를 덮어쓴다. 원본 대사 일부가 백스페이스로 오타를 가렸기 때문에 지우기만 하면 가려진 글자가 되살아난다. 한글은 2칸이고, 반쪽만 덮인 글자의 나머지 칸은 공백이 된다.

## 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 주문 행동 | 몬스터가 주문을 건다 | 응답 줄까지만 낸다(D3) |
| 임무 아이템 주기 | 완수면 거부, 아니면 임무 완수·경험치·숙련 | `questItem`으로 거부, 상태 불변(D11) |
| 적재 시점 | 몬스터마다 처음 물을 때 | 서버 조립 때 1회(D6) |
| 유령·빈 키 항목 | 목록에 있음 | 없음. 도달할 수 없어 결과가 같다(D5) |
| K5 무응답 | 출력 없음 | 행을 그리지 않는 `silent` 이벤트 1건(D8) |
| 사회 행동의 대상 탐색 | 플레이어 이름으로 몬스터를 먼저 찾는다 | 늘 말을 건 플레이어다. 플레이어 이름이 같은 방 몬스터 이름의 접두일 때만 다르다 |
| 투명 행위자 관찰 | 못 보는 사람에게 이름을 가림 | 못 보는 관찰자는 이벤트를 받지 않는다. 몬스터의 행동 줄도 보지 못한다 |
| 키워드 문자·길이 | 20바이트 절단 | 금지 문자를 지우고 32자 절단. 자원의 키는 최대 6자라 일치 결과가 같다 |
| 줄바꿈·색 | 줄마다 `\n`, 색 코드 출력 | 한 행에 공백으로 이음, 색 없음 |

## 범위 밖

- 주문 행동 실행. 몬스터가 시전자인 비공격 주문과 몬스터 행위자 마법 이벤트가 필요하다(후속 `monster-talk-cast`).
- 임무 체계(#396). 대상 주기는 `백학도인`의 337과 `흑검성주`의 346이다.
- `objmon/rndtalk/`의 혼잣말과 MSAYTLK 주기 발화. 원본에서도 읽는 코드가 없다([`creature-spawn.md`](creature-spawn.md)).
- 영문 대화 파일 30개, 키워드 목록·힌트 UI.

## Decisions

| Decision | Rationale |
|---|---|
| D2 변환 대상: 내용에 한글 음절이 있는 파일 61개만 옮긴다 | 영문 파일 30개는 배치된 몬스터와 맞는 것이 없다 |
| D3 주문 행동: 자원에는 `cast`로 옮기고 서버는 응답 줄까지만 낸다 | 비공격 주문 24종의 몬스터 시전 경로가 없다. 원본도 응답이 행동보다 먼저라 나눠도 줄 순서가 같다 |
| D4 자원 위치: `data/talk/talk.json`, 생성물 커밋, 재생성 일치 테스트 | `convertWorld.js`의 산출물과 결정성 테스트를 건드리지 않는다. 도움말 자원 선례 |
| D5 적재 충실도: 원본 분해를 바이트 단위로 옮기되 유령·빈 키 항목은 버린다 | 전수 조사에서 도달할 수 없었고, 깨진 반쪽 바이트를 자원에 남기지 않는다 |
| D6 시동 적재: 조립 때 1회 읽고 실패하면 기동 실패 | 파일이 실행 중 바뀌지 않아 결과가 같고, 잘못된 자원을 첫 요청이 아니라 기동 때 잡는다 |
| D7 문구: 원문 그대로, 받침 조사만 병기, 사람 이름에 `님` | 교환·몬스터 상점과 같은 규칙. 관찰자도 "당신을"로 보는 `stares`도 그대로 둔다 |
| D8 무응답: 줄을 그리지 않는 `silent` 1건, 관찰 없음 | 화면은 원본과 같고 요청은 응답을 받는다. MTALKS 몬스터 71마리의 정상 경로다 |
| D9 매칭: 이름·레벨로 만든 파일 이름의 완전 일치 | 방 내장 몬스터는 템플릿 번호가 없다 |
| D10 사회 행동: 기존 문구 표를 쓰고 talk 이벤트에 싣는다. MNOCIR 무출력도 재현한다 | `chat:acted`는 행위자가 플레이어 전용이다. 문구의 단일 출처를 지킨다 |
| D11 임무 아이템: `questnum > 0`이면 포트 전용 문구로 거부한다 | 임무 비트·경험치·숙련을 저장할 필드가 없다(교환 D3과 같다) |
| D12 영속: 문서 검증 → `register` → `markObjectDirty` 1회 | 더하는 아이템 하나뿐이라 중간 상태가 없다 |
| D13 와이어: 새 `talk` 네임스페이스의 명령 1개·이벤트 2개 | 아이템·채팅 묶음 어느 쪽에도 맞지 않는다 |
| D14 deps: 시전·아이템 deps의 부분집합에 템플릿과 말뭉치를 더한다 | 필요한 seam이 모두 있다. 교환 조립 선례 |
| D15 기본 대화 필드: 선택 필드로 두고 팩토리가 늘 채운다 | 묘사 `description` 선례. 필수면 픽스처가 깨진다 |
| D16 입력란: 인자 0개와 몬스터 서수 밖만 로컬 거부한다 | 원본이 둘째 인자의 서수를 쓰지 않는다 |
| D17 관찰: 본인을 뺀 방 사람에게 1건, 투명 행위자를 못 보는 관찰자는 건너뛴다 | 원본 `broadcast_rom(fd, …)`과 교환 선례 |
| D20 골든 fixture를 두지 않는다 | 새 수식이 없다. 원본 줄 번호 표와 실데이터 전수로 고정한다 |

## 테스트

- 변환기: `packages/port/convertTalk.test.js`(항목 수, 분해 규칙, 변환 실패 조건, 결정성, 커밋본 일치)
- 판정: `talk/judgeTalk.test.ts`·`talkActions.test.ts`(원본 줄 번호 대조 표)와 각 `.property.test.ts`
- 실데이터: `talk/talk.realData.test.ts`(몬스터 매칭, 아이템 템플릿 존재, 이름 있는 모든 몬스터의 문구가 와이어 스키마 통과)
- 핸들러: `ws/handlers/talk.test.ts`·`talk.actions.test.ts`·`talk.property.test.ts`(소지품 보존, 적대 중복 없음)
- 조립·통합: `ws/talkDeps.test.ts`, `ws/router.talk.test.ts`, `ws/talkLiveWorld.integration.test.ts`(실소켓·실 Mongo, 저장·재접속)
- 와이어·클라이언트: `protocol/talkCommands.test.ts`·`talkEvents.test.ts`·`talkWire.test.ts`, `interpretTalkCommand.test.ts`·`.property.test.ts`, `describeTalkEvent.test.ts`, `legacyText.test.ts`
