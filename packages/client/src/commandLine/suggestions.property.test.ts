// 추천한 글의 왕복 property(web-client-suggestions 스펙 §3.5). `run`의 글은 늘 명령으로 풀리고, 고른 대상의 동작은
// 서버의 이름 찾기(matchTarget)로 그 대상을 찾는다. 생성한 말은 짧아 본문과 대상 이름의 상한을 넘지 않는다.
// 우체국의 `편지보내기`는 이름 전체로 받는 사람을 찾으므로 번호 대신 푼 받는 사람을 본다.
// 이름이 더 있다는 판정(moreFor)이 보이는 이름 버튼과 맞는지도 본다(suggestion-button-cues 스펙 §3.2).
import fc from 'fast-check'
import { matchTarget } from 'shared'
import { describe, expect, it } from 'vitest'

import { makeItemView } from '../test/inventoryFixtures.testutil.js'
import { expectAllSeen, resolveSeed } from '../test/property.testutil.js'
import { makeCreatures, makeEmptyRoom } from '../test/roomFixtures.testutil.js'
import type { RoomState } from '../transport/roomState.js'
import { callableTargetText, mailCommandText, numbered, type TargetVerb } from './commandText.js'
import { interpretCommandLine } from './interpretCommandLine.js'
import { ORACLE_VERB_TABLE } from './oracleVerbTable.js'
import { moreFor, suggestionsFor, type SuggestionInput } from './suggestions.js'
import { suggestionTargets, type SuggestionTargetKind } from './suggestionTargets.js'

const SELF = 'c0'

// 접두가 자주 겹치도록 작은 조각만 쓴다.
const word = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.string({ unit: fc.constantFrom('작', '은', '동'), minLength: 1, maxLength: 3 }),
  },
  {
    weight: 1,
    arbitrary: fc.constantFrom(
      '2',
      '30',
      '모두',
      '모두의',
      '!작',
      'A작',
      '작#은',
      '도망수치',
      '북',
    ),
  },
)
const name = fc.array(word, { minLength: 1, maxLength: 2 }).map((words) => words.join(' '))
const names = fc.array(name, { maxLength: 4 })
const rest = fc.oneof(
  fc.constantFrom(
    '',
    '봐',
    '공',
    '공격',
    '버',
    '주워',
    '따',
    '해',
    '100',
    '-0',
    '1',
    '어디서 샀어요',
  ),
  name,
)

interface World {
  readonly creatures: readonly { readonly name: string; readonly unkillable: boolean }[]
  /** 이름이 겹치지 않는다. 첫 사람이 본인이다. */
  readonly people: readonly string[]
  readonly carried: readonly string[]
  readonly items: readonly string[]
  readonly exits: readonly string[]
  readonly services: RoomState['services']
}

const SERVICES: RoomState['services'] = ['shop', 'bank', 'post', 'board', 'pawn', 'repair']

/** 출구 말고는 모든 이름을 nameOf에서 뽑는다. */
const worldOf = (nameOf: fc.Arbitrary<string>): fc.Arbitrary<World> =>
  fc.record({
    creatures: fc.array(fc.record({ name: nameOf, unkillable: fc.boolean() }), { maxLength: 4 }),
    people: fc.uniqueArray(nameOf, { maxLength: 4 }),
    carried: fc.array(nameOf, { maxLength: 4 }),
    items: fc.array(nameOf, { maxLength: 4 }),
    exits: names,
    services: fc.subarray(SERVICES),
  })
const world = worldOf(name)

function sourcesOf({ creatures, people, carried, items, exits, services }: World) {
  return {
    room: makeEmptyRoom({
      creatures: makeCreatures(creatures),
      occupants: people.map((it, i) => ({ characterId: `c${String(i)}`, name: it })),
      items: items.map((it, i) => ({ instanceId: `i${String(i)}`, name: it })),
      exits: [...exits],
      services: [...services],
    }),
    inventory: carried.map((it, i) => makeItemView({ id: `o${String(i)}`, name: it })),
    selfCharacterId: SELF,
    knownSpells: null,
  } satisfies Omit<SuggestionInput, 'text'>
}

/** 방에 있는 이름이나 부름말로 시작하는 글이 자주 나오게 한다. */
const typed = world.chain((it) => {
  const targets = suggestionTargets(sourcesOf(it))
  const heads = [...targets.flatMap(({ label, callWord }) => [label, callWord]), ...it.exits]
  const head = fc.constantFrom(...heads)
  const text = fc.oneof(
    fc.constantFrom('', ' ', '!작', '먹어', '동', '안녕', '오늘 뭐 먹어', '도망수치 70'),
    head,
    head.map((full) => full.slice(0, 1)),
    fc.tuple(head, rest).map((parts) => parts.join(' ')),
    fc.array(word, { minLength: 1, maxLength: 3 }).map((words) => words.join(' ')),
  )
  return fc.tuple(fc.constant(it), text)
})

