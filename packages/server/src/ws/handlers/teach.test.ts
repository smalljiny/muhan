import { describe, it, expect } from 'vitest'
import {
  emptySpellStore,
  isKnown,
  serverEventSchema,
  setKnown,
  SPELL_NO,
  type ClientCommand,
  type ServerEvent,
} from 'shared'
import { F_SET, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { FIGHTER } from '../../combat/constants.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { normalizeHandlerEvents } from '../router.js'
import { createTeachHandler } from './teach.js'
import {
  CASTER_ID,
  CASTER_NAME,
  NOW,
  OBSERVER_ID,
  SEER_ID,
  TARGET_ID,
  TARGET_NAME,
  TEACH_SPELL_NAME,
  TEACH_SPELL_NO,
  actor,
  defaultOthers,
  makeTeachHarness,
  occupant,
  sentOfType,
  teacher,
  type TeachHarness,
  type TeachHarnessOptions,
} from './teach.testutil.js'

/**
 * progress:teach 핸들러 스펙(teach-command Story 2) — 게이트 8단계의 순서·문구, 성공 시 대상 spell store 교체·
 * 영속 마킹·은신 해제·통지 세 종, 관찰자 투명 필터를 fake deps로 검증한다.
 */

function teachCommand(
  overrides: Partial<Extract<ClientCommand, { type: 'progress:teach' }>> = {},
): ClientCommand {
  return {
    type: 'progress:teach',
    target: TARGET_NAME,
    spell: TEACH_SPELL_NAME,
    id: 'req-1',
    ...overrides,
  }
}

function run(h: TeachHarness, command: ClientCommand): readonly ServerEvent[] {
  return normalizeHandlerEvents(createTeachHandler(h.deps)(command, actor))
}

function expectNoSideEffects(h: TeachHarness): void {
  expect(h.register).not.toHaveBeenCalled()
  expect(h.markCharacterDirty).not.toHaveBeenCalled()
  expect(h.releaseStealth).not.toHaveBeenCalled()
  expect(h.sendToCharacter).not.toHaveBeenCalled()
  expect(h.sendToRoom).not.toHaveBeenCalled()
}

interface GateCase {
  readonly name: string
  readonly options?: TeachHarnessOptions
  readonly command?: Partial<Extract<ClientCommand, { type: 'progress:teach' }>>
  readonly message: string
}

const GATE_CASES: readonly GateCase[] = [
  {
    name: '① 실명',
    options: { caster: teacher({ statusEffects: { blind: { until: NOW + 10 } } }) },
    message: '아무것도 보이지 않습니다!',
  },
  {
    name: '② 침묵',
    options: { caster: teacher({ statusEffects: { silence: { until: NOW + 10 } } }) },
    message: '당신은 한마디도 할수 없습니다!',
  },
  {
    name: '③ 클래스',
    options: { caster: teacher({ class: FIGHTER }) },
    message: '도술사와 불제자만이 전수시킬 수 있는 능력이 있습니다',
  },
  {
    name: '④ 대상 없음',
    command: { target: '없는사람' },
    message: '그런 사람은 존재하지 않습니다',
  },
  {
    name: '⑤ 주문 없음',
    command: { spell: '없는주문' },
    message: '그런 주문이 존재하지 않습니다',
  },
  {
    // `화`는 화궁·화선도·화풍술·화룡대천에 접두 일치한다.
    name: '⑥ 주문 모호',
    command: { spell: '화' },
    message: '주문이름이 이상합니다',
  },
  {
    name: '⑦ 지식',
    command: { spell: '수호진' },
    message: '당신은 아직 그런 주문을 터득하지 못했습니다',
  },
  {
    // MAGE는 spllv1 `회복`을 알아도 전수할 권한이 없다.
    name: '⑧ 전수등급(spllv)',
    options: { caster: teacher({ spells: setKnown(emptySpellStore(), SPELL_NO.SVIGOR) }) },
    command: { spell: '회복' },
    message: '그 주문을 다른 사람에게 전수시킬 수 없습니다',
  },
]

describe('createTeachHandler — 게이트', () => {
  it.each(GATE_CASES)(
    '$name → 원문 문구의 error{rule_rejected} 1개, 부수 효과 0',
    ({ options, command, message }) => {
      const h = makeTeachHarness(options)

      const events = run(h, teachCommand(command))

      expect(events).toEqual([
        { type: 'error', code: 'rule_rejected', message, correlationId: 'req-1' },
      ])
      expectNoSideEffects(h)
    },
  )

  it('id가 없으면 correlationId를 싣지 않는다', () => {
    const h = makeTeachHarness()

    const events = run(h, teachCommand({ id: undefined, spell: '없는주문' }))

    expect(events).toHaveLength(1)
    expect(events[0]).not.toHaveProperty('correlationId')
  })

  it('실명은 대상·주문명 해석보다 먼저 평가된다(없는 대상·없는 주문이어도 실명 문구)', () => {
    const h = makeTeachHarness({
      caster: teacher({ statusEffects: { blind: { until: NOW + 10 } } }),
    })

    const events = run(h, teachCommand({ target: '없는사람', spell: '없는주문' }))

    expect(events).toEqual([
      expect.objectContaining({ code: 'rule_rejected', message: '아무것도 보이지 않습니다!' }),
    ])
    expect(h.resolveRoomPlayer).not.toHaveBeenCalled()
  })

  it('클래스 밖 시전자는 없는 대상을 지목해도 클래스 문구다(D3)', () => {
    const h = makeTeachHarness({ caster: teacher({ class: FIGHTER }) })

    const events = run(h, teachCommand({ target: '없는사람' }))

    expect(events).toEqual([
      expect.objectContaining({
        code: 'rule_rejected',
        message: '도술사와 불제자만이 전수시킬 수 있는 능력이 있습니다',
      }),
    ])
    expect(h.resolveRoomPlayer).not.toHaveBeenCalled()
  })

  it('대상이 해석됐지만 라이브 엔트리가 없으면 대상 없음 문구로 거부한다', () => {
    const h = makeTeachHarness({ resolveRoomPlayer: () => 'ghost' })

    const events = run(h, teachCommand())

    expect(events).toEqual([
      expect.objectContaining({ code: 'rule_rejected', message: '그런 사람은 존재하지 않습니다' }),
    ])
    expectNoSideEffects(h)
  })

  it('라이브 미등록 시전자는 error{internal}이다', () => {
    const h = makeTeachHarness({ caster: null })

    const events = run(h, teachCommand())

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'internal' })])
    expectNoSideEffects(h)
  })

  it('다른 명령 type이면 undefined를 돌려준다(방어선)', () => {
    const h = makeTeachHarness()

    const result = createTeachHandler(h.deps)({ type: 'progress:study', target: 'x' }, actor)

    expect(result).toBeUndefined()
  })
})

