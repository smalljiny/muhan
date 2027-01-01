# 화면이 불러올 출처의 제한(CSP) Spec

**Status**: Draft
**Date**: 2027-01-02
**Author**: @smalljiny
**Issue**: #209 (partial)

> **Scope**: 운영용 웹 서버(Caddy)가 `Content-Security-Policy`를 붙여 화면이 스크립트, 데이터, 창틀을 정해진 곳에서만 받게 한다. 게임 화면과 구글 로그인은 그대로 된다. 서버와 프로토콜은 바꾸지 않는다.

## 1. Overview

### 1.1 Background

- `deploy/Caddyfile`은 `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`를 붙인다. 화면이 어디에서 스크립트를 받고 어디로 데이터를 보내는지는 제한하지 않는다. `docs/deploy.md`의 「아직 없는 것」과 `docs/specs/production-stack.md`의 Constraints가 이를 남은 항목으로 적어 두었다.
- 게임은 다른 사람이 쓴 글(대화, 게시물, 편지, 이름)을 화면에 그린다. React가 글을 글자로만 넣으므로 지금 알려진 구멍은 없다. CSP는 그런 구멍이 생겼을 때 끼워 넣은 스크립트가 돌지 못하게 하는 둘째 벽이다.
- 구글 로그인은 Firebase 웹 SDK의 팝업 방식이다(`packages/client/src/session/googleSdk.ts`). SDK는 구글의 스크립트를 불러오고 Firebase 인증 도메인의 창틀을 연다.

빌드한 화면을 §3.1의 정책과 함께 내보내 Chromium에서 시험했다(2027-01-02). `connect-src`의 소켓 주소와 인증 도메인만 시험용 값이었다.

| 시험 | 결과 |
|---|---|
| 가짜 게임 서버를 쓰는 화면 시험 460개 | 459개 통과. 실패한 하나는 시험이 `addStyleTag`로 스타일을 끼워 넣다가 막혔다. 화면이 막힌 것이 아니다 |
| 구글 로그인 버튼 | 실제 `apis.google.com`의 스크립트를 받고, 인증 도메인의 창틀과 팝업이 열렸다. 인증 도메인과 `identitytoolkit.googleapis.com`은 가짜 응답으로 대신했다 |
| `img-src`에 `data:`가 없을 때 | Vite가 CSS와 묶음에 넣은 작은 SVG가 막혔다 |
| 남은 위반 | 화면을 열 때마다 `script-src eval` 한 건. Zod가 `new Function`을 쓸 수 있는지 떠보는 코드다(`allowsEval`). 막히면 스스로 다른 방식으로 돌아가 동작은 같다 |

React의 `style` 속성은 스크립트가 값을 하나씩 넣는 방식이라 `style-src`에 걸리지 않는다.

### 1.2 Purpose

끼워 넣은 스크립트가 실행되거나 다른 곳으로 데이터를 보내는 길을 막고, 화면이나 SDK가 바뀌어 정책과 어긋나면 배포 전에 시험이 알게 한다.

## 2. Goals

1. 운영 웹 서버의 모든 응답에 §3.1의 정책이 붙는다. `'unsafe-inline'`과 `'unsafe-eval'`은 쓰지 않는다.
2. 게임 화면은 정책을 켠 채 위반 없이 돈다. Zod의 떠보기도 위반을 내지 않는다.
3. 구글 로그인 버튼을 누르면 구글의 스크립트, 인증 도메인의 창틀, 로그인 API로 가는 요청이 막히지 않는다.
4. 빌드한 화면을 `deploy/Caddyfile`에 적힌 정책 그대로 내보내는 e2e가 2와 3을 CI에서 확인한다.
5. `deploy/smoke.sh`가 실제 응답의 정책에 사이트 주소와 인증 도메인이 채워졌는지 확인한다.

## 3. Architecture

### 3.1 정책

`deploy/Caddyfile`의 사이트 블록에 있는 `header`에 한 줄로 더한다.