/** 모든 이름이 `작`으로 시작하고 `작`인 이름은 없다. 맞는 이름이 상한보다 많은 글이 자주 나온다. */
const crowdedName = fc
  .string({ unit: fc.constantFrom('작', '은', '동'), minLength: 1, maxLength: 3 })
  .map((tail) => `작${tail}`)
const crowded = fc.tuple(worldOf(crowdedName), fc.constantFrom('', '작'))

const VERBS_OF = {
  creature: ['공격', '봐'],
  person: ['봐', '따라'],
  carried: ['봐', '버려'],
  roomItem: ['봐', '주워'],
} as const satisfies Readonly<Record<Exclude<SuggestionTargetKind, 'wimpy'>, readonly TargetVerb[]>>
type PickedKind = keyof typeof VERBS_OF
const KINDS = Object.keys(VERBS_OF) as readonly PickedKind[]

function namesOfKind(it: World, kind: PickedKind): readonly string[] {
  switch (kind) {
    case 'creature':
      return it.creatures.map((creature) => creature.name)
    case 'person':
      return it.people
    case 'carried':
      return it.carried
    case 'roomItem':
      return it.items
  }
}

const TALK_PARTNER_VERBS: readonly TargetVerb[] = ['대화', '봐']

function isTalkPartner(it: World, kind: PickedKind, index: number): boolean {
  return kind === 'creature' && it.creatures[index]?.unkillable === true
}

/** 목록에서 고른 자리. 목록이 모두 비면 값을 버린다. */
const picked = world
  .map((it) => ({
    it,
    places: KINDS.flatMap((kind) => namesOfKind(it, kind).map((_, index) => ({ kind, index }))),
  }))
  .filter(({ places }) => places.length > 0)
  .chain(({ it, places }) => fc.tuple(fc.constant(it), fc.constantFrom(...places)))

/** 푼 명령의 대상 이름과 번호. */
function targetOf(text: string): { target: string; ordinal: number } {
  const result = interpretCommandLine(text)
  if (result.kind !== 'command') throw new Error(`명령이 아니다: ${text}`)
  const { target, ordinal = 1 }: Readonly<Record<string, unknown>> = { ...result.command }
  if (typeof target !== 'string' || typeof ordinal !== 'number') {
    throw new Error(`대상이 없다: ${text}`)
  }
  return { target, ordinal }
}

const MAIL = '편지보내기'

/** 푼 편지의 받는 사람. 해석기가 영문을 소문자로 바꾼다. */
function recipientOf(text: string): string | undefined {
  const result = interpretCommandLine(text)
  if (result.kind !== 'command' || result.command.type !== 'mail:compose') {
    throw new Error(`편지가 아니다: ${text}`)
  }
  return result.command.recipient
}

