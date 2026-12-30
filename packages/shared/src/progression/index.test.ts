import { readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import * as root from '../index.js'
import * as progression from './index.js'

const ENTRY = fileURLToPath(new URL('./index.ts', import.meta.url))
const PACKAGE_JSON = new URL('../../package.json', import.meta.url)

/** 소스가 가져오거나 다시 내보내는 모듈 이름. 주석 속 글자는 세지 않는다. */
function importsOf(file: string): string[] {
  return ts.preProcessFile(readFileSync(file, 'utf8')).importedFiles.map((found) => found.fileName)
}

/** `entry`에서 상대 import를 끝까지 따라가 파일마다 가져오는 이름을 모은다. */
function collectModules(entry: string): Map<string, string[]> {
  const modules = new Map<string, string[]>()
  const pending = [entry]
  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    if (modules.has(file)) continue
    const imports = importsOf(file)
    modules.set(file, imports)
    for (const name of imports) {
      if (!name.startsWith('.')) continue
      pending.push(ts.sys.resolvePath(`${file}/../${name.replace(/\.js$/, '.ts')}`))
    }
  }
  return modules
}

describe('shared/progression 하위 경로', () => {
  it('화면이 쓰는 세 함수만 내보내고 기본 경로의 것과 같은 함수다', () => {
    expect(Object.keys(progression).sort()).toEqual(['canTrainHere', 'canUseUpDmg', 'neededExp'])
    expect(progression.canTrainHere).toBe(root.canTrainHere)
    expect(progression.canUseUpDmg).toBe(root.canUseUpDmg)
    expect(progression.neededExp).toBe(root.neededExp)
  })

  it('이어지는 모듈 어디에도 Node 전용 import가 없다', () => {
    const modules = collectModules(ENTRY)

    // 따라가기가 끊기면 아래 단언이 공허해지므로, 표까지 닿았는지 먼저 본다.
    expect([...modules.keys()].map((file) => basename(file))).toEqual(
      expect.arrayContaining(['index.ts', 'eligibility.ts', 'expCurve.ts', 'tables.ts']),
    )
    const nodeImports = [...modules].flatMap(([file, imports]) =>
      imports.filter((name) => isBuiltin(name)).map((name) => `${basename(file)} -> ${name}`),
    )
    expect(nodeImports).toEqual([])
  })

  it('package.json의 exports가 빌드된 progression/index를 가리킨다', () => {
    const { exports } = JSON.parse(readFileSync(PACKAGE_JSON, 'utf8')) as {
      exports: Record<string, unknown>
    }
    expect(exports['./progression']).toEqual({
      types: './dist/progression/index.d.ts',
      default: './dist/progression/index.js',
    })
  })
})
