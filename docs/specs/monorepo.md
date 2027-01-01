# Monorepo 스캐폴딩·툴체인

> pnpm workspaces + Turborepo 기반 4패키지 monorepo와 빌드·타입체크·lint·test·CI 툴체인의 기준 문서.

## 개요

무한 포팅의 실행 가능한 토대다. 데이터 포맷 역설계·JSON 변환(`data/world/`)이 끝난 상태에서, 이후 모든 에픽(E2 영속화·E3 전송·E8 테스트)이 분기하는 원자적 스캐폴딩을 이룬다. pnpm workspaces monorepo에 `shared`·`server`·`client`·`port` 4패키지를 두고, Turborepo 2.x가 태스크 오케스트레이션·증분 캐시를 담당한다. 툴체인(build → type-check → lint → test → CI)이 end-to-end로 동작함을 최소 부팅 Fastify 서버 + 스모크 테스트로 증명한다.

아키텍처 결정 배경은 [`architecture.md`](architecture.md) D8(구성)·D0(전송 호스트) 참조. E1은 D8을 리서치 기반으로 구체화하며, 서버 번들러를 tsup에서 tsc로 보정하고(§3.8) Fastify를 HTTP 호스트로 채택한다(§3.5).

## 구조 / 스키마

### 디렉터리 레이아웃

```
muhan/
├── package.json            # 루트(private, turbo run 위임 스크립트, packageManager 핀)
├── pnpm-workspace.yaml     # packages/* + catalog 버전 핀
├── turbo.json              # 태스크 파이프라인(transit/build/type-check/lint/test) + globalDependencies
├── tsconfig.base.json      # 공유 컴파일러 옵션
├── eslint.config.js        # flat config 단일 루트
├── .prettierrc.json        # prettier 포맷 설정
├── .prettierignore         # prettier 제외 경로
├── vitest.config.ts        # projects + 루트 커버리지 임계
├── .dependency-cruiser.cjs # 패키지 경계·순환·개발 의존성 검사(위반이면 실패, pnpm deps:check)
├── tsconfig.depcruise.json # dependency-cruiser 전용 paths(shared → TS 소스)
├── knip.json               # 미사용 코드·의존성 검사(하나라도 있으면 실패, pnpm knip)
├── .gitignore              # graphify·.venv·node_modules·dist·.turbo·coverage
├── .github/workflows/ci.yml
├── scripts/
│   └── verify-turbo-hash.mjs   # 해시 계약 회귀 검증(CI blocking 스텝)
├── data/world/             # 기존 산출물(기준, 이동 없음)
└── packages/
    ├── shared/   # 공유 단일 출처 타입 + world 로더
    ├── server/   # 최소 Fastify 부팅 엔트리 + /health
    ├── client/   # Vite 빈 앱 스켈레톤
    └── port/     # 1993 디스크 포맷 변환기(순수 JS, 무빌드)
```

### 패키지 책임

| 패키지 | 이름 | E1 스코프 | 빌드 | 후속 |
|--------|------|-----------|------|------|
| `shared` | `shared` | 공유 타입(`HealthStatus`) + `loadWorldFile` world 로더 | tsc(타입 소거) | Zod 계약·조사 유틸·게임 도메인 타입 |
| `server` | `server` | 최소 Fastify 부팅 + `/health` 200 + `buildApp()` 팩토리 | tsc | E2 Mongo·E3 WS·세션 |
| `client` | `client` | Vite 빈 앱 스켈레톤 | Vite | 프론트엔드 토픽 UI |
| `port` | `@muhan/port` | 루트 3파일 이관(순수 CommonJS JS) | 없음(Node 직접 실행) | 유지 |

- 패키지 간 의존은 `workspace:*` 프로토콜. `server`·`client`가 `shared`를 import한다.
- `shared`는 `exports`/`types`로 `dist/index.d.ts`를 노출해 소비 패키지가 타입을 참조한다. 하위 경로 `./protocol`(와이어 스키마)과 `./naming`(이름 비교 `compareEucKr`·`eucKrKey`, Node 전용 모듈 없음)도 같은 방식으로 노출한다.
- `port`는 `type: "commonjs"`, `@muhan/port`로 네임스페이스화됐고 lint만 태스크로 가진다.

### 공유 의존성 버전 (pnpm catalog)