describe('suggestionsFor properties', () => {
  it('run의 글은 늘 명령으로 풀린다', () => {
    const seed = resolveSeed()
    const seen = {
      blank: 0,
      service: 0,
      board: 0,
      repeat: 0,
      action: 0,
      tell: 0,
      wimpyValue: 0,
      exit: 0,
      names: 0,
      verb: 0,
      speech: 0,
      mailPicked: 0,
      mailWord: 0,
    }
    fc.assert(
      fc.property(typed, ([it, text]) => {
        const { items, hint } = suggestionsFor({ text, ...sourcesOf(it) })
        let told = false
        for (const item of items) {
          if (item.kind !== 'run') continue
          const result = interpretCommandLine(item.text)
          expect(result.kind).toBe('command')
          if (item.label === MAIL) {
            expect(it.services).toContain('post')
            const shown = [...it.people, text.trim()].map((who) => who.toLowerCase())
            expect(shown).toContain(recipientOf(item.text))
          }
          // 이야기는 방에 있는 사람의 온전한 이름으로만 간다.
          if (!item.label.endsWith('에게 이야기')) continue
          const { target } = targetOf(item.text)
          expect(it.people).toContain(target)
          expect(item.label).toBe(`${target}에게 이야기`)
          expect(hint).toBeNull()
          told = true
          expect(items.slice(-2).map(({ label }) => label)).toStrictEqual(['말', '잡담'])
        }
        const trimmed = text.trim()
        const labels = items.flatMap(({ kind, label }) => (kind === 'run' ? [label] : []))
        const has = (...wanted: readonly string[]) => wanted.some((label) => labels.includes(label))
        if (trimmed === '') {
          seen.blank++
          if (has('품목', '잔액', '보관물', '편지받기')) seen.service++
          if (has('게시판', '써')) seen.board++
        } else if (trimmed.startsWith('!')) seen.repeat++
        else if (has('말')) seen.speech++
        else if (has('0 설정', '70 설정')) seen.wimpyValue++
        else if (has('가')) seen.exit++
        else if (has('공격', '대화', '봐', '따라', '버려', '주워')) seen.action++
        else if (items.some(({ kind }) => kind === 'fill')) seen.names++
        else if (items.length === 0 && ORACLE_VERB_TABLE.some(({ verb }) => verb === trimmed)) {
          seen.verb++
        }
        if (told) seen.tell++
        if (has(MAIL)) seen[labels[labels.indexOf(MAIL) + 1] === '말' ? 'mailWord' : 'mailPicked']++
      }),
      { numRuns: 3000, seed },
    )
    expectAllSeen(seen, seed)
  })

  it('부름말을 채우면 고른 대상을 부르는 동작이 나온다', () => {
    const seed = resolveSeed()
    const seen = {
      creature: 0,
      talkPartner: 0,
      person: 0,
      carried: 0,
      roomItem: 0,
      ordinal: 0,
      merged: 0,
      mail: 0,
    }
    fc.assert(
      fc.property(picked, ([it, { kind, index }]) => {
        const list = namesOfKind(it, kind)
        const own = list[index] ?? ''
        const sameNames = list.slice(0, index + 1).filter((other) => other === own).length
        // 본인과, 이름이 같은 둘째 물건은 버튼이 없다.
        fc.pre(!(kind === 'person' && index === 0))
        fc.pre(kind === 'creature' || sameNames === 1)
        const label = kind === 'creature' ? numbered(own, sameNames) : own
        const sources = sourcesOf(it)
        const target = suggestionTargets(sources).find(
          (candidate) =>
            candidate.kind === kind &&
            candidate.label === label &&
            candidate.actions.some(
              ({ label: verb, text }) =>
                (verb === MAIL
                  ? mailCommandText(own)
                  : callableTargetText(verb as TargetVerb, list, index)) === text,
            ),
        )
        const partner = isTalkPartner(it, kind, index)
        const verbs: readonly TargetVerb[] = partner ? TALK_PARTNER_VERBS : VERBS_OF[kind]
        const callable = verbs.filter((verb) => callableTargetText(verb, list, index) !== null)
        const mails =
          kind === 'person' && it.services.includes('post') && mailCommandText(own) !== null
        const expected = [...callable, ...(mails ? [MAIL] : [])]
        expect(target === undefined).toBe(expected.length === 0)
        if (target === undefined) return
        seen[partner ? 'talkPartner' : kind]++
        expect(target.actions.map((action) => action.label)).toStrictEqual(expected)

        const { items } = suggestionsFor({ text: `${target.callWord} `, ...sources })
        const candidates = list.map((candidate) => ({ name: candidate }))
        for (const verb of callable) {
          const calls = items.flatMap((item) =>
            item.kind === 'run' && item.label === verb ? [targetOf(item.text)] : [],
          )
          // 같은 부름말의 다른 종류가 합쳐지면 같은 동작이 번호만 다르게 둘일 수 있다.
          if (calls.length > 1) seen.merged++
          expect(calls.map((call) => call.target)).toStrictEqual(calls.map(() => own.split(' ')[0]))
          const found = calls.map((call) => matchTarget(candidates, call.target, call.ordinal))
          expect(found.some((candidate) => candidate === candidates[index])).toBe(true)
          if (calls.some(({ ordinal }) => ordinal >= 2)) seen.ordinal++
        }
        if (!mails) return
        seen.mail++
        const recipients = items.flatMap((item) =>
          item.kind === 'run' && item.label === MAIL ? [recipientOf(item.text)] : [],
        )
        expect(recipients).toStrictEqual([own.toLowerCase()])
      }),
      { numRuns: 2000, seed },
    )
    expectAllSeen(seen, seed)
  })

  it('이름이 더 있다고 하면 이름 버튼이 상한만큼 차 있고 안내가 없다', () => {
    const seed = resolveSeed()
    const seen = { room: 0, names: 0, none: 0 }
    fc.assert(
      fc.property(fc.oneof(typed, crowded), ([it, text]) => {
        const input = { text, ...sourcesOf(it) }
        const more = moreFor(input)
        seen[more ?? 'none']++
        if (more === null) return
        const { items, hint } = suggestionsFor(input)
        expect(items.filter(({ kind }) => kind === 'fill')).toHaveLength(more === 'room' ? 3 : 5)
        expect(hint).toBeNull()
      }),
      { numRuns: 3000, seed },
    )
    expectAllSeen(seen, seed)
  })
})
