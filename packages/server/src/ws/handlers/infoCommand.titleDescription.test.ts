import { describe, it, expect, vi } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { makeCreature } from '../../world/roomFixtures.testutil.js'
import { setupInfo, type InfoHarness, type InfoQuery } from './infoCommand.testutil.js'

/**
 * info:query 결과의 칭호·묘사 채우기 — 누구·사용자검색(command5.c)·건강·정보(command4.c)·봐(command2.c)
 * (title-description-commands 스펙 §3.5 표시 채우기). 행 이름의 P·V 번호는 스펙 §3.10 대조 표의 행이다.
 *
 * 칭호는 원문을 선택 키 `title`로 싣고 없으면 키를 만들지 않는다. 묘사는 저장값(끝 공백 포함)이고 없으면 `''`다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

type InfoResult = Extract<ServerEvent, { type: 'info:result' }>

const TITLE = '{빨무한}검객'
const DESCRIPTION = '웃으며 '
/** 이름 금지 문자 — 제어 문자(ESC)와 폭 없는 결합 문자(ZWJ). */
const ESC = '\u001b'
const ZWJ = '\u200d'

/** 정보 명령을 돌려 결과 1건을 그 action 타입으로 꺼낸다. 스키마 통과는 `h.run`이 단언한다. */
function resultOf<A extends InfoResult['action']>(
  h: InfoHarness,
  query: InfoQuery & { action: A },
): Extract<InfoResult, { action: A }> {
  const events = h.run(query)
  expect(events).toHaveLength(1)
  const [event] = events
  if (event?.type !== 'info:result' || event.action !== query.action) {
    throw new Error(`${query.action} 결과가 아니다`)
  }
  return event as Extract<InfoResult, { action: A }>
}

function person(id: string, name: string, overrides: Partial<Character> = {}): Character {
  return makeCharacter({ _id: id, name, ...overrides })
}

/** 봐 생물 결과의 묘사. */
function lookDescription(h: InfoHarness, target: string): string {
  const result = resultOf(h, { action: 'look', target })
  if (result.kind !== 'creature') throw new Error('생물 결과가 아니다')
  return result.description
}

describe('누구 — 칭호', () => {
  const titled = person('char-2', 'Alice', { title: TITLE })
  const untitled = person('char-3', 'Bob')
  const cleared = person('char-4', 'Carol', { title: '' })
  const dirty = person('char-5', 'Dave', { title: `검${ESC}객${ZWJ}` })

  it('P1 command5.c:479-481 상세에 칭호 있는 사람만 원문 title을 싣는다', () => {
    const h = setupInfo({ others: [titled, untitled, cleared, dirty] })

    const { layout, players } = resultOf(h, { action: 'who', long: false })

    expect(layout).toBe('wide')
    expect(players.map((p) => p.name)).toEqual(['무한도사', 'Alice', 'Bob', 'Carol', 'Dave'])
    expect(players[1]?.title).toBe(TITLE) // command5.c:479
    expect(players[4]?.title).toBe('검객') // 금지 문자는 지운다
    expect(players.map((p) => 'title' in p)).toEqual([false, true, false, false, true]) // command5.c:479
  })

  it('P1 command5.c:479-481 압축 배치도 같은 키를 싣는다', () => {
    const crowd = Array.from({ length: 29 }, (_, i) => person(`crowd-${i}`, `P${i}`))
    const h = setupInfo({ others: [titled, ...crowd] })

    const { layout, players } = resultOf(h, { action: 'who', long: false })

    expect(layout).toBe('compact')
    expect(players.filter((p) => 'title' in p)).toEqual([
      expect.objectContaining({ name: 'Alice', title: TITLE }), // command5.c:479
    ])
  })
})

/** 칭호를 한 사람분 싣는 결과 셋 — 대상 캐릭터의 저장 필드를 받아 결과를 돌려준다. */
const TITLE_RESULTS: [string, (overrides: Partial<Character>) => { title?: string }][] = [
  [
    'P2 사용자검색 command5.c:534',
    (overrides) =>
      resultOf(setupInfo({ others: [person('char-2', 'Alice', overrides)] }), {
        action: 'whois',
        target: 'Alice',
      }), // command5.c:534
  ],
  [
    'P3 건강 command4.c:51',
    (character) => resultOf(setupInfo({ character }), { action: 'health' }), // command4.c:51
  ],
  [
    'P4 정보 command4.c:262',
    (character) => resultOf(setupInfo({ character }), { action: 'info' }), // command4.c:262
  ],
]

describe.each(TITLE_RESULTS)('%s — 칭호', (_name, run) => {
  it('칭호가 있으면 색 코드까지 원문 그대로 title에 싣는다', () => {
    expect(run({ title: TITLE }).title).toBe(TITLE)
  })

  it.each([
    ['키 부재', {}],
    ['빈 문자열', { title: '' }],
    ['금지 문자를 지우면 공백뿐', { title: ` ${ESC}${ZWJ} ` }],
  ])('%s면 title 키가 없다', (_case, overrides) => {
    expect(run(overrides)).not.toHaveProperty('title')
  })

  it('저장 칭호의 금지 문자는 지우고 싣는다', () => {
    expect(run({ title: `검${ESC}객${ZWJ}` }).title).toBe('검객')
  })
})

/** 사람 묘사를 싣는 결과 셋 — 대상 캐릭터의 저장 필드를 받아 묘사를 돌려준다. */
const DESCRIPTION_RESULTS: [string, (overrides: Partial<Character>) => string][] = [
  [
    'V2 건강 command4.c:106',
    (character) => resultOf(setupInfo({ character }), { action: 'health' }).description, // command4.c:106
  ],
  [
    'V1 봐 자신 command2.c:189-192',
    (character) => lookDescription(setupInfo({ character }), '나'), // command2.c:189-192
  ],
  [
    'V1 봐 사람 command2.c:250-253',
    (overrides) =>
      lookDescription(setupInfo({ others: [person('char-2', '홍길동', overrides)] }), '홍길동'), // command2.c:250-253
  ],
]

describe.each(DESCRIPTION_RESULTS)('%s — 묘사', (_name, run) => {
  it.each([
    ['저장값을 끝 공백까지 싣는다', { description: DESCRIPTION }, DESCRIPTION],
    ['키가 없으면 빈 문자열이다', {}, ''],
    ['지운 묘사는 빈 문자열이다', { description: '' }, ''],
    ['금지 문자는 지운다', { description: `웃${ESC}으${ZWJ}며 ` }, DESCRIPTION],
  ])('%s', (_case, overrides, expected) => {
    expect(run(overrides)).toBe(expected)
  })
})

describe('봐 몬스터 — 묘사', () => {
  it.each([
    ['몬스터 자신의 묘사를 싣는다', { description: '으르렁거리며 ' }, '으르렁거리며 '],
    ['묘사가 없으면 빈 문자열이다', {}, ''],
  ])('V1 command2.c:189-192 %s(관찰자 묘사와 무관)', (_case, overrides, expected) => {
    const h = setupInfo({
      character: { description: DESCRIPTION },
      creatures: [{ ...makeCreature('crt-1', '오크'), ...overrides }],
    })

    expect(lookDescription(h, '오크')).toBe(expected) // command2.c:189-192
  })
})
