import { describe, it, expect, vi } from 'vitest'
import { SPELL_NO, type Character } from 'shared'
import { DM, SUB_DM } from '../../combat/constants.js'
import { INFO_MESSAGES } from '../../info/messages.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createInfoHandler } from './infoCommand.js'
import { actor, NOW, ruleError, setupInfo } from './infoCommand.testutil.js'

/**
 * info:query 누구(who, command5.c:367)·사용자검색(whois, command5.c:503) — info-who-list 스펙 §3.2·§3.3.
 *
 * 게이트 순서: 라이브·방 해석(P2) → 누구: 실명 → 라이브 레지스트리 전체 거르기 / 사용자검색: 빈 인자 →
 * 이름 찾기(ASCII 대소문자 무시, P4) → 가시성(P3). 하네스의 관찰자는 `무한도사`(class 4)이고 라이브 레지스트리에
 * 관찰자가 먼저, `others`가 그 뒤 순서로 등록된다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const BLINDED = { statusEffects: { blind: { until: NOW + 10 } } }
const DETECT_INVISIBLE = { buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW + 100 } } }
const INVISIBLE = { buffs: { [String(SPELL_NO.SINVIS)]: { until: NOW + 100 } } }
const HIDDEN = { hidden: { until: NOW + 100 } }

function person(id: string, name: string, overrides: Partial<Character> = {}): Character {
  return makeCharacter({ _id: id, name, ...overrides })
}

/** who 결과의 players 이름만 뽑는다. */
function whoNames(events: readonly unknown[]): string[] {
  const [event] = events as [{ action: string; players: { name: string }[] }]
  expect(event.action).toBe('who')
  return event.players.map((p) => p.name)
}

describe('누구 who — 거부', () => {
  it('관찰자가 실명이면 실명 문구로 거부한다', () => {
    const h = setupInfo({ character: BLINDED, others: [person('char-2', 'Alice')] })

    expect(h.run({ action: 'who', long: false })).toEqual([ruleError(INFO_MESSAGES.whoBlind)])
  })

  it('라이브 상태를 해석하지 못하면 error{internal}이다', () => {
    const h = setupInfo({ roomless: true })

    const [event] = h.run({ action: 'who', long: false })
    expect(event).toMatchObject({ type: 'error', code: 'internal', correlationId: 'q1' })
  })
})

describe('누구 who — 결과', () => {
  it('관찰자와 타인 둘을 레지스트리 삽입 순으로 싣는다(wide)', () => {
    const h = setupInfo({
      others: [
        person('char-2', 'Alice', { level: 12, class: 2, race: 3, family: { id: 3 } }),
        person('char-3', '홍길동', { level: 5, class: 6, race: 2 }),
      ],
    })

    expect(h.run({ action: 'who', long: false })).toEqual([
      {
        type: 'info:result',
        action: 'who',
        layout: 'wide',
        players: [
          { name: '무한도사', marked: false, level: 7, class: 4, race: 1, familyId: null },
          { name: 'Alice', marked: false, level: 12, class: 2, race: 3, familyId: 3 },
          { name: '홍길동', marked: false, level: 5, class: 6, race: 2, familyId: null },
        ],
      },
    ])
  })

  it('타인 PDMINV는 class < SUB_DM 관찰자에게 빠진다', () => {
    const h = setupInfo({
      others: [person('char-2', 'Alice', { dmInvisible: true }), person('char-3', 'Bob')],
    })

    expect(whoNames(h.run({ action: 'who', long: false }))).toEqual(['무한도사', 'Bob'])
  })

  it('타인 PDMINV도 SUB_DM 관찰자에게는 (*) 표시로 나온다', () => {
    const h = setupInfo({
      character: { class: SUB_DM },
      others: [person('char-2', 'Alice', { dmInvisible: true })],
    })

    const [event] = h.run({ action: 'who', long: false })
    expect(event).toMatchObject({
      players: [
        { name: '무한도사', marked: false },
        { name: 'Alice', marked: true },
      ],
    })
  })

  it('타인 PINVIS는 은둔감지 없는 관찰자에게 빠지고, 은둔감지가 있으면 (*) 표시로 나온다', () => {
    const blind = setupInfo({ others: [person('char-2', 'Alice', INVISIBLE)] })
    expect(whoNames(blind.run({ action: 'who', long: false }))).toEqual(['무한도사'])

    const seeing = setupInfo({
      character: DETECT_INVISIBLE,
      others: [person('char-2', 'Alice', INVISIBLE)],
    })
    const [event] = seeing.run({ action: 'who', long: false })
    expect(event).toMatchObject({
      players: [{ name: '무한도사' }, { name: 'Alice', marked: true }],
    })
  })

  it('관찰자 본인이 PINVIS면 본인은 (*) 표시로 나온다(본인 예외)', () => {
    const h = setupInfo({ character: INVISIBLE })

    const [event] = h.run({ action: 'who', long: false })
    expect(event).toMatchObject({ players: [{ name: '무한도사', marked: true }] })
  })

  it('타인 은신(PHIDDN)은 보지 않는다 — 포함하고 (*) 표시가 없다', () => {
    const h = setupInfo({ others: [person('char-2', 'Alice', HIDDEN)] })

    const [event] = h.run({ action: 'who', long: false })
    expect(event).toMatchObject({
      players: [{ name: '무한도사' }, { name: 'Alice', marked: false }],
    })
  })

  it('라이브 31명(숨은 1명 포함)은 거르기 전 수로 compact, long이면 wide다', () => {
    const others = [
      person('char-hidden', 'Ghost', { dmInvisible: true }),
      ...Array.from({ length: 29 }, (_, i) => person(`char-${i + 2}`, `P${i + 2}`)),
    ]
    expect(others.length + 1).toBe(31)
    const h = setupInfo({ others })

    const [compact] = h.run({ action: 'who', long: false })
    expect(compact).toMatchObject({ layout: 'compact' })
    expect(whoNames([compact])).toHaveLength(30)
    expect(whoNames([compact])).not.toContain('Ghost')

    const [wide] = h.run({ action: 'who', long: true })
    expect(wide).toMatchObject({ layout: 'wide' })
    expect(whoNames([wide])).toHaveLength(30)
  })
})

