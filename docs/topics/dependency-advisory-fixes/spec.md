# 의존성 취약점 해소 Spec

**Status**: Draft
**Date**: 2026-12-31
**Author**: @smalljiny
**Issue**: #565

> **Scope**: `pnpm audit`이 알리는 취약점 9건을 고친 버전으로 올려 없앤다. 게임 동작과 프로토콜은 바꾸지 않는다.

## 1. Overview

### 1.1 Background

이슈 #565는 lint 도구가 쓰는 `minimatch`의 취약점 1건만 적었다. 2026-12-31에 다시 감사하니 9건이다(high 5건, moderate 4건). `pnpm audit --prod`도 0건이 아니라 4건이다.

| 패키지 | 건수 | 심각도 | 권고 | 모두 고쳐진 버전 |
|---|---|---|---|---|
| `ws` | 4 | high | GHSA-rx28-c24h-x234, GHSA-w7p6-25gg-jppr, GHSA-8862-65x6-997w, GHSA-25qv-j4h4-x525 | 8.23.4 |
| `js-yaml` | 1 | high | GHSA-2xrw-5p2q-h55j | 4.3.3 |
| `minimatch` | 3 | moderate | GHSA-p9q2-3w37-w9wr, GHSA-69rp-mmxg-f33g, GHSA-x3pc-7mcg-p4r2 | 11.0.25 |
| `@isaacs/nonrecursive-glob-match` | 1 | moderate | GHSA-69rp-mmxg-f33g | 1.1.11 |

`ws`의 4건은 모두 서비스 거부 취약점이다. 게임 소켓이 `@fastify/websocket`을 거쳐 `ws`를 쓰므로 서버 실행에 영향을 준다. 이 서버에서 실제로 공격이 되는지는 시험하지 않았다. 나머지 5건은 lint에만 쓰는 도구에 있다.

### 1.2 Purpose

`docs/specs/monorepo.md`의 "의존성 취약점 기준"은 `pnpm audit`과 `pnpm audit --prod`가 모두 0건인 상태다. 이 기준을 되찾는다.

### 1.3 Coupling Rationale

감사 0건이라는 기준 하나를 채우는 변경이고, 모두 같은 `pnpm-lock.yaml`을 고친다. 나누면 앞의 PR은 기준을 채우지 못하고 뒤의 PR과 잠금 파일이 충돌하므로 한 PR로 진행한다.

## 2. Goals

- **G1**: `pnpm audit`과 `pnpm audit --prod`가 모두 0건이다.
- **G2**: `pnpm-lock.yaml`에 `ws`가 한 버전만 있고, 그 버전이 8.23.4 이상이다.
- **G3**: `pnpm-lock.yaml`에서 §3.1 표의 여섯 패키지 말고는 버전이 바뀌지 않는다.
- **G4**: `pnpm install --frozen-lockfile`, build, type-check, lint, test, `pnpm deps:check`, `pnpm knip`, 클라이언트 e2e가 통과한다.
- **G5**: `docs/specs/monorepo.md`의 취약점 기준선에 `ws ^8.23.4`와 그 근거, `@fastify/websocket ^11.3.8`을 둔 이유가 있다.

## 3. Architecture

### 3.1 바꾸는 버전

| 패키지 | 지금 | 바꿀 버전 | 들어오는 경로 |
|---|---|---|---|
| `ws` | 8.23.0 | 8.23.4 | `@fastify/websocket`(서버 실행), `packages/server`의 개발 의존성(테스트) |
| `js-yaml` | 4.3.2 | 4.3.3 | `eslint` → `@eslint/eslintrc` |
| `minimatch` | 11.0.12 | 11.0.31 | `typescript-eslint` → `@typescript-eslint/typescript-estree` |
| `@isaacs/nonrecursive-glob-match` | 1.1.0 | 1.1.14 | `minimatch` |
| `brace-expansion` | 5.1.0 | 5.1.6 | `minimatch`. 취약점은 없고, 새 `minimatch`가 `^5.1.6`을 요구한다 |
| `@fastify/websocket` | 11.3.7 | 11.3.8 | `packages/server`의 의존성. 취약점은 없고, 11.3.7의 `injectWS`가 만드는 요청을 새 `ws`가 400으로 거절한다 |

함께 설치된 `minimatch` 3.1.5는 권고 대상이 아니어서 그대로 둔다.

### 3.2 바꾸는 파일

| 파일 | 변경 |
|---|---|
| `pnpm-workspace.yaml` | 카탈로그의 `ws`를 `^8.21.0`에서 `^8.23.4`로, `@fastify/websocket`을 `^11.2.0`에서 `^11.3.8`로 올린다 |
| `pnpm-lock.yaml` | §3.1 표의 버전으로 다시 해석한다 |
| `docs/specs/monorepo.md` | 취약점 기준선 목록에 `ws ^8.23.4`를 더한다. 서버 실행에 쓰는 `ws`의 버전은 잠금 파일이 고정한다는 설명과 `@fastify/websocket ^11.3.8`을 둔 이유를 함께 적는다 |