`pnpm-workspace.yaml`의 `catalog:`가 공유 의존성(런타임·dev) 버전을 단일화한다. `catalogMode` strict는 미강제(팀 1인).

| 항목 | 핀 |
|------|-----|
| typescript | ^5.7.2 |
| vitest / @vitest/coverage-v8 | ^4.1.12 |
| eslint / typescript-eslint | ^9.17.0 / ^8.19.0 |
| prettier | ^3.4.0 |
| turbo | ^2.3.0 |
| fastify | ^5.12.5 |
| @fastify/websocket | ^11.3.8 |
| ws | ^8.23.4 |
| vite | ^7.3.7 |
| tsx | ^4.19.0 |
| @types/node | ^22.10.0 |
| mongodb | ^7.4.0 |
| zod | ^4.6.6 |
| mongodb-memory-server | ^12.0.0 |

런타임 의존성은 소비 패키지의 `dependencies`에 `catalog:`로 참조한다: `zod`는 `shared`(스키마)·`server`·`client`(`new Function` 떠보기를 끄는 설정), `mongodb`는 `server`, `mongodb-memory-server`는 `server` devDependency(통합 테스트). `client`의 `zod`를 뺀 나머지는 E2-1 영속화 계층이 추가했다(`docs/specs/persistence.md`).

pnpm 버전은 루트 `package.json`의 `packageManager: "pnpm@10.33.0"`가 단일 출처다.

### 의존성 취약점 기준

`pnpm audit`(전체)과 `pnpm audit --prod`가 모두 0건인 상태를 기준으로 한다. 루트 `package.json`에는 `pnpm.overrides`를 두지 않는다. transitive 노드는 부모 패키지의 선언 범위 안에서 수정본으로 해석되며, 해석 결과는 `pnpm-lock.yaml`이 고정한다.

catalog 핀 가운데 `fastify ^5.12.5`·`zod ^4.6.6`·`vite ^7.3.7`·`vitest`·`@vitest/coverage-v8 ^4.1.12`·`mongodb-memory-server ^12.0.0`·`ws ^8.23.4`의 하한은 취약점 기준선이다. 각 하한은 그 패키지에 보고된 권고를 모두 충족하는 최소 버전이다. caret 범위는 권고의 취약 구간과 겹치지 않으므로, 이 범위로 직접 선언한 의존성은 lockfile을 다시 만들어도 그 권고에 걸리는 버전이 선택되지 않는다. 하한을 낮추면 이 보장이 깨진다. `@vitest/coverage-v8`은 자체 권고가 없지만 vitest와 같은 버전이어야 해서 함께 맞춘다. `mongodb-memory-server`는 11.x가 `mongodb`를 `~7.5.0`으로 고정해 드라이버 권고(SRV 검증·타임아웃 응답·OIDC)에 걸리므로 드라이버를 `^7.9.0`으로 받는 12를 하한으로 둔다.

`ws`의 하한은 직접 선언한 `packages/server`의 개발 의존성에만 적용된다. 서버 실행에 쓰는 `ws`는 `@fastify/websocket`이 선언한 `^8.16.0`을 따르므로 이 하한만으로는 보장되지 않고, 버전은 `pnpm-lock.yaml`이 고정한다. `@fastify/websocket ^11.3.8`은 취약점이 아니라 호환 때문에 둔 하한이다. 11.3.7의 테스트용 `injectWS`는 버전 헤더를 숫자로 넣어 `ws` 8.23.4가 400으로 거절한다.

감사는 로컬 `pnpm audit`으로 확인한다. CI에는 `pnpm audit` 게이트가 없다(운영 정책을 먼저 정해야 하는 별도 토픽). 그래서 새 권고나 lockfile 재해석으로 생긴 회귀는 로컬 감사 때 드러난다.

## 동작

### 태스크 오케스트레이션 (Turborepo)

루트 `package.json` 스크립트는 `turbo run <task>`로 위임한다. `turbo.json`이 파이프라인을 정의한다:

