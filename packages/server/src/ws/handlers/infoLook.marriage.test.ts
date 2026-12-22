import { describe, expect, it, vi } from 'vitest'
import type { Character } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeCreature } from '../../world/roomFixtures.testutil.js'
import { setupInfo } from './infoCommand.testutil.js'

/**
 * 봐 결과의 배우자 이름(marriage-commands 스펙 §3.4 소비처, D10) — 원본 기혼자 줄(command2.c:178-181·240-243)은
 * 자신과 사람에게만 나온다. 기혼이 아니면 `spouse` 키 자체를 싣지 않는다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

type Marital = Partial<Pick<Character, 'spouseName'>>

function lookSelf(marital: Marital) {
  return setupInfo({ character: marital }).run({ action: 'look', target: '나' })[0]
}

function lookPlayer(marital: Marital) {
  const other = makeCharacter({ _id: 'char-2', name: '홍길동', ...marital })
  return setupInfo({ others: [other] }).run({ action: 'look', target: '홍길동' })[0]
}

const VIEWS = [
  ['self', lookSelf],
  ['player', lookPlayer],
] as const

describe.each(VIEWS)('봐 — %s 갈래의 배우자', (subject, look) => {
  it('기혼이면 배우자 이름을 싣는다', () => {
    expect(look({ spouseName: '춘향' })).toMatchObject({ subject, spouse: '춘향' })
  })

  it.each([
    ['키 부재', {}],
    ['null', { spouseName: null }],
  ])('미혼(%s)이면 spouse 키가 없다', (_label, marital) => {
    const result = look(marital)

    expect(result).toMatchObject({ kind: 'creature', subject })
    expect('spouse' in (result ?? {})).toBe(false)
  })
})

describe('봐 — 몬스터 갈래의 배우자', () => {
  it('관찰자가 기혼이어도 spouse 키가 없다', () => {
    const h = setupInfo({
      character: { spouseName: '춘향' },
      creatures: [makeCreature('crt-1', '오크')],
    })

    const [result] = h.run({ action: 'look', target: '오크' })

    expect(result).toMatchObject({ kind: 'creature', subject: 'monster' })
    expect('spouse' in (result ?? {})).toBe(false)
  })
})
