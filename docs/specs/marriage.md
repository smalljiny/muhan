# 결혼 — 결혼·이혼·사랑말과 기혼 상태 (marriage)

입력란 `<이름> 결혼`·`결혼`·`이혼`·`<말> 사랑말`을 원본 `marriage`(`legacy/muhan/src/command11.c:1112-1228`)·`divorce`(`:1279-1339`)·`m_send`(`:1235-1274`)의 판정 순서와 문구대로 처리하는 기준 문서(#37 토픽 4의 결혼). 기혼 상태를 읽는 두 곳, 결혼 전용 방어구 착용과 봐의 기혼자 줄도 다룬다. 초대(`invite`)와 개인 집(RONMAR 방)은 기혼 여부를 보지 않는 별도 체계라 [`private-house.md`](private-house.md)가 다룬다.

## 개요

| 구성 요소 | 위치 |
|---|---|
| 원문 문구 표 `MARRIAGE_TEXT` | `packages/shared/src/protocol/marriageText.ts` |
| 와이어 명령 `marriage:marry`·`marriage:divorce`·`marriage:say` | `packages/shared/src/protocol/marriageCommands.ts` |
| 와이어 이벤트 `marriage:result`·`marriage:notice`·`marriage:said`, 이름 스키마 `marriageNameSchema` | `packages/shared/src/protocol/marriageEvents.ts` |
| 전 서버 공지 kind `married`·`divorced` | `packages/shared/src/protocol/chatEvents.ts` |
| 결혼 나이 `MARRIAGE_AGE`(25) | `packages/shared/src/progression/playTime.ts` |
| 저장 필드 `spouseName` | `packages/shared/src/schema/character.ts` |
| 순수 판정 `isMarried`·`judgeMarry`·`judgeDivorce`·`judgeMarriageSay` | `packages/server/src/marriage/marriageRules.ts` |
| 청혼·이혼 신청 원장 `createMarriageLedger` | `packages/server/src/marriage/marriageLedger.ts` |
| 핸들러 | `packages/server/src/ws/handlers/marriageMarry.ts`·`marriageDivorce.ts`·`marriageSay.ts` |
| 배우자 반영 `commitSpouse`, 배우자 찾기 `findLiveSpouse`, 통지 `notifyMarriage` | 같은 폴더의 `marriageCommit.ts`·`marriageSpouse.ts`·`marriageNotify.ts` |
| deps 조립 `assembleMarriageDeps`, 등록 `registerMarriageHandlers` | `packages/server/src/ws/marriageDeps.ts`·`marriageRegistration.ts` |
| 전체 공지의 대기시간 표 `createWorldNoticeCooldown`, 확인과 기록 `claimWorldNotice` | `packages/server/src/ws/worldNoticeCooldown.ts`·`handlers/worldNoticeGate.ts` |
| 입력란 해석 `interpretMarriageCommand`·`interpretMarriageSay`·`MARRIAGE_LOCAL_REJECT` | `packages/client/src/commandLine/interpretMarriageCommand.ts` |
| 표시 문구 `describeMarriageEvent` | `packages/client/src/components/describeMarriageEvent.ts` |

결혼과 이혼은 각각 두 단계다. 한 사람이 신청하고 상대가 같은 명령으로 받아들인다. 신청한 사람이 같은 명령을 다시 보내면 취소된다.

## 원본 판정 표

위에서부터 처음 걸리는 줄에서 끝난다. 원본의 PMARRI는 `spouseName`이 문자열인 상태, PRDMAR는 원장의 청혼, PRDDIV는 원장의 이혼 신청이다.

### 결혼 — `marriage`(command11.c:1112-1228)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| M1 | :1129-1132 | 현재 방이 RMARRI가 아님 | 이곳은 결혼식장이 아닙니다. |
| M2 | :1134-1137 | 본인 나이 < 25 | 당신은 결혼할 수 있는 나이가 아닙니다. |
| M3 | :1138-1142 | 본인 PRDMAR — 청혼을 취소한다(인자·대상과 무관) | 결혼 신청을 취소합니다. |
| M4 | :1143-1146 | 본인 PMARRI | 당신은 이미 결혼했잖아요! |
| M5 | :1148-1151 | 인자 없음 | 누구와 결혼을 하시려고요? |
| M6 | :1153-1158 | `find_who` 실패, 대상 PDMINV, 본인 PBLIND, 대상 PINVIS이고 본인 PDINVI 없음 | 그런 사람을 찾을 수가 없군요. |
| M7 | :1160-1163 | 둘 다 PMALES | 남자끼리 결혼하시려고요? |
| M8 | :1164-1167 | 둘 다 PMALES 아님 | 여자끼리 결혼하시려고요? |
| M9 | :1169-1172 | 대상 나이 < 25 | 그사람은 아직 결혼할 나이가 되지 않았습니다. |
| M10 | :1173-1176 | 대상 PMARRI | 그사람은 이미 결혼한 사람입니다. |
| M11 | :1178-1192 | 대상 PRDMAR 없음 → 본인 PRDMAR + `key[2]` = 대상 | 본인 `당신은 %s님에게 결혼을 신청하였습니다.`, 대상(청록) `%s님이 당신에게 결혼을 신청합니다.` |
| M12 | :1201-1220 | 대상 PRDMAR이고 대상 `key[2]`가 내 이름 → 둘 다 PRDMAR 해제·PMARRI | 본인 `당신은 %s님의 결혼신청을 받아들입니다.`(끝 `\n`), 대상 `%s님이 당신의 결혼신청을 받아들였습니다.`, 전체(`broadcast_all`) `### %s님과 %s님이 결혼을 하였습니다.`(청혼자, 수락자 순) |
| M13 | :1221-1226 | 대상 PRDMAR이고 상대가 다른 사람 | 그사람은 다른 사람과 결혼을 준비중입니다. |

- 자기 자신을 지목하면 성별이 같으므로 M7이나 M8에 걸린다.
- 받아들이는 사람만 결혼식장에 있으면 된다. 청혼한 사람의 위치는 보지 않는다.
- 청혼해 둔 동안에는 M3이 먼저 취소하므로 다른 사람과 성혼할 수 없다.
- 나이 면제는 없다. 성별 미설정은 여성으로 본다.
- 결혼식장은 방 플래그 `RMARRI`(41)이고 기준 월드에서는 방 3299 `예식장` 하나다.

### 이혼 — `divorce`(command11.c:1279-1339)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| V1 | :1289-1293 | PRDMAR이고 PMARRI 아님 — 청혼 취소(어디서나) | 결혼 신청을 취소합니다. |
| V2 | :1294-1297 | PMARRI 아님 | 당신은 결혼하지 않았습니다. |
| V3 | :1298-1302 | 본인 PRDDIV — 이혼 신청 취소 | 이혼 신청을 취소합니다. |
| V4 | :1304-1312 | 배우자 `find_who` 실패 + 플레이어 파일 없음(`load_ply < 0`) → 본인 PMARRI·`key[2]` 해제 | 당신의 배우자는 존재하지 않습니다. |
| V5 | :1313-1315 | 배우자 미접속(파일 있음) | 당신의 배우자가 현재 접속중이지 않습니다. |
| V6 | :1318-1324 | 배우자 PRDDIV 없음 → 본인 PRDDIV | 본인 `당신은 당신의 배우자에게 이혼신청을 하였습니다.`, 배우자(청록) `%s님이 당신에게 이혼신청을 하였습니다.` |
| V7 | :1325-1337 | 배우자 PRDDIV → 둘 다 PRDMAR·PMARRI·PRDDIV 해제 | 본인 `당신은 %s님의 이혼신청을 받아들입니다.`, 배우자 `%s님이 당신의 이혼신청을 받아들였습니다.`, 전체(`broadcast`, **잡담 듣기 거부 PNOBRD 제외**) `### %s님과 %s님이 이혼을 하였습니다.`(수락자, 신청자 순) |

방·나이·비용 판정이 없다. 접속하지 않은 배우자의 문서는 바꾸지 않는다.

### 사랑말 — `m_send`(command11.c:1235-1274)

| # | 줄 | 판정·동작 | 문구 |
|---|---|---|---|
| S1 | :1246-1249 | PMARRI 아님 | 당신은 결혼하지 않았습니다. |
| S2 | :1251-1256 | 배우자(`key[2]` 이름) `find_who` 실패. 가시성은 보지 않는다 | 당신의 배우자는 지금 이용중이 아닙니다. |
| S3 | :1258-1263 | 본문이 빔(`cut_command`), 255바이트 절단 | 무슨 말을 전하시려고요? |
| S4 | :1264-1269 | 발신 확인 — PLECHO면 반향, 아니면 전달 확인 | `당신은 %M에게 "%s"라고 이야기합니다.` / `%s님에게 말을 전달하였습니다.` |
| S5 | :1271-1272 | 배우자(파랑 34) | `%M%j 당신에게 "%s"라고 이야기합니다.` |

침묵·실명·이야기 듣기 거부·듣기거부 목록을 보지 않는다. 결혼·이혼·사랑말 모두 은신을 풀지 않는다.

## 저장과 원장

- **`spouseName`**: `string(1..40) | null`, 선택 필드다. 문자열이면 기혼, `null`이거나 키가 없으면 미혼이다. 이혼은 키를 지우지 않고 `null`을 대입한다(저장 경로에 `$unset`이 없다). backfill과 `schemaVersion` bump가 없다.
- **쓰는 곳**: 성혼(두 사람), 이혼 수락(두 사람), 본인만 해제(본인)뿐이고 모두 라이브 캐릭터다. 오프라인 문서를 쓰지 않아 flush와 경쟁하지 않는다([`save-policy.md`](save-policy.md)).
- **`commitSpouse`**: 전투상태의 현재 체력·도력을 반영한 문서에 `spouseName`을 대입해 라이브에 등록하고 저장 표시를 한 번 한다. 되쓰지 않으면 낡은 체력이 저장된다.
- **원장**: 청혼(캐릭터 id → 상대 id)과 이혼 신청(캐릭터 id 집합)을 프로세스 메모리에 둔다. 캐릭터마다 하나씩이라 커지지 않는다. 세션이 끝나도 남고 서버를 재시작하면 사라진다. 성혼·이혼·본인 해제가 해당 사람의 기록을 모두 지운다.
- **되돌림**: 이 필드를 모르는 빌드는 strict 스키마가 문서를 거부한다. 서버를 내린 뒤 `db.characters.updateMany({}, {$unset: {spouseName: ''}})`를 실행하고 되돌린 빌드를 띄운다.

## 서버 흐름

거부는 원문 문구의 `error{rule_rejected}` 한 건이고 명령의 `id`를 `correlationId`로 반향한다. 라이브나 방이 없으면 `error{internal}`이다. 상태를 모두 확정한 뒤 송신하고, 송신 실패는 격리해 결과를 되돌리지 않는다.

### 결혼 `marriage:marry`

판정부터 두 사람의 반영까지 await가 없는 한 동기 구간이다.

1. **대상 찾기**: 라이브 전체(끊긴 뒤 연결 여유 기간 중인 사람 포함)에서 ASCII 대소문자를 접어 이름이 같은 사람을 찾는다. 본인이 아닌 일치가 하나면 그 사람, 둘 이상이면 찾지 못한 것으로 본다. 다른 일치가 없으면 본인이다. 입력란이 이름을 소문자로 바꿔 보내 `Kim`과 `kim`을 구분할 수 없고, 첫 사람을 고르면 의도하지 않은 사람의 청혼을 받아들일 수 있기 때문이다.
2. **청혼(M11)**: 원장에 적고 상대에게 `proposalReceived`, 본인에게 `proposed`.
3. **성혼(M12)**: 원장을 지우기 바로 앞에서 받는 사람의 공지 대기시간(아래 「공지 송신」)을 확인한다. 남았으면 거부하고 청혼과 배우자는 그대로다. 아니면 두 사람의 원장을 지우고 `spouseName`을 서로에게 맞춘다. 상대에게 `proposalAccepted`, 본인을 뺀 접속자 전원에게 공지 `married`를 보낸다. 본인은 응답으로 `accepted`와 `married`를 차례로 받는다.

### 이혼 `marriage:divorce`

1. **배우자 찾기**: 저장된 `spouseName`과 정확히 같은 이름의 라이브 캐릭터만 배우자다. 가시성은 보지 않는다.
2. **배우자가 접속 중**: 한 동기 구간에서 신청(V6)하거나 수락(V7)한다. 수락은 배우자를 바꾸기 바로 앞에서 공지 대기시간을 확인하고, 남았으면 거부한다. 신청과 배우자는 그대로다. 상대의 `spouseName`이 내 이름이 아니면 V4처럼 본인만 해제한다.
3. **배우자가 접속하지 않음**: `findActiveByName`으로 존재하는지 조회한다. 답이 오면 라이브를 새로 읽어 V1부터 다시 판정한다. 그 사이 배우자가 접속해 수락(V7)이 되면 대기시간도 똑같이 확인한다. 그 이름의 캐릭터가 없으면 본인만 해제(V4)하고, 있으면 거부(V5)한다. 조회하는 사이 배우자 이름이 바뀌었으면 그 답을 쓰지 않고 거부한다.
4. **조회 레인**: 조회는 캐릭터별 직렬 레인(진행 1, 대기 4)에서 돌고 결과는 `sendToCharacter`로 보낸다. 조회 중에 온 이혼은 차례를 기다렸다가 그때 상태로 판정한다. 레인에 넣기는 `ws/handlers/laneSteps.ts`의 `submitOrReject`를 쓴다.
5. **수락(V7) 송신**: 신청자에게 `divorceAccepted`, 본인을 뺀 접속자 중 잡담 듣기 거부(`noBroadcast`)가 아닌 사람에게 공지 `divorced`를 보낸다. 본인은 응답으로 `divorced` 결과를 받고, 듣기 거부가 아니면 공지도 이어서 받는다.

원본에 없는 포트 문구가 둘 있다. 대기열이 차면 `배우자를 찾고 있습니다. 잠시 후 다시 하세요.`(`rule_rejected`), 조회가 실패하면 상태를 바꾸지 않고 `이혼을 처리할 수 없습니다`(`internal`)다.

### 사랑말 `marriage:say`

본문을 `normalizeChatText`로 정리한 뒤 판정한다. 배우자가 접속해 있고 상대의 `spouseName`도 내 이름일 때만 보낸다. 아니면 S2로 거부한다. 이름은 받는 쪽 시점으로 가린다(투명하고 감지가 없으면 `null`). 끊긴 뒤 연결 여유 기간 중인 배우자에게는 송신만 사라지고 보낸 사람은 확인을 받는다.

### 등록

존재 조회를 우편 저장소(`mailStore.findActiveByName`)에서 빌려 쓴다. 우편 저장소가 없는 조립에서는 결혼 명령 셋이 모두 등록되지 않는다.

## 기혼 상태를 읽는 곳

- **결혼 전용 방어구(OMARRI)**: `toWearActor`의 `married`가 `isMarried`를 읽는다. 입을 때만 보므로 이혼해도 이미 입은 것은 벗기지 않는다([`items-equipment.md`](items-equipment.md)).
- **봐**: 자신·사람이 기혼이면 결과에 `spouse`를 싣고, 클라이언트가 첫 줄 바로 뒤에 기혼자 줄을 그린다. 몬스터에는 없다([`info-commands.md`](info-commands.md)).

## 와이어

스키마는 모두 strict다. 번호 이력은 [`protocol-history.md`](protocol-history.md)가 담당한다(PROTOCOL 75).

```text
marriage:marry    { target: string(0..CHARACTER_NAME_MAX), id? }
marriage:divorce  { id? }
marriage:say      { text: string(0..CHAT_TEXT_MAX), id? }

marriage:result   { result: { kind: 'proposed' | 'accepted' | 'divorced', name }
                    | { kind: 'proposalCancelled' | 'divorceRequested' | 'divorceCancelled' | 'spouseGone' } }
marriage:notice   { notice: { kind: 'proposalReceived' | 'proposalAccepted' | 'divorceReceived' | 'divorceAccepted', name } }
marriage:said     { direction: 'sent' | 'received', name: 이름 | null, text }
chat:notice       { notice: { kind: 'married' | 'divorced', first, second } }
info:result 봐    creature.spouse?: 이름
```

- 빈 `target`과 빈 `text`를 받는다. 결혼식장·나이·기혼 판정이 인자 없음보다 먼저다.
- 이벤트 셋은 상태 이벤트라 `correlationId`가 없다. `marriage:result`만 일시 오류 표시를 지운다. 로그의 전투 탭에는 보이지 않는다.
- 스트림 채널은 `marriage:said`가 `사랑말`(`marriage`), 나머지는 `game`이다([`social-chat-ui.md`](social-chat-ui.md)).

### 공지 송신

| kind | 순서 | 받는 사람 |
|---|---|---|
| `married` | `first` 청혼한 사람, `second` 받아들인 사람 | 접속자 전원. 잡담 듣기 거부를 보지 않는다 |
| `divorced` | `first` 받아들인 사람, `second` 신청한 사람 | 잡담 듣기 거부가 아닌 접속자 |

두 공지는 선전포고와 한 사람당 60초의 대기시간 하나를 나눠 쓴다. 받아들인 사람의 시각만 보고 적는다. 공지가 나가지 않는 청혼, 청혼 취소, 이혼 신청과 취소, 본인만의 해제(V4)는 대기시간을 보지도 시작하지도 않는다. 규칙의 본문은 [`family-guild.md`](family-guild.md) 「선전포고」의 공지의 대기시간이다.

## 문구

`n`은 이름, `m`은 `이름님` 또는 `누군가`, `t`는 본문이다. 원문 띄어쓰기를 그대로 둔다.

| 키 | 문구 | 원본 |
|---|---|---|
| `notWeddingHall` | 이곳은 결혼식장이 아닙니다. | command11.c:1130 |
| `tooYoung` | 당신은 결혼할 수 있는 나이가 아닙니다. | :1135 |
| `proposalCancelled` | 결혼 신청을 취소합니다. | :1139·:1290 |
| `alreadyMarried` | 당신은 이미 결혼했잖아요! | :1144 |
| `noTarget` | 누구와 결혼을 하시려고요? | :1149 |
| `notFound` | 그런 사람을 찾을 수가 없군요. | :1156 |
| `bothMale`·`bothFemale` | 남자끼리 결혼하시려고요? · 여자끼리 결혼하시려고요? | :1161·:1165 |
| `targetTooYoung` | 그사람은 아직 결혼할 나이가 되지 않았습니다. | :1170 |
| `targetMarried` | 그사람은 이미 결혼한 사람입니다. | :1174 |
| `proposed(n)` | 당신은 ${n}님에게 결혼을 신청하였습니다. | :1179 |
| `proposalReceived(n)` | ${n}님이 당신에게 결혼을 신청합니다. | :1188-1189 |
| `accepted(n)` | 당신은 ${n}님의 결혼신청을 받아들입니다. | :1204 |
| `proposalAccepted(n)` | ${n}님이 당신의 결혼신청을 받아들였습니다. | :1205-1206 |
| `marriedNotice(a, b)` | ### ${a}님과 ${b}님이 결혼을 하였습니다. | :1214 |
| `targetEngaged` | 그사람은 다른 사람과 결혼을 준비중입니다. | :1223 |
| `notMarried` | 당신은 결혼하지 않았습니다. | :1247·:1295 |
| `spouseAway` | 당신의 배우자는 지금 이용중이 아닙니다. | :1254 |
| `sayEmpty` | 무슨 말을 전하시려고요? | :1261 |
| `saidSent(m, t)` | 당신은 ${m}에게 "${t}"라고 이야기합니다. | :1265 |
| `saidReceived(m, t)` | ${m}이/가 당신에게 "${t}"라고 이야기합니다. | :1271 |
| `divorceCancelled` | 이혼 신청을 취소합니다. | :1299 |
| `spouseGone` | 당신의 배우자는 존재하지 않습니다. | :1309 |
| `spouseOffline` | 당신의 배우자가 현재 접속중이지 않습니다. | :1314 |
| `divorceRequested` | 당신은 당신의 배우자에게 이혼신청을 하였습니다. | :1319 |
| `divorceReceived(n)` | ${n}님이 당신에게 이혼신청을 하였습니다. | :1321-1322 |
| `divorced(n)` | 당신은 ${n}님의 이혼신청을 받아들입니다. | :1326 |
| `divorceAccepted(n)` | ${n}님이 당신의 이혼신청을 받아들였습니다. | :1327-1328 |
| `divorcedNotice(a, b)` | ### ${a}님과 ${b}님이 이혼을 하였습니다. | :1335-1336 |
| `spouseLine(p, n)` | ${p}는 ${n}님과 결혼한 기혼자입니다. | command2.c:179·:241 |

## 입력란 해석

| 입력 | 결과 |
|---|---|
| `<이름> 결혼` | `marriage:marry{target}`. 첫 인자만 읽고 서수는 보지 않는다 |
| `결혼` | `marriage:marry{target: ''}` |
| `이혼` | `marriage:divorce`. 인자는 보지 않는다 |
| `<말> 사랑말` | `marriage:say{text}`. 동사 앞 원문을 보내고 빈 본문도 보낸다 |
| `CHARACTER_NAME_MAX`를 넘는 결혼 대상 | 로컬 거부 `그런 사람을 찾을 수가 없군요.` |
| `CHAT_TEXT_MAX`를 넘는 사랑말 | 로컬 거부 `너무 깁니다.` |

## 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 청혼·이혼 신청 수명 | 저장 플래그라 재부팅에도 남는다 | 재접속에는 남고 서버 재시작에 사라진다 |
| 배우자 저장 | 키워드 칸 `key[2]`에 `"m"+이름`, 이혼 뒤에도 남는다 | `spouseName`, 이혼하면 `null` |
| 결혼 대상 이름 | `strcmp`로 정확히 비교 | ASCII 대소문자를 접어 찾고, 겹치면 거부한다 |
| 어긋난 배우자와의 이혼 | 신청만 오가고 풀 수 없다 | 본인만 해제한다 |
| 어긋난 배우자에게 사랑말 | 전달한다 | `spouseAway`로 거부한다 |
| 사랑말 발신 확인 | PLECHO면 반향, 아니면 전달 확인 | 반향으로 고정 |
| 사랑말 길이 | 255바이트 절단 | 상한을 넘으면 로컬 거부 |
| 공지의 본인 몫 | 전체 방송에 포함 | 응답에 실어 결과 뒤에 받는다 |
| 공지의 되풀이 | 제한 없음 | 한 사람당 60초에 한 번. 선전포고의 공지와 함께 센다 |
| 끊긴 배우자 | 접속 목록에서 찾는다 | 연결 여유 기간 중인 사람도 찾고 송신은 사라진다 |
| 색과 끝 줄바꿈 | 청록·파랑, 수락 문구 뒤 빈 줄 | 옮기지 않는다 |

## 알려진 한계

- **대소문자만 다른 이름**: 이름 유일성 제약이 생기기 전에 만든 캐릭터에는 `Kim`과 `kim`이 함께 있을 수 있다. 새로는 생기지 않는다. 남은 겹침은 `ops:names check`로 찾는다([`account-character.md`](account-character.md)).
  - 둘이 함께 접속해 있으면 제3자가 어느 쪽도 결혼 대상으로 지목할 수 없다. 한쪽이 DM 투명이어도 같다. 일부러 이름을 겹쳐 남의 결혼을 방해할 수 있다.
  - `Kim`이 접속하지 않았고 `kim`이 내게 청혼해 둔 상태에서 `Kim 결혼`을 입력하면 `kim`과 성혼한다.
  - 배우자가 삭제됐는데 대소문자만 다른 이름이 살아 있으면 존재한다고 보아, 해제(V4) 대신 거부(V5)한다. 존재 조회가 이름의 대소문자 후보를 함께 찾기 때문이다.
- **두 문서 저장**: 두 사람의 문서는 따로 flush된다. 한쪽만 저장된 채 서버가 죽으면 배우자가 어긋난다. 이혼은 본인만 해제해 이 상태를 풀고, 사랑말은 거부한다.
- **반복 통지**: 청혼이나 이혼 신청을 넣고 취소하기를 반복하면 상대 한 사람에게 통지가 그만큼 간다. 이 통지에는 프레임 유량 제한만 걸린다. 모두에게 가는 성혼과 이혼 공지는 대기시간이 제한한다.

## 범위 밖

- 초대(`invite`), 개인 집의 집 번호·초대 명단·접속 재배치와 사유지 게이트. [`private-house.md`](private-house.md)가 다룬다.
- 천리안의 기혼자 사생활 거부(`magic7.c:361-364`). 천리안이 없다. 이식할 때 `isMarried`를 쓴다.
- DM 상태 표시, 운영자 도청, 캐릭터 삭제 때 배우자 쪽 정리(남은 배우자는 V4로 푼다).
- 감정표현 `청혼`은 결혼과 관계없는 감정표현이다([`social-chat.md`](social-chat.md)).

## 스펙과 달라진 점

토픽 스펙은 git 이력에 있다. C는 계획에서, R은 구현과 리뷰에서 바꾼 것이다.

| # | 스펙 | 바꾼 것 | 사유 |
|---|---|---|---|
| C1 | §3.9 테스트 수정 예외에 `streamChannel.test.ts` 채널 목록만 있다 | `ChannelFilter.test.tsx`·`App.channelFilter.test.tsx`·`packages/client/e2e/channelFilter.spec.ts`도 고친다 | 채널이 9 → 10이 되어 체크박스 수·라벨 정확 일치 단언이 깨진다 |
| C2 | `streamChannel.ts`·`social-chat-ui.md`는 추가만 적었다 | `streamChannel.ts` 1행 머리 주석의 "9개"와 `social-chat-ui.md` :15·:30·:88의 채널 수를 고친다 | 채널 수를 적은 문장이 틀린 값이 된다 |
| C3 | `commandRegistryDeps.ts` B + 3, `marriage:` 1줄 | B + 6, `marriage:` 블록 5줄 + import 1줄 | 한 줄로 쓰면 104자라 printWidth 100을 넘는다. `group:` 블록과 같은 prettier 형태다 |
| C4 | `gtalk` 분기 :178 | :180 | 실측 |
| C5 | `interpretCommandLine.property.test.ts`가 예외 목록에 없다 | 3줄 삽입(삭제 0) | 로컬 거부 문구 허용 집합에 `MARRIAGE_LOCAL_REJECT`가 없으면 긴 `결혼`·`사랑말` 줄에서 실패한다 |
| C6 | `version.test.ts` "숫자만" | 이름·단언 2줄을 함께 고친다(기대 삭제 2) | 테스트 이름에도 번호가 있다 |
| C7 | `info-commands.md` 1줄 추가 | 추가 1 + :368 결정 행 수정 | 그 행이 "PMARRI 문구 없음 … 결혼 상태는 없다"라 틀린 문장이 된다 |
| C8 | `social-chat.md` kind 표 두 행 | 추가 2 + :14·:102·:184 문장 수정 | :102는 잡담듣기 거부를 따르는 공지 목록, :14·:184는 결혼·이혼 공지를 후속·범위 밖으로 적었다 |
| C9 | `spouse`가 `characterName` | `marriageEvents.ts`가 이름 스키마 `marriageNameSchema`를 내보내고 `infoEvents.ts`가 import한다 | 금지 문자 refine까지 같은 규칙을 쓰면서 B + 3을 지킨다. `chatEvents.ts`의 이름 함수는 비공개다 |
| C10 | V4 조회 뒤 "존재함/없음 입력으로만 쓴다" | 조회한 이름과 재판정 때의 `spouseName`이 다르면 "존재함"으로 보고 V5 거부한다 | 다른 이름의 조회 결과로 해제하면 살아 있는 배우자와의 결혼이 풀린다 |
| R1 | 배우자를 `findWhoTarget`(대소문자 무시)으로 찾는다 | 저장된 이름과 정확히 같은 사람만 배우자로 본다 | `Kim`과 `kim`이 함께 있을 수 있어 접으면 남에게 닿는다 |
| R2 | 이혼 조회 결과를 핸들러가 돌려준다 | `sendToCharacter`로 보내고 캐릭터별 레인으로 줄을 세운다. 포트 문구 둘을 더한다 | 라우터의 핸들러가 동기다. 조회가 쌓이지 않게 한다 |
| R3 | 결혼 대상은 대소문자를 접은 첫 일치다 | 다른 사람이 둘 이상 일치하면 찾지 못한 것으로 본다 | 의도하지 않은 사람의 청혼을 받아들이는 것을 막는다 |
| R4 | 사랑말은 배우자가 접속해 있으면 보낸다 | 상대의 `spouseName`도 내 이름이어야 보낸다 | 한쪽만 저장된 상태에서 이미 배우자가 아닌 사람에게 가는 것을 막는다 |

## Decisions

| Decision | Rationale |
|---|---|
| 저장 스키마: 캐릭터 선택 필드 `spouseName` 하나. 기혼은 문자열인지로 판정한다 | 착용 게이트와 봐가 라이브 캐릭터에서 바로 읽는다. 쓰는 곳이 모두 라이브라 flush 경쟁이 없다. 이름은 유일하고 바뀌지 않아 id를 따로 둘 필요가 없다 |
| 청혼·이혼 신청: 저장하지 않고 메모리 원장에 둔다 | 읽는 곳이 결혼·이혼 명령뿐이다. 재시작으로 사라져도 다시 신청하면 된다 |
| 판정 순서·문구: 원본 그대로. 나이는 누적 접속 시간으로 계산하고 면제가 없다 | 원본 결혼에 class 면제가 없다. 줄 번호 대조 표로 고정한다 |
| 성혼 원자성: 한 동기 구간이고 레인이 없다 | await가 없으면 경쟁이 없다 |
| 결혼 대상 찾기: 접은 이름이 겹치면 찾지 못한 것으로 본다. 본인은 겹침으로 세지 않는다 | 이혼에는 상대 동의가 필요해 잘못된 성혼을 되돌리기 어렵다. 본인은 늘 접속해 있어 세면 `Kim`과 `kim`이 서로 결혼할 수 없다 |
| 배우자 찾기: 저장된 이름과 정확히 같은 사람만 배우자다 | 접으면 `Kim`의 배우자가 남인 `kim`에게 닿아 사랑말이 새거나 결혼이 풀린다 |
| 오프라인 배우자와의 이혼: 거부한다. 삭제됐거나 어긋난 경우만 본인을 해제한다 | 원본도 오프라인 배우자를 바꾸지 않는다. 본인 쓰기만으로 풀 수 없던 상태를 푼다 |
| 조회 뒤 재판정: 조회한 이름이 지금 배우자와 다르면 존재한다고 본다 | 다른 이름의 답으로 해제하면 살아 있는 배우자와의 결혼이 풀린다 |
| 이혼 조회 레인: 캐릭터별로 진행 1, 대기 4 | 이혼을 연달아 보내도 저장소 조회가 쌓이지 않는다 |
| 사랑말 필터: 침묵과 듣기 거부를 보지 않되 서로 배우자일 때만 보낸다 | 배우자 전용 통로라 원본에 검사가 없다. 받는 쪽에 거부 수단이 없으므로 배우자가 아닌 사람에게는 보내지 않는다 |
| 이름 조회 출처: 우편 저장소의 `findActiveByName`을 좁혀 쓴다 | 같은 조회가 이미 있어 새 조립 필드가 필요 없다 |
| 공지 필터: 성혼은 필터가 없고 이혼은 잡담 듣기 거부를 따른다 | 원본이 `broadcast_all`과 `broadcast`로 나눠 쓴다 |
| 공지 대기시간: 성혼과 이혼 성립에만 건다. 청혼과 이혼 신청의 개인 통지에는 걸지 않는다 (#411) | 막으려는 것은 접속자 모두에게 가는 공지의 되풀이다. 개인 통지는 상대 한 사람에게만 간다 |
| 봐 기혼자 줄: 선택 키 `spouse` | 미혼과 몬스터의 와이어가 바뀌지 않는다 |
| 와이어 등록: 명령과 이벤트를 묶음 튜플로 내보내 한 줄로 펼친다 | `commands.ts`·`events.ts`가 800줄 상한에 가깝다 |
| 채널: 사랑말을 따로 둔다 | 이야기와 묶으면 한쪽만 끌 수 없다 |
| 초대·개인 집을 결혼과 나눈다 | 초대는 기혼 여부가 아니라 운영자가 준 집 번호로만 동작한다 |

## 테스트

- 판정·원장: `marriage/marriageRules.test.ts`(원본 줄 번호 대조 표)·`.property.test.ts`, `marriageLedger.test.ts`
- 핸들러: `ws/handlers/marriageMarry.test.ts`·`marriageDivorce.test.ts`·`marriageSay.test.ts`·`marriageSpouse.test.ts`·`marriageCommit.test.ts`
- 순서: `ws/handlers/marriageSequence.property.test.ts`(모델과 비교하는 명령·접속 순서)
- 조립: `ws/marriageDeps.test.ts`·`router.marriage.test.ts`, `ws/worldNoticeSharing.test.ts`(선전포고와 나눠 쓰는 대기시간)
- 실소켓·Mongo 통합: `ws/marriageLiveWorld.integration.test.ts`, `ws/marriageDivorceGone.integration.test.ts`
- 소비처: `items/wearActor.test.ts`·`equip.wear.test.ts`, `ws/handlers/infoLook.marriage.test.ts`
- 와이어: `protocol/marriageCommands.test.ts`·`marriageEvents.test.ts`·`marriageWire.test.ts`·`marriageText.test.ts`, `schema/character.spouseName.test.ts`
- 클라이언트: `interpretMarriageCommand.test.ts`·`.property.test.ts`, `describeMarriageEvent.test.ts`, `describeLookEvent.marriage.test.ts`, `describeSocialEvent.marriage.test.ts`, `streamChannel.marriage.test.ts`