describe('createTeachHandler — 타인 전수 성공', () => {
  it('대상 엔트리를 주문 비트가 켜진 spells로 교체 등록하고 대상만 1회 마킹한다', () => {
    const h = makeTeachHarness()

    run(h, teachCommand())

    expect(h.register).toHaveBeenCalledTimes(1)
    const registered = h.register.mock.calls[0]?.[0]
    expect(registered?.character._id).toBe(TARGET_ID)
    expect(isKnown(registered?.character.spells ?? [], TEACH_SPELL_NO)).toBe(true)
    expect(isKnown(h.registry.get(TARGET_ID)?.character.spells ?? [], TEACH_SPELL_NO)).toBe(true)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(TARGET_ID, registered?.character)
    // 시전자 문서는 spells가 바뀌지 않아 따로 마킹하지 않는다.
    expect(h.markCharacterDirty).not.toHaveBeenCalledWith(CASTER_ID, expect.anything())
  })

  it('시전자 은신을 1회 해제한다', () => {
    const h = makeTeachHarness()

    run(h, teachCommand())

    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(h.releaseStealth).toHaveBeenCalledWith(CASTER_ID)
  })

  it('대상에게 progress:learned, 시전자에게 progress:taught, 관찰자에게 progress:teachObserved', () => {
    const h = makeTeachHarness()

    const events = run(h, teachCommand())

    const spells = h.registry.get(TARGET_ID)?.character.spells
    expect(sentOfType(h, 'progress:learned')).toEqual([
      [
        TARGET_ID,
        {
          type: 'progress:learned',
          teacherName: CASTER_NAME,
          spellNo: TEACH_SPELL_NO,
          spellName: TEACH_SPELL_NAME,
          spells,
        },
      ],
    ])
    expect(events).toEqual([
      {
        type: 'progress:taught',
        targetName: TARGET_NAME,
        spellNo: TEACH_SPELL_NO,
        spellName: TEACH_SPELL_NAME,
      },
    ])
    expect(sentOfType(h, 'progress:teachObserved')).toEqual([
      [
        OBSERVER_ID,
        {
          type: 'progress:teachObserved',
          teacherName: CASTER_NAME,
          targetName: TARGET_NAME,
          spellName: TEACH_SPELL_NAME,
        },
      ],
    ])
  })

  it('대상은 progress:learned 바로 뒤에 방금 배운 주문이 든 character:spells를 받는다', () => {
    const h = makeTeachHarness()

    run(h, teachCommand())

    const received = h.sendToCharacter.mock.calls
      .filter(([id]) => id === TARGET_ID)
      .map(([, event]) => event)
    expect(received).toEqual([
      expect.objectContaining({ type: 'progress:learned' }),
      {
        type: 'character:spells',
        spells: [expect.objectContaining({ name: TEACH_SPELL_NAME })],
      },
    ])
  })

  it('시전자와 관찰자는 character:spells를 받지 않는다', () => {
    const h = makeTeachHarness()

    const events = run(h, teachCommand())

    expect(events.map((event) => event.type)).toEqual(['progress:taught'])
    const others = sentOfType(h, 'character:spells').filter(([id]) => id !== TARGET_ID)
    expect(others).toEqual([])
    expect(sentOfType(h, 'progress:teachObserved').map(([id]) => id)).toEqual([OBSERVER_ID])
  })

  it('관찰자 송신은 시전자·대상을 exclude한다', () => {
    const h = makeTeachHarness()

    run(h, teachCommand())

    expect(h.sendToRoom).toHaveBeenCalledTimes(1)
    const exclude = h.sendToRoom.mock.calls[0]?.[2]
    expect([...(exclude ?? [])].sort()).toEqual([CASTER_ID, TARGET_ID].sort())
  })

  it('대상 서수를 리졸버에 그대로 넘긴다', () => {
    const h = makeTeachHarness()

    run(h, teachCommand({ ordinal: 1 }))

    expect(h.resolveRoomPlayer).toHaveBeenCalledWith(
      h.room,
      TARGET_NAME,
      expect.objectContaining({ characterId: CASTER_ID }),
      1,
    )
  })

  it('발생한 이벤트가 전부 와이어 계약을 통과한다', () => {
    const h = makeTeachHarness()

    const events = run(h, teachCommand())
    const sent = h.sendToCharacter.mock.calls.map(([, event]) => event)

    const all = [...events, ...sent]
    expect(all).toHaveLength(4)
    for (const event of all) {
      expect(serverEventSchema.safeParse(event).success).toBe(true)
    }
  })

  it('은신한 시전자는 성공 시 은신이 풀린다', () => {
    const h = makeTeachHarness({ caster: teacher({ hidden: { until: NOW + 100 } }) })

    run(h, teachCommand())

    expect(h.registry.get(CASTER_ID)?.character.hidden).toBeNull()
  })
})

