import { describe, it, expect } from 'vitest'
import { loadWorldFile } from 'shared'
import { containsForbiddenNameChars } from 'shared/protocol'
import { DEV_SEED_CHARACTER } from '../auth/devSeedSessionAuth.js'

/**
 * 월드 데이터·개발 시드 이름 가드(name-invisible-char-hardening 스펙 §3.10·D10).
 * 생물 이름은 chat:acted.target·chat:notice.killer의 본문 금지 문자 규칙을 탄다. 이 가드는 더 넓은 이름 금지 집합으로 본다.
 * 제어문자를 포함한 이름 금지 문자가 0건인 상태를 고정한다. 템플릿 적재가 거르는 게시판 물건도 보도록 원본 번들을 읽는다.
 */
interface Named {
  readonly name: string
}
interface NamedItem extends Named {
  readonly contains?: readonly NamedItem[]
}
interface NamedMonster extends Named {
  readonly inventory?: readonly NamedItem[]
}
interface NamedRoom {
  readonly items: readonly NamedItem[]
  readonly monsters: readonly NamedMonster[]
}

function itemNames(items: readonly NamedItem[] = []): string[] {
  return items.flatMap((item) => [item.name, ...itemNames(item.contains)])
}

const rooms = loadWorldFile<NamedRoom[]>('rooms.json')

const CREATURE_TEMPLATE_NAMES = loadWorldFile<Named[]>('creatures.json').map((c) => c.name)
const PLACED_CREATURE_NAMES = rooms.flatMap((room) => room.monsters.map((m) => m.name))

const SOURCES: readonly (readonly [string, readonly string[]])[] = [
  ['생물 템플릿', CREATURE_TEMPLATE_NAMES],
  ['물건 템플릿', loadWorldFile<Named[]>('objects.json').map((o) => o.name)],
  ['방에 놓인 생물', PLACED_CREATURE_NAMES],
  [
    '방에 놓인 물건',
    rooms.flatMap((room) => [
      ...itemNames(room.items),
      ...room.monsters.flatMap((m) => itemNames(m.inventory)),
    ]),
  ],
]

// 원본 이름에 든 백스페이스·ANSI 색 코드 같은 제어문자는 변환기가 푼다. 이 가드는 이름을 그대로 검사해
// 정리되지 않은 이름이 데이터에 다시 들어오면 실패하고, 아웃바운드 이름 규칙을 타는 생물은 아래에서 한 번 더 본다.
describe('월드·개발 시드 이름', () => {
  it.each(SOURCES)('%s 이름에 이름 금지 문자가 없다', (_source, names) => {
    expect(names.length).toBeGreaterThan(0)
    const bad = names.filter((n) => containsForbiddenNameChars(n))
    expect(bad).toEqual([])
  })

  it('템플릿과 방에 놓인 생물을 합쳐도 이름 금지 문자가 든 이름이 없다', () => {
    const creatureNames = [...CREATURE_TEMPLATE_NAMES, ...PLACED_CREATURE_NAMES]
    const bad = new Set(creatureNames.filter((n) => containsForbiddenNameChars(n)))
    expect([...bad].sort()).toEqual([])
  })

  it('개발 시드 이름에는 이름 금지 문자가 없다', () => {
    expect(containsForbiddenNameChars(DEV_SEED_CHARACTER.name)).toBe(false)
  })
})
