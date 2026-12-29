import { fileURLToPath } from 'node:url'

import { expect, test } from '@playwright/test'

import { buildClient, findWorldData } from './clientBundle'
import { loadWorld } from './explorationWorld'

// 지역 배치와 월드 데이터가 클라이언트 묶음에 들어가지 않는지 본다(region-map-exploration 스펙 §4). 들어가면 서버가
// 가려도 개발자 도구로 모두 볼 수 있다. 소스의 글만 찾으면 다른 패키지를 거쳐 들어온 것을 놓치므로, 묶음을 실제로 만들어
// 본다. 브라우저도 서버도 쓰지 않는다.

const world = loadWorld()
const MAP_FILE = fileURLToPath(new URL('../../../data/world/map.json', import.meta.url))

/** 진입 파일의 앞에 코드를 더한다. */
const prepend = (code: string) => ({
  name: 'prepend-to-entry',
  enforce: 'pre' as const,
  transform: (source: string, id: string) =>
    id.endsWith('/src/main.tsx') ? `${code}\n${source}` : null,
})

test('클라이언트 묶음에 월드 데이터가 없다', async () => {
  const bundle = await buildClient(test.info().outputPath('dist'))

  // 빈 묶음을 보고 통과하지 않는다.
  expect(bundle.modules.some((id) => id.endsWith('/src/main.tsx'))).toBe(true)
  expect([...bundle.files.values()].some((text) => text.includes('안 가 본 곳'))).toBe(true)
  expect(findWorldData(bundle, world)).toEqual([])
})

for (const [name, code] of [
  ['import', `import map from '${MAP_FILE}'; globalThis.map = map`],
  ['주소만 import', `import map from '${MAP_FILE}?url'; globalThis.map = map`],
] as const) {
  test(`실패한다: 배치 파일을 ${name}한다`, async () => {
    const bundle = await buildClient(test.info().outputPath('dist'), prepend(code))
    const found = findWorldData(bundle, world)
    expect(found).toContainEqual(expect.stringMatching(/모듈.*map\.json/))
    expect(found).toContainEqual(expect.stringMatching(/사막의 남동쪽/))
  })
}

test('실패한다: 배치를 베낀 글이 다른 이름으로 들어 있다', () => {
  const files = new Map([['assets/index.js', 'const a=[{name:"사막의 남동쪽"}]']])
  expect(findWorldData({ modules: [], files }, world)).toEqual([
    expect.stringMatching(/assets\/index\.js.*사막의 남동쪽/),
  ])
})