describe('createTeachHandler — 자기 전수(D4)', () => {
  it('반환값이 [progress:learned, character:spells, progress:taught]이고 레지스트리 교체·마킹이 각 1회다', () => {
    const h = makeTeachHarness()

    const events = run(h, teachCommand({ target: CASTER_NAME }))

    expect(events.map((event) => event.type)).toEqual([
      'progress:learned',
      'character:spells',
      'progress:taught',
    ])
    expect(events[0]).toMatchObject({
      teacherName: CASTER_NAME,
      spellNo: TEACH_SPELL_NO,
      spellName: TEACH_SPELL_NAME,
    })
    expect(events[1]).toMatchObject({
      spells: [expect.objectContaining({ name: TEACH_SPELL_NAME })],
    })
    expect(events[2]).toMatchObject({ targetName: CASTER_NAME })
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(CASTER_ID, expect.anything())
    expect(sentOfType(h, 'progress:learned')).toEqual([])
    expect(sentOfType(h, 'character:spells')).toEqual([])
    expect(h.sendToCharacter).not.toHaveBeenCalledWith(CASTER_ID, expect.anything())
  })

  it('관찰자 exclude는 시전자 하나이고, 대상·관찰자 모두 시전자 이름이다', () => {
    const h = makeTeachHarness()

    run(h, teachCommand({ target: CASTER_NAME }))

    const exclude = h.sendToRoom.mock.calls[0]?.[2]
    expect([...(exclude ?? [])]).toEqual([CASTER_ID])
    const observedTo = sentOfType(h, 'progress:teachObserved').map(([id]) => id)
    expect(observedTo.sort()).toEqual([OBSERVER_ID, TARGET_ID].sort())
    expect(sentOfType(h, 'progress:teachObserved')[0]?.[1]).toMatchObject({
      teacherName: CASTER_NAME,
      targetName: CASTER_NAME,
    })
  })

  it('은신 해제 결과 엔트리에 spells를 실어 hidden이 되살아나지 않는다', () => {
    const h = makeTeachHarness({
      caster: teacher({
        hidden: { until: NOW + 100 },
        spells: setKnown(emptySpellStore(), TEACH_SPELL_NO),
      }),
    })

    run(h, teachCommand({ target: CASTER_NAME }))

    const after = h.registry.get(CASTER_ID)?.character
    expect(after?.hidden).toBeNull()
    expect(isKnown(after?.spells ?? [], TEACH_SPELL_NO)).toBe(true)
    expect(h.register.mock.calls[0]?.[0].character.hidden).toBeNull()
  })
})

