# 구글 계정 로그인 Spec

**Status**: Confirmed
**Date**: 2026-12-25
**Author**: @mario
**Issue**: #208

> **Scope**: 구글 계정으로 로그인하고 로그아웃한다. 서버는 Firebase ID 토큰을 받아 세션 쿠키를 발급하고, 취소된 세션과 정지된 계정을 거부한다(#89). `packages/shared`, `packages/server`, `packages/client`를 고친다.

## 1. Overview

### 1.1 Background

서버는 `__session` 쿠키를 검증만 하고, 쿠키를 만드는 곳은 개발용 `GET /dev/login`뿐이다. 클라이언트에는 로그인 화면이 없다. 쿠키가 없으면 `/game` 업그레이드가 401로 끝나는데, 브라우저는 그 까닭을 스크립트에 알리지 않아 화면은 `끊김`만 보인다.

검증에도 빈 곳이 둘 있다(#89). 취소된 쿠키가 만료 때까지 통과하고, `Account.status`가 `banned`인 계정도 들어온다.

사용자 결정(2026-12-25): 로그인 방식은 구글 계정 하나, Firebase 프로젝트는 `mud-muhan`이다.

### 1.2 Purpose

개발용 로그인 없이 실제 사람이 자기 계정으로 들어오고 나갈 수 있게 한다.

### 1.3 Coupling Rationale

발급, 로그인 화면, 취소 검사는 같은 서비스 계정 자격증명과 같은 조립을 쓴다. 발급만 병합하면 쓸 화면이 없고, 화면만으로는 동작하지 않는다.

## 2. Goals

- **G1**: 로그인하지 않은 사람은 로그인 화면을 보고, `구글로 로그인`을 눌러 구글 계정을 고르면 캐릭터 선택으로 들어간다. 새로고침해도 로그인이 남는다.
- **G2**: `로그아웃`을 누르면 쿠키가 지워지고 로그인 화면으로 돌아간다. 같은 탭에서 다시 로그인하면 앞 사람의 로그, 밀려난 대화, 명령 기록이 남아 있지 않다.
- **G3**: 쿠키의 발급과 삭제는 허용한 Origin에서만 된다. 쿠키는 스크립트가 읽을 수 없다.
- **G4**: 취소된 세션, 사용 중지되거나 지워진 Firebase 사용자, `banned` 계정은 새로 접속할 수 없다.
- **G5**: 실 로그인 설정이 모자라거나 위험하면 서버가 뜨지 않는다. 개발용 로그인과 지금의 e2e는 자격증명 없이 그대로 돈다.

## 3. Architecture

### 3.1 HTTP 라우트 (`packages/server/src/auth/`)

| 라우트 | 하는 일 | 응답 |
|---|---|---|
| `GET /auth/session` | 쿠키를 검증해 로그인 여부와 로그인 방법을 알린다 | 200 `{ authenticated, login }` |
| `POST /auth/session` `{ idToken }` | ID 토큰을 세션 쿠키로 바꾼다 | 204와 `Set-Cookie` |
| `DELETE /auth/session` | 쿠키를 지운다. 쿠키가 없거나 무효여도 같다 | 204와 `Set-Cookie` |

- `login`은 `{ kind: 'google', apiKey, authDomain, projectId }`나 `{ kind: 'dev' }`다. 응답과 요청의 스키마는 `shared`에 Zod로 둔다. 게임 소켓의 와이어가 아니므로 `PROTOCOL_VERSION`은 바꾸지 않는다.
- 세 응답 모두 `Cache-Control: no-store`다.
- `POST`와 `DELETE`는 `/game`과 같은 Origin 판정을 먼저 한다. 없거나 `WS_ALLOWED_ORIGINS`에 없으면 403 `forbidden_origin`이다. 판정 함수는 `/game`과 함께 쓴다.
- `POST`는 개발용 로그인으로 뜬 서버에 없다(404).

`POST`는 위에서부터 처음 맞는 것으로 끝난다.

| # | 조건 | 응답 |
|---|---|---|
| L1 | Origin 불허 | 403 `forbidden_origin` |
| L2 | 본문이 스키마에 맞지 않거나 16KiB를 넘는다 | 400 또는 413(Fastify 기본 응답) |
| L3 | ID 토큰이 무효다 | 401 `invalid_token` |
| L4 | 로그인한 지(`auth_time`) 5분이 넘었다 | 401 `recent_sign_in_required` |
| L5 | 로그인 제공자가 `google.com`이 아니다 | 401 `invalid_token` |
| L6 | 그 계정의 발급이 1분에 10번을 넘는다 | 429 `too_many_requests` |
| L7 | 계정이 `banned`다 | 403 `account_banned` |
| L8 | 그 밖 | 204 |

- 쿠키는 `__session=<값>; Path=/; Max-Age=1209600; HttpOnly; Secure; SameSite=Strict`다. 기간은 14일로 Firebase의 상한이다.
- `DELETE`는 같은 속성에 `Max-Age=0`을 준다. 개발용 서버에서는 `/dev/login`이 쓰는 속성을 따라 `Secure`와 `SameSite`를 뺀다.
- 로그아웃은 이 브라우저의 쿠키만 지운다. 다른 기기의 세션은 취소하지 않는다.
- 토큰, 쿠키, 이메일은 로그에 적지 않는다. 저장하는 것은 지금처럼 `uid`뿐이다.

### 3.2 발급과 검증

- firebase-admin은 지금처럼 `firebaseVerifier.ts`와 `index.ts`에만 둔다. 발급은 `SessionIssuer` seam(ID 토큰 검증, 쿠키 생성)으로 나누고, 라우트는 seam만 안다. 테스트는 가짜 seam을 넣는다.
- firebase-admin은 애플리케이션 기본 자격증명으로 초기화한다. 서비스 계정 키 파일의 경로는 `GOOGLE_APPLICATION_CREDENTIALS`로 준다.
- 쿠키 검증과 발급 때의 ID 토큰 검증은 모두 취소까지 본다(`verifySessionCookie(cookie, true)`, `verifyIdToken(idToken, true)`). 발급 때 사용자가 취소, 중지, 삭제됐으면 L3이다.
- 검증 실패를 둘로 나눈다. 쿠키가 무효, 만료, 취소됐거나 사용자가 중지, 삭제됐으면 `null`(401)이다. Firebase에 닿지 못한 것 같은 그 밖의 오류는 던져서 500이 되게 한다. 지금은 둘 다 401이라, 장애 때 멀쩡한 사람에게 로그인 화면이 나온다.
- 정지 판정은 `validateSessionCookie` 본체에서 매번 한다. 업서트의 중복 방지 캐시와는 떼어 놓는다. `banned`면 `null`이다.

### 3.3 설정과 부팅

실 로그인 경로(`DEV_LOGIN_ENABLED=false`)는 다음 가운데 하나라도 맞지 않으면 까닭을 적고 뜨지 않는다.

- `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `FIREBASE_AUTH_DOMAIN`이 모두 있다. 뒤의 둘은 공개되는 웹 설정이며 비밀이 아니다.
- 기본 자격증명으로 접근 토큰을 받을 수 있다.
- `FIREBASE_AUTH_EMULATOR_HOST`가 없다. 이 값이 있으면 firebase-admin이 서명 없는 토큰을 받아들인다.

### 3.4 클라이언트

- 새 최상위 구성 요소가 `GET /auth/session`을 먼저 묻고, 로그인한 때에만 지금의 `App`을 붙인다. 로그아웃하면 `App`이 떨어지면서 소켓을 닫고 로그, 밀려난 대화, 명령 기록이 함께 사라진다. 브라우저에 저장한 표시 설정은 남긴다.

| 상태 | 화면 |
|---|---|
| 묻는 중 | `연결 중…` |
| 묻지 못함(네트워크, 500) | `서버에 연결하지 못했습니다.`와 `다시 시도` 버튼 |
| 로그인 안 함, `google` | `구글로 로그인` 버튼 |
| 로그인 안 함, `dev` | `개발용으로 들어가기` 버튼. `/dev/login`을 부른 뒤 다시 묻는다 |
| 로그인함 | `App` |

- Firebase SDK(`firebase/auth`)는 `google` 로그인 화면에서만 동적으로 불러온다. 다 불러온 뒤에 버튼을 켠다. 누른 뒤에 불러오면 브라우저가 팝업을 막을 수 있다.
- 로그인은 `signInWithPopup`이다. 상태는 메모리에만 두고, 쿠키를 받으면 클라이언트 쪽 Firebase에서 로그아웃한다.
- 사용자가 팝업을 닫으면 아무 말도 하지 않는다. 그 밖의 실패는 `role="alert"`로 알린다.

| 까닭 | 문구 |
|---|---|
| 팝업이 막힘 | `브라우저가 로그인 창을 막았습니다. 팝업을 허용하고 다시 눌러 주세요.` |
| `account_banned` | `이용이 정지된 계정입니다.` |
| `too_many_requests` | `잠시 뒤에 다시 시도해 주세요.` |
| 그 밖 | `로그인하지 못했습니다. 다시 시도해 주세요.` |

- `로그아웃` 버튼은 캐릭터 선택과 생성 화면, 넓은 게임 화면에서는 머리글에 있다. 좁은 게임 화면에서는 `설정` 버튼 옆에 있다. 삭제 요청이 실패하면 로그인한 채로 두고 `로그아웃하지 못했습니다. 다시 시도해 주세요.`를 알린다.
- 소켓이 한 번도 열리지 못하고 닫히면 세션을 다시 묻는다. 로그인이 끝났으면 로그인 화면으로 가고, 로그인돼 있거나 묻지 못했으면 지금처럼 `끊김`과 `재연결`을 보인다.
- Vite 개발 서버는 `/auth`도 3000으로 넘긴다.

### 3.5 검증

- 라우트, 조립, 정지, 오류 구분은 가짜 seam으로 단위, 통합 테스트를 한다.
- 로그인 화면, 로그아웃, 로그 비움은 개발용 로그인으로 브라우저 테스트를 한다. 구글 팝업은 SDK를 감싼 함수를 바꿔 단위 테스트한다.
- compose 없이 `/game`만 가짜로 두는 브라우저 테스트(`fakeGameServer.ts`)는 `GET /auth/session`도 로그인한 것으로 답하게 한다.
- 실제 구글 로그인은 자격증명을 갖춘 뒤 사람이 한 번 확인한다. 순서와 로컬에서 쓸 브라우저(Chrome이나 Firefox)를 README에 적는다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 팝업 | 리디렉션이 아니라 팝업 | 앱의 주소가 `authDomain`과 다르면 리디렉션은 제3자 저장소를 막는 브라우저에서 동작하지 않는다(Firebase 문서) |
| D2 웹 설정을 서버가 준다 | 빌드에 넣지 않는다 | 한 빌드를 개발용과 실 로그인에 함께 쓰고, 설정이 한곳에 모인다 |
| D3 CSRF | Origin 판정과 `SameSite=Strict` | `/game`이 이미 같은 판정을 쓴다. 별도 토큰은 같은 공격을 한 번 더 막을 뿐이다 |
| D4 14일 | Firebase의 상한 | 접속마다 취소를 보므로 길어도 끊을 수 있다 |
| D5 `Secure` 고정 | 실 로그인 쿠키에는 늘 붙인다 | Chrome과 Firefox는 `http://localhost`에서도 받는다. 로컬의 Safari만 되지 않는다 |
| D6 로그아웃 범위 | 이 브라우저만 | 모든 기기를 끊으면 다른 기기의 게임이 다음 접속 때 끊긴다 |
| D7 에뮬레이터 | 쓰지 않는다 | CI에 도구를 더 들여야 하고, 가짜 seam으로 같은 분기를 볼 수 있다 |

## 5. Non-goals

- 이메일과 비밀번호, 다른 제공자, 계정 합치기, 계정 삭제
- 계정을 정지하는 명령(#533), 이미 들어와 있는 정지 계정과 다른 탭의 연결 끊기
- 프로덕션 빌드와 배포, IP별 요청 제한(#209)
- 개발용 시드 캐릭터를 구글 계정으로 옮기기

## 6. Open Questions

없음. Firebase 콘솔에서 할 일(구글 제공자 켜기, 웹 앱 등록, 서비스 계정 키, 승인된 도메인)은 사람이 하며 구현을 막지 않는다. README에 순서를 적는다.

## 7. Related Documents

- 이슈 #208, #89, #209
- `docs/specs/auth-session.md`, `docs/specs/account-character.md`, `docs/specs/transport-shell.md`, `docs/specs/session-entry.md`. 구현이 끝나면 고친다
- Firebase 문서: Manage Session Cookies, Best practices for signInWithRedirect
