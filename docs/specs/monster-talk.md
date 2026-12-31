# 대화 — 몬스터 키워드 대화와 대화 행동 (monster-talk)

입력란 `<몬스터> [키워드] 대화`를 원본 `talk`(`legacy/muhan/src/command8.c:798-869`)와 `talk_action`(`command8.c:883-1010`)의 판정 순서·문구대로 처리하는 기준 문서(#347 일부). 키워드 없이 말을 걸면 몬스터의 기본 대화 문구를 듣고, 키워드가 대화 파일의 항목과 맞으면 응답을 들은 뒤 몬스터가 공격·사회 행동·아이템 주기·주문을 한다. 주문(CAST) 행동은 몬스터가 대화한 플레이어에게 주문을 걸고(§주문 행동), 임무 아이템은 처음 한 번만 주고 완료를 기록한다([`quests.md`](quests.md)).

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
| 순수 주문 계획 `planTalkCast`·`shouldApologize` | `packages/server/src/talk/monsterCast.ts` |
| 주문 실행기 `executeTalkCast` | `packages/server/src/ws/handlers/talkCast.ts` |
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
| A3 주문 | :928-968 | 대화한 플레이어에게 주문을 건다 | §주문 행동 |
| G2 주기 | :975-976 | 아이템 번호가 0 이하면 아무것도 하지 않는다(변환기가 행동 없음으로 옮긴다) | — |
| G3 | :977·:1007-1008 | 아이템 템플릿 없음 | 본인 `nothingToGive` |
| G4 | :979-980 | ORENCH면 인챈트를 한 번 굴린다. 뒤에서 거부돼도 굴림은 일어난다 | — |
| G5 | :982-986 | 무게 초과 또는 소지 개수 150 초과 | 본인 `cannotCarry` |
| G6 | :988-1001 | 임무 아이템(`questnum > 0`)은 이미 완료했으면 거부하고, 아니면 완료를 기록한다([`quests.md`](quests.md)) | 본인 `questItem` |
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
- 바이트 단위로 원본 로드를 흉내 낸다. 너무 긴 줄, CR, LF로 끝나지 않는 파일, 잘못된 EUC-KR 바이트는 변환 실패다. `아파트_수위_아저씨-127`의 6번째 줄만 예외 목록에 두고 잘못된 바이트를 지운다.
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
| 0 | `resolveLiveScope`(라이브·방 없으면 `error{internal}`) → 행위자 flags 합성(은신을 풀면 다시 합성) | — |
| 1 | `resolveTalkTarget` — `target`은 `resolveRoomCreature`(접두·서수), `instanceId`는 `resolveRoomCreatureById`(완전 일치)로 찾는다([`name-matching.md`](name-matching.md) §id 지목). 숨은 몬스터(`MHIDDN`)는 이름으로만 찾히고, 그 `instanceId`는 없는 id와 같게 처리한다. 없으면 어느 쪽이든 `error{rule_rejected, notHere}`이고 은신은 그대로다. 이 단계 뒤는 두 지목 방식이 같다 | K2 |
| 2 | `releaseStealth` — 은신 중일 때만 풀고 알린다 | K3 |
| 3 | `judgeTalk` → `base`·`silent`·`reply`·`shrug` | K4~K8 |
| 4 | `base`·`shrug`에서 MTLKAG면 `registerEnemy`(중복 등록 없음) | K4c·K8 |
| 5 | `reply`면 행동: 공격은 `registerEnemy`, 사회 행동은 `planSocial`, 주기는 `judgeGive`, 주문은 `executeTalkCast`(§주문 행동) | A1~A4 |
| 6 | 주기 성공: `toOwnedObject`로 새 소유 문서를 만들어 검증 → 한 동기 블록에서 `register` → `markObjectDirty`. 임무 아이템이면 완료도 함께 확정한다([`quests.md`](quests.md) §확정 단계). 검증 실패는 로그 1건 + `error{internal}`, 소지품 불변 | G7 |
| 7 | 관찰자 `talk:observed` — 본인 제외, 투명 행위자를 못 보는 관찰자는 건너뜀. `silent`는 보내지 않는다. 전송은 격리한다 | K4·K6~K8 |
| 8 | 본인 `[inventory:added(주기 성공일 때만), talk:replied]`. 임무 아이템이면 뒤에 `quest:completed`, `character:stats`가 온다. 주문은 뒤따르는 이벤트를 붙이고, 죽으면 직접 보낸 뒤 사망을 처리한다(§주문 행동) | 같음 |

`world:room`은 보내지 않는다. 방 목록이 바뀌지 않기 때문이다.

**마킹**: 주기 성공은 `markObjectDirty(새 문서)` 1회다. 지우는 아이템이 없어 소실·복제 창이 없다. 소지품은 `object.owner`에서 파생되므로 일반 주기는 캐릭터를 마킹하지 않는다. 임무 아이템이면 새 문서 뒤에 캐릭터를 꼬리 이동으로 마킹한다([`quests.md`](quests.md) §확정 단계). 그 밖에 캐릭터를 마킹하는 것은 은신 해제와 주문 행동의 대상 반영기다(§주문 행동). 적 목록은 라이브 상태라 저장하지 않는다.

## 와이어

메시지 형태는 이 절이 기준이고, 번호 이력은 [`protocol-history.md`](protocol-history.md)에 있다.

```text
talk:ask       { target: string(1..32), ordinal?: int(1..99), keyword?: string(1..32), id?: string }   // 이름 지목
             | { instanceId: string(1..64), keyword?: string(1..32), id?: string }                    // 개체 지목
talk:replied   { creatureName, reply, action? }                      // 본인
talk:observed  { actor: OccupantRef, creatureName, keyword|null, reply, action? }  // 관찰자, null = 기본 대화

reply   = { kind: 'said', text } | { kind: 'stare' } | { kind: 'shrug' } | { kind: 'silent' }   // silent는 본인만
action  = { kind: 'attack' } | { kind: 'given', itemName }
        | { kind: 'social', verb, perspective: 'target'|'observer', modifier? }   // 본인
        | { kind: 'social', verb, targeted: boolean, modifier? }                  // 관찰자
        | { kind: 'giveRefused', reason: 'noTemplate'|'full'|'questItem' }        // 본인만
        | 주문 variant                                                            // §주문 행동 > 와이어 variant
```

- 스키마는 모두 strict다. 결과는 상태 이벤트라 correlationId를 싣지 않고, 거부 `error`만 `id`를 되돌린다.
- `talk:ask`는 `target`과 `instanceId` 중 정확히 하나를 싣고 `ordinal`은 `target`과만 쓴다. `combat:attack`과 같은 규칙이고, 어기면 `bad_payload`다. 이름과 서수는 방 목록에 없는 숨은 몬스터와 별칭까지 세므로 같은 이름이 여럿이면 다른 몬스터에게 갈 수 있고, `instanceId`는 늘 지목한 몬스터에게 간다.
- `keyword`는 플레이어가 쓴 글이 방에 보이는 값이라 채팅 본문과 같은 금지 문자를 막는다. 서버는 이어진 결합 문자를 셋까지만 남긴 키워드로 판정하고 방에 보낸다(#304). `creatureName`·`text`는 원본 데이터라 막지 않는다.
- MTALKS가 없는 몬스터에게 키워드를 물으면 기본 대화이므로 관찰자의 `keyword`는 null이다.
- `talk:replied`는 transient 오류를 해제하고 `talk:observed`는 해제하지 않는다. 스트림 채널은 둘 다 기본값 `game`이다.
- 로그 분류는 `action`으로 정한다. 줄은 나누지 않고 대답과 행동을 담은 한 줄 전체가 아래 분류를 쓴다. `알림`은 전체 탭에만, 나머지는 전투 탭에도 보인다.

| `action` | 본인(`talk:replied`) | 다른 사람(`talk:observed`) |
|---|---|---|
| `attack` | 피격 | 공격 |
| `cast` 공격 주문 | 피격(죽어도 피격) | 주문, 죽었으면 처치 |
| `cast` 디버프 | 피격 | 주문 |
| `cast` 지원 중 `heal`·`fullHeal`·`restore` | 회복 | 주문(관찰 이벤트에는 효과가 없다) |
| `cast` 나머지 지원·버프·발광 | 주문 | 주문 |
| `castRefused`·`castApology`·`social`·`given`·`giveRefused`·없음 | 알림 | 알림 |

`TALK_TEXT`는 서버 거부 문구와 클라이언트 표시 문구의 단일 출처다.

| 키 | 문구 | 원본 |
|---|---|---|
| `noArgs` | 누구에게 이야기하시려구요? | :812 |
| `notHere` | 그런 것은 여기 없습니다. | :820 |
| `talksWith(a, m)` | ${a}님이 ${m}과/와 이야기를 합니다. | :827 |
| `saysTo(m, a, t)` | ${m}이/가 ${a}님에게 "${t}"라고 이야기합니다. | :832·:856 |
| `saysToYou(m, t)` | ${m}이/가 당신에게 "${t}"라고 이야기합니다. | :834·:858 |
| `stares(m)` | ${m}은/는 단지 당신을 멍하니 바라봅니다. | :839 |
| `asks(a, m, k)` | ${a}님이 ${m}에게 "${k}"에 관해 물어봅니다. | :849 |
| `shrugs(m)` | ${m}이/가 어깨를 으쓱 거립니다. | :865 |
| `attacks(m, a)` | ${m}이/가 ${a}님을 공격합니다. | :906 |
| `attacksYou(m)` | ${m}이/가 당신을 공격합니다. | :907 |
| `givesYou(m, i)` | ${m}이/가 당신에게 ${i}을/를 줍니다 | :1003, 원문에 마침표가 없다 |
| `gives(m, a, i)` | ${m}이/가 ${a}님에게 ${i}을/를 줍니다. | :1005 |
| `cannotCarry` | 당신은 더이상 가질 수 없습니다. | :984 |
| `nothingToGive(m)` | ${m}은/는 당신에게 줄 물건을 아무것도 가지고 있지 않습니다. | :1008 |
| `questItem` | 당신은 그것을 가질 수 없습니다. 당신은 이미 이 임무를 달성했습니다. | :988-992, 이미 완료한 임무일 때만([`quests.md`](quests.md)) |
| `castRefused(m)` | ${m}이/가 당신에게 어떤 주문을 거는것을 거부했습니다. | :957 |
| `castApology(m)` | ${m}이/가 지금은 당신에게 주문을 걸어줄 수 없다고 사과합니다. | :966 |

## 주문 행동

키워드 응답 뒤 몬스터가 대화한 플레이어에게 주문을 건다(#401). 몬스터를 `toCaster(creature)`로 세워 플레이어 시전과 같은 코어와 대상 반영기를 부른다(D21, [`magic.md`](magic.md)).

### 원본 판정 표 — `talk_action` case 3(command8.c:928-968)

| 줄 | 판정·동작 |
|---|---|
| :930 | 시전 전 몬스터 도력을 기억한다 |
| :931-936 | 대상을 플레이어 이름으로 적은 시전 명령을 만든다 |
| :938-948 | 주문 이름을 완전 일치로 찾는다. 없으면 아무 일도 없다(사과도 없다) |
| :950-955 | 공격 주문이면 적대 검사 없이 `offensive_spell`을 부른다 |
| :956-959 | 비공격 주문인데 플레이어가 적 목록에 있으면 본인에게만 `castRefused`를 보내고 끝낸다 |
| :960-961 | 그 밖에는 주문 함수를 부른다 |
| :964-967 | 도력이 그대로면 본인에게만 `castApology`를 보낸다. 도력반과 권풍술은 사과하지 않는다 |

권풍술 면제는 원본 버그를 재현한 것이다(D26). 964행이 `ospell` 인덱스 8(권풍술)로 `spllist[8]`(도력반)을 읽는다.

### 몬스터 시전자에게 걸리는 판정

| 주문 | 결과 |
|---|---|
| 회복·치료·개안술 | 직업 게이트. 실데이터 시전자는 모두 막혀 사과한다 |
| 실명 | SUB_DM 미만이면 막혀 사과한다. 실데이터 시전자는 모두 해당한다 |
| 동설주·파천풍·태양안 | 도술사 전용. 도력을 쓴 뒤 막혀 아무도 줄을 보지 못한다 |
| 주문 실패(`spell_fail`) | 도력을 쓰고 출력이 없다. class 0은 실패하지 않는다 |
| 대상을 못 봄(플레이어 투명 + MDINVI 없음, 운영진 투명), 혼동·공포에서 이름 3바이트 미만 | 코어를 부르지 않는다. 도력이 그대로라 사과한다(권풍술은 무출력). 발광은 대상을 찾지 않아 해당하지 않는다 |

실데이터 54건을 최소 굴림, class 4 플레이어로 실행한 분류다.

| 대상 | 공격 명중 | 도술사 전용 | 직업 게이트 사과 | 지원 | 버프 | 발광 | 디버프 |
|---|---|---|---|---|---|---|---|
| 전체 54건 | 5 | 4 | 7 | 6 | 26 | 2 | 4 |
| 배치된 몬스터 31건 | 4 | 3 | 5 | 3 | 13 | 1 | 2 |

### 서버 흐름과 송신 순서

`planTalkCast`(`talk/monsterCast.ts`, 순수)가 주문 조회 → 미이식 → 적대 거부 → 대상 → 게이트 순으로 정하고, `executeTalkCast`(`ws/handlers/talkCast.ts`)가 갈래를 실행한 뒤 도력을 비교한다. 지원·디버프·버프의 게이트는 플레이어 시전과 같은 단계 판정(`magic/castSteps.ts`)을 플레이어와 같은 순서로 부른다. 디버프의 대련장 단계는 대화가 일어난 방의 플래그를 읽는다. 지금 대화로 쓰는 디버프 셋에는 이 단계가 없다.

| 갈래 | 코어 | 대상 반영 |
|---|---|---|
| 지원 6종(저주해소 포함) | `castSupport` | `applySupportEffect` — `character:stats`를 바로 보낸다 |
| 축지법 | `castSupport` | 저항이면 없음. 성공이면 응답 뒤 `relocateByTeleport`(`ws/handlers/talkCastTeleport.ts`) |
| 버프 13종 | `castBuff` | `applyBuffEffect` |
| 발광 | `castBuff` | 없음. 몬스터 도력만 쓴다(D29) |
| 혼동·공포 | `castDebuff` | `applyDebuffToPlayer` → 대기 시각(혼동) 또는 문서(공포) |
| 공격 7종 | `castOffensiveAt` | `writeBackVitals`, 사망이면 `notifyPlayerDeath` |

1. 지원 주문의 `character:stats`는 실행 중에 본인에게 먼저 간다.
2. 관찰자 `talk:observed`. 행위자의 투명은 은신 해제 뒤·주문 전 플래그로 판정한다. 사회 행동·주기·주문의 판정에 쓰는 값과 같다. 은둔법에 걸려도 관찰자는 그 대화를 보고, 전부터 투명했으면 감지하는 관찰자만 본다.
3. 은둔법이 새로 걸렸으면 못 보는 관찰자에게 `concealed`를 방송한다.
4. 본인 `talk:replied`. 공격 생존과 공포는 `character:stats`가 뒤따른다.
5. 공격으로 죽었으면 `talk:replied{died:true}`를 보낸 뒤 사망을 처리한다. 전 서버 `chat:notice`(대련장 제외, 처치자는 몬스터 이름, 본인도 받는다) → 부활 이동 → `inventory:snapshot` → 사망 방 `world:room` → `character:stats` 순이다.
6. 축지법이 성공하면 `talk:replied`를 보낸 뒤 플레이어를 옮기고 도착 방 `world:room`을 보낸다. 사망 처리와 같은 `afterResponse` 자리다. 그때 라이브 엔트리가 없거나 출발 방의 점유자가 아니면 옮기지 않고 로그만 남긴다.

축지법의 목적지와 저항은 몬스터 레벨로 본다([`movement-rooms.md`](movement-rooms.md) §공간이동 목적지). 갈 수 있는 방이 없으면 도력을 쓰기 전에 `error{internal}`만 덧붙이고 사과하지 않는다. 저항하면 도력은 쓰고 본인 행동에만 `teleport{resisted: true}`를 실으며, 관찰자 이벤트에는 action이 없다.

공격·혼동·공포는 플레이어 전투상태가 없으면 코어를 부르지 않고 본인에게 `error{internal}`을 덧붙인다. 사과하지 않는다. 지원·버프·발광에는 이 검사가 없다. 저장 표시는 대상 반영기가 하고, 몬스터 도력과 혼동 대기 시각은 저장하지 않는다.

### 와이어 variant

| 이벤트 | action | 필드 |
|---|---|---|
| `talk:replied` | `castRefused`·`castApology` | 없음 |
| `talk:replied` | `cast` | `spellName`, `result` = `support{effect}` · `buff{effect}` · `light` · `debuff{effect: befuddle\|fear}` · `offensive{damage, died}` |
| `talk:observed` | `cast` | `spellName`, `result` = `support` · `buff{effect}` · `light` · `debuff{effect}` · `offensive{died}` |

거부·사과·무출력이면 관찰자 이벤트에 action이 없다. 관찰자 결과에는 회복량·피해량을 싣지 않는다. 문구는 `describeTalkCast.ts`가 주문 이벤트의 기존 문구로 그린다.

## 입력란 해석

| 입력 | 결과 |
|---|---|
| `대화` | 로컬 거부 `noArgs` |
| `포졸 0 대화`(서수 1..99 밖) | 로컬 거부 `notHere` |
| `포졸 대화`, `포졸 2 대화` | `talk:ask{target, ordinal?}` — 숫자는 앞 인자의 서수라 기본 대화다 |
| `포졸 열쇠 대화` | `talk:ask{target, keyword}` |

키워드는 둘째 인자의 단어만 쓴다. 금지 문자를 지우고 32자로 자르며, 남는 글자가 없으면 기본 대화다. 둘째 인자의 서수와 셋째 이후 인자는 버린다.

방 패널의 이야기 상대(`MUNKIL`) 행에 있는 `대화` 버튼은 입력란을 거치지 않고 `talk:ask{instanceId}`를 보내 기본 대화를 한다([`world-view.md`](world-view.md)). 추천의 `대화` 버튼은 `계석치무 대화`를 친 것과 같아 `talk:ask{target, ordinal?}`를 보낸다([`transport-shell.md`](transport-shell.md#추천)).

## 표시

한 이벤트의 줄들을 한 행에 공백으로 잇는다. 본인 행은 응답 → 행동, 관찰자 행은 `talksWith` 또는 `asks` → 응답 → 행동 순서다. `silent`는 행을 그리지 않는다.

몬스터 이름·대사·아이템 이름은 `cleanLegacyText`로 푼다. ANSI 제어열과 제어 문자를 지우고, 백스페이스는 원본 터미널처럼 앞 글자를 덮어쓴다. 원본 대사 일부가 백스페이스로 오타를 가렸기 때문에 지우기만 하면 가려진 글자가 되살아난다. 한글은 2칸이고, 반쪽만 덮인 글자의 나머지 칸은 공백이 된다. 월드 데이터의 글은 변환기가 같은 규칙으로 이미 풀어 둔다([`creature-spawn.md`](creature-spawn.md) §원본 글 정리). 클라이언트 함수는 대화 자원(`talk.json`)의 색 코드 때문에 남는다.

## 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 주문 대상 탐색 | 공격·혼동·공포가 플레이어 이름으로 몬스터를 먼저 찾는다. 플레이어가 투명해 건너뛰면 이름이 접두로 맞는 다른 플레이어나 몬스터가 맞을 수 있다 | 늘 대화한 플레이어다(D23). 못 보면 사과한다 |
| 대상을 못 찾은 공포 | 대상을 찾기 전에 도력 15를 빼서 아무 줄도 없다(magic8.c:330) | 도력이 그대로이고 사과한다. 대상 해석이 먼저다 |
| SUB_DM 이상 몬스터의 실명 | 플레이어가 실명한다 | 사과한다. 와이어에 실명이 없고, 그런 대화 몬스터도 없다 |
| 공격·혼동·공포 때 몬스터 투명 | 투명이 풀리고 방에 알린다 | 풀지 않는다(D28) |
| 발광 | 몬스터의 17번 비트(MMAGIC)가 켜진다 | 몬스터 플래그를 바꾸지 않는다(D29) |
| 주문별 묘사 줄 | 있음 | 없음([`magic.md`](magic.md)와 같다) |
| 전투 탭 | 해당 없음(포트 전용) | 대화 끝의 공격과 걸린 주문은 대답까지 담은 한 줄로 전투 탭에도 보인다. 거절·사과와 나머지 행동은 전체 탭에만 보인다(§와이어의 분류표) |
| 임무 아이템 주기 | 완수면 거부, 아니면 임무 완수·경험치·숙련 | 같다. 완수면 `questItem`으로 거부하고 상태를 바꾸지 않는다. 숙련은 마법 영역과 무기를 함께 올리고, 완료 통지가 "줍니다" 뒤에 온다([`quests.md`](quests.md)) |
| 로드 시점 | 몬스터마다 처음 물을 때 | 서버 조립 때 1회(D6) |
| 유령·빈 키 항목 | 목록에 있음 | 없음. 도달할 수 없어 결과가 같다(D5) |
| K5 무응답 | 출력 없음 | 행을 그리지 않는 `silent` 이벤트 1건(D8) |
| 사회 행동의 대상 탐색 | 플레이어 이름으로 몬스터를 먼저 찾는다 | 늘 말을 건 플레이어다. 플레이어 이름이 같은 방 몬스터 이름의 접두일 때만 다르다 |
| 투명 행위자 관찰 | 못 보는 사람에게 이름을 가림 | 못 보는 관찰자는 이벤트를 받지 않는다. 몬스터의 행동 줄도 보지 못한다 |
| 키워드 문자·길이 | 20바이트 절단 | 금지 문자를 지우고 32자 절단. 자원의 키는 최대 6자라 일치 결과가 같다 |
| 줄바꿈·색 | 줄마다 `\n`, 색 코드 출력 | 한 행에 공백으로 이음, 색 없음 |

## 범위 밖

- 몬스터 처치 임무. 대화와 무관하며 [`quests.md`](quests.md)가 기준이다.
- `objmon/rndtalk/`의 혼잣말과 MSAYTLK 주기 발화. 원본에서도 읽는 코드가 없다([`creature-spawn.md`](creature-spawn.md)).
- 영문 대화 파일 30개, 키워드 목록·힌트 UI.

## Decisions

| Decision | Rationale |
|---|---|
| D2 변환 대상: 내용에 한글 음절이 있는 파일 61개만 옮긴다 | 영문 파일 30개는 배치된 몬스터와 맞는 것이 없다 |
| D3 주문 행동: 자원에는 `cast`로 옮기고 #401에서 실행한다 | 원본도 응답이 행동보다 먼저라 나눠 옮겨도 줄 순서가 같다 |
| D4 자원 위치: `data/talk/talk.json`, 생성물 커밋, 재생성 일치 테스트 | `convertWorld.js`의 산출물과 결정성 테스트를 건드리지 않는다. 도움말 자원 선례 |
| D5 로드 충실도: 원본 분해를 바이트 단위로 옮기되 유령·빈 키 항목은 버린다 | 전수 조사에서 도달할 수 없었고, 깨진 반쪽 바이트를 자원에 남기지 않는다 |
| D6 시작 로드: 조립 때 1회 읽고 실패하면 시작 실패 | 파일이 실행 중 바뀌지 않아 결과가 같고, 잘못된 자원을 첫 요청이 아니라 시작 때 잡는다 |
| D7 문구: 원문 그대로, 이름 뒤 조사는 [받침으로 고른다](transport-shell.md#이름-뒤-조사), 사람 이름에 `님` | 교환·몬스터 상점과 같은 규칙. 관찰자도 "당신을"로 보는 `stares`도 그대로 둔다 |
| D8 무응답: 줄을 그리지 않는 `silent` 1건, 관찰 없음 | 화면은 원본과 같고 요청은 응답을 받는다. MTALKS 몬스터 71마리의 정상 경로다 |
| D9 매칭: 이름·레벨로 만든 파일 이름의 완전 일치 | 방 내장 몬스터는 템플릿 번호가 없다 |
| D10 사회 행동: 기존 문구 표를 쓰고 talk 이벤트에 싣는다. MNOCIR 무출력도 재현한다 | `chat:acted`는 행위자가 플레이어 전용이다. 문구의 단일 출처를 지킨다 |
| D11 임무 아이템(#396의 [`quests.md`](quests.md)로 대체됨): `questnum > 0`이면 포트 전용 문구로 거부한다 | 임무 비트·경험치·숙련을 저장할 필드가 없다(교환 D3과 같다) |
| D12 영속: 문서 검증 → `register` → `markObjectDirty` 1회 | 더하는 아이템 하나뿐이라 중간 상태가 없다 |
| D13 와이어: 새 `talk` 네임스페이스의 명령 1개·이벤트 2개 | 아이템·채팅 묶음 어느 쪽에도 맞지 않는다 |
| D14 deps: 시전·아이템 deps의 부분집합에 템플릿과 말뭉치를 더한다 | 필요한 seam이 모두 있다. 교환 조립 선례 |
| D15 기본 대화 필드: 선택 필드로 두고 팩토리가 늘 채운다 | 묘사 `description` 선례. 필수면 fixture가 깨진다 |
| D16 입력란: 인자 0개와 몬스터 서수 밖만 로컬 거부한다 | 원본이 둘째 인자의 서수를 쓰지 않는다 |
| D17 관찰: 본인을 뺀 방 사람에게 1건, 투명 행위자를 못 보는 관찰자는 건너뛴다 | 원본 `broadcast_rom(fd, …)`과 교환 선례 |
| D20 골든 fixture를 두지 않는다 | 새 수식이 없다. 원본 줄 번호 표와 실데이터 전수로 고정한다 |
| D21 시전자(monster-talk-cast D1): 기존 코어를 `toCaster(creature)`로 부르고 계획 모듈과 실행기만 새로 둔다 | 게이트·도력 순서·효과 공식이 한 곳에 있다 |
| D22 적대 거부(monster-talk-cast D3): 비공격 주문만 적 목록을 본다 | 원본 :950-959 |
| D23 주문 대상(monster-talk-cast D4): 늘 대화한 플레이어이고, 몬스터 시야와 이름 바이트 길이 거부는 재현한다 | 사회 행동과 같다. 같은 이름의 몬스터가 맞는 것은 원본 의도가 아니다 |
| D24 실행 집합 밖 주문(monster-talk-cast D5, #405): 응답 줄만 내고 사과하지 않는다. 지금 자원에는 해당하는 주문이 없다 | 자원에 없는 카탈로그 주문이 데이터로 들어올 때의 방어선이다 |
| D25 주문 와이어(monster-talk-cast D6): 대화 이벤트의 action variant로 보낸다 | 응답 줄과 행동이 한 이벤트라 순서가 보장된다 |
| D26 사과(monster-talk-cast D7): 시전 전후 도력을 비교하고 도력반·권풍술은 면제한다 | 원본 :964-967. 보이는 결과를 맞추려고 권풍술 버그도 재현한다 |
| D27 저장(monster-talk-cast D11): 플레이어 변경은 기존 반영기가 표시하고 몬스터 도력은 라이브 전용이다 | 기존 저장 정책과 같은 경로다 |
| D28 몬스터 투명(monster-talk-cast D9): 시전해도 풀지 않는다 | 전투 AI `crtSpell`과 같다. 주문 행동이 바꾸는 몬스터 상태는 도력뿐이다 |
| D29 발광(monster-talk-cast D10): 몬스터 플래그를 바꾸지 않고 줄만 보낸다 | 실데이터 시전자에게서 보이는 차이가 없다 |
| D30 공격 부수효과(monster-talk-cast D12): 적대·전투 시작과 안전 방 검사가 없고, 죽으면 몬스터 처치 사망이다 | 원본은 시전자가 플레이어일 때만 검사한다 |
| D31 주문 범위(monster-talk-cast D2, #405): 대화 자원이 쓰는 31종을 모두 실행한다 | 자원에 없는 주문은 시험할 실데이터가 없다 |
| D32 행위자 플래그(monster-talk-cast D14): 은신 해제가 새 엔트리를 돌려주면 다시 합성한다 | 해제 뒤에도 PHIDDN이 남은 플래그로 사회 행동과 주문의 가시성을 판정하지 않는다 |
| D34 축지법 이동 시점(#405): 이동을 `afterResponse`에서 한다 | 응답 줄이 방 화면보다 먼저여야 한다. 사망 처리와 같은 자리라 대화 핸들러를 고치지 않는다 |
| D35 로그 줄(#407): 대답과 행동을 한 줄로 두고 전투 탭에도 그대로 보인다 | 대답이 싸움의 까닭이라 함께 보이는 편이 읽기 쉽다 |
| D36 이로운 대화 주문(#407): 전투 탭에 보인다 | 다른 사람이 걸어 준 지원과 버프도 전투 탭에 보인다 |
| D37 주문 거절과 사과(#407): 알림으로 둔다 | 일어난 일이 없다. 다른 주문 거부도 전투 줄이 아니다 |
| D38 개체 지목(context-aware-buttons): `talk:ask`가 `instanceId`도 받는다 | 이름과 서수로는 숨은 몬스터나 별칭 때문에 다른 대상에게 갈 수 있다. `combat:attack`과 같은 방식이다 |
| D33 입력란 거부 문구(monster-talk-cast D15): property 테스트의 허용 집합은 모든 해석기의 거부 문구를 담고, 원문 대조 가드가 누락을 잡는다 | 임의 입력이 드물게 뽑는 실패에 기대지 않는다 |

## 테스트

- 변환기: `packages/port/convertTalk.test.js`(항목 수, 분해 규칙, 변환 실패 조건, 결정성, 커밋본 일치)
- 판정: `talk/judgeTalk.test.ts`·`talkActions.test.ts`(원본 줄 번호 대조 표)와 각 `.property.test.ts`
- 실데이터: `talk/talk.realData.test.ts`(몬스터 매칭, 아이템 템플릿 존재, 이름 있는 모든 몬스터의 문구가 와이어 스키마 통과)
- 주문 행동: `talk/monsterCast.test.ts`·`monsterCast.gates.test.ts`·`monsterCast.property.test.ts`(계획·사과), `ws/handlers/talkCast.support.test.ts`·`.buffDebuff.test.ts`·`.offensive.test.ts`·`.property.test.ts`(반영·지연 사망), `ws/handlers/talk.cast.test.ts`·`talk.stealthFlags.test.ts`(송신 순서·관찰자 투명), `talk/talkCast.realData.test.ts`(54건 분류), `ws/talkCast.integration.test.ts`(실소켓), `ws/playerDeathNotice.creatureKiller.test.ts`
- 핸들러: `ws/handlers/talk.test.ts`·`talk.actions.test.ts`·`talk.property.test.ts`(소지품 보존, 적대 중복 없음)
- 조립·통합: `ws/talkDeps.test.ts`, `ws/router.talk.test.ts`, `ws/talkLiveWorld.integration.test.ts`(실소켓·실 Mongo, 저장·재접속)
- 와이어·클라이언트: `protocol/talkCommands.test.ts`·`talkEvents.test.ts`·`talkEvents.cast.test.ts`·`talkWire.test.ts`, `interpretTalkCommand.test.ts`·`.property.test.ts`, `describeTalkEvent.test.ts`·`describeTalkCast.test.ts`, `combatLogFilter.test.ts`·`logCategory.test.ts`(행동별 로그 분류), `legacyText.test.ts`