describe('사용자검색 whois — 거부', () => {
  it('빈 target이면 누구를 검색할지 묻는다', () => {
    const h = setupInfo({ others: [person('char-2', 'Alice')] })

    expect(h.run({ action: 'whois', target: '' })).toEqual([
      ruleError(INFO_MESSAGES.whoisMissingTarget),
    ])
  })

  it('실명이어도 빈 target이면 같은 문구다(인자 검사가 먼저)', () => {
    const h = setupInfo({ character: BLINDED, others: [person('char-2', 'Alice')] })

    expect(h.run({ action: 'whois', target: '' })).toEqual([
      ruleError(INFO_MESSAGES.whoisMissingTarget),
    ])
  })

  it('없는 이름은 이용중이 아니다', () => {
    const h = setupInfo({ others: [person('char-2', 'Alice')] })

    expect(h.run({ action: 'whois', target: 'Bob' })).toEqual([
      ruleError(INFO_MESSAGES.whoisNotFound),
    ])
  })

  it('대상 PDMINV는 관찰자가 DM이어도 이용중이 아니다', () => {
    const h = setupInfo({
      character: { class: DM },
      others: [person('char-2', 'Alice', { dmInvisible: true })],
    })

    expect(h.run({ action: 'whois', target: 'Alice' })).toEqual([
      ruleError(INFO_MESSAGES.whoisNotFound),
    ])
  })

  it('관찰자가 실명이면 이용중이 아니다', () => {
    const h = setupInfo({ character: BLINDED, others: [person('char-2', 'Alice')] })

    expect(h.run({ action: 'whois', target: 'Alice' })).toEqual([
      ruleError(INFO_MESSAGES.whoisNotFound),
    ])
  })

  it('대상 PINVIS는 은둔감지 없는 관찰자에게 이용중이 아니다', () => {
    const h = setupInfo({ others: [person('char-2', 'Alice', INVISIBLE)] })

    expect(h.run({ action: 'whois', target: 'Alice' })).toEqual([
      ruleError(INFO_MESSAGES.whoisNotFound),
    ])
  })

  it('라이브 상태를 해석하지 못하면 error{internal}이다', () => {
    const h = setupInfo({ roomless: true, others: [person('char-2', 'Alice')] })

    const [event] = h.run({ action: 'whois', target: 'Alice' })
    expect(event).toMatchObject({ type: 'error', code: 'internal', correlationId: 'q1' })
  })
})

describe('사용자검색 whois — 결과', () => {
  it('대상 PINVIS도 은둔감지 관찰자는 찾는다', () => {
    const h = setupInfo({
      character: DETECT_INVISIBLE,
      others: [person('char-2', 'Alice', { ...INVISIBLE, gender: 1 })],
    })

    expect(h.run({ action: 'whois', target: 'Alice' })).toEqual([
      {
        type: 'info:result',
        action: 'whois',
        name: 'Alice',
        gender: 'male',
        level: 7,
        class: 4,
        race: 1,
      },
    ])
  })

  it('대소문자가 다른 ASCII 이름으로 찾고 결과 이름은 저장 이름이다', () => {
    const h = setupInfo({
      others: [person('char-2', 'Alice', { gender: 1, level: 12, class: 2, race: 3 })],
    })

    expect(h.run({ action: 'whois', target: 'aLICE' })).toEqual([
      {
        type: 'info:result',
        action: 'whois',
        name: 'Alice',
        gender: 'male',
        level: 12,
        class: 2,
        race: 3,
      },
    ])
  })

  it.each([
    ['2', 2],
    ['없음', undefined],
  ] as const)('gender %s → female', (_label, gender) => {
    const h = setupInfo({ others: [person('char-2', 'Alice', { gender })] })

    const [event] = h.run({ action: 'whois', target: 'Alice' })
    expect(event).toMatchObject({ action: 'whois', gender: 'female' })
  })

  it('관찰자 본인 이름도 찾는다', () => {
    const h = setupInfo()

    const [event] = h.run({ action: 'whois', target: '무한도사' })
    expect(event).toMatchObject({ action: 'whois', name: '무한도사' })
  })
})

describe('누구·사용자검색 — 레지스트리 열람 불가(조립 오류)', () => {
  it.each([
    { action: 'who', long: false },
    { action: 'whois', target: 'Alice' },
  ] as const)('liveRegistry에 list가 없으면 error{internal}이다: %o', (query) => {
    const h = setupInfo({ others: [person('char-2', 'Alice')] })
    const registry = h.infoDeps.liveRegistry
    const handler = createInfoHandler({
      ...h.infoDeps,
      liveRegistry: { get: (id) => registry.get(id), register: (e) => registry.register(e) },
    })

    const result = handler({ type: 'info:query', id: 'q1', ...query }, actor)
    expect(result).toMatchObject({ type: 'error', code: 'internal', correlationId: 'q1' })
  })
})
