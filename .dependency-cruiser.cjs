// dependency-cruiser 설정 — 모든 규칙이 error라 위반이 하나라도 있으면 실패한다. CI도 이 검사를 돌린다.
// 예외 목록이나 기준선 파일을 두지 않는다. 위반은 고친다. 타입만의 import도 센다.
const TEST_FILE = '\\.(test|testutil)\\.[cm]?[jt]sx?$'
// 클라이언트 테스트 지원 폴더 — 제품에 들어가지 않는다.
const CLIENT_TEST_DIR = '^packages/client/src/test/'

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      comment: '순환 의존 금지',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'not-to-test',
      comment: '테스트가 아닌 파일이 테스트 파일·테스트 유틸을 import 금지',
      severity: 'error',
      from: { pathNot: [TEST_FILE, CLIENT_TEST_DIR, '^packages/client/e2e/'] },
      to: { path: [TEST_FILE, CLIENT_TEST_DIR] },
    },
    {
      name: 'not-to-dev-dep',
      comment: '프로덕션 소스(테스트·테스트 지원 파일 제외)가 devDependency를 import 금지',
      severity: 'error',
      from: {
        path: '^packages/[^/]+/src/',
        pathNot: [TEST_FILE, CLIENT_TEST_DIR, '^packages/client/src/vite-env\\.d\\.ts$'],
      },
      // no-pkg·unknown은 그 패키지의 package.json에 없는 의존성이다(루트의 개발 의존성을 가져오는 경우 등).
      to: { dependencyTypes: ['npm-dev', 'npm-no-pkg', 'npm-unknown'] },
    },
    {
      name: 'not-to-unresolvable',
      comment: '풀지 못한 import 금지 — 풀지 못하면 다른 규칙이 그 import를 보지 못한다',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'shared-not-to-server-client',
      comment: 'shared는 server·client에 의존하지 않는다',
      severity: 'error',
      from: { path: '^packages/shared/' },
      to: { path: '^packages/(server|client)/' },
    },
    {
      name: 'client-not-to-server',
      comment: 'client는 server에 의존하지 않는다',
      severity: 'error',
      from: { path: '^packages/client/' },
      to: { path: '^packages/server/' },
    },
    {
      name: 'port-isolated',
      comment: 'port는 다른 워크스페이스 패키지에 의존하지 않는다',
      severity: 'error',
      from: { path: '^packages/port/' },
      to: { path: '^packages/', pathNot: '^packages/port/' },
    },
  ],
  options: {
    tsConfig: { fileName: 'tsconfig.depcruise.json' },
    tsPreCompilationDeps: true,
    // 패키지의 exports를 읽는다. shared는 tsconfig의 paths가 먼저라 dist가 아니라 소스로 풀린다.
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
    },
    // 생성물만 제외한다. node_modules는 exclude하지 않고 doNotFollow로 직접 의존만 남긴다.
    // 패턴을 워크스페이스 패키지 바로 아래로 고정한다 — 진입점이 dist/ 아래인 npm 패키지
    // (예: vitest)까지 제외되면 그 엣지가 그래프에서 사라져 not-to-dev-dep가 보지 못한다.
    // 같은 까닭으로 빌드한 트리에서는 워크스페이스 dist를 가리키는 import가 잡히지 않는다. CI는 빌드 전에 돌려 잡는다.
    exclude: {
      path: '^packages/[^/]+/(dist|coverage|\\.turbo|test-results|playwright-report)/',
    },
    doNotFollow: { path: 'node_modules' },
    // 캐시를 두지 않는다 — package.json이나 dist가 바뀌어도 앞의 결과를 내서 위반을 놓친다.
  },
}