소스 코드와 `package.json`은 바꾸지 않는다.

### 3.3 잠금 파일을 다시 해석하는 방법

1. 카탈로그의 `ws`와 `@fastify/websocket` 하한을 올린다.
2. `pnpm-lock.yaml`의 `packages`와 `snapshots`에서 `js-yaml@4.3.2`, `minimatch@11.0.12`, `@isaacs/nonrecursive-glob-match@1.1.0` 항목을 지운다.
3. `pnpm install --lockfile-only`로 다시 해석한다. 지운 항목은 부모가 선언한 범위 안의 최신 버전이 된다.
4. `git diff`로 여섯 패키지만 바뀌었는지 확인한다.

2026-12-31에 임시 폴더에서 `@fastify/websocket`을 뺀 이 순서로 실행해 §3.1 표의 나머지 다섯 패키지 버전이 나왔고, 두 감사가 모두 0건이었다. 그때 build와 테스트는 실행하지 않았다. `@fastify/websocket`은 구현하면서 더했다(§4).

### 3.4 확인

- 의존성만 바꾸므로 새 테스트는 쓰지 않는다. `packages/server`의 소켓 테스트가 새 `ws`로 통과하는지로 확인한다.
- 구현할 때 더 새로운 버전이 해석되면 G1과 G3를 다시 확인하고, 실제로 들어간 버전을 PR에 적는다.
- 새 버전에서 테스트가 실패하면 테스트를 고쳐 넘기지 않고 원인을 먼저 찾는다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| 범위 | 9건을 모두 고친다 | 이슈에 적힌 1건만 고치면 이슈의 완료 조건인 `pnpm audit` 0건을 채우지 못한다. 가장 심각한 것은 이슈에 없던 `ws`다 |
| 간접 의존성을 올리는 방법 | 잠금 파일에서 해당 항목만 지우고 다시 해석한다 | `pnpm update -r --no-save --lockfile-only --depth Infinity`로 네 패키지를 지정해 보니 `ws`만 오르고 5건이 남았으며, 관계없는 `@babel/*` 세 패키지가 올라갔다 |
| `pnpm.overrides` | 쓰지 않는다 | 고친 버전이 모두 부모가 선언한 범위 안에 있다(`js-yaml ^4.3.2`, `minimatch ^11.0.1`, `ws ^8.16.0`). `monorepo.md`도 두지 않는다고 정했다 |
| `ws`의 하한 | 카탈로그에서 `^8.23.4`로 올린다 | 직접 선언한 범위에서 취약한 버전을 뺀다. 서버 실행에 쓰는 `ws`는 `@fastify/websocket`의 `^8.16.0`을 따르므로 하한만으로는 보장되지 않고, 잠금 파일이 고정한다 |
| lint 도구 쪽의 하한 | 올리지 않는다 | 직접 선언한 의존성이 아니다. 간접 의존성은 잠금 파일이 고정한다는 기존 기준을 따른다 |
| `@fastify/websocket`의 하한 | 카탈로그에서 `^11.3.8`로 올린다(구현 중 추가, 사용자 승인) | `ws` 8.23.4는 버전 헤더를 문자열 `'13'`과 비교한다. 11.3.7의 `injectWS`는 숫자 `13`을 넣어 서버 소켓 테스트 120개가 400으로 실패했다. 11.3.8은 이 값만 문자열로 바꿨다. 직접 의존성이라 잠금 항목만 지우면 11.3.7로 다시 고정되므로 하한을 올린다 |

## 5. Non-goals

- CI에 `pnpm audit` 검사를 넣지 않는다. 운영 정책을 먼저 정해야 하는 별도 토픽이다.
- §3.1 표에 없는 의존성을 올리지 않는다. 메이저 버전도 올리지 않는다.
- 게임 소켓의 설정(`maxPayload` 등)과 서버 코드를 바꾸지 않는다.
- `ws` 취약점의 공격을 재현하지 않는다.
- 이미 떠 있는 서버를 다시 설치하거나 시작하지 않는다. 병합한 뒤 `pnpm install`을 하고 서버를 다시 시작해야 새 `ws`가 쓰인다.

## 6. Open Questions

없음.

## 7. Related Documents

- `docs/specs/monorepo.md`의 "의존성 취약점 기준"
- `docs/specs/transport-protocol.md` (게임 소켓과 `@fastify/websocket`)
- #144 앞서 의존성 취약점을 정리한 이슈