- `globalDependencies`: `["tsconfig.base.json", "eslint.config.js"]`. 두 파일은 전 패키지의 태스크 결과를 바꾸면서 어느 패키지 디렉터리에도 속하지 않아, 명시하지 않으면 어떤 해시에도 들어가지 않는다.
- `transit`: `dependsOn: ["^transit"]`. 어느 `package.json`에도 없는 이름이라 **실행되는 스크립트가 없는 해시 전용 노드**다(Transit Node).
- `build`: `dependsOn: ["^build"]`(의존 패키지 먼저), `outputs: ["dist/**"]`.
- `type-check`·`lint`: `dependsOn: ["transit"]`.
- `test`: `dependsOn: ["^build"]`, `outputs: ["coverage/**"]`. vitest는 워크스페이스 패키지(`shared`)를 `exports`로 `dist/`에서 해석하므로, `test` 전에 의존 패키지를 빌드해야 stale하거나 없는 `dist`로 인한 clean-CI 실패를 막는다(E2-1이 `[]`→`["^build"]`로 정정). `type-check`는 tsconfig `paths`로 `shared/src`를 직접 읽어 이 의존이 불필요하다.

turbo는 태스크마다 **global hash**(turbo.json 정의·lockfile·`globalDependencies`)와 **package hash**(패키지 디렉터리 내 추적 파일 + `dependsOn` 상위 태스크 해시)를 합성하고, 둘 중 하나만 달라도 cache miss가 난다. `globalDependencies`는 앞쪽에, `transit`은 뒤쪽에 간선을 하나씩 추가한다.

`type-check`·`lint`가 `dependsOn: []`이면 각 패키지 해시가 자기 디렉터리 안만 보므로, `shared` 소스가 바뀌어도 `server`·`client` 해시가 그대로여서 **실행되지 않은 태스크가 통과로 집계된다**. `transit`은 `^transit`로 패키지 의존 그래프를 따라 해시 간선을 만들되 실행할 스크립트가 없어, 해시에는 상위 패키지가 반영되면서 실행은 병렬로 남는다.

```
shared#transit ──▶ server#transit ──▶ server#type-check
               └─▶ client#transit ──▶ client#type-check
                   (실행 없음, 해시만)      (셋이 동시 실행)
```

`^type-check` 직접 의존도 같은 정확성을 주지만 `shared:type-check` 완료를 기다리게 만든다. 이 차이는 해시에 나타나지 않으므로 아래 검증 스크립트가 `dependsOn` 형태를 별도로 단정한다.

`globalDependencies`는 `eslint.config.js` 한 줄 변경으로 `build`·`test`까지 무효화한다. global hash의 정의상 불가피하며, 규칙 파일 변경 빈도가 낮아 비용을 수용한다. 루트 `vitest.config.ts`는 `turbo run test` 경로에서 로드되지 않아 제외한다 — 넣으면 결과가 같은 변경에도 전 태스크가 miss된다.

로컬·CI 모두 증분 캐시로 미변경 패키지 태스크를 스킵한다(`>>> FULL TURBO`). 캐시는 worktree 간 공유된다(turbo 2.x 기본, `cacheDir` 미설정) — 전제는 "해시가 같으면 산출물은 교환 가능"이며 위 두 간선이 그 전제를 성립시킨다. 원격 캐시는 미도입.

### 해시 계약 검증 (`scripts/verify-turbo-hash.mjs`)

위 계약은 설정 한 줄로 조용히 깨질 수 있고, 깨진 상태에서도 모든 태스크가 녹색으로 보인다. `scripts/verify-turbo-hash.mjs`가 `turbo run --dry=json` 출력으로 두 축을 단정한다.

- **해시 축** — 프로브로 파일을 실제로 변조한 전후 해시를 비교한다. Probe A(`shared`에 신규 소스 파일)는 의존 패키지 전파(CHANGED)와 비의존 패키지 격리(`@muhan/port`가 SAME)를 **양방향으로** 본다. 한쪽만 보면 "전부 CHANGED"로 보고하는 구현도 통과하므로 격리 단정이 negative control 역할을 한다. Probe B는 `globalDependencies` 항목마다 하나씩 생겨 전 태스크 전파를 본다.
- **의존 형태 축** — 각 태스크의 `resolvedTaskDefinition.dependsOn`을 계약 표(`build`·`test`는 `["^build"]`, `type-check`·`lint`는 `["transit"]`)와 대조한다. 해시 비교가 보지 못하는 병렬성 축이다.

