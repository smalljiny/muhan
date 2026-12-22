import { describe, it, expect } from 'vitest'
import { loadWorldFile } from 'shared'
import { containsForbiddenNameChars } from 'shared/protocol'
import { DEV_SEED_CHARACTER } from '../auth/devSeedSessionAuth.js'

/**
 * 월드 데이터·개발 시드 이름 가드(name-invisible-char-hardening 스펙 §3.10·D10).
 * 생물 이름은 chat:acted.target·chat:notice.killer의 본문 금지 문자 규칙을 탄다. 이 가드는 더 넓은 이름 금지 집합으로 본다.
 * 제어문자를 뺀 이름 금지 문자가 0건인 상태를 고정한다. 템플릿 적재가 거르는 게시판 물건도 보도록 원본 번들을 읽는다.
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

// 원본 데이터 이름에는 백스페이스·ANSI 색 코드 같은 제어문자가 이미 들어 있다. 이 가드는 제어문자를 뺀
// 나머지 이름 금지 문자를 보고, 아웃바운드 이름 규칙을 타는 생물의 제어문자 이름은 아래에서 목록으로 고정한다.
const CONTROL_CHARS = /\p{Cc}/gu

describe('월드·개발 시드 이름', () => {
  it.each(SOURCES)('%s 이름에 제어문자 말고는 이름 금지 문자가 없다', (_source, names) => {
    expect(names.length).toBeGreaterThan(0)
    const bad = names.filter((n) => containsForbiddenNameChars(n.replace(CONTROL_CHARS, '')))
    expect(bad).toEqual([])
  })

  it('이름 금지 문자가 든 생물은 백스페이스가 든 기존 두 이름뿐이다', () => {
    const creatureNames = [...CREATURE_TEMPLATE_NAMES, ...PLACED_CREATURE_NAMES]
    const bad = new Set(creatureNames.filter((n) => containsForbiddenNameChars(n)))
    expect([...bad].sort()).toEqual(['말하 \b는 나무', '안개유련\b\b령'])
  })

  it('개발 시드 이름에는 이름 금지 문자가 없다', () => {
    expect(containsForbiddenNameChars(DEV_SEED_CHARACTER.name)).toBe(false)
  })
})
