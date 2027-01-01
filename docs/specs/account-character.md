# 계정·캐릭터 라이프사이클 (E5)

> [`auth-session.md`](auth-session.md)(E3-2)가 세운 `SessionAuthPort` DIP 확장 지점(seam)·세션 FSM의 **실 구현**. account 독립 모델(accounts 컬렉션 + accountRepository)·character↔account 링크·firebase 세션 쿠키 실 어댑터(주입 verifier seam)·캐릭터 만들기와 삭제의 규칙·선택/진입/재개 연결·soft-delete(자살)·RBAC `assertRole` seam을 얹고, 포트 계약을 sync→async로 마이그레이션한다. 게임 규칙(E6)·파생 스탯(#80)은 범위 밖이다. `assertRole`을 쓰는 관리 명령은 [`admin-commands.md`](admin-commands.md)가 기준이다.

## 개요

무한 포팅의 계정·캐릭터 도메인 계층이다. [`auth-session.md`](auth-session.md)(E3-2)가 인증 게이트·세션 FSM(`characterSelect → command`)·`SessionAuthPort` seam·in-memory 어댑터를, [`persistence.md`](persistence.md)(E2-1)가 repository 계층·문서 스키마를 확립했다. E3-2는 실 firebase-admin 어댑터·`accountId` Mongo 영구화를 E5로 명시 위임했고, 이 계층이 그 실 구현이다. 클라 진입 UI([`session-entry.md`](session-entry.md), E10)가 쓰는 목록, 선택, 만들기, 삭제, 재개에 실 백엔드를 연결한다.

원작 무한은 account 독립 객체 없이 "이름=크리덴셜=파일키" flat namespace였고(게임 분석 A12 §5), 재설계는 account(1)→character(N)로 승급한다(A12 §9). 원작 캐릭터 생성은 create_ply 8단계 대화형 상태머신(A12 §3·A7 §8)이며 이름은 그 앞 login 상태머신에서 받았다(이름=인증 크리덴셜). 재설계는 Firebase가 인증을 담당하므로 **비밀번호(원작 구현 방식)를 제거**하고 이름(더 이상 크리덴셜 아님)을 다른 선택과 함께 한 명령으로 받는다. 자살(suicide)의 `system("mv")` 무덤 이동 셸(원작 구현 방식)도 제거하고 status 플래그 soft-delete로 대체한다.

계층 경계는 세 가지다.

1. **firebase 결합 ↔ 어댑터 로직** — 어댑터는 firebase-admin을 직접 import하지 않고 주입된 `SessionCookieVerifier`(`(cookie)=>Promise<{uid}|null>`) seam 뒤에 둔다. concrete verifier는 부팅(index.ts)에서만 firebase-admin을 조립한다(DIP — 실 creds 없이 어댑터 전체 테스트 가능).
2. **account 신원 ↔ character 소유** — firebase uid=accountId로 account를 upsert 승급하고, character는 `accountId` FK로 소유 계정을 역참조한다(1:N). 소유권은 `assertOwnership(accountId, characterId)`로만 판정한다.
3. **순수 결정 ↔ 부수효과(async)** — E3-2의 3층 FSM(순수 decider → 주입 emit StateHandler → 연결)을 보존하되, 포트 I/O가 실 Mongo·firebase가 되면서 StateHandler·연결층을 Promise 기반으로 전환한다. 순수 decider는 포트를 호출하지 않아 sync로 유지한다.

## 구조 / 스키마

### account 스키마 (`packages/shared/src/schema/account.ts`)

`accountSchema` = `z.strictObject`, `z.infer`로만 타입 파생([`persistence.md`](persistence.md) 관례):

| 필드 | 타입 | 비고 |
|------|------|------|
| `_id` | `string().min(1)` | firebase uid 자연키 |
| `email` | `email().optional()` | firebase 부가정보, 게임 필수 아님 |
| `role` | `enum(['player','builder','dm','admin']).default('player')` | RBAC 서열(§동작 assertRole) |
| `status` | `enum(['active','banned']).default('active')` | 계정 상태 |
| `createdAt` | `coerce.date()` | 최초 upsert 시각 |

role enum 선언 순서는 assertRole 서열(player < builder < dm < admin)과 일치시킨다 — enum index는 검증에 무관하나 소비자가 index를 rank로 오용하는 함정을 없앤다(rank는 명시 `ROLE_RANK` 맵이 담당).

### character 스키마 링크 (`packages/shared/src/schema/character.ts`)

E2-1 `characterSchema`에 계정 링크·soft-delete·만들 때 고른 스칼라를 더한다(기존 필드·순서 보존):

- `accountId: string().min(1)` — 소유 계정 필수 FK(`account._id`).
- `status: enum(['active','deleted']).default('active')` + `deletedAt: coerce.date().optional()` — soft-delete graveyard 필드.
- `gender`·`weapon: int().optional()` — 만들 때 고른 원시 스칼라. `.default()`가 아닌 `.optional()`이라(deletedAt 선례) 기존 fixture를 깨지 않고 `createCharacter`가 항상 채운다. 생성은 숙련 누적값(`weaponProficiency`)을 저장하지 않는다. 필드가 없는 동안 `weapon`이 가리키는 칸을 1024로 읽는다([combat.md](combat.md) §무기 숙련).
- `alignment: int().min(-1000).max(1000)` — **required**. 원본 성향 스칼라이며 gender·weapon과 달리 필수다: 학습 게이트(study OGOODO/OEVILO)와 전투 상태(`PlayerCombatState.alignment`)가 매 판정마다 값을 요구해, 값이 없는 것을 허용하면 소비 지점마다 폴백이 흩어진다. 만들 때 고르는 값이 아니다 — 생성 경로(`FirebaseSessionAuthAdapter`)는 성향을 항상 `0`으로 싣고(command1.c:217) 만들 때의 선/악 선택(`dto.alignment`, 1=선·2=악)은 `chaos: dto.alignment === 2`로 옮긴다(PvP 동의, command1.c:302-316. 선도 `chaos: false`를 명시한다). 여기에 `?? undefined` 같은 선택 필드 관용을 도입하면 insert 경로의 `characterSchema.parse`가 throw한다. 선택 코드의 범위는 만들기 명령의 스키마가 강제하고, 스키마는 `-1000..+1000` 범위를 강제한다. 구버전 문서는 load 직전 `backfillCharacterV6`(없음→0)·`backfillCharacterV8`(v7 이하→무조건 0)이 맞춘다. 상세는 [character-flags.md](character-flags.md).
- `noTells`·`noBroadcast`·`noCheer: boolean().optional()` — 수신 거부 필드(#37, PIGNOR 35·PNOBRD 3·PNOBR2 50). 키 없음 = 꺼짐 = 듣는다이고, 끄기는 키를 지우지 않고 `false` 대입이다. optional이라 `schemaVersion`을 올리지 않고 기존 문서를 고치는 backfill도 없다. 판정에 쓰는 곳은 전역 채널 fan-out과 이야기 핸들러뿐이라(설정 핸들러는 토글·목록 변환에만 읽는다) `composeCharacterFlags`에 넣지 않는다([character-flags.md](character-flags.md) §수신 거부).
- **설정 목록·해제 키** — 설정 명령의 키는 도망수치·패거리귀환·수동공격에 이야기듣기(`tells`)·잡담듣기(`broadcast`)·환호듣기(`cheer`)를 더한 여섯이고, 목록에는 `이야기듣기`·`잡담듣기`·`환호듣기` 세 줄이 도망수치 줄 앞에 붙는다(듣는 중이면 `설정`, 거부 중이면 `미설정`). 세 수신 거부 키의 설정은 토글이다. 해제 키는 `이야기듣기거부`(`tells`)·`잡담듣기거부`(`broadcast`) 둘이고 환호듣기거부 해제는 없다(원본 `clear()`에 갈래가 없다). 와이어는 [protocol-commands.md](protocol-commands.md)(명령)·[protocol-events.md](protocol-events.md)(이벤트)가 기준이다.

### accountRepository (`packages/server/src/repo/accountRepository.ts`)

accounts 컬렉션(`_id`=firebase uid) 저장소. 생성자 주입(`Db`), insert 직후·find 직후 `accountSchema.parse` 경계 검증([`persistence.md`](persistence.md) repository 관례).

- `upsert(input)` — `findOneAndUpdate({_id}, {$setOnInsert: {role:'player', status:'active', createdAt, email?}}, {upsert:true, returnDocument:'after'})`. `$setOnInsert`라 이미 존재하면 role·status를 덮지 않는다(멱등 — 최초 인증 승급 경로).
- `findById`·`updateRole`·`setStatus` — patch는 `accountSchema.shape.role/status.removeDefault()`로 검증한다. `.partial()`을 쓰면 default가 patch에 없는 반대 필드에 다시 동작해 `$set`이 그 필드를 기본값으로 덮는 silent lost-write가 나므로 default를 벗긴 스키마로 넘긴 값만 검증한다. matchedCount===0이면 `DocumentNotFoundError`.
- `init()` — no-op. `_id`가 firebase uid 자연키라 Mongo 기본 `_id` 인덱스로 유일성이 충족된다(별도 인덱스 불필요, email 인덱스는 소비자로 defer).

### characterRepository 확장 (`packages/server/src/repo/characterRepository.ts`)

E2-1 저장소에 계정 조회·soft-delete를 더한다:

- `findByAccount(accountId)` — `find({ accountId, status: { $ne: 'deleted' } })`. graveyard 캐릭터를 목록에서 배제한다(재로그인 차단 불변식). name unique 인덱스는 보존.
- `countByAccount(accountId)` — 같은 조건으로 문서를 받지 않고 개수만 센다. 캐릭터 수 상한이 쓴다(아래 「캐릭터 수 상한」).
- `findAccountRefByName(name)` — 캐릭터의 이름으로 저장된 이름과 계정 id를 찾는다. 이름 규칙은 `findActiveByName`과 같고, 살아 있는 캐릭터가 없으면 지운 캐릭터에서 찾는다. `*제한`과 `ops:account`가 쓴다.
- 이름 유일성 — 새 캐릭터는 영문 대소문자만 다른 이름과도 겹칠 수 없다. 저장 필드 `nameKey`, 인덱스, `insert`·`isNameTaken`·`listNameOverlaps`의 규칙과 되돌리기 절차는 [`persistence.md`](persistence.md) 「캐릭터 이름의 유일성」이 기준이다.
- `init() += createIndex({ accountId: 1 })`(non-unique — 한 계정이 여러 캐릭터 소유). 기존 name unique 인덱스 생성은 보존.
- `softDelete(id)` — `updateById(id, { status: 'deleted', deletedAt })`. 물리 `deleteById` 미사용. `findById`는 여전히 문서를 돌려줘 감사·복원 여지를 남긴다(하드 삭제와 구별). matchedCount===0이면 `DocumentNotFoundError`.
- patch 검증 스키마는 `status.removeDefault()`를 벗겨 파생한다(accountRepository와 동일 이유) — status를 뺀 부분 패치가 무덤 문서를 `active`로 부활시키는 silent write를 막는다.

### 실 어댑터 + verifier seam (`packages/server/src/auth/`)

- `sessionCookieVerifier.ts` — `SessionCookieVerifier = (cookie: string) => Promise<{ uid: string } | null>` 주입 seam 타입. `null`은 인증 실패(무효, 만료, 취소, 중지되거나 지워진 사용자)이고 장애는 throw다. 어댑터는 이 함수만 주입받고 firebase-admin을 import하지 않는다.
- `firebaseSessionAuthAdapter.ts` — `SessionAuthPort` 실 구현. 생성자 주입(verifier, accountRepository, characterRepository, 전역 싱글턴 미조회). 매핑 규약: `CharacterSummary.characterId = Character._id`, 요약 `level`은 파생 미존재라 dev 기본값 1(#80과 일치시키기 전).
- `firebaseVerifier.ts` — `createFirebaseVerifier(projectId)`가 `verifySessionCookie(cookie, true)`를 `SessionCookieVerifier`로, `createFirebaseIssuer(projectId)`가 `verifyIdToken(idToken, true)`와 `createSessionCookie`를 발급 seam `SessionIssuer`(`sessionIssuer.ts`)로 감싼다. 두 검증 모두 취소까지 본다. `getApps().length` 가드로 애플리케이션 기본 자격증명을 써서 1회 초기화한다. 오류를 거부와 장애로 가르는 판단은 `firebaseAuthError.ts`에 있다. **firebase-admin import는 이 파일과 index.ts로만 국한**(어댑터는 firebase-agnostic). 연결 코드라 커버리지에서 제외하고, `firebaseVerifier.test.ts`가 SDK를 바꿔 넣어 넘기는 인자와 오류의 구분을 본다.
- `assertRole.ts` — `assertRole(account, requiredRole)` 순수 함수. `ROLE_RANK` 맵(player=0<builder<dm<admin)으로 `rank(account.role) >= rank(requiredRole)`면 void, 미달이면 `RoleError`. 위계 비교(정확 일치 아님 — dm은 builder 게이트 통과). 비-enum role 누출 시 `undefined >= n`이 false라 fail-closed. 같은 파일의 `outranks(actor, target)`은 역할이 더 높은지를 보고 `*제한`이 쓴다.
- 종족 스탯 보정 `applyRaceModifiers`는 `shared`의 `protocol/raceModifiers.ts`에 있다(a7 §7 테이블). 화면의 보정한 값과 저장하는 값이 같은 표에서 나온다. stats 순서는 [str,dex,con,int,piety]이고 새 튜플을 돌려준다.

### 만들기와 삭제의 처리 (`packages/server/src/ws/fsm/characterRequests.ts`)

선택 상태에서 온 `session:createCharacter`와 `session:deleteCharacter`를 처리한다. 서버와 화면이 함께 쓰는 값은 `shared`에 둔다.

| 모듈(`packages/shared/src/protocol/`) | 담는 것 |
|---|---|
| `characterCreation.ts` | 고를 수 있는 값의 범위와 이름, 캐릭터 상한 `MAX_CHARACTERS_PER_ACCOUNT`, 삭제를 확인하는 글 `DELETE_CONFIRM_VALUE` |
| `characterName.ts` | 이름의 규칙 `checkCharacterName`([`auth-session.md`](auth-session.md) 「세션 FSM」) |
| `sessionCommands.ts` | 두 명령의 스키마([`protocol-commands.md`](protocol-commands.md)) |
| `raceModifiers.ts` | 종족 보정표 |

### env·부팅 연결 (`packages/server/src/config/env.ts`, `index.ts`)

- `FIREBASE_PROJECT_ID: z.string().optional()` — 실 세션 쿠키 검증 어댑터(`DEV_LOGIN_ENABLED=false` 경로) 조립에만 쓰인다. dev 부팅은 요구하지 않아 optional이나, 실 어댑터 조립 시점에 없으면 fail-fast로 방어. `FIREBASE_WEB_API_KEY`와 `FIREBASE_AUTH_DOMAIN`도 같다([`auth-session.md`](auth-session.md) 「로그인과 로그아웃」).
- `index.ts` — `DEV_LOGIN_ENABLED` off면 accountRepository·characterRepository + concrete verifier로 `FirebaseSessionAuthAdapter`를 조립해 주입하고, on이면 dev 시드 인메모리 어댑터를 연결한다(기존 dev 경로 보존). 부팅 init 배치에 `accountRepository.init()`을 추가(기존 objects·characters·bank init 보존).

## 동작

### 신원 확립·account 승급

브라우저 upgrade의 세션 쿠키가 인증 게이트([`auth-session.md`](auth-session.md))를 지나 `validateSessionCookie(cookie)`에 도달한다. 어댑터는 주입 verifier로 uid를 얻고(null이면 인증 실패다. throw는 장애이므로 삼키지 않고 그대로 던져 500이 된다), 성공 시 accountId=uid로 account를 upsert 승급한다(없으면 role='player' 생성). upsert는 in-process `upsertedAccounts` Set(dedup 캐시)로 처음 본 accountId만 호출한다 — 멱등 write를 hot path(upgrade)에서 매번 반복하지 않는다(add는 upsert resolve **후**라 실패 시 재시도가 오염되지 않는다). verify 결과 자체는 캐싱하지 않는다(verify는 연결당 1회이지 프레임당 아님). 업서트 뒤에는 매번 계정 문서를 읽어 `status`가 `banned`면 null을 돌려준다. 이 검사는 dedup 캐시와 떨어져 있어 캐시에 있는 계정도 건너뛰지 않는다.

### 캐릭터 만들기

`session:createCharacter`는 고른 것을 모두 싣는다. 값의 범위는 명령 스키마가 막고 `error{bad_payload}`로 답한다. 그다음은 위에서부터 처음 맞는 것으로 끝난다.

| 조건 | 결과 |
|---|---|
| 이름이 규칙에 어긋남 | `session:nameRejected`와 까닭 |
| 캐릭터 자리가 없음 | `error{rule_rejected}`, 이어서 `session:characterList` |
| 이미 있는 이름 | `session:nameRejected{taken}` |
| 그 밖 | 만들고 게임에 들어간다. 만든 뒤 들어가지 못하면 `session:characterList`, 이어서 `error{internal}` |

거부하면 선택 상태에 머문다. 자리와 이름은 `createCharacter`의 오류(`CharacterLimitError`, `CharacterNameTakenError`)로만 안다. 미리 따로 묻지 않는다.

- **능력치** — 다섯 값(str·dex·con·int·piety 순서)이 저마다 3~18이고 합이 54 이하다. 점수가 남아도 된다.
- **종족 보정** — 저장할 때 더한다(`applyRaceModifiers`). 명령에는 보정 전 값을 싣는다. 보정한 뒤에는 3~18을 다시 보지 않는다(원작의 동작이며 결함일 수 있다. clamp는 #80의 read-time bonus가 맡는다).
- **저장하는 값** — 보정한 stats, gold=500, 초기 방, accountId, gender, weapon, chaos(악함이면 true), alignment 0. 파생 HP/MP와 up_level은 #80이 맡는다.

#### 쓸 수 없는 이름

이미 있는 이름은 영문 대소문자만 달라도 쓸 수 없다. 삭제된 캐릭터의 이름도 마찬가지이고 까닭은 `taken`으로 같다.

- ASCII `A-Z`만 접는다. 입력란의 소문자 변환과 이름 조회가 같은 범위다. 이름은 입력한 대소문자로 저장한다.
- `InMemorySessionAuthAdapter`도 모든 계정의 이름을 접어 비교한다. 다만 삭제하면 목록에서 사라지므로 그 이름은 다시 쓸 수 있다.

#### 캐릭터 수 상한

한 계정이 가질 수 있는 살아 있는 캐릭터는 다섯이다(`shared`의 `MAX_CHARACTERS_PER_ACCOUNT`, 포트 정책). 환경 변수로 바꾸지 않는다. `status`가 `deleted`가 아닌 캐릭터만 세므로 하나를 지우면 하나를 만들 수 있다. 개발용 시드 캐릭터는 상한을 보지 않고 넣지만, 셀 때는 그 계정의 캐릭터로 센다.

거부하는 문구는 `캐릭터는 다섯까지 만들 수 있습니다. 새로 만들려면 먼저 캐릭터를 삭제하십시요.`다(포트 문구). 화면은 자리가 없으면 만들기 버튼을 막으므로, 이 거부는 다른 연결이 자리를 채워 화면의 목록이 낡았을 때 나온다. 그래서 목록도 함께 보낸다.

- 상한을 이름보다 먼저 판정한다. 자리가 없고 이름도 이미 있으면 상한으로 거부한다.
- **동시 생성**: 어댑터가 개수를 세고 넣기까지를 계정 id별로 한 번에 하나씩 처리한다(`util/keyedSerial.ts`). 같은 계정의 여러 연결이 함께 만들어도 다섯을 넘지 않는다. 앞의 생성이 실패해도 다음 생성은 진행하고, 다른 계정의 생성은 서로 기다리지 않는다.
- 이미 다섯을 넘게 가진 계정은 모든 캐릭터를 그대로 고르고 플레이하고 지울 수 있다. 다섯보다 적어지기 전에는 새로 만들지 못한다.
- `InMemorySessionAuthAdapter`도 같은 상한과 같은 에러를 쓴다.

### 겹친 이름 점검 — `ops:names`

이 제약이 생기기 전에 만든 캐릭터는 이름이 겹친 채 남아 있을 수 있다. 그 캐릭터들은 그대로 접속하고 플레이한다. 배우자와 두목 기록이 이름을 문자열로 가리켜 일괄 변경이 다른 데이터를 깨뜨리므로 자동으로 고치지 않는다. 점검 명령은 보여 주기만 하고 처리는 운영자가 정한다.

개발은 `pnpm --filter server ops:names check`, 운영은 `node --env-file=<env 파일> packages/server/dist/ops/nameCheckMain.js check`이다. env는 `MONGODB_URI`·`MONGODB_DB_NAME`만 읽는다. DB에 쓰지 않고 인덱스도 만들지 않으므로 서버가 떠 있거나 배포하기 전에도 돌릴 수 있다.

- 인자 → env → DB 연결 순서로 확인하고 앞에서 틀리면 뒤로 가지 않는다. 사용법이 틀리면 env를 읽지도 연결하지도 않는다. 연결한 뒤에는 실패해도 닫는다. 대상 DB 줄과 DB 오류 줄은 [`vote-ballot.md`](vote-ballot.md) §운영 명령과 같다.
- 접은 이름이 같은 캐릭터가 둘 이상인 묶음만 접은 이름 순서로 낸다. 묶음 안은 이름의 코드 유닛 순서이고, 이름이 같으면 id 순서다.
- 캐릭터마다 이름, id, 삭제 여부를 보인다. 접은 이름과 캐릭터 이름은 JSON 문자열로 찍고, `JSON.stringify`가 그대로 두는 숨은 문자까지 `opsOutput.ts`의 `escapeHiddenChars`가 `\uXXXX`로 바꾼다. 바꾸는 문자는 [`family-guild.md`](family-guild.md) §운영 명령의 이름 찍기와 같고, `\b`·`\f`·`\n`·`\r`·`\t`만 짧은 표기로 나온다. 계정 id는 내지 않는다.
- 끝줄은 `겹치는 이름 <n>묶음, 캐릭터 <m>명`이다. 없으면 `겹치는 이름이 없습니다.`이다.
- 종료 코드는 점검을 마치면 0(겹침 유무와 무관), 사용법 오류 1, env·DB 오류 2다.
- 겹친 이름이 있으면 접은 이름이 같은 새 캐릭터는 어떤 대소문자로도 만들 수 없다.

### 선택·진입·재개

`characterSelect`에서 `session:selectCharacter{characterId}`를 받으면 `assertOwnership`으로 소유·상태를 검증한다 — 미존재·타 계정 소유·**status='deleted'** 중 하나면 `OwnershipError`(존재/소유/삭제를 하나로 collapse — 열거 오라클 차단). `findById`가 status를 필터하지 않으므로 이 삭제 검사가 삭제 캐릭터로의 월드 재진입(재로그인 차단 우회)을 막는 유일 지점이다. 통과 시 `session:entered` + `command` 전이. link-dead 재접속은 세션 레지스트리([`session-lifecycle.md`](session-lifecycle.md))를 경유해 `session:resumed`로 재개한다.

### soft-delete(자살)

`session:deleteCharacter`는 `characterId`와 확인하는 글 `confirm`을 싣는다. 위에서부터 처음 맞는 것으로 끝난다.

| 조건 | 결과 |
|---|---|
| `confirm`이 정확히 「찐짜로」가 아님 | DB를 읽지 않고 `error{rule_rejected}` |
| 남의 캐릭터, 없는 캐릭터, 이미 지운 캐릭터 | `error{unauthorized}`, 이어서 `session:characterList` |
| 그 밖 | 지우고 `session:characterList` |

글은 다듬지 않고 견준다. 「찐짜로 」는 다른 글이다(원작 command5.c suicide의 strcmp). 거부에도 목록을 보내는 것은 이미 지웠는데 화면의 목록이 낡은 경우를 맞추기 위해서다.

**게임 안 `목매달기` 입력은 삭제 흐름이 아니다.** 월드 진입 뒤 명령 입력란의 `목매달기`는 와이어 명령이 없고 클라이언트가 송신 없이 `삭제되지 않았습니다. 캐릭터 삭제는 캐릭터 선택 화면에서 하십시요.`로 로컬 거부한다. 삭제는 선택 상태에서만 받고, 선택 화면이 「찐짜로」 확인까지 맡는다(account-environment-commands D11). 원본의 첫 질문(비밀번호·확인)은 내지 않고 원본 미삭제 종결 문장(c5:727-729 "삭제되지 않았습니다.")으로 시작하는 안내만 한다.

`deleteCharacter(accountId, characterId)` 포트 메서드는 **내부에서 `assertOwnership`으로 소유와 삭제 여부를 확인**한 뒤 `softDelete`한다. 처리기는 따로 확인하지 않는다. 원작 비밀번호 확인(구현 방식)·`system("mv")` 셸 이동은 재현하지 않는다(셸 인젝션 표면 제거).

### 조회가 끊겼을 때

DB가 답하지 않으면 조회는 저마다 30초에 끊긴다([`persistence.md`](persistence.md) 「읽기의 시간 제한」). 끊긴 조회는 다른 DB 오류와 같이 `error{internal}`이 되고, 서버는 스스로 다시 조회하지 않는다.

| 끊긴 조회 | 결과 |
|---|---|
| 캐릭터 목록 | 목록이 오지 않는다. 접속 진행 제한이 지나면 서버가 연결을 닫고, 사용자는 다시 연결한다 |
| 선택한 캐릭터의 소유 확인, 캐릭터, 소지품 | 월드에 등록하지 않고 선택 단계에 남는다. 다시 고를 수 있다. 빈 소지품으로 들어가지 않는다 |
| 만들 때 삽입 앞의 조회(개수, 이름) | 캐릭터는 만들어지지 않고 만들기 화면에 고른 내용이 남는다. 다시 누를 수 있다 |
| 만든 뒤의 진입 조회 | 새 목록을 보낸 뒤 오류를 보낸다. 화면은 선택 화면으로 돌아가 만든 캐릭터를 보인다. 목록까지 끊기면 만들기 화면에 남고, 다시 누르면 이미 있는 이름이라고 거부된다. 다시 접속하면 선택 화면에 그 캐릭터가 있다 |
| 상한으로 거부된 뒤의 목록 | 만들기 화면에 남는다. 다시 누르거나 다시 접속하면 풀린다 |
| 삭제의 소유 확인 | 삭제하지 않는다 |
| 삭제를 마친 뒤의 목록 | 삭제는 그대로 남지만 화면에 지운 줄이 보인다. 다시 지우면 권한이 없다는 오류와 함께 목록이 맞는다. 다시 접속해도 맞는다 |

쓰기에는 제한이 없다. 첫 인증의 계정 `upsert`는 DB가 답하지 않으면 계속 기다린다. 캐릭터 삽입도 같아서, 끝나지 않는 삽입이 있으면 같은 계정의 다음 생성은 다시 접속해도 기다린다. 그 삽입이 끝나거나 서버를 다시 시작해야 풀린다. 다른 계정에는 영향이 없다.

### async 마이그레이션·프레임 직렬화

포트 4메서드 + `deleteCharacter`를 Promise 반환으로 전환하고, 그 호출 캐스케이드(StateHandler `onEnter`/`handleInput`/`onExit` → `applyTransition`·`enterState`·`handleSessionFrame`, `gameFrame.ts`의 `accept`/`pass` 분기)를 async로 전파한다. 순수 decider는 포트를 호출하지 않으므로 sync 유지, command/dispatch 분기는 permissionPort가 sync라 sync 유지(경계 보존).

핸들러가 async가 되면 `ws`가 리스너를 await하지 않아 frame 1의 await 중 frame 2가 처리돼 공유 `ctx.state`·deadline이 동시 변이될 수 있다(인간 타이핑 속도라 순차 테스트로 안 잡히는 latent 동시성 버그). **연결당 async 큐**(직전 프레임 Promise에 체이닝하는 tail-promise)로 프레임 처리를 직렬화한다 — 각 프레임은 이전 프레임 완결 뒤에만 시작하고, sync 경로도 순서 보존을 위해 같은 큐를 지난다. 각 await 후 상태 전이 전 `isClosed()` 가드로 죽은 소켓 register/state-write를 차단한다(frame-vs-close 레이스). 큐 내 예외는 기존 방어 try/catch로 격리하고 후속 프레임을 막지 않는다.

만들다 만 내용은 서버에 없다. 다시 접속하면 `characterSelect`부터 시작하고, 고르던 내용은 화면이 갖고 있다([`session-entry.md`](session-entry.md) 「만들던 내용」).

### RBAC seam

`assertRole`은 role 위계 판정 함수만 제공한다. 쓰는 곳은 관리 명령의 처리기 하나다([`admin-commands.md`](admin-commands.md)). `plugin.ts`의 `permissivePermissionAdapter`는 permissive 기본값을 유지한다(실 RBAC 어댑터 미연결). 역할은 운영 명령 `ops:account`로만 바꾼다.

## 제약사항

- **캐릭터 수 상한은 단일 프로세스를 전제로 정확하다** — 생성의 차례가 어댑터 안에만 있다. 배포할 때 옛 서버와 새 서버가 잠시 함께 돌면 그동안은 다섯을 넘을 수 있다. 서버를 둘 이상 돌리게 되면 저장 계층에서 막아야 한다. 삽입이 오류로 끝났는데 DB에는 뒤늦게 반영되면, 그 사이 개수를 센 다음 생성 때문에 다섯을 넘을 수도 있다.
- **만들고 지우기는 제한하지 않는다** — 하루에 만드는 수에 상한이 없고 삭제한 캐릭터의 이름은 풀리지 않는다. 만들고 지우기를 되풀이하면 이름을 계속 차지할 수 있고, 지운 문서도 DB에 쌓인다.
- **구글 쪽 취소와 DB에서 직접 바꾼 정지는 새 접속에서만 막는다** — 이미 들어와 있는 연결은 끊지 않는다. 게임 안의 `*제한`은 정지를 저장한 뒤 그 계정의 접속도 끊는다([`admin-commands.md`](admin-commands.md)).
- **게임 비밀번호 없음** — 인증은 Firebase 세션 쿠키가 담당(ADR D6). account/character 스키마·repository·로그·프로토콜 어디에도 게임 비밀번호를 저장·노출하지 않는다. 게임 안 `암호` 입력도 와이어 명령이 없고, 클라이언트가 송신 없이 `암호가 변경되지 않았습니다. 암호는 로그인 계정에서 바꾸십시요.`로 로컬 거부한다(원본 c11:124-135 "암호가 변경되지 않았습니다."로 시작하는 안내, account-environment-commands D11·OQ3). 클라이언트 상수는 `ACCOUNT_LOCAL_REJECT.passwdGuide`·`suicideGuide`다.
- **파생 스탯·HP/MP 계산은 #80 stats-core** — 생성은 base 스탯(종족 보정 포함)만 채우고, up_level·HP/MP 파생과 read-time clamp는 병렬 토픽이 담당한다. 요약 `level`은 dev 기본값 1.
- **관리 명령은 셋뿐이다** — `*방송`·`*누구`·`*제한`만 있다([`admin-commands.md`](admin-commands.md)). 나머지 DM·빌더 명령은 #533에 남아 있고 `builder` 역할을 쓰는 곳은 없다.
- **Mongo 런타임 마이그레이션 없음** — 영속 프로덕션 character 문서가 없고(legacy 타이/테스토스는 디스크 포맷 fixture이지 Mongo 문서 아님) `accountId` required 전환은 스키마 개정만으로 충분하다.
- **저레벨 자동 퍼지 cron 없음** — 원작 세션 계층에 자동 퍼지 코드가 없다(DM 수동), YAGNI.

## Decisions

| Decision | Rationale |
|---|---|
| 상한: 살아 있는 캐릭터 다섯 | 운영 정책이다 |
| 지운 캐릭터: 세지 않는다 | 세면 다섯을 지운 계정이 다시는 만들지 못한다 |
| 하루에 만드는 수: 제한하지 않는다 | 정책으로 정하지 않았다 |
| 동시 생성: 어댑터 안에서 계정별로 차례를 지킨다 | 서버가 프로세스 하나다. 트랜잭션은 복제 세트를 요구하고, 계정 문서에 수를 적으면 이미 있는 데이터를 옮겨야 한다 |
| 판정 순서: 상한이 이름보다 먼저 | 이름을 바꿔 다시 답해도 만들 수 없다 |
| 상한으로 거부된 뒤: 목록도 보내 선택 화면으로 돌아간다 | 자리를 비워야 만들 수 있고, 지우는 곳이 선택 화면이다 |
| 만들기 버튼: 자리가 없으면 막고 까닭을 적는다 | 버튼만 사라지면 까닭을 알 수 없다 |
