import { defineConfig } from 'vitest/config'

// shared 패키지 스코프 테스트 설정 — turbo run test가 이 config로 커버리지 게이트를 강제한다.
// index.ts(타입 + re-export 배럴)는 커버리지에서 제외, 실제 로직(worldLoader)만 측정.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // CI는 패키지 셋의 테스트를 커버리지와 함께 동시에 돌려 로컬보다 20배 넘게 느릴 때가 있다. 기본값(5초)이면
    // 로컬에서 0.2초인 테스트도 넘는다.
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**/*.ts'],
      // index.ts(배럴)·context.ts(type-only)는 실행 코드가 없어 커버리지에서 제외.
      exclude: ['src/index.ts', 'src/stats/context.ts', '**/*.test.ts', 'src/**/*.testutil.ts'],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
  },
})