| 지시 | 값 | 까닭 |
|---|---|---|
| `default-src` | `'none'` | 아래에 적지 않은 것은 모두 막는다 |
| `script-src` | `'self' https://apis.google.com` | 빌드한 스크립트와 로그인 SDK가 부르는 구글 스크립트 |
| `style-src` | `'self'` | 빌드한 CSS |
| `font-src` | `'self'` | 빌드에 든 글꼴 |
| `img-src` | `'self' data:` | 빌드가 CSS와 묶음에 넣는 작은 SVG |
| `connect-src` | `'self' wss://{$SITE_ADDRESS} https://identitytoolkit.googleapis.com https://securetoken.googleapis.com` | 세션 요청, 게임 소켓, 로그인 API |
| `frame-src` | `https://{$FIREBASE_AUTH_DOMAIN}` | 로그인 SDK의 창틀 |
| `base-uri` | `'none'` | 상대 주소의 기준을 바꾸지 못하게 한다 |
| `form-action` | `'none'` | 화면의 폼은 모두 스크립트가 처리하고 어디에도 직접 보내지 않는다 |
| `frame-ancestors` | `'none'` | `X-Frame-Options: DENY`와 같다 |

- `wss://`를 따로 적는 까닭은 옛 Safari가 `'self'`를 소켓에 적용하지 않기 때문이다.
- `X-Frame-Options`는 그대로 둔다.
- `compose.prod.yml`의 `web`에 `FIREBASE_AUTH_DOMAIN`을 넘긴다. `server`와 같은 꼴(`${FIREBASE_AUTH_DOMAIN:?…}`)이다. 새로 채울 값은 없다.
- 팝업 창은 다른 사이트의 문서라 이 정책의 대상이 아니다.
- 위반을 모으는 주소(`report-uri`, `report-to`)는 두지 않는다.

### 3.2 클라이언트

- Zod의 `z.config({ jitless: true })`를 부르는 작은 모듈을 만들고 `src/main.tsx`의 첫 import로 둔다. 스키마가 만들어지기 전에 불려야 한다. 정책이 있으면 Zod는 어차피 이 방식으로 도므로 운영의 동작과 속도는 그대로다.
- `zod`를 `packages/client/package.json`에 `catalog:`로 적는다. 저장소가 이미 쓰는 판이라 새 패키지는 없다.
- 서버에는 적용하지 않는다.

### 3.3 e2e

`packages/client/e2e/contentSecurityPolicy.spec.ts`를 더한다. 가짜 서버만 쓰고 dev DB를 건드리지 않는다.

- `clientBundle.ts`의 `buildClient`로 화면을 빌드해, 빈 포트의 작은 HTTP 서버가 정책을 붙여 내보낸다. Vite 개발 서버는 끼워 넣은 스크립트를 쓰므로 쓸 수 없다.
- 정책은 시험에 베껴 적지 않고 `deploy/Caddyfile`에서 읽는다. 찾지 못하면 실패한다. `{$SITE_ADDRESS}`와 `{$FIREBASE_AUTH_DOMAIN}`만 시험 값으로 바꾼다.
- 위반은 브라우저의 `securitypolicyviolation` 이벤트로 모은다. 문서가 열리기 전에 듣기 시작한다.
- 시험은 다음과 같다.
  1. 게임 화면에 들어가 말을 한 번 보내고 지도를 연다. 위반이 없다.
  2. 구글 로그인 버튼을 누른다. 밖으로 가는 요청은 모두 가짜 응답으로 대신한다. 구글 스크립트의 대역은 SDK가 창틀을 여는 데까지 가게 하거나, 그것이 어려우면 각 출처로 요청과 창틀을 직접 열어 정책이 허용하는지를 본다. 세 곳(`apis.google.com`, 인증 도메인, `identitytoolkit.googleapis.com`)의 요청이 나가고 위반이 없다.
  3. 정책이 실제로 걸려 있는지 본다. 끼워 넣은 스크립트와 다른 출처로 보내는 요청이 막히고 위반으로 잡힌다.

