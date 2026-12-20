import { describe, it, expect, vi } from 'vitest'
import { serverEventSchema, type Character, type ClientCommand } from 'shared'
import type { LiveCharacter } from '../../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../../world/markCharacterDirty.js'
import { createClearOptionHandler, createSetOptionHandler } from './options.js'

/**
 * character:setOption·character:clearOption 핸들러 — 오라클 `set()`의 `설정 도망수치 [N]`
 * (command5.c:937-942)과 `clear()`의 `해제 도망수치`(command5.c:1021-1024)를 고정한다(#198 G2).
 * 확정 순서는 새 문서 `register` → `markCharacterDirty` 1회이고 전투상태는 다시 조립하지 않는다(D6).
 */

const ACTOR = 'char-1'

/** 수신 거부 세 줄 — 거부 필드가 없거나 꺼져 있으면 모두 듣는 중(true)이다. */
const LISTENING = { tells: true, broadcast: true, cheer: true } as const

function makeCharacter(over: Partial<Character> = {}): Character {
  return {
    _id: ACTOR,
    name: '테스토스',
    class: 4,
    race: 1,
    stats: [10, 10, 10, 10, 10],
    gold: 0,
    currentRoom: 5,
    hpCurrent: 20,
    mpCurrent: 20,
    level: 5,
    experience: 0,
    spells: new Array<number>(16).fill(0),
    realm: [0, 0, 0, 0],
    schemaVersion: 2,
    accountId: 'a-1',
    status: 'active',
    alignment: 1,
    dailyUses: { fullHeal: { cur: 10, lastReset: 0 } },
    ...over,
  }
}

interface HarnessOptions {
  readonly character?: Character
  readonly registered?: boolean
}

/** fake 레지스트리 — register·markCharacterDirty 호출 순서를 한 목록에 기록한다. */
function makeHarness(opts: HarnessOptions = {}) {
  const calls: string[] = []
  const entries = new Map<string, LiveCharacter>()
  const original: LiveCharacter = {
    character: opts.character ?? makeCharacter(),
    inventory: [],
  }
  if (opts.registered !== false) entries.set(ACTOR, original)
  const get = vi.fn((id: string) => entries.get(id))
  const register = vi.fn((l: LiveCharacter) => {
    calls.push('register')
    entries.set(l.character._id, l)
  })
  const markCharacterDirty = vi.fn<MarkCharacterDirty>(() => {
    calls.push('markCharacterDirty')
  })
  const deps = { liveRegistry: { get, register }, markCharacterDirty }
  const setHandler = createSetOptionHandler(deps)
  const clearHandler = createClearOptionHandler(deps)
  const actor = { accountId: 'a-1', characterId: ACTOR }
  return {
    calls,
    original,
    register,
    markCharacterDirty,
    entries,
    set: (command: ClientCommand) => setHandler(command, actor),
    clear: (command: ClientCommand) => clearHandler(command, actor),
  }
}

/** register에 넘긴 캐릭터 문서. */
function registeredCharacter(h: ReturnType<typeof makeHarness>): Character | undefined {
  return h.register.mock.calls[0]?.[0].character
}