describe('createTeachHandler — 관찰자 투명 필터', () => {
  const INVISIBLE = F_SET('', PINVIS)
  const SEER = F_SET('', PDINVI)

  function withSeer(): TeachHarnessOptions['others'] {
    return [...defaultOthers(), occupant(SEER_ID, '감지자')]
  }

  it('투명 시전자를 볼 수 없는 관찰자에게는 progress:teachObserved가 가지 않는다', () => {
    const h = makeTeachHarness({
      others: withSeer(),
      flagsById: { [CASTER_ID]: INVISIBLE, [SEER_ID]: SEER },
    })

    run(h, teachCommand())

    const observedTo = sentOfType(h, 'progress:teachObserved').map(([id]) => id)
    expect(observedTo).toEqual([SEER_ID])
  })

  it('투명 대상을 볼 수 없는 관찰자에게는 progress:teachObserved가 가지 않는다', () => {
    // 시전자는 은둔감지술(PDINVI)로 투명 대상을 지목할 수 있다.
    const h = makeTeachHarness({
      caster: teacher({ buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW + 100 } } }),
      others: withSeer(),
      flagsById: { [TARGET_ID]: INVISIBLE, [SEER_ID]: SEER },
    })

    const events = run(h, teachCommand())

    expect(events.map((event) => event.type)).toEqual(['progress:taught'])
    const observedTo = sentOfType(h, 'progress:teachObserved').map(([id]) => id)
    expect(observedTo).toEqual([SEER_ID])
  })
})