### 3.4 deploy/smoke.sh

`check_static_files`에서 `GET /`의 `content-security-policy`를 본다.

- `default-src 'none'`이 있다.
- `wss://localhost`와 `https://smoke-project.example.com`이 들어 있다. 환경 변수를 넘기지 않으면 실패한다.
- `unsafe-inline`과 `unsafe-eval`이 없다.

### 3.5 문서

- `docs/specs/production-stack.md`: 「웹」에 정책을, 「검사」에 새 확인을, Decisions에 §4의 결정을 적고 Constraints에서 CSP를 뺀다. 실제 계정의 로그인은 첫 배포 때 사람이 본다는 문장을 유지한다.
- `docs/deploy.md`: 「아직 없는 것」에서 CSP를 뺀다. 첫 배포의 확인에, 로그인이 안 되면 브라우저 콘솔에서 `Content Security Policy` 오류를 본다는 것을 적는다.
- 클라이언트의 밖으로 나가는 주소나 SDK를 바꿀 때 `deploy/Caddyfile`의 정책도 함께 고친다는 것을 `docs/specs/production-stack.md`에 적는다.

### 3.6 시작 조건

`container-least-privilege` 토픽이 `compose.prod.yml`, `deploy/smoke.sh`, 두 문서를 함께 고친다. 그 토픽이 develop에 병합된 뒤 구현을 시작한다.

## 4. Decisions

| Item | Decision | Rationale |
|---|---|---|
| 붙이는 곳 | Caddy | 다른 보안 머리글이 이미 그곳에 있고, 화면을 내보내는 것도 Caddy다 |
| 막는 방식 | 처음부터 막는다. 알리기만 하는 꼴(`Report-Only`)은 거치지 않는다 | 아직 이용자가 없고, 빌드한 화면으로 시험해 걸리는 것을 찾았다. 알림을 모을 곳도 없다 |
| 인증 도메인 | `*.firebaseapp.com`이 아니라 설정한 도메인 하나 | 아무나 Firebase 프로젝트를 만들 수 있어 넓은 꼴은 막는 뜻이 없다 |
| 구글 스크립트 | 출처 `https://apis.google.com`을 허용한다 | SDK가 주소를 정하고 내용이 바뀌므로 해시로 고정할 수 없다 |
| Zod의 떠보기 | `jitless`로 끈다. `'unsafe-eval'`을 열지 않는다 | 해는 없지만 늘 나는 오류가 진짜 위반을 가린다 |
| 시험의 정책 | `deploy/Caddyfile`에서 읽는다 | 베껴 적으면 운영과 어긋난 정책을 시험하게 된다 |

## 5. Non-goals

- HSTS(첫 배포에서 HTTPS를 확인한 뒤에 켠다)
- 위반을 모으는 주소와 그 저장
- `Cross-Origin-Opener-Policy` 등 다른 머리글
- `Trusted Types`, nonce, `strict-dynamic`
- 개발 서버(Vite)에 정책을 붙이는 일
- 실제 구글 계정으로 끝까지 로그인하는 확인. 첫 배포 때 사람이 한다
- 실제 배포

## 6. Open Questions

- 실제 계정으로 로그인을 마칠 때 §3.1에 없는 주소가 더 필요한지는 첫 배포에서 사람이 확인한다. 막히면 콘솔의 오류에 그 주소가 나온다. 로그인만 막히고 다른 것에는 영향이 없으며, 정책 한 줄을 고쳐 다시 빌드하면 된다.

## 7. Related Documents

- `docs/specs/production-stack.md`, `docs/specs/auth-session.md`, `docs/deploy.md`
- `deploy/Caddyfile`, `deploy/smoke.sh`, `compose.prod.yml`
- `packages/client/src/main.tsx`, `packages/client/src/session/googleSdk.ts`
- `packages/client/e2e/clientBundle.ts`, `packages/client/e2e/googleLogin.spec.ts`
- 이슈 #209
