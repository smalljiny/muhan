import { describe, it, expect, vi } from 'vitest'
import fc, { type Arbitrary } from 'fast-check'
import {
  characterSchema,
  clientCommandSchema,
  serverEventSchema,
  storedDescriptionSchema,
  storedTitleSchema,
  type Character,
  type ClientCommand,
} from 'shared'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { normalizeHandlerEvents } from '../router.js'
import { createTitleDescriptionHandler } from './titleDescription.js'

/**
 * 칭호·묘사 핸들러 변경 범위 property(스펙 §3.10) — 임의 저장값(금지 문자 포함)·네 명령.
 *
 * - 보기·거부: register·마킹 0회이고 라이브 문서가 참조까지 그대로다.
 * - 그 밖: 각각 1회이고 같은 문서이며, `title`·`description` 중 하나만 바뀐다.
 * - 응답은 칭호를 바꾼 명령이면 2건(`character:title` → `character:stats`), 나머지는 1건이고 모두
 *   `serverEventSchema`를 통과한다.
 */

const ACTOR_ID = 'char-title'

const visibleUnit = fc.constantFrom('가', '검', 'a', '1', ' ', '{', '}', '빨')
const storedUnit = fc.oneof(
  { weight: 3, arbitrary: visibleUnit },
  { weight: 2, arbitrary: fc.constantFrom('\u0007', '\n', '\u200D', '\u3164') },
)

/** 저장값 — 키 부재, `''`, 금지 문자가 섞인 문자열. */
const storedArb = (accepts: (text: string) => boolean): Arbitrary<string | undefined> =>
  fc.oneof(
    { weight: 1, arbitrary: fc.constant(undefined) },
    { weight: 1, arbitrary: fc.constant('') },
    { weight: 4, arbitrary: fc.string({ unit: storedUnit, maxLength: 45 }).filter(accepts) },
  )

const characterArb: Arbitrary<Character> = fc
  .record({
    title: storedArb((text) => storedTitleSchema.safeParse(text).success),
    description: storedArb((text) => storedDescriptionSchema.safeParse(text).success),
    name: fc.constantFrom('무한객', 'Alice'),
    // 범위 밖 직업은 `character:stats`를 만들 수 없다(입장 때도 같은 함수가 던진다).
    class: fc.integer({ min: 0, max: 12 }),
    level: fc.integer({ min: 1, max: 200 }),
  })
  .map(({ title, description, ...identity }) =>
    makeCharacter({
      _id: ACTOR_ID,
      ...identity,
      ...(title === undefined ? {} : { title }),
      ...(description === undefined ? {} : { description }),
    }),
  )

const isWireCommand = (command: ClientCommand) => clientCommandSchema.safeParse(command).success

const commandArb: Arbitrary<ClientCommand> = fc.oneof(
  fc.constant<ClientCommand>({ type: 'character:showTitle', id: 'p1' }),
  fc.constant<ClientCommand>({ type: 'character:clearTitle', id: 'p1' }),
  fc
    .string({ unit: visibleUnit, minLength: 1, maxLength: 45 })
    .map((title): ClientCommand => ({ type: 'character:setTitle', title }))
    .filter(isWireCommand),
  fc
    .string({ unit: visibleUnit, maxLength: 20 })
    .map((description): ClientCommand => ({ type: 'character:setDescription', description }))
    .filter(isWireCommand),
)

/** 이 명령이 바꿔야 하는 필드. 보기와 칭호 없는 삭제는 바꾸지 않는다. */
function expectedField(
  command: ClientCommand,
  character: Character,
): 'title' | 'description' | null {
  if (command.type === 'character:setTitle') return 'title'
  if (command.type === 'character:setDescription') return 'description'
  if (command.type === 'character:clearTitle' && (character.title ?? '') !== '') return 'title'
  return null
}

const without = (character: Character, field: string) =>
  new Map(Object.entries(character).filter(([key]) => key !== field))

describe('칭호·묘사 핸들러 변경 범위', () => {
  it('확정 횟수와 바뀐 필드가 명령과 맞고 응답은 와이어 스키마를 통과한다', () => {
    fc.assert(
      fc.property(characterArb, commandArb, (character, command) => {
        const registry = createLiveCharacterRegistry()
        registry.register({ character, inventory: [] })
        const register = vi.fn<LiveCharacterRegistry['register']>((live) => registry.register(live))
        const markCharacterDirty = vi.fn<MarkCharacterDirty>()
        const handler = createTitleDescriptionHandler({
          liveRegistry: { get: (id) => registry.get(id), register },
          markCharacterDirty,
          now: () => 1000,
          combatRegistry: { get: () => undefined },
        })

        const events = normalizeHandlerEvents(
          handler(command, { accountId: 'a-1', characterId: ACTOR_ID }),
        )

        const field = expectedField(command, character)
        if (field === 'title') {
          expect(events.map((event) => event.type)).toEqual(['character:title', 'character:stats'])
        } else {
          expect(events).toHaveLength(1)
        }
        for (const event of events) {
          expect(serverEventSchema.safeParse(event).success).toBe(true)
        }

        const times = field === null ? 0 : 1
        expect(register).toHaveBeenCalledTimes(times)
        expect(markCharacterDirty).toHaveBeenCalledTimes(times)
        const live = registry.get(ACTOR_ID)?.character
        if (field === null || live === undefined) {
          expect(live).toBe(character)
          return
        }
        expect(markCharacterDirty.mock.calls[0]?.[1]).toBe(live)
        expect(characterSchema.safeParse(live).success).toBe(true)
        const before = without(character, field)
        const after = without(live, field)
        expect([...after.keys()].sort()).toEqual([...before.keys()].sort())
        for (const [key, value] of after) expect(value).toBe(before.get(key))
      }),
      { numRuns: 500 },
    )
  })
})
