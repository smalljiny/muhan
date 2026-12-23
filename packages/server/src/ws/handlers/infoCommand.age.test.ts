import { describe, expect, it, vi } from 'vitest'
import type { Character } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { setupInfo, type InfoHarness } from './infoCommand.testutil.js'

/** 사용자검색 결과의 나이(play-time-display 스펙 §3.2) — 찾은 캐릭터의 누적 접속 시간으로 구한다. */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const TARGET_ID = 'char-2'
/** 관찰자의 나이는 21세다 — 대상 대신 관찰자의 값을 실으면 드러난다. */
const OBSERVER = { playedSeconds: 3 * 86_400 }

function setupTarget(overrides: Partial<Character>): InfoHarness {
  return setupInfo({
    character: OBSERVER,
    others: [makeCharacter({ _id: TARGET_ID, name: 'Alice', gender: 1, ...overrides })],
  })
}

function targetCharacter(h: InfoHarness): Character {
  const live = h.liveRegistry.get(TARGET_ID)
  if (live === undefined) throw new Error('대상 라이브 엔트리가 없다')
  return live.character
}

describe('사용자검색 whois — age', () => {
  it.each([
    ['필드 없음', {}, 18],
    ['86399초', { playedSeconds: 86_399 }, 18],
    ['86400초', { playedSeconds: 86_400 }, 19],
  ])('%s → 나이만 싣고 접속 시간은 싣지 않는다', (_label, overrides, age) => {
    const h = setupTarget(overrides)

    expect(h.run({ action: 'whois', target: 'Alice' })).toStrictEqual([
      {
        type: 'info:result',
        action: 'whois',
        name: 'Alice',
        gender: 'male',
        level: 7,
        class: 4,
        race: 1,
        age,
      },
    ])
  })

  it.each([
    ['필드 있음', { playedSeconds: 97_925 }],
    ['필드 없음', {}],
  ])('명령 뒤에도 대상 라이브 캐릭터가 그대로다 — %s', (_label, overrides) => {
    const h = setupTarget(overrides)
    const live = targetCharacter(h)
    const before = structuredClone(live)

    h.run({ action: 'whois', target: 'Alice' })

    expect(targetCharacter(h)).toBe(live)
    expect(live).toStrictEqual(before)
  })
})
