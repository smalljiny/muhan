import { defineConfig, devices } from '@playwright/test'

import { FIRST_STEPS_DISMISSED } from './src/components/firstStepsStorage'
import { FIRST_TIME_TIPS_SEEN } from './src/components/firstTimeTipsStorage'

// 호스트 Playwright e2e 설정(Story 7, G4 기준 검증) — compose 스택(server+mongo)을 SUT로 삼아
// 전송 왕복(G1 인증 접속·G2 버전 협상·G3 debug:echo 왕복)을 실브라우저로 end-to-end 검증한다.
//
// 부팅 분담(OQ2): compose(server:3000 + mongo)는 caller가 e2e 실행 전 외부에서 미리 부팅한다.
// webServer는 호스트 Vite(5173)만 실행한다 — Vite(Story 5)가 /game·/dev/login·/auth/session을 서버 3000으로
// 프록시하므로 브라우저는 same-origin(localhost:5173)으로만 통신한다. Vite는 strictPort로 5173에
// 고정돼 있어 Origin 게이트(WS_ALLOWED_ORIGINS=http://localhost:5173)와 정확히 대조된다.
//
// 실행 절차(재현):
//   1. docker compose up -d --build          # server(3000) + mongo 부팅
//   2. pnpm --filter client e2e              # 호스트 Vite 실행 + Playwright 실행
//   3. docker compose down                   # 정리
//
// resetStack(e2e/stackReset.ts)을 쓰는 스펙은 compose 스택(mongo 익명 볼륨 포함)을 매 시도 재생성한다 — 호스트에 docker CLI가
// 필요하고, 실행하면 dev 스택의 DB가 초기화된다. 1단계로 스택이 이미 떠 있어도 스펙이 다시 만든다.
//
// CI에서는 .github/workflows/ci.yml의 e2e job이 같은 절차(스택 기동 → /health 대기 → e2e)를 실행한다.

// CI 실행 전체 시간 상한. CI e2e job의 Run e2e 스텝 상한(21분)보다 먼저 끊어,
// 스텝이 강제 종료되기 전에 Playwright가 결과 출력과 trace 기록을 마치게 한다. 평소에는 8~11분이고, 1.5배쯤 느린
// 러너에서도 끝나게 둔다.
const CI_GLOBAL_TIMEOUT_MS = 18 * 60_000

export default defineConfig({
  testDir: 'e2e',
  // WS 핸드셰이크·왕복이 비동기라 개별 assertion에 넉넉한 타임아웃을 spec에서 부여한다.
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: 'list',
  // 로컬은 0(Playwright 기본값, 무제한)으로 둔다.
  globalTimeout: process.env.CI ? CI_GLOBAL_TIMEOUT_MS : 0,
  use: {
    baseURL: 'http://localhost:5173',
    // 안내가 로그의 줄과 스크롤을 바꾸지 않게, 처음 들어온 사람의 안내를 닫고 처음 생긴 일의 안내를 모두 본 상태로 시작한다.
    // 안내는 firstSteps.spec.ts와 firstTimeTips.spec.ts만 본다.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: 'http://localhost:5173',
          localStorage: [FIRST_STEPS_DISMISSED, FIRST_TIME_TIPS_SEEN],
        },
      ],
    },
    // CI는 실패한 시도마다(첫 시도·재시도 각각) trace를 남겨 각 시도를 진단할 수 있게 한다.
    // 로컬은 재시도가 없어(retries 0) 기존 값을 유지한다.
    trace: process.env.CI ? 'retain-on-failure' : 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  // 호스트 Vite만 실행한다. compose(server+mongo)는 caller가 외부에서 미리 부팅하고, resetStack을 쓰는 스펙이 시도마다 재생성한다.
  // reuseExistingServer: 로컬에서 이미 떠 있는 Vite를 재사용, CI에서는 항상 새로 띄운다.
  webServer: {
    command: 'pnpm --filter client dev',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