검증 대상은 `turbo.json`에서 파생한다 — 실행할 태스크는 `tasks` 키(`transit` 제외), 프로브 대상은 `globalDependencies`. 스크립트에 목록을 따로 두면 새 태스크나 새 공용 설정이 검증 밖에서 태어나 같은 구멍이 재발한다. 오타 난 `globalDependencies` 항목은 turbo가 조용히 무시하므로 존재 확인으로 잡는다. 기대 taskId 14개만은 손으로 유지한다 — 패키지가 늘었을 때 그 태스크가 전파 대상인지 격리 대상인지는 사람이 정할 계약이고, 자동 파생하면 위 격리 단정이 함께 사라진다.

프로브가 워킹 트리를 변조하므로 4중 보호를 둔다: (1) 예약 프로브 경로의 잔재를 미추적 + 내용 일치일 때만 자가 치유하고, (2) 추적 파일 프로브 대상이 이미 dirty면 아무것도 변조하지 않고 종료하며, (3) `finally`·`process.on('exit')`·SIGINT/SIGTERM/SIGHUP 어느 경로로 빠져나가도 복원이 돌고, (4) 종료 직전 `git status --porcelain`을 시작 시점과 대조해 스스로 검사한다. 프로브 대상이 심볼릭 링크면 저장소 밖 파일을 변조하게 되므로 중단한다. 복원에 실패하면 `git checkout --` 복구 명령을 출력한다 — 프로세스가 죽으면 원본 바이트의 유일한 사본도 사라져 git이 유일한 복구 수단이다.

종료 코드: `0` 전 프로브 통과, `1` 단정 실패·계약 파손·사후 검사 실패, `2` 사전 차단(dirty 트리·예약 경로 오염·설정 구조 문제), `128 + signum` 시그널 종료.

### TypeScript

`tsconfig.base.json`이 공유 컴파일러 옵션을 정의하고 패키지별 tsconfig가 확장한다. `strict`·`noUncheckedIndexedAccess`·`isolatedModules`·`noEmitOnError`·`declaration`·`declarationMap`, `module: ESNext`, `moduleResolution: bundler`, `target: ES2022`. project references는 미도입(4패키지 소규모라 패키지별 `tsconfig.build.json` 단순 경로 참조).

### 빌드·실행 모델

- **client**: `vite build` → `dist/`. dev는 `vite`.
- **server**: 번들러 없음. `build`=`tsc -p tsconfig.build.json` → `dist/`, `dev`=`tsx watch src/index.ts`, `start`=`node dist/index.js`. 서버는 실행 앱이라 번들이 불필요하고, Fastify 동적 require가 번들러와 충돌하므로 tsc를 쓴다.
- **port**: 무빌드. Node로 스크립트 직접 실행.

서버 엔트리(`server/src/index.ts`)는 부팅 시퀀스를 오케스트레이션한다: `getConfig()`(env fail-fast) → `connectMongo`(DB fail-fast) → repository 인덱스 `init()`(한꺼번에 기다린다) → `loadWorldGraph`(방 2341 인메모리) → `buildApp({ pingDb })` → `PORT`(`getConfig().PORT`, 0–65535) `0.0.0.0` 리슨(E2-1이 확장; 상세는 `docs/specs/persistence.md`). `/health`는 DB ping 기반으로 `shared`의 `HealthStatus`(`{ status: 'ok'|'degraded', db: 'up'|'down' }`)를 반환한다. 연결 엔트리(`index.ts`)는 커버리지에서 제외하고, 앱 팩토리(`app.ts`)를 `inject`로 스모크 테스트한다.

### 테스트·커버리지

루트 `vitest.config.ts`가 `projects: ['packages/*/vitest.config.ts']`로 vitest.config를 가진 패키지만 프로젝트로 묶는다(`port` 제외). 커버리지는 v8 provider, 리포터 `['text','lcov']`, 임계 80%(lines/functions/branches/statements). `include: packages/*/src/**/*.ts`, 제외 대상은 부팅 엔트리(`server/src/index.ts`)·client `main.ts`·`port/**`·`**/*.test.ts`·테스트 헬퍼(`**/*.testutil.ts`). 임계는 루트 문서화 지점이며 실제 강제는 패키지별 `vitest.config.ts`가 담당하고 두 exclude 목록을 일관되게 유지한다. 테스트 헬퍼는 `*.testutil.ts` 컨벤션으로 `tsconfig.build.json`(dist 미포함)과 커버리지 양쪽에서 제외한다 — 프로덕션 코드가 아니라 테스트 인프라이기 때문이다.

### lint / format

