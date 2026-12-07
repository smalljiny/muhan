// dependency-cruiser 설정 — 경고 모드. 모든 규칙은 warn이라 위반이 있어도 0으로 끝난다.
// 기준선 정리·error 승격·CI 편입은 후속 작업이다.
const TEST_FILE = '\\.(test|testutil)\\.[cm]?[jt]sx?$'

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      comment: '순환 의존 금지',
      severity: 'warn',
      from: {},
      to: { circular: true },
    },
    {
      name: 'not-to-test',
      comment: '테스트가 아닌 파일이 테스트 파일·테스트 유틸을 import 금지',
      severity: 'warn',
      from: { pathNot: [TEST_FILE, '^packages/client/e2e/'] },
      to: { path: TEST_FILE },
    },
    {
      name: 'not-to-dev-dep',
      comment: '프로덕션 소스(테스트 제외)가 devDependency를 import 금지',
      severity: 'warn',
      from: { path: '^packages/[^/]+/src/', pathNot: TEST_FILE },
      to: { dependencyTypes: ['npm-dev'] },
    },
    {
      name: 'shared-not-to-server-client',
      comment: 'shared는 server·client에 의존하지 않는다',
      severity: 'warn',
      from: { path: '^packages/shared/' },
      to: { path: '^packages/(server|client)/' },
    },
    {
      name: 'client-not-to-server',
      comment: 'client는 server에 의존하지 않는다',
      severity: 'warn',
      from: { path: '^packages/client/' },
      to: { path: '^packages/server/' },
    },
    {
      name: 'port-isolated',
      comment: 'port는 다른 워크스페이스 패키지에 의존하지 않는다',
      severity: 'warn',
      from: { path: '^packages/port/' },
      to: { path: '^packages/', pathNot: '^packages/port/' },
    },
  ],
  options: {
    tsConfig: { fileName: 'tsconfig.depcruise.json' },
    tsPreCompilationDeps: true,
    // 생성물만 제외한다. node_modules는 exclude하지 않고 doNotFollow로 직접 의존만 남긴다.
    // 패턴을 워크스페이스 패키지 바로 아래로 고정한다 — 진입점이 dist/ 아래인 npm 패키지
    // (예: vitest)까지 제외되면 그 엣지가 그래프에서 사라져 not-to-dev-dep가 보지 못한다.
    exclude: {
      path: '^packages/[^/]+/(dist|coverage|\\.turbo|test-results|playwright-report)/',
    },
    doNotFollow: { path: 'node_modules' },
    cache: { folder: 'node_modules/.cache/dependency-cruiser' },
  },
}