describe('createTeachHandler — 대상 통지의 시전자 이름(원본 %M, io.c print)', () => {
  const INVISIBLE = F_SET('', PINVIS)

  it('투명한 시전자를 감지하지 못하는 대상에게는 teacherName이 null이다', () => {
    const h = makeTeachHarness({ flagsById: { [CASTER_ID]: INVISIBLE } })

    run(h, teachCommand())

    expect(sentOfType(h, 'progress:learned')[0]?.[1]).toMatchObject({ teacherName: null })
  })

  it('투명체 감지(PDINVI) 중인 대상에게는 시전자 이름을 싣는다', () => {
    const h = makeTeachHarness({
      flagsById: { [CASTER_ID]: INVISIBLE, [TARGET_ID]: F_SET('', PDINVI) },
    })

    run(h, teachCommand())

    expect(sentOfType(h, 'progress:learned')[0]?.[1]).toMatchObject({
      teacherName: CASTER_NAME,
    })
  })

  it('자기 전수는 투명해도 자기 이름이다', () => {
    const h = makeTeachHarness({ flagsById: { [CASTER_ID]: INVISIBLE } })

    const events = run(h, teachCommand({ target: CASTER_NAME }))

    expect(events[0]).toMatchObject({ type: 'progress:learned', teacherName: CASTER_NAME })
  })
})

describe('createTeachHandler — 실패 격리', () => {
  it('대상 통지 전송이 던져도 관찰자 통지와 progress:taught 응답은 그대로다', () => {
    const h = makeTeachHarness()
    h.sendToCharacter.mockImplementation((_id, event) => {
      if (event.type === 'progress:learned') throw new Error('socket closed')
    })

    const events = run(h, teachCommand())

    expect(events.map((event) => event.type)).toEqual(['progress:taught'])
    expect(sentOfType(h, 'progress:teachObserved').length).toBeGreaterThan(0)
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it.each([
    { failing: 'progress:learned', remaining: 'character:spells' },
    { failing: 'character:spells', remaining: 'progress:learned' },
  ] as const)(
    '$failing 전송이 던져도 $remaining은 가고 전수가 남는다',
    ({ failing, remaining }) => {
      const h = makeTeachHarness()
      const delivered: ServerEvent['type'][] = []
      h.sendToCharacter.mockImplementation((id, event) => {
        if (event.type === failing) throw new Error('socket closed')
        if (id === TARGET_ID) delivered.push(event.type)
      })

      const events = run(h, teachCommand())

      expect(delivered).toEqual([remaining])
      expect(events.map((event) => event.type)).toEqual(['progress:taught'])
      expect(sentOfType(h, 'progress:teachObserved').map(([id]) => id)).toEqual([OBSERVER_ID])
      expect(isKnown(h.registry.get(TARGET_ID)?.character.spells ?? [], TEACH_SPELL_NO)).toBe(true)
      expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
      expect(h.logger.error).toHaveBeenCalledTimes(1)
    },
  )

  it('현재 방을 찾지 못하면 error{internal} 1개이고 부수 효과가 없다', () => {
    const h = makeTeachHarness({ resolveRoom: () => undefined })

    const events = run(h, teachCommand())

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'internal', correlationId: 'req-1' })
    expectNoSideEffects(h)
  })
})

describe('createTeachHandler — 플래그 합성', () => {
  it('now()를 1회 읽고, 같은 합성 flags를 리졸버 관찰자 flags로 쓴다', () => {
    const caster = teacher({ buffs: { [String(SPELL_NO.SDINVI)]: { until: NOW + 100 } } })
    const h = makeTeachHarness({ caster })

    run(h, teachCommand())

    expect(h.now).toHaveBeenCalledTimes(1)
    expect(h.resolveRoomPlayer).toHaveBeenCalledWith(
      h.room,
      TARGET_NAME,
      { characterId: CASTER_ID, flags: composeCharacterFlags(caster, NOW) },
      undefined,
    )
  })
})