단일 루트 `eslint.config.js`(flat config, typescript-eslint)가 glob으로 스코프를 나눈다:

- `**/*.ts`(config 파일 제외): 타입 인지 규칙(`recommendedTypeChecked`, `projectService`).
- `**/*.config.{ts,mts,cts}`: tsconfig include 밖이라 non-type-checked(`recommended`).
- `packages/port/**/*.js`: 순수 CommonJS, `disableTypeChecked`.
- `scripts/**/*.{js,mjs}`: 루트 Node 실행 스크립트, `disableTypeChecked` + Node 전역. turbo는 패키지별 `eslint .`만 돌리므로 루트 `pnpm lint`가 `turbo run lint && eslint scripts`로 이 디렉터리를 함께 검사한다. CI는 `pnpm turbo run … lint`를 직접 부르므로 이 단계는 로컬 `pnpm lint`에서만 돈다.
- `**/*.test.{ts,tsx}`: 타입 인지 블록 뒤에 두어 `@typescript-eslint/unbound-method`만 끈다. `expect(mock.method).toHaveBeenCalled…` 단언에서 오탐이 나기 때문이다. 테스트가 아닌 소스(`*.testutil.ts` 포함)는 이 규칙을 그대로 받는다.

prettier는 포맷 전용으로 분리(`.prettierrc.json` + `.prettierignore`).

### 의존성 분석

`deps:check`와 `knip`은 위반이 하나라도 있으면 실패하고 CI가 돌린다.

- **`pnpm deps:check`** — dependency-cruiser(`.dependency-cruiser.cjs`)로 `packages`를 검사한다. 예외 목록이나 기준선 파일은 없다. 위반은 고친다. 규칙은 일곱이고 모두 `error`다.

  | 규칙 | 막는 것 |
  |---|---|
  | `no-circular` | 순환. 타입만의 순환도 센다 |
  | `not-to-test` | 제품 코드가 `*.test`·`*.testutil`이나 `packages/client/src/test/`를 import |
  | `not-to-dev-dep` | 패키지 `src`의 제품 코드가 devDependency나 자기 `package.json`에 없는 패키지(루트에만 있는 개발 의존성 등)를 import. 테스트 지원 폴더와 `vite-env.d.ts`는 뺀다 |
  | `not-to-unresolvable` | 풀지 못한 import. 풀지 못하면 다른 규칙이 그 import를 보지 못한다 |
  | `shared-not-to-server-client` | `shared`가 `server`·`client`를 import |
  | `client-not-to-server` | `client`가 `server`를 import |
  | `port-isolated` | `port`가 다른 워크스페이스 패키지를 import |

  - `tsPreCompilationDeps`로 타입 전용 import도 위반으로 센다.
  - `tsconfig.depcruise.json`의 `paths`가 `shared`·`shared/*`를 `dist`가 아닌 TS 소스로 해석한다. npm 패키지는 `enhancedResolveOptions`로 `exports`를 읽어 서브패스(`firebase-admin/app` 등)까지 푼다.
  - `exclude`는 `^packages/[^/]+/(dist|coverage|\.turbo|test-results|playwright-report)/`로 패키지 생성물만 뺀다. `(^|/)dist/` 꼴은 진입점이 `dist/` 아래인 npm 패키지(vitest 등)까지 지워 `not-to-dev-dep` 엣지가 사라진다. `node_modules`는 `exclude`하지 않고 `doNotFollow`로 직접 의존까지만 따라간다.
  - 캐시를 두지 않는다. `package.json`이나 `dist`가 바뀌어도 앞의 결과를 내서 위반을 놓친다.
  - 순환이 생기면 함께 쓰는 타입을 아래쪽 모듈로 옮기고, 쓰는 곳이 그 모듈을 직접 import한다. 옛 자리에서 다시 내보내지 않는다.
