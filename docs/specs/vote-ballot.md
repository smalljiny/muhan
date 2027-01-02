# 투표 — 투표소의 안건 투표 (vote-ballot)

입력란 `투표`를 원본 `vote`·`vote_cmnd`(`legacy/muhan/src/command11.c:184-388`)의 판정 순서·문구대로 처리하는 기준 문서(#347 일부). 투표소에서 21세 이상인 캐릭터가 운영자가 올린 안건의 문항마다 a~g 중 하나를 고르고, 그 선택을 캐릭터마다 한 건씩 저장한다. 안건 등록·마감·집계는 게임 밖 운영 명령 `ops:vote`가 한다.

## 개요

1. `투표` → `vote:open`. 서버가 나이·투표소·안건을 판정하고 모든 문항을 `vote:composing`으로 보낸다.
2. 입력란의 composer `vote` 갈래가 문항마다 한 줄씩 받는다. 서버는 대화 상태를 갖지 않는다.
3. 마지막 문항 뒤 `vote:cast` 하나로 확정한다. 서버가 다시 판정하고 저장한 뒤 `vote:recorded`를 보낸다.

나이는 누적 접속 시간에서 얻는다([`play-time-age.md`](play-time-age.md)).

### 모듈

| 파일 | 패키지 | 역할 |
|---|---|---|
| `protocol/voteCommands.ts`·`protocol/voteEvents.ts` | shared | 문구 표 `VOTE_TEXT`, 한도 상수, 명령·이벤트 스키마 |
| `repo/voteRepository.ts` | server | 안건·투표 저장소 `VoteRepository`, 게임 서버가 쓰는 면 `VoteStore` |
| `vote/voteRules.ts` | server | 순수 판정 `judgeVoteGate`·`judgeAgenda`·`judgeCast` |
| `vote/voteService.ts` | server | 흐름 `openVote`·`castVote` — 결과를 돌려주기만 하고 송신은 핸들러가 한다 |
| `ws/handlers/vote.ts`·`ws/voteDeps.ts` | server | 핸들러(공통 단계는 `ws/handlers/laneSteps.ts`), deps·전용 레인 조립 `assembleVoteDeps` |
| `vote/agendaText.ts` | server | 안건 파일 해석 `parseAgendaText` |
| `ops/voteAgendaCli.ts`·`ops/voteAgendaMain.ts`·`ops/opsEnv.ts` | server | 운영 명령 본체, 진입점, 운영용 env |
| `ops/opsConnection.ts` | server | `ops:*` 공용 env 읽기 `readOpsEnv`, 연결 절차 `runConnected` |
| `ops/opsCommand.ts` | server | `ops:*` 공용 명령 처리. 종료 코드, `--yes`, 줄 찍기는 `ops:vote`, `ops:family`, `ops:house`, `ops:account`가, 거부, 하위 명령 고르기, 미리 보기, 캐릭터 찾기는 뒤의 셋이 쓴다 |
| `ops/opsOutput.ts` | server | `ops:*` 공용 출력. 접속 문자열을 가리고 숨은 문자를 드러낸 줄 `maskedMessage`·`dbErrorLine`, 숨은 문자 드러내기 `nameText`·`escapeHiddenChars`, 접속 문자열 찾기 `containsConnectionScheme` |
| `commandLine/interpretVoteCommand.ts` | client | 입력란 해석 |
| `commandLine/composerVote.ts` | client | composer `vote` 갈래 |
| `components/describeVoteEvent.ts` | client | 로그 문구 |

## 원본 판정 표

줄 번호는 `command11.c`를 `iconv -f euc-kr -t utf-8 -c`로 읽은 실제 줄이다. 판정은 위에서 아래 순서다.

| # | 원본 | 판정·동작 | 원문 | 이식 |
|---|---|---|---|---|
| V1 | :197-201 | 나이 21 미만이고 직업이 무적(9) 미만 | "당신은 투표할 나이가 아닙니다." | 그대로 |
| V2 | :202-205 | 방에 `RELECT`(34) 없음 | "투표소가 아닙니다." | 그대로. 무적 이상도 본다 |
| V3 | :207-212 | 안건 파일 `ISSUE` 없음 | "투표할 안건이 없네요." | 안건 문서 없음 |
| V4 | :214-218 | 안건 파일이 비었음 | "현재 투표할 안건이 없습니다." | 안건 마감(`open: false`) |
| V5 | :221-223 | 첫 줄에서 문항 수와 둘째 낱말을 읽음 | — | 운영 해석기 |
| V6 | :224-241 | 직업 제한(주석 처리된 코드) | — | 하지 않음 |
| V7 | :242 | 문항 수 `MIN(79, number)` | — | 그대로 |
| C0a | :266-287 | 투표한 적 없음 → 1번 문항 | "당신의 선택은? : " | 그대로 |
| C0b | :288-296 | 이미 투표함 | "당신은 이미 투표를 했습니다." "당신의 선택을 바꾸시겠습니까? (y/n): " | 그대로 |
| C1a | :297-317 | `y`·`Y` → 기존 투표를 지우고 1번 문항 | — | 지우지 않음(D15) |
| C1b | :318-323 | 그 밖 | "중단합니다." | 그대로 |
| C2a | :326-331 | 첫 글자가 a~g 아님 | "잘못된 선택입니다. 중단합니다." | 그대로 |
| C2b·C2c | :332-370 | 대문자로 모으고 다음 문항 | — | 그대로 |
| C3 | :374-387 | 선택 문자열을 저장 | "투표를 하였습니다." | 그대로 |

기준 월드에서 `RELECT` 방은 1999 `투표소` 하나다. 방을 찾지 못하면 투표소가 아니다.

## 저장

| 컬렉션 | 문서 | 인덱스 |
|---|---|---|
| `voteAgendas` | `{_id: 'current', schemaVersion: 1, revision, open, questions, updatedAt}` — 0건 또는 1건. `questions`는 1~79개, 각 1~500자 | 없음 |
| `voteAgendas` | `{_id: 'lastRevision', schemaVersion: 1, revision}` — 0건 또는 1건. 지운 안건 가운데 가장 큰 revision | 없음 |
| `voteBallots` | `{_id: <characterId>, schemaVersion: 1, revision, choices, castAt}` — 캐릭터마다 0건 또는 1건. `choices`는 `/^[A-G]{1,79}$/`이고 글자 하나가 문항 하나다 | `{revision: 1}` |

- 쓰기는 SaveEngine 밖 즉시 쓰기다. 투표는 캐릭터 문서를 바꾸지 않으므로 마킹이 없다.
- 읽기·쓰기 모두 서버 전용 strict 스키마로 검증하고, 필터에는 검증한 값만 넣는다. 와이어 스키마를 재사용하지 않는다.
- 서버는 안건을 캐시하지 않는다. 운영 명령의 변경이 다음 `투표`에 바로 보인다.
- **revision**: 교체할 때마다 1 오르고, 교체는 다른 revision의 투표를 지운다. 두 쓰기는 트랜잭션이 아니지만 "이미 투표"와 집계가 현재 revision만 세므로 남은 옛 투표는 결과를 바꾸지 않는다.
- **revision 잇기**: 다음 revision은 현재 안건과 `lastRevision` 가운데 큰 값 + 1이고, 둘 다 없으면 1이다. 그래서 안건을 지우고 새로 올려도 지우기 전 문항의 확정은 거부된다.
  - 지울 때만 `lastRevision`을 쓴다. 안건의 revision까지 올린 뒤(내리지 않는다) 안건과 투표를 지우므로, 중간에 멈춰도 번호가 뒤로 가지 않고 다시 실행하면 이어서 지운다.
  - 스키마에 맞지 않는 안건도 지울 수 있게 `revision` 한 필드만 본다. 1 이상의 정수가 아니면 `lastRevision`을 그대로 둔다. 안건이 없을 때 지워도 바꾸지 않는다.
  - 게임 서버는 `lastRevision`을 읽지 않는다. 이 문서를 모르는 이전 빌드로 되돌려도 동작한다.
- 안건이 없던 상태에서 등록하면 남아 있던 투표를 모두 지운다.
- 삭제된 캐릭터의 투표는 지우지 않고 집계에 넣는다. 원본도 `vote/` 파일이 남았다.

## 서버 흐름

두 명령은 같은 앞단을 거친다.

1. **동기**: 라이브 없음 → `error{internal}`. V1 → V2 거부. 통과하면 캐릭터별 투표 레인(진행 1 + 대기 4)에 넣고, 가득 차면 `busy` 거부.
2. **레인 차례**: 라이브가 없으면(세션 종료) 저장소를 읽지 않고 아무것도 보내지 않는다. 안건을 읽은 뒤 라이브를 다시 찾아 V1 → V2 → V3 → V4를 판정한다. 읽는 동안 라이브가 없어졌으면 아무것도 보내지 않는다.

이어지는 일은 명령마다 다르다.

| 명령 | 이어지는 단계 |
|---|---|
| `vote:open` | 투표를 읽어 revision이 같으면 `alreadyVoted: true`로 `vote:composing`을 보낸다 |
| `vote:cast` | revision이나 선택 길이가 안건과 다르면 "투표 안건이 바뀌었습니다. 다시 투표하세요."로 거부한다. 같으면 투표 문서를 통째로 덮어쓰고 `vote:recorded`를 보낸다 |

나이·투표소는 레인에 넣기 전과 안건을 읽은 뒤 두 번 본다. 앞의 확인은 곧바로 거부할 명령이 레인 자리를 쓰지 않게 하고, 뒤의 확인은 줄을 서거나 안건을 읽는 동안 투표소를 떠난 경우를 막는다. 확정은 뒤의 판정과 쓰기 호출 사이에 `await`가 없어 그 사이에 방이 바뀌지 않는다.

저장소 오류는 error 로그와 `error{internal}`로 답한다. 로그에는 `characterId`·`type`만 싣고 투표 내용은 싣지 않는다. 거부는 명령 `id`를 반향하고 두 이벤트에는 `correlationId`가 없다. 라이브 월드 묶음의 `voteStore?`가 없으면 명령을 등록하지 않아 `unknown_type`이다.

## 와이어

| 종류 | 이름 | 필드 |
|---|---|---|
| 명령 | `vote:open` | `id?` |
| 명령 | `vote:cast` | `revision`(1 이상), `choices`(`/^[A-G]{1,79}$/`), `id?` |
| 이벤트 | `vote:composing` | `revision`, `questions`(1~79개, 각 1~500자, 길이만 검증), `alreadyVoted` |
| 이벤트 | `vote:recorded` | 없음 |

`VOTE_TEXT`에는 원문 문구와 포트 문구 셋(`agendaChanged`, `busy` "투표를 처리하고 있습니다. 잠시 후 다시 하세요.", `internal` "투표를 처리할 수 없습니다")이 있다. 두 프롬프트는 원문의 끝 공백까지 갖는다. 프로토콜 번호는 [`transport-protocol.md`](transport-protocol.md)가 담당한다.

## 입력란·composer·표시

`투표`는 인자를 모두 버리고 `vote:open`을 보낸다. 로컬 거부가 없다.

| 단계 | 입력 줄 | 결과 |
|---|---|---|
| 바꾸기 확인(`alreadyVoted: true`에서 시작) | 첫 글자 `y`·`Y` | 1번 문항으로. 기존 투표는 그대로 |
| | 그 밖(빈 줄·앞 공백 포함) | "중단합니다."로 끝남 |
| 문항 선택(`alreadyVoted: false`에서 시작) | 첫 글자가 a~g(대소문자 무관) | 대문자로 모으고 다음 문항으로. 마지막이면 `vote:cast` 송신 |
| | 그 밖(빈 줄·앞 공백·전각 포함) | "잘못된 선택입니다. 중단합니다."로 끝남 |

- 자리표시는 원문 프롬프트이고, 힌트는 지금 묻는 문항이다. 중단 문구는 로그의 모든 탭에 `알림` 줄로 남는다.
- 로그에는 `vote:composing`이 1번 문항 또는 "당신은 이미 투표를 했습니다."로, `vote:recorded`가 "투표를 하였습니다."로 나온다.
- 이벤트는 전투 탭 대상이 아니고, 본인 명령의 성공 결과라 일시 오류를 해제한다.
- 연결·세션이 바뀔 때의 초기화 같은 공통 규칙은 [`mail.md`](mail.md) §composer 계약을 따른다.

## 운영 명령 — `ops:vote`

개발은 `pnpm --filter server ops:vote <하위 명령>`, 운영은 `node --env-file=<env 파일> packages/server/dist/ops/voteAgendaMain.js <하위 명령>`이다. env는 `MONGODB_URI`·`MONGODB_DB_NAME`만 읽는다. 서버가 떠 있는 동안 실행해도 된다.

| 하위 명령 | 동작 | 종료 코드 |
|---|---|---|
| `set <파일> --yes` | 안건을 등록·교체하고 진행 상태로 둔다. 이전 투표를 지운다 | 0 |
| `show` | 현재 안건을 찍는다. 없으면 `안건 없음` | 0 |
| `close`·`open` | 마감·재개. 투표는 그대로 둔다 | 0, 안건이 없으면 1 |
| `tally` | 현재 revision의 투표를 문항별 A~G로 센다 | 0, 안건이 없으면 1 |
| `remove --yes` | 안건과 모든 투표를 지운다 | 0 |
| `set <파일>`·`remove`(`--yes` 없음) | 지워질 투표 수를 보여 주고 쓰지 않는다 | 1 |
| 그 밖(남는 인자 포함) | 사용법 | 1 |

- **순서**: 인자 해석 → env 검증 → 안건 파일 읽기·해석(`set`) → DB 연결 → 인덱스 보장(`set --yes`) → 명령 → 연결 닫기. 앞에서 틀리면 뒤로 가지 않으므로 사용법 오류는 env를 읽지 않고, 안건 파일 오류는 DB에 연결하지 않는다. 둘 다 1로 끝난다. 연결한 뒤에는 실패해도 닫는다.
- 인덱스는 `set --yes`만 만든다. 서버도 켤 때 같은 인덱스를 보장하고, 다른 명령은 인덱스가 없어도 결과가 같다.
- 연결하면 하위 명령보다 먼저 stderr에 `대상 DB: <이름> (<호스트>)`를 찍는다. DB 이름 자리에 접속 문자열을 잘못 넣어도 가려서 찍고 호스트는 남긴다.
- env가 잘못되면 필드 이름만, DB 오류면 접속 문자열을 가리고 숨은 문자를 드러낸 메시지를 stderr에 찍고 2로 끝난다. 명령의 DB 오류와 닫기 오류가 겹치면 명령의 오류만 찍는다.
- **문항 찍기**: 미리 보기, `show`, `tally`는 문항의 숨은 문자를 `escapeHiddenChars`로 `\uXXXX`로 바꿔 찍는다. 바꾸는 문자는 이름 찍기와 같아서 변이 선택자나 ZWJ가 든 이모지도 풀려 보인다. 탭은 안건 파일이 받고 선택지를 맞추는 데 쓰므로 그대로 찍는다. 역슬래시도 늘리지 않아 글자 그대로의 `\u202e`와 U+202E가 같은 모양이 된다. 저장하는 문항과 게임 화면으로 보내는 문항은 원문이다.
- **마감과 재개**: `close`와 `open`은 열림 값을 바꾸는 요청 하나의 답으로 결과를 찍고 안건을 다시 읽지 않는다(`setAgendaOpen`이 바뀐 안건을 돌려주고, 안건이 없으면 `null`이다). 그래서 바꾼 뒤의 읽기가 끊겨 실패로 끝나는 일이 없다. 저장된 안건이 스키마에 맞지 않으면 값은 바뀐 채 2로 끝난다. 쓰기라서 시간 제한이 없고, DB가 답하지 않으면 기다린다.
- `tally`는 선택 길이가 문항 수와 다른 투표를 세지 않고 건수만 따로 찍는다.
- 원본처럼 운영자는 DB에서 개인의 선택을 볼 수 있다. `tally`는 개수만 찍는다.

### 접속 문자열 가리기와 숨은 문자

가리는 줄은 넷이고 모두 `opsOutput.ts`의 `maskedMessage`를 거친다. 새 운영 명령도 접속 문자열이나 숨은 문자가 섞일 수 있는 오류나 설정값은 이 함수로 찍는다.

- `DB 오류:` 줄(`ops:vote`, `ops:family`, `ops:house`, `ops:account`, `ops:names`). `dbErrorLine`이 만든다.
- `대상 DB:` 줄(다섯 명령). 공용 연결 절차 `runConnected`가 가리므로 진입점은 값을 그대로 넘긴다.
- `ops:vote set <파일>`의 `파일을 읽을 수 없습니다:` 줄.
- `ops:house`의 `월드 파일을 읽지 못했습니다:` 줄.

네 줄 모두 다음 순서로 바꾼다.

1. 접속 문자열을 가린다. 가리는 규칙이 원문의 공백을 보고 범위를 정하므로 먼저 한다.
2. 줄바꿈, 탭, U+2028, U+2029를 비롯한 공백류 문자를 이어진 만큼 보통 공백 하나로 바꿔 한 줄로 만든다. BOM(U+FEFF)은 JavaScript의 `\s`에 들지만 공백으로 보지 않는다.
3. 남은 제어 문자와 숨은 문자를 `escapeHiddenChars`로 `\uXXXX`로 바꾼다(ESC는 `\u001b`, BOM은 `\ufeff`). 바꾸는 문자는 [`family-guild.md`](family-guild.md) §운영 명령의 이름 찍기와 같다. 역슬래시는 늘리지 않아 파일 경로를 그대로 읽을 수 있다. 그래서 글자 그대로의 `\u001b`와 ESC가 같은 모양이 된다.

가리는 범위는 이렇게 정한다. 스킴(`mongodb://`·`mongodb+srv://`, 대소문자 무관)마다 다음 스킴이나 메시지 끝까지를 범위로 보고, 위에서부터 처음 맞는 줄을 따른다. 가린 자리는 `<접속 문자열>`이다.

스킴을 찾을 때만 글자 사이에 낀 숨은 문자와 보통 공백 아닌 공백을 무시한다. 숨은 문자는 3에서 드러내는 문자와 같고 줄바꿈과 탭도 든다. 보통 공백 아닌 공백은 유니코드 분류 `Zs`에서 U+0020을 뺀 전부(U+00A0, U+3000 등)이고, 3에서 드러내지 않는다. 범위와 아래 표의 규칙은 이 문자들을 지우지 않은 원문에 적용한다. BOM은 이어진 글자로 보므로 가리는 범위를 끊지 않는다.

| 범위의 모양 | 처리 |
|---|---|
| `@`가 있음 | 스킴부터 마지막 `@`와 그 뒤에 이어진 공백 아닌 글자까지 가린다. 호스트까지 적힌 문자열이면 비밀번호에 공백이나 `@`가 있어도 남지 않는다 |
| 스킴 바로 뒤가 공백이나 끝이거나, 닫는 따옴표와 그 뒤의 공백·구두점(`,` `.` `;` `:` `)` `]` `}`)·끝 | 그대로 둔다. 드라이버의 안내 문구(`"mongodb://",`)를 읽을 수 있다 |
| 그 밖 | 공백 앞까지 가린다 |

- 뒤에 다른 `@`가 있으면 그 사이의 문구까지 넓게 가린다. 문구를 조금 잃는 편이 비밀번호가 남는 것보다 낫다.
- 호스트 앞에서 잘린 문자열은 공백 뒤가 남을 수 있다. `mongodb://ops:my pw`는 `pw`가, `mongodb://ops:p@ss pw`는 `pw`가 남는다. 바로 뒤에 다른 접속 문자열이 이어져도 같고, 그 스킴에 숨은 문자나 공백이 끼어 있어도 같다.
- `@` 없이 스킴 바로 뒤에서 줄이 바뀌거나 공백이 오면 안내 문구로 보아 그 뒤를 가리지 않는다.
- 이름 인자를 거부하는 `containsConnectionScheme`도 같은 방법으로 스킴을 찾는다. 사람이 보기에만 비슷한 글자(전각, 키릴 문자)로 쓴 스킴과, 글자 사이에 보통 공백(U+0020)이 낀 스킴은 찾지 못한다. 보통 공백이 다른 공백이나 숨은 문자와 섞여 끼어도 같다.
- **비밀번호의 특수문자는 퍼센트 인코딩한다**(`@`는 `%40`, `/`는 `%2F`, `:`는 `%3A`, `?`는 `%3F`, `#`은 `%23`, `[`는 `%5B`, `]`는 `%5D`, `%`는 `%25`). 인코딩하지 않은 `@` 뒤에 `/`나 `?`가 있으면 드라이버가 그 사이의 비밀번호 조각을 호스트로 읽을 수 있고, 그 조각이 오류 줄이나 `대상 DB:` 줄의 호스트 자리에 나올 수 있다. 스킴이 없는 조각은 평범한 호스트와 구분할 수 없어 가리지 못한다.
- 가려서 찍는 것은 위 네 줄뿐이다. `pnpm`은 실행한 명령과 인자를 스스로 화면에 찍으므로 인자에 넣은 접속 문자열은 그대로 나온다(`pnpm -s`면 찍지 않는다). `ops:family`, `ops:house`, `ops:account`는 이름 인자에 접속 문자열이 있으면 되비추지 않고 거부한다([`family-guild.md`](family-guild.md) §운영 명령). `ops:family`, `ops:house`, `ops:names`가 찍는 DB의 이름은 가리지 않는다.

### 안건 파일

원본 `ISSUE` 형식의 UTF-8 텍스트다. 첫 줄이 문항 수, 둘째 줄부터 한 줄에 문항 하나이고 선택지는 문항 줄 안에 적는다.

```
2
새 사냥터를 열까요? a) 연다 b) 미룬다
다음 행사는? a) 무술대회 b) 보물찾기 c) 없음
```

| 입력 | 결과 |
|---|---|
| 첫 줄이 숫자로 시작하지 않음, 0 이하, 문항 없음 | 오류 |
| 쓰는 문항이 비었거나 500자 초과, 제어 문자(U+0000~U+001F와 U+007F, 탭 제외) 포함 | 오류 |
| UTF-8이 아님 | 읽기 오류 |
| 첫 줄의 둘째 낱말(직업 이름) | 무시 + 경고 |
| 문항 수가 79 초과 | 79문항까지 + 경고 |
| 줄이 문항 수보다 적음 / 많음 | 적은 쪽에 맞춤 + 경고 |

파일 끝의 빈 줄은 버리고, 문항 앞뒤 공백은 보존한다.

### 운영 명령을 더할 때

`packages/server/src/ops/`에 로직 `<이름>Cli.ts`와 연결만 하는 진입점 `<이름>Main.ts`를 두고, `package.json`에 `ops:<도메인>`을 더한다. env는 `opsEnv.ts`를, 종료 코드, `--yes`, 하위 명령 고르기, 거부는 `opsCommand.ts`를 쓴다. 캐릭터 이름 인자는 `parseCharacterName`으로 받아 접속 문자열을 거부한다. 본체는 DB 없이 알 수 있는 입력 오류를 모두 거부한 뒤 `opsConnection.ts`의 `readOpsEnv`, `runConnected` 순서로 부르고, 진입점은 env 읽기·연결·출력을 주입만 한다. `runConnected`는 던진 것을 모두 DB 오류(2)로 알리므로, 연결한 뒤의 거부는 `runConnected` 밖으로 던지지 말고 종료 코드로 돌려준다. `Rejection`을 던졌으면 넘기는 함수 안에서 잡아 `reportRejection`으로 바꾼다. 진입점은 커버리지에서 빼고, `knip`은 `package.json`의 `ops:*` 스크립트에서 진입점으로 잡는다.

## 원본과의 알려진 차이

- `y` 뒤 중단해도 기존 투표가 남는다. 원본은 `y`에서 바로 지웠다.
- 문항을 받은 사이 안건이 바뀌면 확정을 거부한다.
- 2번부터의 문항은 스크롤이 아니라 입력란 힌트에만 보인다. 힌트도 연속 공백을 그대로 보인다.
- 원본 파일 입출력의 결함(머리 줄을 문항으로 찍기, 줄바꿈 없는 마지막 문항 누락, 문항 수 0 이하에서 한 문항 저장, 자르지 않는 덮어쓰기)은 재현하지 않는다.
- 투표는 계정이 아니라 캐릭터마다 한 건이다. 원본도 같다.

## 제약

- `lastRevision`을 쓰지 않는 이전 빌드에서 지운 안건의 번호는 남아 있지 않다. 이 문서가 아직 없으면 그 뒤 첫 등록은 한 번 revision 1부터 시작한다.
- `lastRevision` 문서가 스키마에 맞지 않으면 `set --yes`가 오류로 끝나고 안건을 쓰지 않는다. `remove`로 고쳐지지 않을 수 있으므로 DB에서 직접 바로잡는다. 정상 경로로는 생기지 않는다.
- 등록과 삭제를 동시에 실행하면 같은 revision이 다시 나올 수 있다. 운영자는 한 번에 하나만 실행한다.

## 결정

| 결정 | 근거 |
|---|---|
| D2 원본 판정·문구를 순서대로 옮기고 파일 형식 결함은 재현하지 않는다 | #347 완료 기준. 결함은 문서 저장에서 생기지 않는다 |
| D7 무적 이상은 나이를 보지 않고, 투표소는 모든 직업이 본다 | 원본 :198·:202 |
| D8 안건은 고정 `_id` 문서 하나다 | 원본 `ISSUE` 파일 하나에 대응한다. 500자는 원본 줄 버퍼 1024바이트에 맞춘 값이다 |
| D9 투표는 `_id`가 캐릭터 id인 문서 하나이고 즉시 쓴다 | 원본 `vote/<이름>_v`에 대응한다. "이미 투표" 조회가 `_id` 한 번이고 이름 재사용과 무관하다. 캐릭터 문서와 묶을 원자성이 없다 |
| D10 안건 교체는 revision을 올리고 옛 투표를 지우며, 다른 revision의 확정은 거부한다. 안건을 지워도 번호를 `lastRevision`에 남겨 잇는다 | 다른 안건의 선택을 받으면 문항과 선택의 대응이 깨진다. 안건 문서를 남겨 "지워짐"을 표시하면 이전 빌드의 strict 스키마가 던지고, 새 컬렉션은 문서 하나에 과하다 |
| `lastRevision`은 안건을 지울 때만 쓰고, 이 문서가 없던 때 지운 번호는 채우지 않는다 | 안건이 있으면 안건 문서가 번호를 갖는다. 등록마다 쓰면 두 곳이 어긋날 수 있다. 이미 지운 번호는 남아 있지 않다 |
| D11 안건 없음과 마감을 나눈다 | 마감은 투표를 보존해 집계할 수 있다 |
| D12 운영은 게임 밖 명령으로 하고, 지우는 명령은 `--yes`가 없으면 미리 보기만 한다 | 원본에도 게임 안 명령이 없다. 서버 패키지 안에 두어 저장소·스키마를 그대로 쓴다 |
| `ops:vote`의 인덱스는 등록할 때만 만든다 | 읽기 명령과 미리 보기가 DDL을 실행하지 않는다. 서버가 켤 때 만든다 |
| `ops:vote`, `ops:family`, `ops:house`, `ops:account`, `ops:names`가 같은 순서와 공용 연결 절차를 쓴다 | 사용법만 틀려도 운영 DB에 연결하던 같은 결함이 있었다. 공용 함수를 쓰면 진입점은 주입만 한다 |
| `ops:family`의 두목이 실제로 있는지는 연결한 뒤에 확인한다 | DB에서 찾아야만 맞는지 알 수 있다 |
| 호스트로 잘못 읽힌 비밀번호 조각은 코드로 가리지 않는다 | 스킴이 없어 평범한 호스트와 구분할 수 없다. 모든 호스트를 가리면 어느 DB인지 알 수 없다 |
| 접속 문자열은 뒤에 오는 다른 `@`까지 넓게 가린다 | 오류 줄은 운영자가 복사해 공유한다. 문구를 조금 잃는 편이 안전하다 |
| 오류 줄은 접속 문자열을 가린 뒤에 숨은 문자를 드러낸다 | 비밀번호를 가리는 규칙이 원문을 봐야 한다 |
| 숨은 문자와 보통 공백 아닌 공백을 무시하는 것은 스킴을 찾을 때뿐이다 | 원문에서 지우고 처리하면 오류 줄에서 숨은 문자가 있었다는 사실이 사라진다. 드러내는 문자의 규칙은 이름 출력과 함께 써서, 공백까지 넓히면 이름의 공백이 코드 표기로 바뀐다 |
| 스킴을 찾을 때 무시하는 공백은 U+0020을 뺀 `Zs` 전부다 | 문자를 골라 적으면 빠진 것이 다시 빈틈이 된다 |
| 보통 공백이 낀 스킴은 찾지 않는다 | 보통 글까지 스킴으로 보면 가리는 범위가 넓어진다. 보통 공백이 낀 문자열은 접속 문자열로 쓰지 않는다 |
| 숨은 문자가 우연히 낀 안내 문구를 가릴 수 있어도 넓게 가린다 | 문구를 조금 잃는 편이 비밀번호가 남는 것보다 낫다 |
| BOM은 드러내고 U+2028, U+2029는 공백으로 줄인다 | 두 문자는 줄바꿈이고 오류는 한 줄로 찍는다. BOM은 줄도 공백도 아니다 |
| 공용 명령 처리는 `opsOutput.ts`에 합치지 않고 `opsCommand.ts`에 둔다. `ops:names`는 쓰지 않는다 | 출력 가리기와 명령 고르기는 다른 일이다. `ops:names`가 함께 쓸 것은 종료 코드 0 하나뿐이다 |
| D13 안건 입력은 원본 `ISSUE` 형식이다 | 원본 운영 절차를 그대로 쓰고, 조용히 이상하게 동작하던 입력은 오류·경고로 바꾼다 |
| D14 여러 단계 입력은 composer가 맡고 서버는 확정 하나만 받는다 | 우편·대장간 선례. 끊겨도 반쪽 투표가 없다 |
| D15 `y`만으로 기존 투표를 지우지 않는다 | 잘못 누르거나 끊기면 투표가 조용히 사라진다 |
| D16 확정 때 나이·투표소·안건을 다시 보고, 나이·투표소는 저장 직전에 한 번 더 본다 | 원본은 입력 중 이동할 수 없었지만 포트는 버튼으로 움직일 수 있다. 명령을 겹쳐 보내면 레인에서 기다리는 동안에도 움직일 수 있다 |
| D17 열기와 확정이 투표 전용 레인 하나를 나눠 쓴다 | 한 캐릭터의 순서를 지키고 연타가 DB 조회를 쌓지 않는다 |
| 입력란 힌트는 모든 대화에서 연속 공백을 보존한다 | 공백으로 맞춘 문항이 로그와 같게 보인다. 대장간의 질문도 원문의 공백대로 보인다 |
| D20 1번 문항은 로그, 나머지는 힌트로 보인다 | 1번 문항은 `vote:composing`의 로그 줄이 이미 보인다. 갈래 공통 구조를 넓히지 않는다 |
| D22 직업 제한을 옮기지 않는다 | 원본에서 실행되지 않는 코드다 |
| D26 삭제된 캐릭터의 투표를 집계에 넣는다 | 원본과 같다 |

## 테스트 위치

| 파일 | 고정하는 것 |
|---|---|
| `packages/shared/src/protocol/voteCommands.test.ts`·`voteEvents.test.ts` | 스키마 경계, 원문 문구 |
| `packages/server/src/vote/voteRules.test.ts` | 원본 조건식 대조 |
| `packages/server/src/ws/handlers/vote.test.ts`·`vote.lane.test.ts`·`ws/router.vote.test.ts` | 판정 갈래, 레인 포화·저장소 오류·라이브 없음, 레인 안 재확인, 묶음이 있을 때만 등록 |
| `packages/server/src/repo/voteRepository.test.ts` | 실 Mongo: 교체·마감·삭제·덮어쓰기·경계 스키마, 삭제 뒤 revision 잇기 |
| `packages/server/src/vote/voteService.revision.test.ts` | 실 Mongo: 안건을 지우고 새로 올리면 옛 문항의 확정을 거부 |
| `packages/server/src/vote/agendaText.test.ts`·`.property.test.ts` | 안건 파일 표, 왕복, 던지지 않음 |
| `packages/server/src/ops/voteAgendaCli.test.ts`·`opsEnv.test.ts` | 하위 명령의 출력·종료 코드, 문항의 숨은 문자, 값 비노출 |
| `packages/server/src/ops/voteAgendaCli.order.test.ts`·`opsConnection.test.ts` | 실행 순서·인덱스, 공용 연결 절차와 닫기 |
| `packages/server/src/ops/opsOutput.test.ts`·`opsOutput.hiddenScheme.test.ts`·`opsOutput.spaceScheme.test.ts`·`opsOutput.bom.test.ts` | 접속 문자열 가리기와 숨은 문자, 숨은 문자나 공백이 낀 스킴, BOM과 공백류 |
| `packages/server/src/world/roomFlags.relect.data.test.ts` | 실데이터의 투표소 방 |
| `packages/server/src/ws/voteLiveWorld.integration.test.ts` | 실소켓·실 Mongo: 열기 → 확정 → 다시 열기 → 안건 교체 |
| `packages/client/src/commandLine/composerVote.test.ts`·`.property.test.ts`·`interpretVoteCommand.test.ts`·`interpretCommandLine.vote.property.test.ts` | composer 갈래, 입력란 해석 |
| `packages/client/src/components/describeVoteEvent.test.ts`·`GameLog.vote.test.tsx`·`packages/client/src/App.vote.test.tsx` | 문구, 공백 보존, 화면 연결 |

## 범위 밖

- 게임 안 안건 등록·집계·결과 공지 명령, 투표 미리 보기.
- `대화`(talk) — [`monster-talk.md`](monster-talk.md)가 다룬다.

## 관련 문서

- [`play-time-age.md`](play-time-age.md) — 나이와 누적 접속 시간
- [`mail.md`](mail.md) — composer 계약
- [`persistence.md`](persistence.md) — 저장소 목록·부팅 순서
- [`smithy-forge.md`](smithy-forge.md) — 무상태 확정 선례
- [`command-line-verbs.md`](command-line-verbs.md) — 남는 passthrough 동사
- [`user-finger.md`](user-finger.md)·[`help-welcome.md`](help-welcome.md) — #347의 앞 갈래