describe('createSetOptionHandler — 설정 도망수치 [N]', () => {
  it.each([
    ['생략', undefined, 10],
    ['1', 1, 10],
    ['0', 0, 2],
    ['30', 30, 30],
    ['65566 (short 잘림)', 65566, 30],
  ])('값 %s → wimpy.threshold %i를 확정하고 설정 목록을 돌려준다', (_label, value, expected) => {
    const h = makeHarness()
    const command: ClientCommand =
      value === undefined
        ? { type: 'character:setOption', option: 'wimpy' }
        : { type: 'character:setOption', option: 'wimpy', value }

    const result = h.set(command)

    expect(result).toEqual([
      { type: 'character:options', wimpy: expected, familyRecall: false, ...LISTENING },
    ])
    expect(registeredCharacter(h)?.wimpy).toEqual({ threshold: expected })
  })

  it('새 문서를 register 1회 → markCharacterDirty 1회 순서로 확정하고 두 호출이 같은 문서다', () => {
    const h = makeHarness()

    h.set({ type: 'character:setOption', option: 'wimpy', value: 30 })

    expect(h.calls).toEqual(['register', 'markCharacterDirty'])
    const registered = registeredCharacter(h)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(ACTOR, registered)
    expect(h.markCharacterDirty.mock.calls[0]?.[1]).toBe(registered)
  })

  it('wimpy만 바뀌고 다른 필드는 같으며 입력 라이브 엔트리는 바뀌지 않는다', () => {
    const h = makeHarness()
    const before = structuredClone(h.original)

    h.set({ type: 'character:setOption', option: 'wimpy', value: 30 })

    const registered = registeredCharacter(h)
    expect(registered).not.toBe(h.original.character)
    expect(registered).toEqual({ ...h.original.character, wimpy: { threshold: 30 } })
    expect(h.register.mock.calls[0]?.[0].inventory).toBe(h.original.inventory)
    expect(h.original).toEqual(before)
  })

  it('이미 켜져 있으면 새 임계값으로 덮어쓴다', () => {
    const h = makeHarness({ character: makeCharacter({ wimpy: { threshold: 50 } }) })

    const result = h.set({ type: 'character:setOption', option: 'wimpy', value: 7 })

    expect(result).toEqual([
      { type: 'character:options', wimpy: 7, familyRecall: false, ...LISTENING },
    ])
    expect(registeredCharacter(h)?.wimpy).toEqual({ threshold: 7 })
  })

  it('라이브 미등록이면 error{internal}에 id를 반향하고 register·mark를 하지 않는다', () => {
    const h = makeHarness({ registered: false })

    const result = h.set({ type: 'character:setOption', option: 'wimpy', value: 30, id: 'req-1' })

    expect(result).toEqual({
      type: 'error',
      code: 'internal',
      message: '캐릭터 라이브 상태를 찾을 수 없습니다',
      correlationId: 'req-1',
    })
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('반환 이벤트가 serverEventSchema를 통과한다', () => {
    const h = makeHarness()

    const result = h.set({ type: 'character:setOption', option: 'wimpy' })

    for (const event of [result].flat()) expect(() => serverEventSchema.parse(event)).not.toThrow()
  })

  it('다른 명령 type이면 undefined다(방어 갈래)', () => {
    const h = makeHarness()

    expect(h.set({ type: 'character:clearOption', option: 'wimpy' })).toBeUndefined()
    expect(h.register).not.toHaveBeenCalled()
  })
})

describe('createSetOptionHandler — 무인자 목록 (D6)', () => {
  it('option 생략이면 확정하지 않고 현재 설정 목록만 돌려준다', () => {
    const h = makeHarness({
      character: makeCharacter({ wimpy: { threshold: 30 }, familyRecall: true }),
    })

    const result = h.set({ type: 'character:setOption', id: 'l' })

    expect(result).toEqual([
      { type: 'character:options', wimpy: 30, familyRecall: true, ...LISTENING },
    ])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('키 부재 문서는 wimpy null·familyRecall false로 싣는다', () => {
    const h = makeHarness()

    expect(h.set({ type: 'character:setOption' })).toEqual([
      { type: 'character:options', wimpy: null, familyRecall: false, ...LISTENING },
    ])
  })
})

describe('createSetOptionHandler — 설정 패거리귀환 (D7)', () => {
  it('패거리원이면 familyRecall: true를 확정하고 optionSet{set} → 목록 순서로 돌려준다', () => {
    const h = makeHarness({ character: makeCharacter({ family: { id: 2 } }) })

    const result = h.set({ type: 'character:setOption', option: 'familyRecall' })

    expect(result).toEqual([
      { type: 'character:optionSet', option: 'familyRecall', outcome: 'set' },
      { type: 'character:options', wimpy: null, familyRecall: true, ...LISTENING },
    ])
    expect(h.calls).toEqual(['register', 'markCharacterDirty'])
    expect(registeredCharacter(h)?.familyRecall).toBe(true)
    expect(h.markCharacterDirty.mock.calls[0]?.[1]).toBe(registeredCharacter(h))
  })

  it('패거리원이 아니면 확정하지 않고 optionSet{notInFamily} → 목록을 돌려준다', () => {
    const h = makeHarness({ character: makeCharacter({ family: null }) })

    const result = h.set({ type: 'character:setOption', option: 'familyRecall' })

    expect(result).toEqual([
      { type: 'character:optionSet', option: 'familyRecall', outcome: 'notInFamily' },
      { type: 'character:options', wimpy: null, familyRecall: false, ...LISTENING },
    ])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('패거리 해체 뒤 남은 familyRecall: true는 notInFamily여도 목록에 그대로 싣는다(D7)', () => {
    const h = makeHarness({ character: makeCharacter({ family: null, familyRecall: true }) })

    const result = h.set({ type: 'character:setOption', option: 'familyRecall' })

    expect(result).toEqual([
      { type: 'character:optionSet', option: 'familyRecall', outcome: 'notInFamily' },
      { type: 'character:options', wimpy: null, familyRecall: true, ...LISTENING },
    ])
    expect(h.register).not.toHaveBeenCalled()
  })
})

describe('createSetOptionHandler — 설정 수동공격 (D9)', () => {
  it('확정하지 않고 optionSet{manualAttack, set} → 목록을 돌려준다', () => {
    const h = makeHarness()

    const result = h.set({ type: 'character:setOption', option: 'manualAttack' })

    expect(result).toEqual([
      { type: 'character:optionSet', option: 'manualAttack', outcome: 'set' },
      { type: 'character:options', wimpy: null, familyRecall: false, ...LISTENING },
    ])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })
})

describe('createSetOptionHandler — 수신 거부 토글 (PIGNOR·PNOBRD·PNOBR2, D12)', () => {
  const cases = [
    ['tells', 'noTells'],
    ['broadcast', 'noBroadcast'],
    ['cheer', 'noCheer'],
  ] as const

  it.each(cases)(
    '%s 설정을 두 번 하면 키 부재 → %s true → false로 토글하고 매번 확정 1회다',
    (option, field) => {
      const h = makeHarness()

      const first = h.set({ type: 'character:setOption', option })

      expect(first).toEqual([
        {
          type: 'character:options',
          wimpy: null,
          familyRecall: false,
          ...LISTENING,
          [option]: false,
        },
      ])
      expect(h.calls).toEqual(['register', 'markCharacterDirty'])
      expect(registeredCharacter(h)?.[field]).toBe(true)
      expect(h.markCharacterDirty.mock.calls[0]?.[1]).toBe(registeredCharacter(h))

      const second = h.set({ type: 'character:setOption', option })

      expect(second).toEqual([
        { type: 'character:options', wimpy: null, familyRecall: false, ...LISTENING },
      ])
      expect(h.calls).toEqual(['register', 'markCharacterDirty', 'register', 'markCharacterDirty'])
      const secondDoc = h.register.mock.calls[1]?.[0].character
      expect(secondDoc?.[field]).toBe(false)
      expect(h.markCharacterDirty.mock.calls[1]?.[1]).toBe(secondDoc)
    },
  )

  it('토글한 필드만 바뀌고 다른 필드·입력 라이브 엔트리는 그대로다', () => {
    const h = makeHarness()
    const before = structuredClone(h.original)

    h.set({ type: 'character:setOption', option: 'broadcast' })

    expect(registeredCharacter(h)).toEqual({ ...h.original.character, noBroadcast: true })
    expect(h.original).toEqual(before)
  })
})

describe('createSetOptionHandler — 반환 이벤트 계약', () => {
  it.each<ClientCommand>([
    { type: 'character:setOption' },
    { type: 'character:setOption', option: 'familyRecall' },
    { type: 'character:setOption', option: 'manualAttack' },
    { type: 'character:setOption', option: 'tells' },
    { type: 'character:setOption', option: 'broadcast' },
    { type: 'character:setOption', option: 'cheer' },
  ])('%o 결과가 serverEventSchema를 통과한다', (command) => {
    const h = makeHarness({ character: makeCharacter({ family: { id: 2 } }) })

    for (const event of [h.set(command)].flat()) {
      expect(() => serverEventSchema.parse(event)).not.toThrow()
    }
  })
})

describe('createClearOptionHandler — 해제 패거리귀환·수동공격', () => {
  it.each([
    ['키 부재', makeCharacter()],
    ['false', makeCharacter({ familyRecall: false })],
    ['true', makeCharacter({ familyRecall: true })],
  ])(
    '패거리귀환(%s)을 familyRecall: false로 확정 1회 하고 해제 결과를 돌려준다',
    (_l, character) => {
      const h = makeHarness({ character })

      const result = h.clear({ type: 'character:clearOption', option: 'familyRecall' })

      expect(result).toEqual([{ type: 'character:optionCleared', option: 'familyRecall' }])
      expect(h.calls).toEqual(['register', 'markCharacterDirty'])
      expect(registeredCharacter(h)?.familyRecall).toBe(false)
    },
  )

  it('수동공격 해제는 확정하지 않고 해제 결과만 돌려준다', () => {
    const h = makeHarness()

    const result = h.clear({ type: 'character:clearOption', option: 'manualAttack' })

    expect(result).toEqual([{ type: 'character:optionCleared', option: 'manualAttack' }])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })
})

describe('createClearOptionHandler — 해제 이야기듣기거부·잡담듣기거부', () => {
  const cases = [
    ['tells', 'noTells'],
    ['broadcast', 'noBroadcast'],
  ] as const

  it.each(
    cases.flatMap(
      ([option, field]) =>
        [
          [option, field, '키 부재', makeCharacter()],
          [option, field, 'true', makeCharacter({ [field]: true })],
        ] as const,
    ),
  )(
    '%s 해제는 %s(%s)를 false로 확정 1회 하고 해제 결과를 돌려준다',
    (option, field, _label, character) => {
      const h = makeHarness({ character })

      const result = h.clear({ type: 'character:clearOption', option })

      expect(result).toEqual([{ type: 'character:optionCleared', option }])
      expect(h.calls).toEqual(['register', 'markCharacterDirty'])
      expect(registeredCharacter(h)?.[field]).toBe(false)
      for (const event of [result].flat()) {
        expect(() => serverEventSchema.parse(event)).not.toThrow()
      }
    },
  )
})

describe('createClearOptionHandler — 해제 도망수치', () => {
  it('켜진 상태를 wimpy: null로 확정하고 해제 결과를 돌려준다', () => {
    const h = makeHarness({ character: makeCharacter({ wimpy: { threshold: 30 } }) })

    const result = h.clear({ type: 'character:clearOption', option: 'wimpy' })

    expect(result).toEqual([{ type: 'character:optionCleared', option: 'wimpy' }])
    expect(registeredCharacter(h)?.wimpy).toBeNull()
    expect(h.calls).toEqual(['register', 'markCharacterDirty'])
    expect(h.markCharacterDirty.mock.calls[0]?.[1]).toBe(registeredCharacter(h))
  })

  it.each([
    ['null', makeCharacter({ wimpy: null })],
    ['키 부재', makeCharacter()],
  ])(
    '이미 꺼진 상태(%s)도 같은 결과를 돌려주고 register·mark 각 1회다(원본 clear() 무상태)',
    (_label, character) => {
      const h = makeHarness({ character })

      const result = h.clear({ type: 'character:clearOption', option: 'wimpy' })

      expect(result).toEqual([{ type: 'character:optionCleared', option: 'wimpy' }])
      expect(registeredCharacter(h)?.wimpy).toBeNull()
      expect(h.register).toHaveBeenCalledTimes(1)
      expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    },
  )

  it('입력 라이브 엔트리는 바뀌지 않는다', () => {
    const h = makeHarness({ character: makeCharacter({ wimpy: { threshold: 30 } }) })
    const before = structuredClone(h.original)

    h.clear({ type: 'character:clearOption', option: 'wimpy' })

    expect(h.original).toEqual(before)
    expect(registeredCharacter(h)).toEqual({ ...h.original.character, wimpy: null })
  })

  it('라이브 미등록이면 error{internal}에 id를 반향하고 register·mark를 하지 않는다', () => {
    const h = makeHarness({ registered: false })

    const result = h.clear({ type: 'character:clearOption', option: 'wimpy', id: 'req-2' })

    expect(result).toEqual({
      type: 'error',
      code: 'internal',
      message: '캐릭터 라이브 상태를 찾을 수 없습니다',
      correlationId: 'req-2',
    })
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('반환 이벤트가 serverEventSchema를 통과한다', () => {
    const h = makeHarness()

    const result = h.clear({ type: 'character:clearOption', option: 'wimpy' })

    for (const event of [result].flat()) expect(() => serverEventSchema.parse(event)).not.toThrow()
  })

  it('다른 명령 type이면 undefined다(방어 갈래)', () => {
    const h = makeHarness()

    expect(h.clear({ type: 'character:setOption', option: 'wimpy' })).toBeUndefined()
    expect(h.register).not.toHaveBeenCalled()
  })
})