- **`pnpm knip`** — knip(`knip.json`)으로 쓰지 않는 파일, export(값과 타입), 의존성을 찾는다. 이름마다 두는 예외나 기준선 파일은 없다. 빌드한 트리와 하지 않은 트리에서 결과가 같다.
  - 찾은 것은 고친다. 자기 파일 안에서만 쓰는 이름은 `export`를 떼고, 아무도 쓰지 않는 이름과 모음 파일의 줄은 지운다. 원본의 규칙을 적은 이름은 제품 코드의 다른 곳에 같은 규칙이 있는지 보고 지운다. 없으면 빠뜨린 이식일 수 있다.
  - `@public`과 `@knipignore`, `ignoreExportsUsedInFile`로 검사를 피하지 않는다. `@public`을 단 이름은 결과에 나오지 않고, 이를 막는 자동 검사는 없다.
  - `--treat-config-hints-as-errors`로 `knip.json`의 필요 없는 항목도 실패로 센다. 진입점은 knip이 스스로 찾지 못하는 것만 적는다. client `src/main.tsx`, shared 공개 배럴 세 개(`exports`와 일치), port CommonJS 모듈 세 개와 수동 실행 KS 표 생성기 `ksx1001Table.js`다. 서버의 `src/index.ts`와 `ops:*`의 `*Main.ts`는 `package.json`의 스크립트에서, `scripts/verify-turbo-hash.mjs`는 CI 워크플로우에서, 테스트는 각 러너의 설정에서 찾는다. 새 운영 명령은 `package.json`에 스크립트를 더해야 쓰인 파일로 센다.
  - 루트는 `project`를 `scripts/`로 좁혀 `legacy/`·`data/`를 제외한다. 루트 `prettier`는 편집 훅과 `prettier --check`가 쓰지만 분석 범위 밖이라 `ignoreDependencies`로 둔다.
  - 같은 값을 두 이름으로 내보내는 것을 찾는 `duplicates`는 끈다.

`knip`의 알려진 맹점은 다음과 같다.

- 진입점 파일의 쓰지 않는 export는 세지 않는다. shared 공개 배럴과 port의 진입점 모듈이 그렇다. `includeEntryExports`를 켜야 보인다.
- 쓰이는 export의 서명에 나온 타입은 쓰인 것으로 센다.
- 테스트만 쓰는 이름도 쓰인 것으로 센다. port의 `convertHelp.js`와 `convertTalk.js`는 손으로 돌리는 변환기이고, 자기 테스트가 가져가서 쓰인 파일로 잡힌다.
- `prettier`(루트의 예외가 워크스페이스에도 적용된다)와 다른 의존성의 선택적 peer(`vitest`의 `jsdom` 등)는 쓰지 않아도 잡지 못한다.

`deps:check`의 알려진 맹점: 빌드한 트리에서는 워크스페이스의 `dist`를 가리키는 import(경로로 직접 쓰거나, `shared` 외 워크스페이스를 패키지 이름으로 쓴 경우)가 `exclude`에 걸려 검사에서 빠진다. CI는 `dist`가 없는 빌드 전에 돌려 `not-to-unresolvable`로 잡는다.

### CI

`.github/workflows/ci.yml` 단일 워크플로우. `push`(develop·main)·`pull_request` 트리거, `permissions: contents: read`(최소 권한). 스텝: checkout → `pnpm/action-setup@v4`(버전은 `packageManager` 핀 단일 출처) → `setup-node@v4`(node 24, `cache: pnpm`) → `pnpm install --frozen-lockfile` → `node scripts/verify-turbo-hash.mjs` → `pnpm deps:check` → `pnpm knip` → `pnpm turbo run build type-check lint test`. Turborepo 로컬 캐시로 미변경 태스크를 스킵한다. 이 `verify` job과 나란히 `e2e`([`transport-shell.md`](transport-shell.md))와 `deploy-smoke`([`production-stack.md`](production-stack.md))가 돈다.

해시 계약 검증은 전체 검증보다 **먼저** 돌고 blocking이다(`continue-on-error` 미사용). 근거 두 가지 — 스크립트가 추적 파일을 변조했다 복원하므로 복원 실패 시 오염된 트리에서 build가 도는 것을 막아야 하고, 계약이 깨진 런에 전체 빌드 시간을 쓸 이유가 없다. 현재 job은 런 간 turbo 캐시를 유지하지 않아 콜드로 시작하므로 "계약 파손 → 잘못된 cache hit → 태스크 미실행" 경로는 CI에 아직 없다 — 이 게이트가 닫는 것은 **로컬 검증의 신뢰성**이다. CI에 캐시를 들이면 그 근거가 추가된다.

### gitignore

`node_modules/`·`dist/`·`build/`·`.turbo/`·`coverage/`·`.venv/`·`.env*` 무시. graphify는 `graphify-out/*`를 무시하되 `GRAPH_REPORT.md`·`cost.json`만 tracked로 노출한다.

