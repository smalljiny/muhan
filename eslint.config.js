import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'

// 단일 루트 flat config.
// - TS 패키지(shared·server·client): 타입 인지 규칙 (projectService)
// - config .ts(vitest.config 등): 어느 tsconfig에도 없어 projectService 불가 → non-type-checked 블록
// - port(packages/port/**/*.js): 1993 파생 순수 CommonJS, non-type-checked 블록으로 분리
// - scripts/**: 루트 Node 실행 스크립트(ESM .mjs 포함), non-type-checked 블록
export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/coverage/**', '**/.turbo/**', '**/node_modules/**'],
  },
  js.configs.recommended,
  // TS 패키지 소스 — 타입 인지 (config 파일은 tsconfig include 밖이라 제외)
  {
    files: ['**/*.{ts,tsx}'],
    ignores: ['**/*.config.{ts,mts,cts}'],
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
      globals: { ...globals.node },
    },
    rules: {
      // 밑줄 접두(`_actor` 등)는 계약상 받되 의도적으로 쓰지 않는 인자·변수임을 표시하는 관례다.
      // seam 시그니처가 파라미터를 문서화하면서도 미사용을 허용하도록 접두 패턴을 무시한다.
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
    },
  },
  // 테스트 파일 — `expect(mock.method).toHaveBeenCalled…` 단언에서 unbound-method 오탐이 나므로
  // 테스트에서만 끈다. 테스트가 아닌 소스는 위 타입 인지 블록의 규칙을 그대로 받는다.
  // 위 블록보다 뒤에 있어야 이 설정이 우선한다.
  {
    files: ['**/*.test.{ts,tsx}'],
    rules: { '@typescript-eslint/unbound-method': 'off' },
  },
  // config .ts — 타입 인지 없이 스타일만 (projectService 미적용)
  {
    files: ['**/*.config.{ts,mts,cts}'],
    extends: [...tseslint.configs.recommended],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  // port — 순수 CommonJS JS, 타입 인지 비활성 (port 디렉터리로 스코프)
  {
    files: ['packages/port/**/*.js'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
  },
  // 루트 scripts — Node 실행 스크립트(ESM .mjs 포함), 타입 인지 비활성
  {
    files: ['scripts/**/*.{js,mjs}'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
)
