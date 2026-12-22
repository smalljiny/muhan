import { describe, it, expect, vi } from 'vitest'
import { serverEventSchema, type Character, type ClientCommand, type ServerEvent } from 'shared'
import {
  createLiveCharacterRegistry,
  type LiveCharacter,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { normalizeHandlerEvents } from '../router.js'
import { createTitleDescriptionHandler } from './titleDescription.js'

/**
 * 칭호·칭호삭제·묘사 핸들러 — 원본 `set_title`·`clear_title`(alias.c:322-370)·`description`
 * (command12.c:463-498)의 응답·거부·확정을 고정한다(title-description-commands 스펙 §3.5).
 * 행 이름의 T·X·D 번호는 스펙 §3.10 대조 표의 행이다.
 */

const ACTOR_ID = 'char-title'
const IDENTITY = { name: '무한객', class: 4, level: 30 }

function setup(overrides: Partial<Character> = {}, registeredLive = true) {
  const registry = createLiveCharacterRegistry()
  const character = makeCharacter({ _id: ACTOR_ID, ...IDENTITY, ...overrides })
  const before = structuredClone(character)
  const inventory: LiveCharacter['inventory'] = []
  if (registeredLive) registry.register({ character, inventory })
  const register = vi.fn<LiveCharacterRegistry['register']>((live) => registry.register(live))
  const markCharacterDirty = vi.fn<MarkCharacterDirty>()
  const handler = createTitleDescriptionHandler({
    liveRegistry: { get: (id) => registry.get(id), register },
    markCharacterDirty,
  })
  const actor = { accountId: 'a-1', characterId: ACTOR_ID }
  return {
    character,
    before,
    inventory,
    register,
    markCharacterDirty,
    live: () => registry.get(ACTOR_ID)?.character,
    run: (command: ClientCommand): readonly ServerEvent[] =>
      normalizeHandlerEvents(handler(command, actor)),
  }
}

type Harness = ReturnType<typeof setup>

function expectUntouched(h: Harness): void {
  expect(h.register).not.toHaveBeenCalled()
  expect(h.markCharacterDirty).not.toHaveBeenCalled()
  expect(h.live()).toBe(h.character)
  expect(h.character).toEqual(h.before)
}

/** register 1회·마킹 1회이고 마킹한 문서가 라이브 문서와 같은 참조다. 입력 문서와 소지품은 그대로다. */
function expectCommitted(h: Harness, change: Partial<Character>): void {
  const live = h.live()
  expect(h.register).toHaveBeenCalledTimes(1)
  expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
  expect(h.markCharacterDirty.mock.calls[0]?.[0]).toBe(ACTOR_ID)
  expect(h.markCharacterDirty.mock.calls[0]?.[1]).toBe(live)
  expect(live).not.toBe(h.character)
  expect(live).toEqual({ ...h.before, ...change })
  expect(h.character).toEqual(h.before)
  expect(h.register.mock.calls[0]?.[0].inventory).toBe(h.inventory)
}

function titleEvent(change: 'current' | 'set' | 'cleared', title: string | null) {
  return { type: 'character:title', change, ...IDENTITY, title }
}

describe('character:showTitle', () => {
  it.each([
    // alias.c:329-334
    ['T1 alias.c:329-334 칭호 키 없음', {}, null],
    // alias.c:329-334
    ['T1 alias.c:329-334 지운 칭호', { title: '' }, null],
    // alias.c:329-334
    ['T1 alias.c:329-334 칭호 있음', { title: ' {빨무한}검객 ' }, ' {빨무한}검객 '],
  ])('%s → current 1건, 확정 없음', (_label, stored, title) => {
    const h = setup(stored)

    expect(h.run({ type: 'character:showTitle', id: 's1' })).toEqual([titleEvent('current', title)])
    expectUntouched(h)
  })

  it.each([
    ['금지 문자를 지운다', '검\u0007객\u200D', '검객'],
    ['지운 뒤 공백뿐이면 null', ' \u0007 ', null],
  ])('저장값 송출 정규화: %s', (_label, stored, title) => {
    const h = setup({ title: stored })

    const events = h.run({ type: 'character:showTitle' })

    expect(events).toEqual([titleEvent('current', title)])
    expect(serverEventSchema.safeParse(events[0]).success).toBe(true)
    expectUntouched(h)
  })
})

describe('character:setTitle', () => {
  it.each([
    // alias.c:339-345
    ['T3·T4 alias.c:339-345 색 코드', '{빨무한}검객'],
    // alias.c:339-345
    ['T3·T4 alias.c:339-345 앞뒤 공백', '  {빨무한 대전 '],
  ])('%s → 원문 그대로 저장하고 set 1건', (_label, title) => {
    const h = setup({ title: '옛칭호', description: '웃으며 ' })

    expect(h.run({ type: 'character:setTitle', title, id: 't1' })).toEqual([
      titleEvent('set', title),
    ])
    expectCommitted(h, { title })
  })
})

describe('character:clearTitle', () => {
  it.each([
    // alias.c:359-363
    ['X1 alias.c:359-363 키 없음', {}],
    // alias.c:359-363
    ['X1 alias.c:359-363 지운 칭호', { title: '' }],
  ])('%s → 원문 거부, 확정 없음', (_label, stored) => {
    const h = setup(stored)

    expect(h.run({ type: 'character:clearTitle', id: 'c1' })).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '칭호가 설정되어 있지 않습니다.',
        correlationId: 'c1',
      },
    ])
    expectUntouched(h)
  })

  it('X2·X3 alias.c:364-368 칭호 있음 → 빈 문자열을 저장하고 cleared 1건', () => {
    // alias.c:364-368
    const h = setup({ title: '검객' })

    expect(h.run({ type: 'character:clearTitle', id: 'c1' })).toEqual([titleEvent('cleared', null)])
    expectCommitted(h, { title: '' })
  })
})

describe('character:setDescription', () => {
  it.each([
    // command12.c:481-485
    ['D2 command12.c:481-485 지우기', { description: '웃으며 ' }, '', ''],
    // command12.c:481-485
    ['D2 command12.c:481-485 이미 지운 묘사', { description: '' }, '', ''],
    // command12.c:492-496
    ['D4·D5 command12.c:492-496 설정', {}, '웃으며', '웃으며 '],
  ])('%s → 저장값을 확정하고 described 1건', (_label, stored, body, description) => {
    const h = setup({ title: '검객', ...stored })

    expect(h.run({ type: 'character:setDescription', description: body, id: 'd1' })).toEqual([
      { type: 'character:described', description },
    ])
    expectCommitted(h, { description })
  })
})

describe('라이브 미등록·다른 type', () => {
  it.each<ClientCommand>([
    { type: 'character:showTitle', id: 'm1' },
    { type: 'character:setTitle', title: '검객', id: 'm1' },
    { type: 'character:clearTitle', id: 'm1' },
    { type: 'character:setDescription', description: '', id: 'm1' },
  ])('$type → error{internal, correlationId} 1건, 확정 없음', (command) => {
    const h = setup({}, false)

    const events = h.run(command)

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'internal', correlationId: 'm1' })
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('다른 type에는 응답하지 않는다', () => {
    const h = setup()

    expect(h.run({ type: 'character:setOption', option: 'wimpy' })).toEqual([])
    expectUntouched(h)
  })
})