## 제약사항

- E1은 스캐폴딩 토대만 다룬다. 상세 전송·세션(WS 핸드셰이크·프로토콜·라우팅)은 E3, 영속화(MongoDB)는 E2, 게임 로직·규칙은 후속 에픽 범위 밖이다.
- 서버는 `/health` 최소 엔드포인트 + 부팅만 제공한다. 실제 Fastify 라우트·플러그인·`@fastify/websocket` 연결은 E3.
- `client`는 빈 앱 스켈레톤이며 UI·상태관리는 별도 프론트엔드 토픽이다.
- `port`는 순수 JS를 유지한다(TS 전환 안 함).
- Turborepo 원격 캐시·Redis는 범위 밖이다. 운영용 이미지와 compose 구성은 [`production-stack.md`](production-stack.md)가 다룬다. CI에 turbo 캐시를 도입하지 않는다 — fresh 체크아웃 전량 실행을 유지한다.
- worktree 간 캐시 공유는 `cacheDir` 격리로 차단하지 않는다. 공유 차단은 오탐을 고치는 게 아니라 가리는 것이고, 병렬 worktree가 표준인 이 저장소에서 재실행 비용만 남는다. 해시가 정확해진 뒤에도 오탐이 관측되면 그때 별도 이슈로 다룬다.
- `TURBO_FORCE=1` 강제 실행·replay 경로 검출은 쓰지 않는다. 해시가 정확하면 cache hit은 정당한 통과이고, 다른 worktree 경로의 replay는 정상 동작이라 상시 경고가 오경보가 된다.
- `inputs` 세밀화로 캐시 적중률을 높이는 것은 다루지 않는다 — 해시 정확성 주제이지 성능 주제가 아니다.
- 루트 `scripts/`는 `turbo run lint`·`type-check`의 대상이 아니다. 루트 `pnpm lint`가 `eslint scripts`로 lint만 덧붙이며(타입 검사 없음), CI에서는 돌지 않는다. CI에서의 실질 보호는 `verify-turbo-hash.mjs`를 매 런 실제로 실행한다는 사실이다(이슈 #135).

## Decisions

| Decision | Rationale |
|---|---|
| 타입만의 순환: 막는다 | 허용하면 값 import 하나가 더해질 때 실행 순환이 된다. 옮길 타입이 적다 |
| 옮긴 타입 다시 내보내기: 두지 않는다 | 옛 자리를 남기면 같은 순환이 돌아온다 |
| 쓰지 않는 타입 export: 값과 똑같이 다룬다 | 예외를 두면 다시 쌓인다. 필요할 때 `export`를 붙이는 것은 한 단어다 |
| 자기 파일에서 쓰는 이름을 봐주는 `knip` 선택지: 켜지 않는다 | 켜면 쌓이던 것의 절반이 넘게 검사에서 빠진다 |
| `knip` 기준선 파일: 두지 않는다 | `deps:check`와 같다. 위반은 고친다 |
| 로컬 훅: 두지 않는다 | CI가 막고, 몇 초면 손으로 돌릴 수 있다 |
| 취약한 간접 의존성을 올리는 방법: 잠금 파일에서 해당 항목만 지우고 다시 해석한다 | `pnpm update --depth Infinity`는 관계없는 패키지까지 올리고 일부 취약점을 남긴다 |
| `pnpm.overrides`: 쓰지 않는다 | 고친 버전이 부모가 선언한 범위 안에 있으면 잠금 파일만으로 고정된다 |
| `ws`의 하한: 카탈로그에서 `^8.23.4`로 둔다 | 직접 선언한 범위에서 취약한 버전을 뺀다. 서버 실행에 쓰는 `ws`는 `@fastify/websocket`의 범위를 따르고 잠금 파일이 고정한다 |
| `@fastify/websocket`의 하한: 카탈로그에서 `^11.3.8`로 둔다 | 11.3.7의 `injectWS`가 만드는 요청을 `ws` 8.23.4가 400으로 거절해 서버 소켓 테스트가 실패한다. 직접 의존성은 잠금 항목만 지우면 같은 버전으로 다시 고정된다 |
| lint 도구 쪽 간접 의존성의 하한: 올리지 않는다 | 직접 선언한 의존성이 아니다. 간접 의존성은 잠금 파일이 고정한다 |
