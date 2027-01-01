# 입력란 핵심 동사 (command-line-verbs)

웹 클라이언트 명령 입력란(`CommandInput`)에 친 줄 가운데 이동·공격·주문·배워/연마·수련·도망·숨어/숨겨·잠력격발·소지품 아홉 동사를 버튼 경로와 같은 와이어 명령으로 보내는 규칙(#342). 인자 있는 `숨어`·`숨겨`는 버튼이 없는 방 바닥 물건 숨기기로 보낸다(#206). 입력란 해석 전반(토크나이저·동사 표·결과 세 종)은 [items-equipment.md](items-equipment.md) §텍스트 입력, 줄임말·대기열은 [command-aliases.md](command-aliases.md)를 따른다.

## 개요

- **범위**: 위 아홉 동사. 건강·점수·정보는 새 와이어가 필요해 #349로 뗐고, #349가 `HANDLERS` `health`·`info`로 이관했다(기준은 [info-commands.md](info-commands.md)).
- **클라이언트만 바뀐다**: 아홉 동사의 와이어 명령과 서버 판정은 이미 있고 화면의 버튼이 쓰고 있다. shared·server·`PROTOCOL_VERSION`은 바뀌지 않는다. 클라이언트만 배포해도 동작하고 되돌림도 클라이언트만이다. 예외는 물건 숨기기 `world:hideItem`(#206)이다 — 새 와이어 명령이라 서버와 함께 배포한다.
- **해석 흐름 위치**: `interpretCommandLine`의 판정 순서(반복 `!` → 말하기 → 감정표현 → 줄임말 → 채팅 → `HANDLERS`)는 그대로이고, 아홉 동사는 `HANDLERS` 조회 단계에서만 걸린다. 말하기 단계는 `say` 갈래(`interpretSayCommand`)로 간다(§말하기). `HANDLERS`에서 `['kick', …]` 행 바로 뒤에 `move`·`attack`·`cast`·`study`·`train`·`flee`·`hide`·`up_dmg`·`inventory` 순서로 있다.
- **모듈**: `move`는 이동 확장과 같은 계열이라 `interpretMovementCommand.ts`(`normalizeMove`)에, 나머지 여덟은 `interpretCoreVerbCommand.ts`(`CORE_VERB_LOCAL_REJECT`)에 있다.
- **결과 표시**: 연마 성공 이벤트 `progress:studied`는 `describeTeachEvent`가 원문 첫 문장으로 그린다(아래 §원본과의 차이).

## 동사별 매핑

입력은 SOV다 — 마지막 단어가 동사이고 앞 단어들이 인자다(`쥐 공격`, `화염 철수 주문`, `비법서 연마`, `빨리 북`). 원본 위치는 `legacy/muhan/src/`의 파일과 줄이다.

| handler (동사) | 명령표 | 원본 함수 | 인자 | 결과 |
|---|---|---|---|---|
| `move` (방향어·숫자·자모·PUA·방 고유 출구어 45항목) | `global.c:204-248` | `command2.c:284-360` | 무시 | `world:move{direction: normalizeMove(입력 동사)}` |
| `go` (가·들어가) — 아홉 동사 밖, #350 | `global.c:297-298` | `command6.c:76-356` | 0 | `world:go`(서버가 "어디로 가고 싶으세요?"로 거부) |
| | | | 1+ (첫 인자만) | 첫 인자의 접두·서수 → `world:go{exit, exitOrdinal?}`, 서수가 1~99 밖이면 로컬 거부 "그런 출구는 없습니다." (기준은 [`movement-rooms.md`](movement-rooms.md) §가·들어가) |
| `give` (줘) — 아홉 동사 밖, #343 | `global.c:318` | `command8.c:28-193` | 2+ (둘째까지) | 첫 인자가 냥이면 `item:giveGold{amount, recipient, recipientOrdinal?}`, 아니면 `item:give{target, ordinal?, recipient, recipientOrdinal?}`. 인자 부족·금액·서수 범위는 로컬 거부(기준은 [`item-give.md`](item-give.md) §입력란 해석) |
| `burn` (태워·소각) — 아홉 동사 밖, #343 | `global.c:369-370` | `command2.c:1692-1754` | 0 / 1+ (첫 인자만) | 인자 없음은 로컬 거부 "무엇을 태우시려구요?", 서수 1~99 밖은 "당신은 그런것을 갖고 있지 않습니다.", 그 밖은 `item:incinerate{target, ordinal?}`(기준은 [`item-burn-appraise.md`](item-burn-appraise.md) §입력란 해석) |
| `info_obj` (감정) — 아홉 동사 밖, #343 | `global.c:385` | `command3.c:958-1045` | 0 / 1+ (첫 인자만) | 인자 없음도 `info:query{action:'appraise', target:''}`(직업 검사가 먼저), 서수 1~99 밖만 로컬 거부 "당신은 그런것을 갖고 있지 않습니다." (기준은 [`item-burn-appraise.md`](item-burn-appraise.md)) |
| `trade` (교환) — 아홉 동사 밖, #343 | `global.c:360` | `command10.c:664-790` | 2+ (둘째까지) | `item:trade{target, ordinal?, trader, traderOrdinal?}`. 인자 0개는 "누구와 교환하시려구요?", 1개는 사용법, 서수 1~99 밖은 몬스터·아이템 순으로 로컬 거부(기준은 [`item-trade.md`](item-trade.md) §입력란 해석) |
| `follow` (따라) — 아홉 동사 밖, #37 | `global.c:279` | `command4.c:626-718` | 0 / 1+ (첫 인자만) | `group:follow{target, ordinal?}`(`나`도 그대로 보낸다). 인자 없음은 "누구를 따라 가시고 싶으세요?", 서수 1~99 밖은 "그런 사람은 여기 없습니다."로 로컬 거부(기준은 [`follow-group.md`](follow-group.md) §입력란 해석) |
| `lose` (내보내) — 아홉 동사 밖, #37 | `global.c:280` | `command4.c:728-808` | 0 / 1+ (첫 인자만) | 인자 없음은 `group:lose`(내 대장을 떠난다), 있으면 `group:lose{target, ordinal?}`. 서수 1~99 밖은 "그 사람은 당신을 따라다니고 있지 않습니다."로 로컬 거부(기준은 [`follow-group.md`](follow-group.md) §입력란 해석) |
| `group` (그룹·무리) — 아홉 동사 밖, #37 | `global.c:281-282` | `command4.c:817-871` | 무시 | `group:list`(기준은 [`follow-group.md`](follow-group.md)) |
| `gtalk` (그룹말·무리말·=) — 아홉 동사 밖, #37 | `global.c:328-330` | `command10.c:244-318` | 동사 앞 원문 | `group:say{text}`. 빈 본문도 보내 서버가 원본 순서(그룹 없음 → 빈 본문)로 거부하고, 상한 초과만 로컬 거부한다(기준은 [`follow-group.md`](follow-group.md) §입력란 해석) |
| `family` (패거리가입) — 아홉 동사 밖, #37 | `global.c:442` | `command11.c:494-583` | 무시 | `family:joinOpen`. 이어지는 패거리 이름과 확인은 composer `family` 갈래가 묻고 `family:apply{name}`을 보낸다(기준은 [`family-guild.md`](family-guild.md)) |
| `boss_family` (가입허가) — 아홉 동사 밖, #37 | `global.c:443` | `command11.c:585-648` | 0 / 1+ (첫 인자만, 서수 무시) | `family:approve{target}`. 인자 없음도 빈 대상으로 보내 서버가 원본 순서(두목 → 인자 없음)로 판정하고, 이름 상한 초과만 "현재 이용중이 아닙니다."로 로컬 거부한다(기준은 [`family-guild.md`](family-guild.md)) |
| `out_family` (패거리탈퇴) — 아홉 동사 밖, #37 | `global.c:444` | `command11.c:650-727` | 무시 | `family:leaveOpen`. 이어지는 확인은 composer `family` 갈래가 묻고 `family:leave`를 보낸다(기준은 [`family-guild.md`](family-guild.md)) |
| `fm_out` (패거리추방) — 아홉 동사 밖, #37 | `global.c:445` | `command12.c:151-235` | 0 / 1+ (첫 인자만, 서수 무시) | `family:expel{target}`. 인자 없음도 빈 대상으로 보내고, 이름 상한 초과만 "그런 사용자는 없습니다."로 로컬 거부한다(기준은 [`family-guild.md`](family-guild.md)) |
| `family_who` (패거리누구) — 아홉 동사 밖, #37 | `global.c:440` | `command11.c:773-845` | 0 / 1 / 2+ | 인자가 정확히 하나면 `family:who{target}`(이름 상한 초과는 `가입허가`와 같은 로컬 거부), 그 밖은 `family:who`(기준은 [`family-guild.md`](family-guild.md)) |
| `family_member` (패거리원) — 아홉 동사 밖, #37 | `global.c:446` | `command12.c:301-335` | 무시 | `family:members`(기준은 [`family-guild.md`](family-guild.md)) |
| `list_family` (모든패거리) — 아홉 동사 밖, #37 | `global.c:449` | `command11.c:847-867` | 무시 | `family:list`(기준은 [`family-guild.md`](family-guild.md)) |
| `family_talk` (패거리말·]) — 아홉 동사 밖, #37 | `global.c:447-448` | `command11.c:729-771` | 동사 앞 원문 | `family:say{text}`. 빈 본문도 보내 서버가 원본 순서(소속 → 침묵 → 빈 본문)로 거부하고, 상한 초과만 로컬 거부한다(기준은 [`family-guild.md`](family-guild.md)) |
| `family_news` (패거리공지) — 아홉 동사 밖, #37 | `global.c:441` | `post.c:287-347` | 0 / 1 / 2+ | 인자가 정확히 하나면 첫 글자 `a`는 `family:news{action:'write'}`, `d`는 `delete`, 그 밖은 `invalid`. 나머지는 `read`. 이어지는 공지 줄은 composer `family` 갈래가 모아 `family:newsWrite{lines}`를 보낸다(기준은 [`family-guild.md`](family-guild.md)) |
| `call_war` (선전포고) — 아홉 동사 밖, #37 | `global.c:353` | `special1.c:178-256` | 0 / 1 / 2+ | `family:war{target}`. 인자가 정확히 하나일 때만 그 낱말을 싣고 그 밖은 빈 대상을 보낸다. 이름 상한 초과만 "그런 패거리는 없습니다."로 로컬 거부한다(기준은 [`family-guild.md`](family-guild.md)) |
| `marriage` (결혼) — 아홉 동사 밖, #37 | `global.c:433` | `command11.c:1112-1228` | 0 / 1+ (첫 인자만, 서수 무시) | `marriage:marry{target}`. 인자 없음도 빈 대상으로 보내 서버가 원본 순서(결혼식장 → 나이 → 신청 취소 → 기혼 → 인자 없음)로 판정하고, 이름 상한 초과만 "그런 사람을 찾을 수가 없군요."로 로컬 거부한다(기준은 [`marriage.md`](marriage.md)) |
| `divorce` (이혼) — 아홉 동사 밖, #37 | `global.c:435` | `command11.c:1279-1339` | 무시 | `marriage:divorce`(기준은 [`marriage.md`](marriage.md)) |
| `m_send` (사랑말) — 아홉 동사 밖, #37 | `global.c:434` | `command11.c:1235-1274` | 동사 앞 원문 | `marriage:say{text}`. 빈 본문도 보내 서버가 원본 순서(미혼 → 배우자 없음 → 빈 본문)로 거부하고, 상한 초과만 로컬 거부한다(기준은 [`marriage.md`](marriage.md)) |
| `invite` (초대) — 아홉 동사 밖, #37 | `global.c:438` | `command12.c:337-428` | 1 / 그 밖(명단 보기, 서수는 세지 않음) | `house:invite{target}`. 인자가 정확히 하나일 때만 이름을 싣고, 이름 상한 초과만 "사람의 이름은 한글로 적어야 합니다."로 로컬 거부한다(기준은 [`private-house.md`](private-house.md)) |
| `forge` (제련) — 아홉 동사 밖, #345 | `global.c:373` | `command7.c:669-861` | 무시 | `forge:open{variant:'forge'}`. 이어지는 종류·재료·담금질·이름·확인은 composer `forge` 갈래가 묻는다(기준은 [`smithy-forge.md`](smithy-forge.md)) |
| `newforge` (무기만들기) — 아홉 동사 밖, #345 | `global.c:374` | `command7.c:871-1103` | 무시 | `forge:open{variant:'newforge'}`(기준은 [`smithy-forge.md`](smithy-forge.md)) |
| `chg_name` (명명) — 아홉 동사 밖, #346 | `global.c:384` | `command8.c:1021-1103` | 2+ (원문 재해석) | 인자 2개 미만은 로컬 거부 "어떤 물건을 무슨 이름으로 바꾸고 싶으세요? <물건> [#] <이름> 명명". 원문 줄의 둘째 단어 숫자를 서수로 읽고(1~99 밖은 "그런 물건은 없어요.") 나머지를 이름 금지 문자 제거·79바이트 절단해 `item:rename{target, ordinal?, name}`(공백만 남으면 빈 이름, 빈 이름도 송신, 기준은 [`growth-personal-commands.md`](growth-personal-commands.md)) |
| `moon_set` (기억) — 아홉 동사 밖, #346 | `global.c:436` | `command8.c:1105-1147` | 0 / 1+ (첫 인자만) | 인자 없음은 로컬 거부 "무엇에 이곳의 위치를 기억시키실껀가요? <물건> [#] <이름> 기억", 서수 1~99 밖은 "그런 물건은 없어요.", 그 밖은 `item:remember{target, ordinal?}`(기준은 [`growth-personal-commands.md`](growth-personal-commands.md)) |
| `memo` (메모) — 아홉 동사 밖, #346 | `global.c:437` | `command12.c:84-149` | 2+ (원문 재해석) | 인자 2개 미만은 로컬 거부 "누구에게 어떤 메모를 남기시려고요?", 이름 금지 문자를 지운 받는 사람이 비면 "그런 사용자는 없습니다.". 그 밖은 원문 줄의 첫 공백 뒤를 채팅 정규화·80바이트 절단해 `memo:write{recipient, text}`(빈 본문도 송신, 기준은 [`growth-personal-commands.md`](growth-personal-commands.md)) |
| `pfinger` (사용자정보) — 아홉 동사 밖, #347 | `global.c:364` | `command11.c:394-468` | 0 / 1+ (첫 인자만) | 인자 없음도 `finger:lookup{name: ''}`(거부 문구는 서버), 이름 금지 문자를 지운 이름이 비거나 40자를 넘으면 로컬 거부 "그런 사용자는 없습니다.", 그 밖은 `finger:lookup{name}`(기준은 [`user-finger.md`](user-finger.md)) |
| `vote` (투표) — 아홉 동사 밖, #347 | `global.c:363` | `command11.c:184-388` | 무시 | `vote:open`. 이어지는 바꾸기 확인·문항 선택은 composer `vote` 갈래가 묻는다(기준은 [`vote-ballot.md`](vote-ballot.md)) |
| `dm_broadecho` (*방송·*broad) — 아홉 동사 밖, #533 | `global.c:516-517` | `dm4.c:127-168` | 동사 앞 원문 | `admin:run{line, action: broadcast{text}}`. 빈 글도 보낸다(기준은 [`admin-commands.md`](admin-commands.md)) |
| `dm_users` (*누구·*누·*users) — 아홉 동사 밖, #533 | `global.c:477-479` | `dm1.c:234` | 무시 | `admin:run{line, action: users}` |
| `dm_loadlockout` (*제한·*lock) — 아홉 동사 밖, #533 | `global.c:504-505` | `dm3.c:729-738` | 동사 앞 원문을 공백으로 나눈 단어 | `admin:run{line, action: restrict{args}}`. 단어가 없거나 많아도 보낸다. 원본과 뜻이 다르다 |
| `attack` (공격·공·쳐·때려) | `global.c:285-288` | `command5.c:36-87` | 0 | reject `attackMissingTarget` |
| | | | 1+ (첫 인자만) | 서수 1~99 → `combat:attack{target, ordinal?}`, 밖 → reject `attackNotFound` |
| `cast` (주문) | `global.c:307` | `magic1.c:23-115` | 0 | reject `castMissingSpell` |
| | | | 1 | `progress:cast{spell}` — 대상 필드 없음 |
| | | | 2+ (둘째까지) | 대상 서수 1~99 → `progress:cast{spell, target, ordinal?}`, 밖 → reject `castTargetNotFound` |
| `study` (배워·연마) | `global.c:308-309` | `magic1.c:259-342` | 0 | reject `studyMissingTarget` |
| | | | 1+ (첫 인자만) | 서수 1~99 → `progress:study{target, ordinal?}`, 밖 → reject `studyNotCarried` |
| `train` (수련) | `global.c:317` | `command7.c:529` | 무시 | `progress:train` |
| `change_class` (직업전환) — 아홉 동사 밖, #346 | `global.c:375` | `command7.c:1111-1148` | 무시 | `progress:classChangeOpen`. 확인 줄은 composer `classChange` 갈래가 받는다(기준은 [`growth-personal-commands.md`](growth-personal-commands.md)) |
| `set_title` (칭호) — 아홉 동사 밖, #346 | `global.c:371` | `alias.c:322-351` | 원문 줄 | 인자 없음 → `character:showTitle`, 동사 앞 폭 78 초과 → reject "칭호가 너무 깁니다.", 보이는 글자 없음 → `character:showTitle`, 그 밖 → `character:setTitle{title}`(기준은 [`growth-personal-commands.md`](growth-personal-commands.md)) |
| `clear_title` (칭호삭제) — 아홉 동사 밖, #346 | `global.c:372` | `alias.c:353-370` | 무시(원문 줄) | `character:clearTitle`(기준은 [`growth-personal-commands.md`](growth-personal-commands.md)) |
| `description` (묘사) — 아홉 동사 밖, #346 | `global.c:350` | `command12.c:463-498` | 원문 줄 | 동사만 → `character:setDescription{description: ''}`, 줄 전체 폭 31 초과 → reject "묘사가 너무 깁니다.", 보이는 글자 없음 → 지우기(동사만과 같다), 그 밖 → `character:setDescription{description}`(기준은 [`growth-personal-commands.md`](growth-personal-commands.md)) |
| `buy_states` (향상) — 아홉 동사 밖, #346 | `global.c:432` | `command11.c:942-1105` | 0 / 1+ (첫 인자만) | 인자 없음 → `progress:statUpgrade`(target 키 없음), `체력`·`도력`·`힘`·`민첩`·`맷집`·`지식`·`신앙심` → 그 대상, 그 밖 → `unknown`. 로컬 거부 없음(기준은 [`growth-personal-commands.md`](growth-personal-commands.md)) |
| `flee` (도망·도) | `global.c:305-306` | `command7.c:19` | 무시 | `combat:flee` |
| `hide` (숨어·숨겨) | `global.c:292-293` | `command5.c:741-835` | 0 | `world:hide` |
| | | | 1+ (첫 인자만) | 서수 1~99 → `world:hideItem{target, ordinal?}`, 밖 → reject `hideItemNotFound`(판정은 [`movement-rooms.md`](movement-rooms.md) §물건 숨기기) |
| `search` (검색·찾아) | `global.c:289-290` | `command5.c:549-641` | 무시 | `world:search`(#344, [`thief-search-skills.md`](thief-search-skills.md)) |
| `track` (추적) | `global.c:283` | `command4.c:881-930` | 무시 | `world:track`(#344) |
| `peek` (엿봐) | `global.c:284` | `command4.c:940-1028` | `<대상>` (SOV, 둘째 이후 버림) | `world:peek`(#344, [`thief-search-skills.md`](thief-search-skills.md)) |
| `steal` (훔쳐) | `global.c:304` | `command6.c:723-884` | `<물건> <대상>` (SOV, 셋째 이후 버림) | `world:steal`(#344) |
| `up_dmg` (잠력격발) | `global.c:389` | `command9.c:202` | 무시 | `combat:upDmg` |
| `inventory` (소지품) | `global.c:261` | `command2.c:1193` | 무시 | `inventory:list` |

- 동사는 `resolveVerb`의 정확 일치 우선·표 순서 첫 접두 일치로 고른다. 접두 `때`(attack)·`배`·`연`(study)·`숨`(hide)·`소`(inventory)도 같은 handler로 풀린다(`도`는 표의 별도 항목이라 정확 일치로 flee다). `수련`은 정확 일치라 표에서 앞선 `수련장`(move)보다 이겨 `progress:train`이고, `수`는 접두 일치로 `move`가 되어 `world:move{direction:'수'}`다.
- 이름 지목은 `argForms.ts`의 `toArgNameForm`(32자 절단·서수 1 생략·범위 밖이면 null)을 쓴다. 주문 이름은 `truncateTarget`으로 32자로 자르고 그 서수는 버린다. 공격·연마·물건 숨기기는 둘째 이후, 주문은 셋째 이후 인자를 버린다.
- 동사 바로 뒤 숫자(동사 값, 원본 `val[0]`)는 어느 동사도 읽지 않는다 — `3 공격`은 인자 0개라 인자 없음 거부, `3 숨어`는 `world:hide`다.
- 주문 대상이 없는 `화염 주문`은 추천 줄의 `나에게 주문` 버튼이 보내는 자기 대상 프레임 `{ type: 'progress:cast', spell: '화염' }`과 같고 서버의 주문별 생략 규칙을 탄다.

**버튼 경로와의 대조**: 입력란 제출 프레임은 같은 동작의 버튼 프레임과 같다 — `북` = 방 패널 `북` 출구 버튼, `수련`·`도망`·`숨어`·`잠력격발` = 버튼 줄의 각 버튼, `화염 주문` = 추천 줄의 `나에게 주문` 버튼. 물건 숨기기(`사과 숨겨`)는 버튼이 없다. 단 지목 방식은 다르다: 입력란은 이름+서수(`target`·`ordinal`)로, 버튼은 개체 id(`instanceId`·`characterId`)로 지목한다. 둘 다 같은 와이어 타입·같은 서버 핸들러를 타고, 이름 지목은 서버의 원본 접두·서수 해석을 그대로 탄다. 이름 지목은 원본처럼 같은 방 사람도 공격·주문 대상으로 잡는다 — 몬스터 버튼에는 없는 경로이고 PvP 게이트는 서버가 본다.

## 이동 정규화 (`normalizeMove`)

입력한 동사 문자열(접두로 고른 표 항목이 아니라 입력 그대로, `command2.c:302` `str[0]`)을 `command2.c:338-345` 순서로 바꾼다.

| 원본 줄 | 첫 글자 판정 (`str[0]==`) | 정확 일치 (`strcmp`) | direction |
|---|---|---|---|
| `command2.c:338` | `2` | PUA `\uE9A5＂`(원본 바이트 c9 a5 a3 a2), `ㄴ` | `남` |
| `command2.c:339` | `4` | PUA `\uE9AC＂`(c9 ac a3 a2), `ㅅ` | `서` |
| `command2.c:340` | `6` | PUA `\uE9A6＂`(c9 a6 a3 a2), `ㄷ` | `동` |
| `command2.c:341` | `8` | PUA `\uE9AA＂`(c9 aa a3 a2), `ㅂ` | `북` |
| `command2.c:342` | `3` | PUA `\uE9A9＂`(c9 a9 a3 a2), `ㅁ` | `밑` |
| `command2.c:343` | `9` | PUA `\uE9AE＂`(c9 ae a3 a2), `ㅇ` | `위` |
| `command2.c:344` | — | `나가` | `밖` |
| `command2.c:345` | 그 밖 | | 입력 그대로 |

- **대각 줄임 유지**: 원본의 대각 정규화(`command2.c:328-337`)는 주석 처리돼 있어 `ㅂㄷ`·`ㅂㅅ`·`ㄴㄷ`·`ㄴㅅ`은 그대로 나간다. 그 이름의 출구가 없으면 서버가 막는다.
- 숫자만 첫 글자로 판정하므로 `normalizeMove('24')`는 `남`이다. 자모·PUA·`나가`는 정확 일치라 `나가는길`은 그대로다. `move`로 풀리는 입력 중 숫자로 시작하는 것은 단독 숫자뿐이라 결과는 정확 일치와 같지만 원본 형태를 그대로 옮겼다.
- PUA 항목은 `oracleVerbTable.ts`와 같은 코드 포인트로 적는다.
- 인자는 버린다(`빨리 북` = `북`). `move`로 풀리는 입력은 표 항목(최대 5자)의 접두라 늘 1~32자 안이므로 로컬 거부가 없다. 출구 없음·PSILNC·전투 판정은 서버(`tryMove.ts`)가 원본 순서로 한다.

## 로컬 거부 문구 표 (`CORE_VERB_LOCAL_REJECT`)

로컬 거부는 두 경우뿐이다 — (가) 와이어가 필수로 요구하는 인자가 없을 때(공격 대상·주문 이름·연마 대상), (나) 서수가 와이어 범위 1~99 밖일 때(0·음수·100 이상·안전 정수 초과). 와이어가 받지 못하는 형태를 보내면 `bad_payload`가 나므로 보내지 않고 원본의 해당 문구로 대신한다(#264 D6·#272 P6 관례). 그 밖(대상·주문 이름 미해석, 출구 없음, 실명, 대기, 클래스, 전투 여부)은 전부 명령으로 보내고 서버가 판정한다 — `없는놈 공격`·`모르는주문 주문`도 명령으로 나간다. 문구는 원문에서 앞뒤 `\n`만 뺀다.

| 키 | 문구 | 원본 |
|---|---|---|
| `attackMissingTarget` | 누구를 공격하시려구요? | `command5.c:60` |
| `attackNotFound` | 그런건 여기 없습니다. | `command5.c:80` |
| `castMissingSpell` | 어떤 주술을 펼치실겁니까? | `magic1.c:34` |
| `castTargetNotFound` | 그런 것은 여기에 존재하지 않습니다. | `magic1.c:1036` |
| `studyMissingTarget` | 무엇을 연마하실려고요? | `magic1.c:269` |
| `studyNotCarried` | 그런 것을 소지하고 있지 않습니다. | `magic1.c:296` |
| `hideItemNotFound` | 그런것은 여기 없어요. | `command5.c:803` |

- 주문 대상 서수 문구는 클라이언트가 주문 종류를 모르므로 공격 주문 문구를 쓴다(`interpretItemUseCommand.ts` `castTargetNotFound` 선례).
- 인자를 읽지 않는 동사(수련·도망·잠력격발·소지품)와 이동은 로컬 거부가 없다. 숨어·숨겨는 물건의 서수가 범위 밖일 때만 거부한다.
- 입력란 property 테스트는 이 표의 값을 허용 거부 문구 집합에 넣는다.

## 원본과의 차이

- **이동 접두 입력**: 원본처럼 입력 문자열로 출구를 찾는다. `수`를 치면 `수련장` 항목으로 풀려도 direction은 `수`라 그 이름의 출구가 없으면 막힌다 — 원본과 같은 동작이고, 버튼 경로와 다른 점이다.
- **물건 숨기기**: 원본 `hide`는 인자가 있으면 방 바닥 물건을 숨긴다(`command5.c:799-832`). 원본은 물건을 찾기 전에 대기를 쓰므로(`:761-763`) `사과 100 숨겨`도 대기를 쓰지만, 입력란은 서수 1~99 밖을 보내지 않고 거부하므로 대기를 쓰지 않는다. 대기 중이면 원본은 대기 문구를, 입력란은 `그런것은 여기 없어요.`를 낸다.
- **거부 순서**: 원본은 공격에서 class 0(`command5.c:50`)·대기(`:54`)를, 주문에서 실명·벙어리(`magic1.c:37-48`)·주문 이름 판정(`:49-70`)을 인자·대상 판정보다 먼저 본다. 입력란은 인자 없음·서수 범위만 먼저 보고 나머지는 서버에 맡기므로 그 상태의 사용자에게 원본은 다른 문구를 낸다. 서수 0도 원본은 거부하지 않고 첫 대상으로 찾기도 하지만(연마 `magic1.c:282-293`) 와이어 범위 밖이라 거부한다.
- **이름 지목**: 입력란은 이름+서수로 지목해 같은 방 사람도 대상으로 잡는다(§동사별 매핑).
- **연마 성공 둘째 문장 생략**: `progress:studied`는 원문 첫 문장(`magic1.c:330`, `%s` = 주문 이름, `\n` 조각은 공백 하나로 잇기)만 그린다 — `당신은 <주문>의 내용을 알아내고 연마하기 시작합니다. 연마를 해 나감에 따라 몸안에서 이상한 기운이 퍼져 나가는 것이 느껴집니다. 이야야~~~~~얍 그 기운이 안정되면서 완전히 당신의 것이 되었습니다.` 둘째 문장(`:332`)은 비법서 이름이 필요한데 이벤트는 `consumedObjectId`만 싣고, 이름을 실으려면 와이어를 바꿔야 해 그리지 않는다.
- **서버 문구**: 서버 공격 미해석 문구 등 서버 판정 문구는 이 토픽이 바꾸지 않는다.

## 말하기

입력란 줄 가운데 말하기 줄과 `말`·`"`·`'` 동사 줄은 방 말하기 와이어 `chat:message{channel:'say', text}`로 보낸다. 서버의 빈 본문·침묵·은신 해제 판정은 그대로 탄다. 원본은 `command1.c:516-520`(끝 글자 판정)·`command2.c:650-666`(`say` 본문·빈 본문)·`global.c:254-256`(명령표)이다.

| 줄 | 예 | 결과 |
|---|---|---|
| 말하기 줄(끝 글자 공백·`.`·`!`·`?`) | `안녕하세요.`, `북.`, `웃어.`, `안녕 ` | 본문 = 줄 전체를 trim한 값(끝 글자 포함) |
| `말`·`"`·`'` 동사 줄 | `안녕 말`, `반가워 '` | 본문 = 동사 앞 원문(`chatHeadOf`) |
| `!`로 시작하는 줄 | `!안녕.` | passthrough 그대로. 앞에 공백이 있으면 이 행이 아니라 다른 행으로 판정한다(` !안녕.`은 끝 글자가 `.`이라 말하기 줄) |
| 앞머리 `"`·`'`, `say` 항목이 아닌 동사 | `"안녕`, `'안녕`, `말해` | passthrough 그대로 |

- **판정**: 토크나이저가 말하기 줄에 동사 `말`을 붙이고 `resolveVerbEntry`가 `말`·`"`·`'`를 정확 일치로 `say` 항목에 푼다. 진입점은 `say` 항목이면 `isSpeech(line)`로 본문을 고른다. 판정 순서에서 감정표현·채팅보다 앞이라 명령 동사로 끝나는 말하기 줄(`북.`·`쥐 공격 `·`안녕 잡담 `)도 말하기다. 탭은 동사 분리 공백이 아니라 `안녕\t말`은 passthrough다.
- **본문**: 소문자화 전 원문이다(원본 `fullstr`, `command1.c:460`).
- **로컬 거부**: trim 뒤 본문이 비면(`말`·`"`·` 말`·공백만인 줄) `뭘 말하고 싶으세요?`(`CHAT_LOCAL_REJECT.sayEmpty`, `command2.c:664`), `chat:message.text` 스키마 상한(512)을 넘으면 `너무 깁니다.`로 송신 없이 거부한다. 상한은 shared 스키마로 판정한다 — zod `max`는 UTF-16 길이가 넘으면 코드 포인트로 다시 세므로 서로게이트 쌍 본문은 코드 포인트 512까지 통과한다.
- **줄임말**: 대기열·줄임말 순서는 그대로다. 줄임말 이름은 토크나이저 동사와 비교하므로 이름이 `말`인 줄임말은 말하기 줄을 가로챈다(`alias.c:107`). 줄임말 조각의 말하기 줄은 방 말하기로 나가고, 사용자 줄은 `;`로 나누지 않는다(`안녕;북.`은 말하기 하나, `alias.c:112-123`).
- **composer**: 편지와 게시글은 글쓰기 칸에서 쓰므로 `안녕.`도 본문이다. 대장간이나 투표처럼 한 줄씩 받는 대화 중에는 입력란 줄을 composer가 가져가 말하기가 되지 않는다.
- **`말` 버튼**: 문장을 쓰면 나오는 추천 버튼이다. `<글> 말`을 친 것과 같다([`transport-shell.md`](transport-shell.md) §추천).

원본과의 차이:

- **공백만 남는 본문**: 원본은 `  말`·` `에서 공백 한 칸을 말한다(`command2.c:651,655`). 포트 서버가 빈 본문으로 거부하므로 입력란이 같은 문구로 로컬 거부한다.
- **앞뒤 공백**: 원본은 끝 공백까지 본문에 넣지만 포트는 trim해서 보낸다. 서버도 trim하므로 보이는 결과는 같다.
- **상한**: 원본은 `fullstr` 255바이트에서 조용히 자르고, 포트는 와이어 상한을 넘으면 자르지 않고 거부한다.
- **화자 확인 문구**: 원본 `당신은 "<본문>"라고 말합니다.`·`예. 좋습니다.`는 분류 이름이 `말`인 `chat:said` 로그 행으로 보인다.
- **composer 열리기 전 틈**: 포트 composer는 서버의 쓰기 허락 이벤트로 열리므로 그 사이에 친 `.`·`안녕.`은 말하기로 나간다. composer 흐름의 문제라 여기서 다루지 않는다.

## 줄임말 대기열과의 관계

새 동사도 다른 동사처럼 입력란 → `useCommandQueue` → `runCommandLine` → `interpretCommandLine`을 탄다. 대기열·줄임말 해석은 바뀌지 않는다.

- 원본은 `alias_cmd`가 `process_cmd`보다 먼저다(`command1.c:469`) — 이름이 `북`·`ㅂ`인 줄임말은 이동보다 이긴다(줄임말 `북`=`남`이면 `북`은 `world:move{direction:'남'}` 하나).
- 줄임말 조각 `북;북;동`은 조각마다 `world:move`가 100ms 간격으로 나간다([command-aliases.md](command-aliases.md) D12).
- composer가 활성인 동안 친 줄은 줄임말·대기열·해석을 거치지 않으므로 `북`을 쳐도 편지의 본문이나 대화의 답이 된다(원본 줄 편집 모드와 같다).
- 추천 버튼은 친 것과 같이 대기열을 거친다. 바로 보내는 `도망`·`숨어`·`수련`·`잠력격발`과 패널의 버튼은 거치지 않는다.

## 남는 passthrough 동사

이 토픽 뒤에도 `HANDLERS`에 없는 handler(`global.c` 활성 항목 기준). 채팅·감정표현·줄임말은 별도 진입 갈래라 제외했다. 입력하면 원문 `debug:echo`로 넘어가고 로그에 `해석하지 못한 명령: <원문>`이 남는다. 명령표에 없는 동사도 `debug:echo`로 넘어가지만, 원본의 문구 `"<동사>": 이런 명령어는 없네요.`로 답하고 고쳐 쓴 글을 추천한다([`transport-shell.md`](transport-shell.md) §추천의 모르는 명령).

| 배정 | handler (동사) |
|---|---|
| DM·빌더 명령 트랙 | `*`로 시작하는 `dm_*` 계열에서 `dm_broadecho`·`dm_users`·`dm_loadlockout`을 뺀 전부, `notepad`, `list_act`, `list_enm`, `list_charm` |

목록은 동사를 옮길 때마다 줄어든다. 진행 대조는 #206에서 한다.

#347 가운데 `help`(도움말·?)·`welcome`(환영)은 [`help-welcome.md`](help-welcome.md)가 `info:query` action으로, `pfinger`(사용자정보)는 [`user-finger.md`](user-finger.md)가 `finger:lookup` 명령으로, `talk`(대화)는 [`monster-talk.md`](monster-talk.md)가 `talk:ask` 명령으로 더했고, `vote`(투표)는 [`vote-ballot.md`](vote-ballot.md)가 `vote:open`·`vote:cast` 명령으로 더했다.

## 관련 문서

- [items-equipment.md](items-equipment.md) §텍스트 입력 — 토크나이저·동사 표·결과 세 종, 모듈 표
- [command-aliases.md](command-aliases.md) — 줄임말·대기열(D9·D12)
- [class-skills.md](class-skills.md) — 직업 전투 기술 입력란(melee-attack-skills의 로컬 거부 순서 차이 선례)
- [movement-rooms.md](movement-rooms.md) — `tryMove`·출구 탐색
- [magic.md](magic.md)·[magic-progression.md](magic-progression.md) — 주문·연마
- [combat.md](combat.md)·[up-damage.md](up-damage.md) — 공격·도망·잠력격발
- [info-commands.md](info-commands.md) — `info:query` action 확장 선례(#349)
- [protocol-commands.md](protocol-commands.md) — 와이어 명령
- 원본: `legacy/muhan/src/global.c:203-557`, `command1.c:469·516-520`, `command2.c:284-360·639-685·1193`, `command5.c:36-87·741-835`, `command7.c:19·529`, `command9.c:202`, `magic1.c:23-115·259-342·880-1040`

## Decisions

| Decision | Rationale |
|---|---|
| 범위와 분할: 와이어가 있는 동사 아홉 개(이동·공격·주문·배워/연마·수련·도망·숨어/숨겨·잠력격발·소지품)만 다루고, 건강·점수·정보는 #349로 떼어 그때까지 passthrough로 둔다. #349가 `HANDLERS` `health`·`info`로 이관했다(기준은 info-commands.md) | 건강·정보는 새 와이어(프로토콜 번호 증가)·서버 변환·스키마에 없는 값 처리를 함께 정해야 한다. 묶으면 클라이언트 표 행 추가가 와이어 변경의 리뷰·병합 일정에 묶인다 |
| 모듈 배치: `move`는 `interpretMovementCommand.ts`에, 나머지 여덟 handler는 `interpretCoreVerbCommand.ts` 하나에 둔다 | `move`는 이동 확장과 같은 계열이다. 나머지는 얇은 매핑이라 handler별 파일로 쪼개면 import만 늘어난다 |
| 이동 정규화: 입력한 동사 문자열을 `command2.c:338-345` 순서로 바꾼다 — 숫자는 첫 글자, 자모·PUA·`나가`는 정확 일치, 대각 줄임은 그대로. 인자는 버리고 로컬 거부는 없다 | 원본 `move`는 `str[0]`을 읽고 대각 정규화는 주석 처리돼 있다. `world:move`는 방향 별칭 해석을 클라이언트 몫으로 정했고, `move`로 풀리는 입력은 늘 1~32자라 와이어 거부가 없다. 출구·PSILNC·전투 판정은 서버가 원본 순서로 한다 |
| 공격: 첫 인자를 `combat:attack{target, ordinal?}`에 싣고 둘째 이후는 버린다. 인자 없음·서수 범위 밖만 원문으로 로컬 거부한다 | 원본은 `str[1]`·`val[1]`만 읽는다. 와이어는 `target`·`instanceId` 중 하나를 요구해 인자 없음을 보낼 수 없다. 몬스터→사람 해석·PvP 게이트는 서버가 한다 |
| 주문: 첫 인자 = 주문 이름(32자, 서수 버림), 둘째 인자 = 대상, 셋째 이후 버림. 대상이 없으면 대상 필드 없이 보낸다 | 원본 `cast`는 `str[1]`로 주문을, 주문 함수가 `str[2]`·`val[2]`로 대상을 찾는다. 대상 필드 없는 프레임은 `나에게 주문` 버튼의 자기 대상과 같고 서버의 주문별 생략 규칙을 탄다. 대상 서수 문구는 주문 종류를 모르므로 공격 주문 문구를 쓴다 |
| 배워·연마: 첫 인자를 `progress:study{target, ordinal?}`에 싣는다. 인자 없음·서수 범위 밖만 로컬 거부한다 | 원본 `study`는 `str[1]`·`val[1]`만 읽고 와이어 `target`은 필수다. 소지품→착용 탐색·실명·비법서 판정은 서버 몫이다 |
| 인자 없는 동사: 수련·도망·잠력격발·소지품은 인자를 버리고 각 명령을 보낸다. 로컬 거부는 없다 | 원본 네 함수는 `cmnd` 인자를 읽지 않고 와이어도 인자가 없다. 자격·전투·실명 판정은 서버가 한다 |
| 숨어·숨겨: 인자가 없으면 `world:hide`, 있으면 첫 인자를 `world:hideItem{target, ordinal?}`에 싣는다. 서수 범위 밖만 로컬 거부한다 | 원본은 `num == 1`일 때만 자기 은신이고 인자가 있으면 `str[1]`·`val[1]`로 방 바닥 물건을 숨긴다 |
| 로컬 거부 경계: 필수 인자 없음과 서수 1~99 밖 두 경우만 로컬 거부하고 나머지는 전부 서버가 판정한다. 문구는 `CORE_VERB_LOCAL_REJECT` 표 하나에 둔다 | #264 D6·#272 P6 관례다. 와이어가 받지 못하는 형태는 `bad_payload`가 나므로 보내지 않고 원본의 지목 실패 문구로 대신한다 |
| 지목 방식: 입력란은 이름+서수로, 버튼은 개체 id로 지목한다. 같은 와이어 타입·서버 핸들러를 탄다 | 입력란에는 개체 id가 없다. 이름 지목은 서버의 원본 접두·서수 해석을 그대로 탄다. 같은 방 사람도 대상이 되고 PvP 게이트는 서버가 본다 |
| 연마 성공 표시: `describeTeachEvent`가 `progress:studied`를 `magic1.c:330` 첫 문장으로 그리고 둘째 문장(`:332`)은 그리지 않는다 | 입력란이 연마의 유일한 경로라 결과가 JSON 덤프로 보이면 안 된다. 둘째 문장은 비법서 이름이 필요한데 이벤트에 없고, 실으려면 와이어를 바꿔야 한다 |
| 건강·정보: `HANDLERS`에 넣지 않는다. 후속(#349)에서 `info:query`에 action을 더하고 `info:result` variant를 둔다. #349가 `HANDLERS` `health`·`info`와 `info:query` action으로 이관했다(기준은 info-commands.md) | 원본 출력에 클라이언트가 모르는 값(상태 표지·방어력·숙련·주문 목록 등)이 많고, 스키마에 없는 값과 `info`의 페이지 넘김을 따로 정해야 한다 |
| 줄임말 대기열과의 관계: 새 동사도 입력란 → `useCommandQueue` → `interpretCommandLine`을 타고 대기열·줄임말 해석은 바꾸지 않는다 | 원본은 `alias_cmd`가 `process_cmd`보다 먼저다(`command1.c:469`). 줄임말 조각은 조각마다 100ms 간격으로 나간다 |
| 와이어·서버 무변경: shared·server·`PROTOCOL_VERSION`을 바꾸지 않는다 | 아홉 동사의 와이어 명령과 서버 판정은 이미 있고 버튼이 쓰고 있다. 클라이언트만 배포·되돌림하면 된다 |
| 기준 문서: 동사별 매핑·로컬 거부 표·원본과의 차이·남는 passthrough 목록은 이 문서에 두고 `items-equipment.md`에는 모듈 표 행과 링크만 둔다 | `items-equipment.md`는 아이템 중심 문서다. 남는 passthrough 목록은 #206 진행 대조에 쓰이므로 한 곳에 둔다 |
| 입력란 말하기 와이어: 말하기 줄과 `말`·`"`·`'` 동사 줄은 `chat:message{channel:'say', text}`를 보낸다. 새 명령·필드는 없다 | 서버 `chat` 핸들러가 원본 `say` 판정 순서(`command2.c:663-680`)를 이미 구현했다 |
| 말하기 판정 위치: 토크나이저의 끝 글자 판정을 그대로 쓰고 진입점의 말하기 단계를 `say` 갈래로 바꾼다. `HANDLERS`에 `say` 행을 넣지 않는다. 판정 함수 `isSpeech`는 export해 함께 쓴다 | 원본은 동사 분리 전에 끝 글자를 본다(`command1.c:516-520`). 말하기가 감정표현·채팅보다 앞이어야 `웃어.`·`안녕 잡담 `이 말하기가 된다. `HANDLERS` 핸들러는 원문 본문을 받지 못한다 |
| 말하기 본문: 말하기 줄은 줄 전체를 trim한 값, 동사 줄은 동사 앞 원문. 둘 다 소문자화 전 원문이다 | 원본 `command2.c:650-659`와 `fullstr`(`command1.c:460`). trim은 서버 정규화와 같은 결과다 |
| 빈 본문·상한: 빈 본문은 `뭘 말하고 싶으세요?`, `chat:message.text` 스키마 초과는 `너무 깁니다.`로 송신 없이 거부한다 | 와이어 `text`는 `min(1)`이라 빈 본문은 `bad_payload`다. 문구는 `command2.c:664`이고 상한 처리는 채팅 동사 선례와 같다 |
| 말하기와 줄임말·composer·`!`: 대기열·줄임말 순서와 composer 우선을 바꾸지 않고, `!` 줄은 passthrough 그대로다 | 원본은 `alias_cmd`가 먼저이고(`command1.c:469`) 편지 작성 중엔 `parse`를 타지 않는다. 포트에 `!` 반복이 없어 펼치지 않은 줄을 말하면 원본과 다른 본문이 나간다 |
| 끝 공백 줄: 끝이 공백인 줄도 말하기다 | 원본은 줄 끝 공백을 다듬지 않고 `' '`를 말하기 끝 글자로 본다(`io.c:787-800`, `command1.c:517`) |
| 말하기 와이어·서버 무변경: 입력란 말하기는 shared·server·`PROTOCOL_VERSION`을 바꾸지 않고 클라이언트 해석만 바꾼다 | 서버 `chat` 핸들러가 원본 `say` 판정을 이미 구현했다. 클라이언트만 배포·되돌림하면 된다 |
| 말하기 기준 문서: 입력란 말하기 규칙은 이 문서 §말하기에 두고, `items-equipment.md`·`transport-protocol.md`·`transport-shell.md`·`command-aliases.md`는 한두 줄과 링크만 둔다 | 입력란 동사 규칙과 passthrough 진행 대조(#206)를 한 곳에 모은다. 다른 문서에 "말하기는 passthrough" 문장이 남으면 서로 어긋난다 |
| property 테스트의 숨기 판정: 숨어·숨겨만 넣은 생성기를 따로 쓰고, 인자가 확실히 있는 문장도 생성기가 만든다. 문장을 다시 쪼개거나 토크나이저를 부르지 않는다 | 검사 대상과 같은 토크나이저로 판정하면 토크나이저의 오류를 함께 놓치고, 문장을 다시 쪼개면 생성기가 잇는 방식에 기댄다 |
