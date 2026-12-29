import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, type Plugin } from 'vite'

import type { World } from './explorationWorld'

// 클라이언트 묶음을 만들어 안을 본다. 설정은 `vite build`와 같은 vite.config.ts다.

const CLIENT_ROOT = fileURLToPath(new URL('..', import.meta.url))
const WORLD_DATA_DIR = fileURLToPath(new URL('../../../data/world/', import.meta.url))

export interface ClientBundle {
  /** 묶음에 들어간 모듈의 경로. */
  readonly modules: readonly string[]
  /** 만들어진 파일의 이름과 글. */
  readonly files: ReadonlyMap<string, string>
}

/** 이보다 짧은 지역 이름(`서`, `늪`, `무한대전`)은 화면의 글에도 나와 찾지 않는다. */
const NAME_MIN_LENGTH = 5

/** outDir에 묶음을 만든다. plugin은 일부러 잘못 넣어 볼 때 쓴다. */
export async function buildClient(outDir: string, plugin?: Plugin): Promise<ClientBundle> {
  const modules = new Set<string>()
  const collectModules: Plugin = {
    name: 'collect-modules',
    generateBundle() {
      for (const id of this.getModuleIds()) modules.add(id)
    },
  }
  await build({
    root: CLIENT_ROOT,
    configFile: join(CLIENT_ROOT, 'vite.config.ts'),
    logLevel: 'error',
    plugins: [plugin, collectModules],
    build: { outDir, emptyOutDir: true },
  })
  const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
  return {
    modules: [...modules],
    files: new Map(files.map((path) => [relative(outDir, path), readFileSync(path, 'utf8')])),
  }
}

/** 묶음에 든 월드 데이터. 데이터 폴더의 모듈과, 파일의 글에 있는 지역 이름을 찾는다. */
export function findWorldData(
  { modules, files }: ClientBundle,
  { regions }: World,
): readonly string[] {
  const names = regions.map(({ name }) => name).filter((name) => name.length >= NAME_MIN_LENGTH)
  return [
    ...modules.filter((id) => id.includes(WORLD_DATA_DIR)).map((id) => `모듈 ${id}`),
    ...[...files].flatMap(([path, text]) =>
      names.filter((name) => text.includes(name)).map((name) => `${path}: ${name}`),
    ),
  ]
}
