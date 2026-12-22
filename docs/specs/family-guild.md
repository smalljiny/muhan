# 패거리 — 가입·허가·탈퇴·추방·조회, 패거리말·공지와 운영 명령 (family-guild)

입력란 `패거리가입`·`가입허가`·`패거리탈퇴`·`패거리추방`·`패거리누구`·`패거리원`·`모든패거리`를 원본(`legacy/muhan/src/command11.c:494-867`, `command12.c:151-335`)의 판정 순서와 문구대로 처리하는 기준 문서(#37 토픽 4). `패거리말`·`]`(`command11.c:729-771`)과 `패거리공지`(`post.c:287-393`), 접속 때 보이는 패거리 공지(`player.c:234-241`)도 다룬다. 패거리를 만들고 두목을 정하는 운영 명령 `ops:family`, 접속 때 하는 소속 정리(`player.c:69-82`), 누구 목록의 패거리 이름(`command5.c:470-478`)도 다룬다.

## 개요

| 구성 요소 | 위치 |
|---|---|
| 원문 문구 `FAMILY_TEXT`, 상수, 이름 스키마 `familyNameSchema` | `packages/shared/src/protocol/familyText.ts` |
| 와이어 명령 묶음 `FAMILY_COMMAND_SCHEMAS` | `packages/shared/src/protocol/familyCommands.ts` |
| 와이어 이벤트 묶음 `FAMILY_EVENT_SCHEMAS` | `packages/shared/src/protocol/familyEvents.ts` |
| 전 서버 공지 kind `familyJoined`·`familyLeft` | `packages/shared/src/protocol/chatEvents.ts` |
| 컬렉션 `families`·`familyMembers`·`familyNews`의 저장소 `FamilyRepository` | `packages/server/src/repo/familyRepository.ts` |
| 저장소 계약 `FamilyStore`(패거리 저장소 + 캐릭터 조회 + 표 캐시) | `packages/server/src/family/familyStore.ts` |
| 표 캐시 `FamilyDirectory` | `packages/server/src/family/familyDirectory.ts` |
| 순수 판정 `judge*`, 금액 계산 `settleSubsidy`·`settleLeaveFee` | `packages/server/src/family/familyRules.ts` |
| 패거리말·공지 판정 `judgeFamilySay`·`judgeNews`·`judgeNewsWrite`, 송출 정규화 `toNewsView` | `packages/server/src/family/familyTalkNewsRules.ts` |
| 소속 정리 판정 `reconcileFamily`·`familyStanding` | `packages/server/src/family/familyReconcile.ts` |
| 핸들러 | `packages/server/src/ws/handlers/familyJoin.ts`·`familyLeave.ts`·`familyInfo.ts`·`familyTalk.ts`·`familyNews.ts` |
| 정리와 거울 갱신 `reconcileActor`, 레인 실행과 송신 `submitFamily` | 같은 폴더의 `familyActor.ts`·`familyCommand.ts` |
| 의존 조립 `assembleFamilyDeps`, 등록 `registerFamilyHandlers` | `packages/server/src/ws/familyDeps.ts`·`familyRegistration.ts` |
| 접속 정리와 접속 공지 `withFamilyEntry` | `packages/server/src/ws/familyEntryWiring.ts` |
| 운영 CLI 본체와 진입점 | `packages/server/src/ops/familyCli.ts`·`familyMain.ts` |
| 입력란 해석 `interpretFamilyCommand`·`interpretFamilySay`·`FAMILY_LOCAL_REJECT` | `packages/client/src/commandLine/interpretFamilyCommand.ts` |
| 대화 단계 `familyComposerBranch`, 공지 쓰기 단계 `familyNewsStep` | `packages/client/src/commandLine/composerFamily.ts`·`composerFamilyNews.ts` |
| 표시 문구 `describeFamilyEvent` | `packages/client/src/components/describeFamilyEvent.ts` |

운영자가 `ops:family`로 패거리를 만들고 두목을 정한다. 플레이어는 가입을 신청하고, 두목이 접속해 있는 신청자를 허가하면 패거리원이 된다. 게임 안에는 패거리를 만들거나 두목을 바꾸는 명령이 없다(원본도 같다).

## 원본 판정 표

위에서부터 처음 걸리는 줄에서 끝난다. PFAMIL은 패거리원, PRDFML은 신청자, PFMBOS는 두목이다. 문구의 빈칸과 띄어쓰기까지 원문 그대로이며 단일 출처는 `FAMILY_TEXT`다.

### 패거리가입 — `family`·`add_family`(command11.c:494-583)

| # | 줄 | 판정 | 문구 |
|---|---|---|---|
| J1 | :505-509 | 이미 패거리원 | 당신은 이미 패거리에 가입이 되어있습니다. |
| J2 | :511-515 | 이미 신청자 | 당신은 이미 가입신청을 해두고 있습니다. |
| J3 | :536-544 | 목록과 질문 | `다음과 같은 패거리가 있습니다.`와 이름·두목 표(각 `%-20s`), `당신은 어떤 패거리에 가입을 원하십니까? ` / `패거리의 이름을 입력해 주십시요.  ` |
| J4 | :546-551 | 해체한 패거리 | 해체된 패거리입니다. |
| J5 | :552-557 | 두목이 접속해 있지 않음(가시성은 보지 않는다) | 패거리의 두목인 `<두목>`님이 현재 이용중이 아닙니다. |
| J6 | :559-561 | 확인 질문 | `<패거리>`에 가입을 하시겠습니까? (예/아니오) |
| J7 | :563-566 | 이름이 완전히 같은 패거리가 없음 | 잘못된 선택입니다. |
| J8 | :568-573 | 답이 `예`가 아님 | 가입 신청을 취소합니다. |
| J9 | :575-580 | 신청 | 두목 `>>> <이름>님이 당신의 패거리에 가입하기를 원합니다.`, 본인 `가입 신청을 하였습니다. ` / `패거리 두목의 허가를 기다리십시요.` |

### 가입허가 — `boss_family`(command11.c:585-648)

| # | 줄 | 판정 | 문구 |
|---|---|---|---|
| A1 | :602-605 | 두목이 아님 | 패거리의 두목만이 가능합니다. |
| A2 | :606-609 | 대상 없음 | 누구의 가입을 허가 하시겠습니까? |
| A3 | :614-619 | 대상이 접속해 있지 않거나 보이지 않음(사용자검색과 같은 가시성) | 현재 이용중이 아닙니다. |
| A4 | :621-626 | 내 패거리의 신청자가 아님 | 당신의 패거리에 가입신청을 한 사람이 아닙니다. |
| A5 | :628-633 | 두목 소지금 < 가입보조금 | 당신의 자금사정으로는 패거리원을 받을수 없습니다. |
| A6 | :635-647 | 허가 | 두목 `<이름>님의 패거리 가입을 허가하였습니다.` / `<이름>님에게 가입축하금을 지급하였습니다.`, 전 서버 `### <이름>님이 <패거리>에 가입을 하였습니다.`, 대상 `당신은 당신의 패거리로부터 가입축하금을 받았습니다.` / `당신은 이제 <소지금>냥을 갖고 있습니다.` |

### 패거리탈퇴 — `out_family`·`exit_family`(command11.c:650-727)

| # | 줄 | 판정 | 문구 |
|---|---|---|---|
| L1 | :680-684 | 두목 | 패거리의 두목은 탈퇴를 할수 없습니다. |
| L2 | :685-691 | 신청자 — 묻지 않고 신청을 취소한다 | 패거리 가입신청을 취소합니다. |
| L3 | :692-696 | 소속 없음 | 당신은 어떤 패거리에도 가입이 되어 있지 않습니다. |
| L4 | :699-701 | 확인 질문 | 당신은 지금 현재의 패거리를 탈퇴하실 생각입니까? (예/아니오) |
| L5 | :703-707 | 답이 `예`가 아님 | 패거리를 탈퇴하지 않았습니다. |
| L6 | :709-714 | 소지금 < 탈퇴비 | 당신이 가진 돈으로는 패거리탈퇴비를 낼수 없습니다. / 패거리를 탈퇴하지 않았습니다. |
| L7 | :715-724 | 탈퇴 | 본인 `당신은 패거리에서 탈퇴를 하였습니다.` / `당신은 이제 <소지금>냥을 갖고 있습니다.`, 전 서버 `### <이름>님이 <패거리>에서 탈퇴를 하였습니다.` |

### 패거리추방 — `fm_out`(command12.c:151-235)

| # | 줄 | 판정 | 문구 |
|---|---|---|---|
| X1 | :169-172 | 두목이 아님 | 패거리의 두목만이 사용가능한 명령입니다. |
| X2 | :173-176 | 대상 없음 | 누구를 패거리에서 쫓아내시려고요? |
| X3 | :177-182 | 자기 자신 | 자기 자신을 추방하려고요? |
| X4 | :183-192 | 접속자에도 저장된 캐릭터에도 없음 | 그런 사용자는 없습니다. |
| X5·X6 | :193-231 | 내 패거리원이 아님(신청자 포함) | 그 사람은 당신의 패거리원이 아닙니다. |
| X5·X6 | :193-231 | 추방 | 두목 `<이름>님을 패거리에서 추방하였습니다.`, 접속 중인 대상 `당신은 패거리에서 추방되었습니다.` |

전 서버 공지가 없다.

### 조회 — `family_who`(command11.c:773-845)·`family_member`(command12.c:301-335)·`list_family`(command11.c:847-867)

| # | 판정 | 문구·형식 |
|---|---|---|
| W1 | 본인이 실명(맨 먼저) | 당신은 눈이 멀어 있습니다! |
| W2 | 인자가 정확히 하나면 그 사람 | 보이지 않으면 `현재 이용중이 아닙니다.`, 소속이 없으면 `<이름>님은 어떤 패거리에도 소속되어 있지 않습니다.`, 신청 중이면 `<이름>님은 [<패거리>] 패거리에 가입을 신청중입니다.`, 패거리원이면 `<이름>님은 [<패거리>] 패거리에 속해있습니다.` |
| W3 | 본인 소속·신청 없음 | 당신은 어떤 패거리에도 소속되어 있지 않습니다. |
| W4·W5 | 같은 패거리의 접속자 | 머리줄, 세 명마다 줄바꿈한 이름(`%-14s`, 신청자는 앞에 `(-)`), `총 <n>명의 패거리원들이 이용중입니다.` 투명한 사람도 나오고 연결이 끊긴 사람은 뺀다 |
| M1 | 패거리원이 아님(신청자 포함) | 당신은 패거리에 가입되어 있지 않습니다. |
| M2 | 명부 전체 | 가입 순서, 접속하지 않은 사람 포함. `[<직업 앞 4바이트>]  <이름 %-15s>`, 세 명마다 줄바꿈, `총 <n>명의 사람들이 가입되어 있습니다.` |
| F1 | 모든패거리 — 자격을 보지 않는다 | 이름·두목 표(각 `%-14s`). 해체한 패거리는 두목 칸이 `*해체*`이고 개수에도 들어간다 |

폭은 모두 EUC-KR 바이트로 잰다. 한글이 자르는 자리에 걸리면 그 글자를 통째로 빼고 공백으로 채운다.

### 패거리말 — `family_talk`(command11.c:729-771)

번호는 위 조회 표의 W와 별개다.

| # | 줄 | 판정 | 문구 |
|---|---|---|---|
| W1 | :743-746 | 패거리원이 아님(신청자 포함) | 당신은 패거리에 속해있지 않습니다. |
| W2 | :747-750 | 침묵(PSILNC) | 입이 막혀 말이 나오질 않습니다. |
| W3 | :752-758 | 본문이 빔 | 패거리원들에게 무슨 말을 하시려고요? |
| W4 | :760-767 | 접속 중인 같은 패거리원 전원(화자 포함) | `<이름>>>> <본문>` |
| W5 | :768-769 | 운영자 도청 | 옮기지 않았다 |

이야기 듣기 거부, 듣기거부 목록, 실명, 방 위치를 보지 않고 은신도 풀지 않는다. 투명한 화자의 이름도 가리지 않는다. 그룹말과 다르다.

### 패거리공지 — `family_news`(post.c:287-347)·`newsedit`(post.c:353-393)

| # | 줄 | 판정 | 문구 |
|---|---|---|---|
| N1 | :299-302 | 패거리원이 아님(신청자 포함) | 당신은 패거리에 가입되어 있지 않습니다. |
| N2 | :313-323 | 인자 하나, 첫 글자 `a` — 줄 입력을 시작한다. 두목인지 보지 않는다 | `패거리 공지:` / `->` |
| N3 | :324-328 | 인자 하나, 첫 글자 `d`, 두목이 아님 | 삭제는 두목만 가능합니다. |
| N4 | :329-331 | 인자 하나, 첫 글자 `d`, 두목. 공지가 없어도 같다 | 공지 내용을 지웠습니다. |
| N5 | :333-336 | 인자 하나, 그 밖의 글자 | 잘못된 옵션입니다. |
| N6 | :339-341 | 인자가 없거나 둘 이상, 공지 있음 | 머리줄 `=== 패거리 공지 ===`(앞 공백 22칸), 빈 줄, 공지 줄 |
| N7 | :342-344 | 인자가 없거나 둘 이상, 공지 없음 | 패거리의 공지사항이 없습니다. |
| N8 | :362-366 | 입력 줄의 첫 글자가 `.` | 공지를 남겼습니다. |
| N9 | :368-392 | 그 밖의 줄 — 79바이트로 잘라 끝에 붙인다. 빈 줄도 붙는다 | `->` |

패거리원이면 누구나 쓰고, 지우기만 두목이 한다. 쓴 사람과 시각은 남지 않는다.

## 저장

```text
families      { _id: int(1..15), name, bossName, subsidyUnits: int(0..10_000), dissolved: boolean,
                createdAt: Date, updatedAt: Date }        인덱스 { name: 1 } unique
familyMembers { _id: 캐릭터 _id, familyId: int(1..15), status: 'member' | 'applicant', since: Date }
                                                          인덱스 { familyId: 1, since: 1 }
familyNews    { _id: int(1..15) 패거리 번호, lines: string[], updatedAt: Date }   추가 인덱스 없음
```

- **소속의 기준은 `familyMembers`다.** 캐릭터 문서의 `family: { id }`는 PvP·이동 게이트·귀환·누구 목록이 동기로 읽는 사본(거울)이다. 서버만, 접속 중인 캐릭터에만 고친다. 운영 CLI와 접속하지 않은 사람의 추방은 캐릭터 문서를 쓰지 않는다.
- 한 캐릭터는 행이 하나라 많아야 한 패거리에 속하거나 신청한다. 신청은 거울을 켜지 않는다.
- 명부 순서는 `since`다. 이름과 직업은 읽을 때마다 캐릭터 문서에서 가져오므로 직업전환 뒤 따로 갱신할 것이 없다. 삭제된 캐릭터는 명부에서 뺀다.
- 가입보조금은 `subsidyUnits × 10,000`냥이고 탈퇴비는 그 두 배다. 보조금은 두목이 새 패거리원에게 주고, 탈퇴비는 아무에게도 가지 않고 사라진다.
- 번호 1~15는 귀환 방 `3300 + 번호`, 게시판 type `100 + 번호`와 맞물린다. 0은 무소속이다.
- 이름은 14바이트(EUC-KR) 이하이고 공백·금지 문자와 `*해체*`를 쓸 수 없다.
- 소속 행 쓰기는 모두 조건부다. `insertApplicant`·`cancelApplication`·`promoteApplicant`·`removeMember`와 되돌리기용 `demoteMember`·`restoreMember`가 기대한 패거리와 상태일 때만 성공한다.
- **공지**는 패거리마다 문서 하나이고 줄 배열이다. 한 줄은 79바이트(`FAMILY_NEWS_LINE_MAX_BYTES`), 한 번에 40줄(`FAMILY_NEWS_WRITE_MAX_LINES`), 모두 100줄(`FAMILY_NEWS_MAX_LINES`)까지다. 문서가 없거나 배열이 비면 공지가 없는 것이다.
- `appendNews`는 빈 문서를 먼저 보장한 뒤 상한 조건과 덧붙이기를 갱신 하나로 한다. 동시에 써도 100줄을 넘지 않고, 넘칠 쓰기는 일부도 붙지 않는다. 동시에 처음 쓸 때 나는 중복 키 오류(11000)는 상대가 빈 문서를 만든 것이라 삼키고 덧붙인다.
- 해체(`dissolveFamily`)는 소속 행을 지운 뒤 공지도 지운다. 번호를 다시 써도 새 패거리가 옛 공지를 물려받지 않는다.
- 공지 저장은 줄 수와 바이트 폭만 확인한다. 금지 문자는 우편처럼 보낼 때 `toNewsView`가 지운다([`mail.md`](mail.md)).
- 되돌릴 때 `familyNews`는 남겨도 된다. 옛 빌드는 읽지 않는다. 지우려면 `db.familyNews.drop()`을 쓴다.

**표 캐시** `FamilyDirectory`는 누구 목록이 이름을 동기로 읽는 데만 쓴다. 부팅 때와 60초마다, 그리고 패거리 명령이 `families`를 읽을 때 갱신한다. 명령의 판정은 캐시를 쓰지 않고 매번 DB를 읽는다.

## 소속 정리

`reconcileActor`가 소속 행과 패거리 문서를 읽어 거울을 맞춘다.

| 소속 행 | 패거리 | 거울 | 행 |
|---|---|---|---|
| `member` | 있음 | `{ id }` | 그대로 |
| `applicant` | 있음 | `null` | 그대로 |
| 어느 쪽이든 | 해체했거나 문서 없음 | `null` | 지운다 |
| 없음 | — | `null` | — |

- **때**: 새 접속(`withFamilyEntry`, 연결이 끊겼다 돌아온 재연결은 제외), 그리고 본인 소속을 보는 패거리 명령의 시작. `family:list`, 대상을 지정한 `family:who`, `family:say`는 정리하지 않는다.
- **두목** = 패거리원이고 `bossName`이 자기 이름과 완전히 같은 사람. 저장하지 않고 매번 계산한다.
- 읽는 동안 다른 흐름이 거울을 바꿨으면 다시 읽는다. 정리가 거울을 바꿨을 때도 한 번 더 읽어 확인한다. 꺼진 거울의 추방·허가 되돌리기와 켜진 거울의 탈퇴 되돌리기는 거울에 흔적을 남기지 않아서다. 읽는 동안 나갔거나 다시 접속했으면 적용하지 않는다.
- 패거리귀환(`familyRecall`)은 원본처럼 건드리지 않는다.

## 서버 흐름

`family:say`를 뺀 모든 명령은 행위자의 거울 번호를 키로 하는 직렬 레인(진행 1, 대기 4)에서 돈다. 소속이 없으면 키가 `'0'`이다. 레인이 차면 `error{rule_rejected}`로 `패거리 일을 보고 있습니다. 잠시 후 다시 하세요.`를, 저장소 오류면 `error{internal}`로 `패거리 일을 처리할 수 없습니다`를 보낸다. 거부는 원문 문구를 실은 `error{rule_rejected}` 한 건이다. 은신을 풀지 않는다.

| 명령 | 흐름 |
|---|---|
| `family:joinOpen` | 정리 → J1·J2 → 전체 목록과 두목 접속 여부를 `family:composing{step:'join'}`으로 |
| `family:apply{name}` | 정리 → J1·J2·J7·J4·J5를 다시 본다 → 신청 행 쓰기(이미 행이 있으면 J2) → 두목 `applicationReceived`, 본인 `applied` |
| `family:approve{target}` | 정리 → 이름이 대소문자를 무시하고 같은 접속자 가운데 내 패거리의 신청자를 고른다(둘 이상이면 A3) → A1~A5 → 신청 행을 `member`로 올림 → 두 사람과 소지금을 다시 읽어 금화 이동과 거울 켜기 → 알림 |
| `family:leaveOpen` | 정리 → L1~L3 → `family:composing{step:'leave'}` |
| `family:leave` | 정리 → L1~L3·L6 → 소속 행 삭제 → 소지금을 다시 읽어 탈퇴비 빼기와 거울 끄기 → 알림 |
| `family:expel{target}` | 정리 → 명부에서 이름이 대소문자를 무시하고 같은 패거리원을 고른다(둘 이상이면 X4, 없으면 접속자·저장된 캐릭터를 찾아 X4·X5를 가른다) → X1~X6 → 소속 행 삭제 → 접속 중이면 거울 끄기 → 알림. 두목이 아니면 대상을 읽지 않는다 |
| `family:who{target?}` | W1~W5. 대상은 읽기만 하고 정리하지 않는다 |
| `family:members`·`family:list` | M1·M2, F1 |
| `family:say{text}` | 거울로 W1 → W2 → W3 → 거울 번호가 같은 접속자에게 `family:said`. 화자는 같은 이벤트를 응답으로 한 번 받는다 |
| `family:news{action}` | 정리 → N1 → `write`면 `family:composing{step:'news'}` / `delete`면 N3 → 지우기 → `newsDeleted` / `invalid`면 N5 / `read`면 `family:newsShown` 또는 N7 |
| `family:newsWrite{lines}` | 정리 → N1 → 줄이 없으면 저장하지 않고 `newsWritten` → 덧붙이기 → 상한을 넘으면 `newsFull` 거부, 아니면 `newsWritten` |

- **다시 판정과 되돌리기**: 허가와 탈퇴는 소속 행을 먼저 쓴 뒤 한 동기 구간에서 접속 상태와 소지금을 다시 본다. 어긋나면 행을 원래 시각으로 되돌리고 거부한다. 되돌리지 못하면 원래 행을 오류 로그에 남긴다.
- **알림 순서**: 허가는 두목 → 전 서버 → 대상, 추방은 두목 → 대상이다. 금화가 바뀐 사람에게는 `character:stats`를 덧붙인다.
- **공지**: 가입·탈퇴는 `chat:notice{familyJoined | familyLeft}`로 본인과 잡담듣기 거부자를 포함한 전원에게 간다(원본 `broadcast_all`).
- **저장**: 바뀐 캐릭터를 dirty로 마킹한다. 허가는 금화를 받는 쪽을 먼저, 두목을 뒤에 마킹한다([`save-policy.md`](save-policy.md)).
- **패거리말은 동기다.** 레인과 DB를 쓰지 않아 대화가 두목의 허가·추방을 밀어내지 않는다. 접속 중인 사람의 추방·탈퇴는 거울을 바로 끄므로 그 뒤의 말은 가지 않는다(접속 정리가 끝나기 전의 예외는 알려진 차이와 한계에 있다). 한 명의 송신이 실패해도 다음 사람에게 보낸다.
- **공지 쓰기**는 시작했을 때의 판정을 믿지 않고 확정 때 N1을 다시 본다. 쓰는 사이 추방됐으면 거부한다. 저장소 오류 로그에 공지 본문을 싣지 않는다.
- **접속 공지**: 새 접속의 소속 정리 결과가 패거리원이고 공지가 있으면 `family:newsShown`을 한 번 보낸다. 재연결에는 보내지 않는다. 보내기 직전에 같은 접속인지, 접속 중인지, 거울 번호가 읽은 번호와 같은지 확인해 읽는 사이 떠난 사람에게 옛 공지가 가지 않는다. 배치는 기다리지 않으므로 메모·편지 알림과의 순서는 보장하지 않는다. 실패는 `접속 패거리 공지 실패`로 기록만 한다.
- `familyStore`가 없으면 명령을 등록하지 않고 접속 정리도 붙이지 않는다.

## 와이어

모두 strict 스키마다. 번호 이력은 [`transport-protocol.md`](transport-protocol.md)에 있다(v76, 패거리말·공지는 v78).

```text
family:joinOpen   { id? }
family:apply      { name, id? }
family:approve    { target: string(0..40), id? }     // 빈 문자열 허용 — A1이 A2보다 먼저다
family:leaveOpen  { id? }
family:leave      { id? }
family:expel      { target: string(0..40), id? }     // 빈 문자열 허용 — X1이 X2보다 먼저다
family:who        { target?: string(1..40), id? }
family:members    { id? }
family:list       { id? }
family:say        { text: string(0..CHAT_TEXT_MAX), id? }                // 빈 문자열 허용 — W1·W2가 W3보다 먼저다
family:news       { action: 'read' | 'write' | 'delete' | 'invalid', id? }  // invalid 허용 — N1이 N5보다 먼저다
family:newsWrite  { lines: newsLine[0..40], id? }

family:composing  { step: 'join', families: { name, boss: string | null, bossOnline }[] } | { step: 'leave' }
                    | { step: 'news' }
family:result     { result: { kind: 'applied', family } | { kind: 'applicationCancelled' }
                    | { kind: 'approved', name } | { kind: 'left', gold } | { kind: 'expelled', name }
                    | { kind: 'newsWritten' } | { kind: 'newsDeleted' } }
family:notice     { notice: { kind: 'applicationReceived', name } | { kind: 'joinApproved', gold }
                    | { kind: 'expelled' } }
family:listing    { view: { kind: 'online', family, status, people: { name, applicant }[] }
                    | { kind: 'whois', name, family, status }
                    | { kind: 'roster', family, members: { name, class }[] }
                    | { kind: 'all', families: { name, boss: string | null }[] } }
family:said       { speakerCharacterId, speakerName, text: string(1..CHAT_TEXT_MAX) }
family:newsShown  { lines: newsLine[1..100] }
chat:notice       familyJoined { name, family } · familyLeft { name, family }
info:result who   players[].familyName: string | null
```

`boss`가 `null`이면 해체한 패거리다. `status`는 `'member' | 'applicant'`다. 결과·통지는 상태 이벤트라 `correlationId`를 싣지 않고 거부만 요청 `id`를 돌려준다. `newsLine`은 빈 줄을 허용하고 79바이트 이하이며 본문 금지 문자가 없다. `family:composing`·`family:result`·`family:listing`·`family:newsShown`은 앞선 일시 오류를 지우고 `family:notice`·`family:said`는 지우지 않는다. `family:said`는 스트림 채널 `family`(라벨 `패거리말`)이고 나머지는 모두 `game`이다([`social-chat-ui.md`](social-chat-ui.md)). 여섯 이벤트 모두 전투 로그에 들어가지 않는다.

## 입력란과 대화 단계

동사별 명령은 [`command-line-verbs.md`](command-line-verbs.md) §동사별 매핑에 있다. 인자 없는 `가입허가`·`패거리추방`도 서버로 보내 원본 판정 순서를 지킨다. 빈 `패거리말`과 잘못된 `패거리공지` 옵션도 소속 판정이 먼저라 서버로 보낸다. 로컬 거부는 둘뿐이다. 이름 상한 40자를 넘는 대상은 `가입허가`·`패거리누구`가 A3 문구, `패거리추방`이 X4 문구를 쓰고, `CHAT_TEXT_MAX`를 넘는 말은 "너무 깁니다."를 쓴다.

composer `family` 갈래는 `family:composing`을 받아 시작한다.

| 단계 | 입력 | 결과 |
|---|---|---|
| 가입 이름 | 목록에 없음 / 해체 / 두목 미접속 | J7 / J4 / J5 문구를 로컬로 보이고 끝난다 |
| 가입 이름 | 그 밖 | 확인 질문 J6 |
| 가입 확인 | `예` | `family:apply`를 보낸다 |
| 가입 확인 | 그 밖 | J8 문구를 로컬로 보이고 끝난다 |
| 탈퇴 확인 | `예` | `family:leave`를 보낸다 |
| 탈퇴 확인 | 그 밖 | L5 문구를 로컬로 보이고 끝난다 |
| 공지 쓰기 | 첫 글자가 `.` | 모은 줄로 `family:newsWrite`를 보내고 끝난다. 줄이 없어도 보낸다 |
| 공지 쓰기 | 40줄이 찬 뒤의 줄 | 버리고 `공지가 너무 깁니다. 줄 처음에 [.]을 치면 남깁니다.`를 로컬로 보인다 |
| 공지 쓰기 | 그 밖(빈 줄, `예` 포함) | 금지 문자를 지우고 79바이트에서 글자 경계로 잘라 모은다 |

공지 쓰기 단계의 자리표시는 `->`, 힌트는 `패거리 공지를 쓰는 중 (<n>/40줄)`이다. `family:newsShown`은 머리줄, 빈 줄, 공지 줄을 공백까지 그대로 그린다.

가입 단계의 패거리 목록은 시작할 때 받은 것이라 그 사이 바뀔 수 있다. 확정 명령을 받은 서버가 모든 판정을 다시 한다.

## 운영 명령 — `ops:family`

개발은 `pnpm --filter server ops:family <하위 명령>`, 운영은 `node --env-file=<env 파일> packages/server/dist/ops/familyMain.js <하위 명령>`이다. env는 `MONGODB_URI`·`MONGODB_DB_NAME`만 읽는다. 서버가 떠 있는 동안 돌려도 된다.

| 하위 명령 | 동작 |
|---|---|
| `list` | 번호·이름·두목·보조금·해체·인원·신청 |
| `show <번호>` | 한 패거리와 소속·신청 행 |
| `create <번호> <이름> <두목> <보조금> [--yes]` | 만든다. 보조금은 만 냥 단위다. 해체한 번호는 덮어쓴다 |
| `boss <번호> <두목> [--yes]` | 두목을 바꾼다. 옛 두목은 패거리원으로 남는다 |
| `subsidy <번호> <보조금> [--yes]` | 가입보조금을 바꾼다 |
| `dissolve <번호> [--yes]` | 해체로 표시하고 소속·신청 행과 공지를 모두 지운다. 해체한 번호에 다시 돌려도 된다 |

- 쓰는 명령은 `--yes`가 없으면 미리 보기만 하고 1로 끝난다. 종료 코드는 0 성공, 1 사용법·상태·미리 보기, 2 env·DB 오류다.
- 두목은 이름이 완전히 같고 삭제되지 않은 캐릭터여야 한다. 다른 패거리에 속하거나 신청 중이면 거부하고, 같은 패거리의 신청자면 패거리원으로 올린다.
- `boss`는 두목을 바꾼 뒤 소속 행을 한 번 더 넣는다. 그 사이 게임 안 탈퇴나 추방이 행을 지웠을 수 있어서다.
- `create`는 두 번 쓰는데 트랜잭션이 아니다. 두목 행을 넣기 전에 끊기면 `boss <번호> <두목> --yes`로 채운다.
- 접속 중인 사람에게는 다음 접속이나 패거리 명령 때 반영된다. 누구 목록의 이름은 60초 안에 바뀐다.

## 원본과의 알려진 차이

| 차이 | 원본 | 포트 |
|---|---|---|
| 소속 저장 | 캐릭터 플래그와 명부 파일 | 소속 문서가 기준이고 캐릭터 `family`는 거울 |
| 접속하지 않은 사람의 추방 | 플레이어 파일을 읽고 고쳐 저장 | 소속 행만 지운다. 거울은 다음 접속 때 꺼진다 |
| 해체·두목 교체 반영 | 재부팅이나 재접속 | 다음 패거리 명령이나 접속. 그때까지 접속 중인 사람의 거울은 남는다 |
| 접속 정리 시점 | 접속 처리 안 | 배치 뒤 비동기. 아주 짧게 옛 거울로 이동·PvP·패거리말을 판정할 수 있다. 정리가 저장소 오류로 실패하면 다음 정리까지 남는다 |
| 신청 중 두목 이탈 | null 역참조로 서버가 죽는다 | J5로 거부한다 |
| 가입·탈퇴 대화의 판정 위치 | 서버가 단계마다 | 이름 단계는 클라이언트가 목록으로 먼저, 서버가 확정 때 다시. 탈퇴 확인에 `예`가 아닌 답은 늘 L5다 |
| 허가·탈퇴 경쟁 | 동기라 없음 | 레인, 조건부 쓰기, 다시 판정, 되돌리기 |
| 금화가 바뀐 뒤 | 문구만 | `character:stats`도 보낸다 |
| 영문 이름 대상 | 허가는 대소문자를 무시한 첫 접속자, 추방은 첫 글자를 대문자로 올린 이름 | 대소문자를 무시하되 허가는 내 패거리의 신청자, 추방은 내 패거리의 명부에서 한 사람으로 좁혀질 때만 처리한다 |
| 시험 데이터 | 번호 0에 사악파가 있다 | 번호 1~15만 쓰고 시드가 없다 |
| 캐릭터 삭제 | 명부에서 지운다 | 행은 남고 읽을 때 뺀다 |
| 패거리말 길이 | 255바이트에서 자른다 | 상한을 넘으면 로컬에서 거부한다 |
| 패거리말·접속 공지 색 | 노랑, 청록 | 색 없음. 말은 채널로 가른다 |
| 운영자 도청 | 패거리말을 도청한다(W5) | 없음 |
| 공지 저장 시점 | 줄마다 파일에 바로 붙는다 | `.`을 칠 때 한 번에 붙인다. 그 전에 끊기면 쓰던 줄이 사라진다 |
| 공지 줄 수 | 상한 없음 | 한 번에 40줄, 모두 100줄. 넘치면 `패거리 공지가 가득 찼습니다. 두목이 지워야 더 쓸 수 있습니다.`로 거부한다 |
| 긴 공지 | 19줄마다 멈춘다 | 한 번에 보인다 |
| 해체한 패거리의 공지 | 파일이 남아 번호를 다시 쓴 패거리가 물려받는다 | 해체할 때 지운다 |

## 알려진 한계

- 소속이 없는 사람들은 레인 `'0'`을 함께 쓴다. 가입 신청이 몰리면 레인이 찼다는 거부가 날 수 있다. 같은 패거리에서도 한 사람이 조회를 연달아 보내면 두목의 명령이 잠깐 밀릴 수 있다.
- 접속 정리와 추방·되돌리기가 겹치면 거울이 소속을 다시 읽는 동안 잠깐 켜질 수 있다. 같은 정리가 바로 끄고 공지도 보내지 않지만, 그 사이의 패거리말은 들릴 수 있다. 다시 읽기가 저장소 오류로 실패하면 다음 정리가 바로잡는다.
- 탈퇴 중 소속 행을 지운 뒤 서버가 죽거나 되돌리기가 실패하면 탈퇴비를 내지 않고 나간다.
- 허가 중 신청 행을 올린 직후 운영자가 해체하면 가입보조금이 옮겨지고 거울이 켜진다. 금화 총량은 그대로이고 거울은 다음 정리가 끈다.
- 해체한 번호를 다시 쓰면 접속 중이던 옛 소속원이 다음 접속이나 소속을 정리하는 패거리 명령까지(패거리말은 정리하지 않는다) 새 패거리 소속으로 보인다. 패거리 방 출입과 PvP 판정도 그렇게 보고, 새 패거리의 패거리말도 듣고 할 수 있다. `create`의 미리 보기가 이를 알린다.
- 대소문자만 다른 영문 이름(`abc`·`Abc`)이 둘 다 같은 패거리의 신청자로 접속해 있으면 허가할 수 없고(A3 문구), 둘 다 같은 패거리원이면 추방할 수 없다(X4 문구, 두목 이름과 겹치면 X3 문구). 입력란이 영문을 소문자로 바꿔 보내 누구인지 가릴 수 없어서다. 허가는 한쪽이 나가거나 신청을 취소하면 된다. 허가는 접속자만 보므로 신청자 `Abc`가 나간 사이 `Abc`를 허가하면 접속 중인 신청자 `abc`가 허가된다. 이런 이름은 새로 만들 수 없어 이름 유일성 제약이 생기기 전에 만든 캐릭터에만 남는다. 남은 겹침은 `ops:names check`로 찾는다([`account-character.md`](account-character.md)).
- 첫 글자의 대소문자만 다른 영문 이름이 둘 있으면 소문자 쪽은 `ops:family`로 두목에 지정할 수 없다.
- 접속한 채로 삭제된 패거리원은 명부에서 빠져 그 접속이 끝날 때까지 추방되지 않는다(X5 문구). 이때 대소문자만 다른 패거리원이 있으면 그 사람이 추방된다.
- 받는 사람의 소지금 상한을 검사하지 않는다. 안전 정수 범위에 가까운 금액에서만 문제가 된다.
- 공지를 덧붙이는 짧은 사이에 운영자가 그 패거리를 해체하면 줄은 저장되지 않고 가득 찼다는 문구가 나갈 수 있다. 소속을 확인한 직후 해체가 끝나면 줄이 해체한 번호에 저장될 수 있다. 읽을 길은 없고 번호를 다시 쓸 때 지운다. 덮어쓰기까지 그 사이에 끝나면 새 패거리 공지에 남는다.
- 두 줄짜리 거부(L6)가 오류 배너에서 한 줄로 이어져 보인다([`bulletin-boards.md`](bulletin-boards.md)와 같은 한계).

## 범위 밖

- 선전포고와 전쟁 효과(PvP 선악 검사 생략, 장비 낙하 면제, 두목 사망 패전) — 후속 `family-war`. `checkWar`는 지금 늘 전쟁이 없다고 답한다([`combat.md`](combat.md)).
- 초대(`invite`)와 개인 집 — 후속 `private-house-invite`. 초대는 패거리도 결혼도 보지 않고 집 번호만 본다(`command12.c:337-428`). 포트에는 집 번호를 줄 길이 없어, 집 번호·운영 CLI·이동 게이트·접속 재배치와 함께 옮겨야 한다.
- 공지의 작성자·시각 표시, 한 줄 고치기, 새 공지 실시간 알림, 운영 CLI의 공지 보기·지우기, 패거리말 기록과 접속하지 않은 사람에게 전달.
- 접속 때의 서버 소식(`log/news`)과 원본 공지 파일 변환. 저장소에 `family_news_*` 파일이 없다.
- 경험치 전수(`trans_exp`), 패거리 게시판 접근 제한.
- 패거리 이름을 바꾸는 명령과 원본 시험 데이터.

## 스펙과 달라진 점

| # | 스펙 | 구현 | 사유 |
|---|---|---|---|
| C1 | 레인이 차면 `error{busy}` | `error{rule_rejected, FAMILY_TEXT.busy}` | 오류 코드 `busy`가 없다. 은행·게시판·사용자정보·투표가 모두 이 형식이다 |
| C2 | 누구 목록 픽스처 세 종류만 고친다 | 여덟 파일의 `familyName` 키를 고친다 | 스키마가 strict라 접속자 픽스처를 쓰는 테스트가 모두 새 키를 요구한다 |
| C3 | 적지 않음 | composer 시작 표·갈래 표 테스트를 고친다 | 두 표의 키를 정확히 비교한다 |
| C4 | 적지 않음 | 채널 표 테스트에 네 줄을 더한다 | 이벤트 전수 표다 |
| C5 | 적지 않음 | 실소켓 하네스에 `family` 선택 인자를 더한다 | 통합 테스트가 저장소를 넣을 길이 없다 |
| C6 | 적지 않음 | 커버리지 대상에서 `familyMain.ts`를 뺀다 | 진입점은 연결 코드다(투표 CLI와 같다) |
| C7 | 로컬 거부는 대화 단계뿐 | 40자를 넘는 대상도 로컬에서 거부한다 | 와이어 스키마가 받지 않아 보내면 `bad_payload`가 된다 |
| C8 | 공유 파일 다섯의 줄 수 상한 | 넷은 1~2줄 더 늘었고 `voteAgendaCli.ts`는 더 줄었다 | 묶음 전달 한 줄, 캐시 시작·정지, 필드 설명, 이력 행이 빠져 있었다. 공용 출력 함수도 함께 옮겼다 |
| C9 | 표 캐시의 소유자를 정하지 않음 | `createFamilyStore`가 만들어 `directory` 필드로 싣는다 | 명령·누구 목록·부팅이 같은 인스턴스를 써야 한다 |
| C10 | 명부의 직업·이름을 캐릭터 문서에서 읽는다 | 행마다 `findById`로 읽는다 | 캐릭터 저장소에 id 목록 조회가 없고 그 파일은 이 변경에서 고치지 않는다 |
| — | 허가·추방의 송신 순서를 정하지 않거나 다르게 적음 | 허가는 두목 → 전 서버 → 대상, 추방은 두목 → 대상 | 원본 출력 순서(`command11.c:640-645`, `command12.c:221-222`) |
| — | 프로토콜 번호 74 | 76 | 대화 주문(74)과 결혼(75)이 먼저 병합됐다 |
| — | `events.ts`에는 한 줄만 더한다 | 우편 이벤트 다섯 줄도 묶음 `MAIL_EVENT_SCHEMAS` 한 줄로 바꾼다 | 병합한 파일이 800줄을 넘었다. 스펙이 정한 대체 규칙이다 |

패거리말·공지 갈래:

| # | 스펙 | 구현 | 사유 |
|---|---|---|---|
| C1 | Story 다섯, 문서는 마지막 코드 Story에 포함 | 여섯. 문서는 따로 | 코드와 문서의 유형이 다르다 |
| C2 | 표시 문구는 입력란과 함께 | 와이어와 함께 | 결과 kind가 전수 `switch`라 와이어만 더하면 타입 검사가 깨진다 |
| C3 | composer `news` 단계는 입력란과 함께 | 와이어와 함께 | 단계만 더하면 공지 쓰기가 탈퇴 확인으로 열려 `예`를 치면 탈퇴한다 |
| C4 | 가드 표에 없음 | 명령 순서 비교, `news`를 거부 예로 쓰는 테스트, 라우터 명령 목록의 범위도 고친다 | 정확히 비교하는 자리가 빠져 있었다 |
| C5 | 가짜 저장소에 메서드 셋 | 쓰기 메서드 표 두 행도 더한다 | 쓰기 메서드 전수 표다 |
| C6 | 채널 수 11 → 12 | 게임 채널을 포함한 수만 12, 체크박스 수는 11 | 두 수가 다른 것을 센다 |
| C7 | 고칠 문서 목록에 없음 | `freechat-permission-seam.md`와 `character-flags.md` 한 줄도 고친다 | 앞은 패거리말을 남은 후속으로, 뒤는 모든 패거리 명령이 거울을 정리한다고 적고 있었다 |
| C8 | 적지 않음 | `familyCommand.ts`의 `internalError`를 export한다 | 패거리말의 라이브 없음 응답이 같은 문구를 쓴다 |
| C9 | 접속 공지는 세대와 라이브만 확인 | 거울 번호가 읽은 번호와 같은지도 확인 | 읽는 사이 추방·탈퇴한 사람에게 옛 공지가 가지 않는다 |
| C10 | 빈 문서 upsert | 중복 키 오류는 삼키고 덧붙이기로 넘어간다 | 동시에 처음 쓰면 상대가 이미 빈 문서를 만든 상태다 |
| — | 소속 정리를 그대로 쓴다 | `reconcileActor`가 거울을 바꿨으면 소속을 다시 읽어 확인한다 | 정리와 추방·되돌리기가 겹치면 추방된 사람이 패거리말과 공지를 계속 받거나 패거리원의 거울이 꺼진 채 남았다 |

## Decisions

| Decision | Rationale |
|---|---|
| 범위: 데이터·운영 CLI·접속 정리와 명령 일곱을 한 갈래로 묶고 패거리말·공지, 전쟁은 나눈다 | 이 일곱은 서로 의존해 더 나누면 동작이 깨진다. 전쟁은 전투 규칙을 바꿔 되돌림과 회귀 검증을 따로 해야 한다 |
| 캐릭터 스키마: 바꾸지 않는다. 신청은 소속 행의 `status`, 두목은 계산값이다 | 신청과 두목을 읽는 곳은 패거리 명령뿐이다 |
| 소속의 기준: `familyMembers`이고 캐릭터 `family`는 접속 중인 캐릭터에만 고치는 거울이다 | 다른 프로세스가 캐릭터 문서를 쓰면 서버의 `$set` flush가 되돌린다([`save-policy.md`](save-policy.md)). 소속 행은 캐시하지 않아 경쟁이 없다 |
| 두목 판정: 이름 완전 일치로 매번 계산하고 패거리원이어야 한다 | 원본과 같다. 이름은 재사용되지 않는다 |
| 표 캐시: 누구 목록 이름에만 60초 주기로 쓴다 | 운영 CLI는 다른 프로세스라 알릴 길이 없다. 원본은 재부팅해야 반영됐다 |
| 번호: 1~15, 0은 무소속 | 귀환 방과 게시판이 번호에 묶여 있다 |
| 해체: 문서를 남기고 소속 행을 지운다 | 원본 목록이 해체한 패거리도 보이고 센다 |
| 금액: 보조금과 탈퇴비는 원본 그대로이고 게임 안 상한이 없다. CLI의 0~10000은 입력 실수 방지다 | 원본 표의 값 × 10,000과 × 20,000이다 |
| 두목 접속 판정(J5)과 신청 알림: 이름이 완전히 같은 사람만 본다 | 두목 권한 판정과 같은 기준이다. 대소문자만 다른 남에게 알림이 가지 않는다 |
| 허가·추방 대상: 소속 행으로 한 사람까지 좁혀지지 않으면 아무것도 바꾸지 않는다 | 엉뚱한 사람이 추방되거나 가입보조금을 받는 것을 막는다 |
| 대상 찾기: 연결이 끊긴 사람까지 찾고 가시성은 판정마다 원본을 따른다 | 원본 `find_who`를 부르는 곳마다 가시성 검사가 다르다 |
| 접속하지 않은 사람의 추방: 소속 행만 지운다 | 캐릭터 문서를 쓰면 접속과 경쟁한다 |
| 와이어: 결과·통지·목록을 kind 판별 union으로 모으고 문구는 클라이언트가 만든다 | 이벤트 수가 줄고 후속 갈래가 variant만 더하면 된다 |
| 대화 단계: 클라이언트가 묻고 확정 명령이 모든 판정을 다시 본다 | 서버가 줄 편집 상태를 갖지 않는다 |
| 등록: 명령·이벤트는 묶음 한 줄, 라우터는 등록 함수 한 줄 | 공유 파일이 800줄에 가깝다 |
| 경쟁: 패거리 번호별 레인, 조건부 쓰기, 다시 판정, 되돌리기 | 소지금과 접속 상태가 await 사이에 바뀔 수 있다 |
| 접속 정리 위치: 편지 알림과 같은 배치 래퍼 | 새 접속 판정 기준이 같다 |
| 공지 필드: 미리 두지 않는다 | 선택 필드는 나중에 더해도 기존 문서를 깨지 않는다. 뒤에 별도 컬렉션 `familyNews`로 정했다(아래 공지 저장) |
| 운영 CLI: 투표 안건 CLI와 같은 env·출력·미리 보기 규칙을 쓴다 | 공용 출력은 `ops/opsOutput.ts`로 옮겨 두 CLI가 엮이지 않는다 |
| 누구 목록: `familyId`를 두고 `familyName`을 더한다 | 번호를 지우면 다른 소비처가 함께 바뀐다 |
| 패거리말의 거름: 침묵만 보고 듣기 거부·실명을 보지 않으며 이름을 가리지 않는다 | 원본에 검사가 없고 이름이 `%s`다. 듣기 싫은 사람은 채널을 끌 수 있다 |
| 패거리말의 소속 판정: 거울만 보고 동기로 처리한다 | 거울이 원본의 패거리원 플래그·번호에 해당한다. 레인에 넣으면 대화가 두목의 명령을 밀어낸다 |
| 운영자 도청: 옮기지 않는다 | 이야기·그룹말도 옮기지 않았고 포트에 도청 플래그가 없다 |
| 공지 저장: 새 컬렉션에 두고 해체할 때 지운다 | `families`는 strict라 필드를 더하면 되돌린 빌드가 읽지 못한다. 번호에 남기면 새 패거리가 남의 공지를 본다 |
| 공지 상한: 한 번에 40줄, 모두 100줄이고 넘치면 거부한다 | 누구나 쓸 수 있어 상한이 없으면 접속 화면이 끝없이 커진다. 오래된 줄을 밀어내면 두목만 지울 수 있다는 규칙을 우회한다. 40은 우편, 100은 게시판의 줄 수 상한과 같다 |
| 공지 권한: 쓰기는 패거리원 누구나, 지우기는 두목만 | 원본 그대로다(`post.c:299`, `:313-332`) |
| 공지 쓰기: `family` 갈래에 단계를 더하고 확정할 때 한 번에 저장한다 | 서버가 줄 편집 상태를 갖지 않는 우편·게시판 계약과 같다 |
| 접속 공지: 소속 정리 뒤에 보내고 명령과 같은 이벤트를 쓴다 | 정리 전에 읽으면 해체·추방된 사람이 공지를 본다 |
| 채널: 패거리말 전용 채널을 둔다 | 그룹말·사랑말과 같다. 이야기와 묶으면 한쪽만 끌 수 없다 |
| 판정 위치: 빈 말과 잘못된 공지 옵션도 서버로 보내고 로컬에서는 길이만 거부한다 | 소속 판정이 먼저라 클라이언트가 거르면 문구가 달라진다 |
| 초대: 이 갈래에서 빼고 `private-house-invite`로 나눈다 | 패거리도 결혼도 보지 않고 집 번호만 본다. 포트에 집 번호를 줄 길이 없어 명령만 옮기면 모두 거부된다 |

## 테스트

- 판정·정리: `family/familyRules.test.ts`(원본 줄 번호 대조)·`.property.test.ts`, `familyReconcile.test.ts`·`.property.test.ts`, `familyTalkNewsRules.test.ts`
- 저장소·캐시: `repo/familyRepository.test.ts`·`familyRepository.writes.test.ts`·`familyRepository.news.test.ts`, `family/familyStore.test.ts`·`familyDirectory.test.ts`
- 핸들러: `ws/handlers/familyInfo.test.ts`·`familyJoin.test.ts`·`familyJoin.approve.test.ts`·`familyLeave.test.ts`·`familyLeave.expel.test.ts`·`family.caseTwins.test.ts`(대소문자만 다른 이름)·`familyTalk.test.ts`·`familyNews.test.ts`
- 조립·접속: `ws/familyDeps.test.ts`·`familyEntryWiring.test.ts`·`familyEntryWiring.news.test.ts`·`router.family.test.ts`
- 실 Mongo 경쟁과 실소켓: `ws/familyLane.integration.test.ts`·`familyLiveWorld.integration.test.ts`·`familyExpelLiveWorld.integration.test.ts`·`familyTalkNewsLiveWorld.integration.test.ts`
- 운영 CLI: `ops/familyCli.test.ts`·`familyCli.create.test.ts`·`opsOutput.test.ts`
- 와이어: `protocol/familyText.test.ts`·`familyCommands.test.ts`·`familyEvents.test.ts`·`familyWire.test.ts`·`familyTalkNews.test.ts`·`chatNotice.family.test.ts`
- 클라이언트: `interpretFamilyCommand.test.ts`·`.property.test.ts`, `interpretFamilyTalkNews.test.ts`·`.property.test.ts`, `composerFamily.test.ts`·`composerFamilyNews.test.ts`, `describeFamilyEvent.test.ts`·`describeFamilyEvent.news.test.ts`, `streamChannel.family.test.ts`, `describeSocialEvent.family.test.ts`, `describeWhoEvent.family.test.ts`, `EventLog.family.test.tsx`, `e2e/family.spec.ts`
