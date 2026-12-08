# GitHub Actions에서 compose 스택 기반 Playwright e2e 실행: 리서치 보고서
*Generated: 2026-12-08 | Sources: 14 | Adapters: [adapter-exa] | Failed: 없음 (adapter-firecrawl 미사용 — 단일 어댑터로 충분한 표본 확보)*

## Executive Summary
compose 스택(백엔드+DB)을 띄운 뒤 호스트에서 Playwright를 실행하는 GitHub Actions 구성은 흔한 패턴이며, 다수 저장소가 이를 **기존 CI와 분리된 별도 job 또는 workflow**로 둔다 ([Orrery ADR-066](https://chipi.github.io/orrery/docs/adr/ADR-066), [openapi-laravel e2e.yml](https://github.com/codewithagents/openapi-laravel/blob/main/.github/workflows/e2e.yml)). Playwright 공식 문서는 CI에서 `workers: 1`과 전역 타임아웃(`globalTimeout`) 설정을 권고하고, 리포트 업로드는 `if: ${{ !cancelled() }}`로 건다 ([Playwright CI](https://playwright.dev/docs/ci)). 브라우저 바이너리 캐시(`~/.cache/ms-playwright`)는 설치 단계를 수십 초 줄이지만, 캐시 적중 시에도 OS 라이브러리(`install-deps`)는 따로 설치해야 한다 ([Endform](https://endform.dev/blog/playwright-github-actions)). `docker compose build`는 런 간 캐시가 없으며, 캐시하려면 buildx bake + `type=gha` 백엔드가 필요하다 ([quanttype](https://quanttype.net/p/weeknote-17-caching-docker-builds/), [Docker docs](https://docs.docker.com/build/cache/backends/gha/)).

## 1. 구성 패턴: compose 스택 + 호스트 Playwright
- 여러 저장소가 `docker compose up -d`(필요 시 `--wait`) → 헬스 폴링 → 호스트에서 Playwright 실행 → 실패 시 `docker compose logs` 수집 순서를 쓴다 ([Orrery ADR-066](https://chipi.github.io/orrery/docs/adr/ADR-066), [slauth e2e.yml](https://github.com/thecybersailor/slauth/blob/main/.github/workflows/e2e.yml), [legalise e2e.yml](https://github.com/b1rdmania/legalise/blob/1733b5fc0d14f4c97428ec801328cac161c05b80/.github/workflows/e2e.yml)).
- ADR-066은 별도 workflow로 분리한 근거로 비용 규율(docker 빌드 콜드 3~4분, 웜 약 1분)과 브랜치 보호 표현의 정밀성을 든다 ([Orrery ADR-066](https://chipi.github.io/orrery/docs/adr/ADR-066)). 단일 출처 수치이므로 참고치다.
- DB를 공유하는 스위트는 단일 워커로 돌린다 ([legalise e2e.yml](https://github.com/b1rdmania/legalise/blob/1733b5fc0d14f4c97428ec801328cac161c05b80/.github/workflows/e2e.yml), [Playwright CI](https://playwright.dev/docs/ci)).

## 2. 브라우저 설치와 캐시
- 필요한 브라우저만 설치(`playwright install --with-deps chromium`)하면 설치 시간이 줄어든다 ([Argos](https://argos-ci.com/blog/speed-up-playwright), [onyx PR #11546](https://github.com/onyx-dot-app/onyx/pull/11546)).
- `~/.cache/ms-playwright`를 Playwright 버전(또는 lockfile 해시)으로 캐시하면 약 40초 설치가 수 초로 준다. 캐시 적중 시에도 `playwright install-deps`로 시스템 라이브러리를 설치해야 실행 실패를 피한다 ([Endform](https://endform.dev/blog/playwright-github-actions), [WordPress/press-this #102](https://github.com/WordPress/press-this/pull/102)).

## 3. 실패 진단 artifact
- 공식 예시는 `actions/upload-artifact`를 `if: ${{ !cancelled() }}`로 `playwright-report/`에 건다 ([Playwright CI](https://playwright.dev/docs/ci)).
- `trace: 'on-first-retry'`는 첫 재시도에서만 trace를 남긴다. 재시도가 없거나 첫 실행만 실패하는 경우를 잡으려면 `retain-on-failure`가 대안이다 ([Playwright trace viewer](https://playwright.dev/docs/trace-viewer-intro), [currents best practices](https://github.com/currents-dev/playwright-best-practices-skill/blob/main/playwright-best-practices/infrastructure-ci-cd/reporting.md)).
- 컨테이너 로그는 실패 시 `docker compose logs <svc>`로 받아 artifact에 넣는다 ([Orrery ADR-066](https://chipi.github.io/orrery/docs/adr/ADR-066)).

## 4. 타임아웃과 flake
- Playwright는 CI에서 `globalTimeout`을 설정해 러너가 run을 강제 종료하기 전에 스스로 멈추고 리포트를 남기게 하라고 권고한다. job `timeout-minutes`는 그보다 넉넉하게 둔다 ([Playwright CI](https://playwright.dev/docs/ci)).
- 재시도는 파이프라인을 살리지만 원인을 고치지는 않는다. `--repeat-each`로 재현하고 증거를 보존하라는 권고가 있다 ([Nx flaky guide](https://nx.dev/docs/technologies/test-tools/playwright/guides/flaky-tests), [Squally](https://squally.dev/guides/playwright-retries)).

## 5. Docker 이미지 빌드 캐시
- `docker compose build`는 러너 간 레이어 캐시를 남기지 않는다. `docker/bake-action` + `*.cache-from/to: type=gha`가 compose 파일을 그대로 쓰는 경로다 ([quanttype](https://quanttype.net/p/weeknote-17-caching-docker-builds/), [HyperDX](https://www.hyperdx.io/blog/docker-buildx-cache-with-github-actions)).
- `type=gha`는 기본 `docker` 드라이버에서 containerd 이미지 스토어가 꺼져 있으면 동작하지 않아 buildx 빌더가 필요하다 ([Docker docs](https://docs.docker.com/build/cache/backends/gha/)). GitHub 캐시 10GB 한도에 유의한다 ([quanttype](https://quanttype.net/p/weeknote-17-caching-docker-builds/)).

## Key Takeaways
- compose 스택 e2e는 기존 `verify`와 **별도 job**으로 두는 사례가 일반적이며, 실패 격리와 비용 관찰이 쉽다.
- 브라우저는 `chromium`만 설치한다. 캐시는 선택 최적화이며, 넣는다면 적중 시 `install-deps`를 함께 돈다.
- 실패 진단은 `if: ${{ !cancelled() }}`(또는 `failure()`)로 Playwright 리포트·trace와 `docker compose logs`를 artifact로 올린다.
- Playwright `globalTimeout`과 job `timeout-minutes`를 함께 두고, 후자를 더 크게 잡는다.
- Docker 레이어 캐시는 bake-action + gha 백엔드가 필요해 구성이 늘어난다 — 첫 단계에서는 생략하고 측정 후 판단할 수 있다(추론).

## Sources
1. [Playwright — Continuous Integration](https://playwright.dev/docs/ci) — workers 1, globalTimeout, 리포트 업로드 예시
2. [Endform — Playwright GitHub Actions](https://endform.dev/blog/playwright-github-actions) — 브라우저 캐시와 install-deps 함정
3. [Orrery ADR-066](https://chipi.github.io/orrery/docs/adr/ADR-066) — compose 스택 e2e를 별도 workflow로 둔 근거
4. [quanttype — Caching Docker builds on GitHub Actions](https://quanttype.net/p/weeknote-17-caching-docker-builds/) — bake-action + gha 캐시
5. [Docker docs — GitHub Actions cache](https://docs.docker.com/build/cache/backends/gha/) — 드라이버 제약, scope
6. [HyperDX — buildx cache](https://www.hyperdx.io/blog/docker-buildx-cache-with-github-actions) — compose build → bake 전환
7. [Argos — Speed up Playwright](https://argos-ci.com/blog/speed-up-playwright) — 브라우저 지정 설치
8. [onyx PR #11546](https://github.com/onyx-dot-app/onyx/pull/11546) — chromium 한정 설치
9. [WordPress/press-this #102](https://github.com/WordPress/press-this/pull/102) — 브라우저 캐시 + install-deps
10. [Playwright — Trace viewer intro](https://playwright.dev/docs/trace-viewer-intro) — on-first-retry 동작
11. [currents — reporting best practices](https://github.com/currents-dev/playwright-best-practices-skill/blob/main/playwright-best-practices/infrastructure-ci-cd/reporting.md) — trace 옵션 비교
12. [slauth e2e.yml](https://github.com/thecybersailor/slauth/blob/main/.github/workflows/e2e.yml) — compose 서비스 기동 후 e2e
13. [legalise e2e.yml](https://github.com/b1rdmania/legalise/blob/1733b5fc0d14f4c97428ec801328cac161c05b80/.github/workflows/e2e.yml) — 단일 워커, 실패 시 trace 업로드
14. [Nx — flaky Playwright tests](https://nx.dev/docs/technologies/test-tools/playwright/guides/flaky-tests) — 재시도 한계와 재현

## Methodology
Searched 5 queries. Adapters used: adapter-exa. Adapters failed: 없음.
Sub-questions investigated: compose+Playwright 워크플로 구성, 브라우저 설치·캐시, 실패 artifact, Docker 빌드 캐시, flake·재시도. Sources analyzed: 14 (본문 정독 5).
