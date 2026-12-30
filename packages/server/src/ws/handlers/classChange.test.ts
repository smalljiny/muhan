import { describe, it, expect } from 'vitest'
import {
  CLASS_CHANGE_TEXT,
  resolveHpMax,
  resolveMpMax,
  serverEventSchema,
  type Character,
  type ClientCommand,
  type RoomNode,
} from 'shared'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import {
  ACTOR_ID,
  BLIND,
  CONFIRM,
  NO_SIDE_EFFECTS,
  NOW,
  OPEN,
  ROOM_GEOMMU,
  ROOM_GUKSUL,
  ROOM_PLAZA,
  makeActor,
  setup,
  sideEffectCounts,
  type ClassChangeHarness,
} from './classChange.testutil.js'

/**
 * 직업전환 핸들러 스펙(class-change-command §3.4·§3.5) — 열기는 판정만 하고 확인 질문 이벤트를 보내며,
 * 확정은 대화 상태 없이 지금 방·지금 문서로 게이트를 다시 본 뒤 적용 결과를 확정한다.
 * 원본 대조 행마다 `// command7.c:<줄>` 주석을 달고 원문은 리터럴로 단언한다(P-R).
 */

function rejection(message: string, correlationId: string) {
  return [{ type: 'error', code: 'rule_rejected', message, correlationId }]
}

/** 진입 게이트 거부 표 — [원본 줄, 행위자, 방, 원문]. */
const GATE_ROWS: ReadonlyArray<readonly [string, Character, RoomNode, string]> = [
  // command7.c:1119-1124 — 실명이 수련장 판정보다 먼저
  [
    'C1 command7.c:1119-1124 실명 in 1015',
    makeActor({ statusEffects: BLIND, experience: 200000 }),
    ROOM_GUKSUL,
    '당신은 눈이 멀어 직업전환을 할 수 없습니다!',
  ],
  // command7.c:1119-1124 — 비수련장에서도 실명 문구
  [
    'C1 command7.c:1119-1124 실명 in 1001',
    makeActor({ statusEffects: BLIND, experience: 200000 }),
    ROOM_PLAZA,
    '당신은 눈이 멀어 직업전환을 할 수 없습니다!',
  ],
  // command7.c:1125-1128 — 수련장 아님
  ['C2 command7.c:1125-1128 광장 1001', makeActor(), ROOM_PLAZA, '이 곳은 수련장이 아닙니다!'],
  // command7.c:1134-1137 — 직업 상한(무적·초인·운영자·관리자)
  ...[9, 10, 11, 12].map(
    (cls) =>
      [
        `C4 command7.c:1134-1137 직업 ${cls}`,
        makeActor({ class: cls }),
        ROOM_GUKSUL,
        '당신은 직업전환을 할 수 없는 직업을 갖고 있습니다.',
      ] as const,
  ),
  // command7.c:1138-1141 — 같은 직업(경험치 0이어도 이 문구)
  [
    'C5 command7.c:1138-1141 권법가 in 1015',
    makeActor({ class: 2 }),
    ROOM_GUKSUL,
    '직업전환을 하려면 자신이 수련하는곳에서는 할 수 없습니다.',
  ],
  [
    'C5 command7.c:1138-1141 권법가·경험치 0 in 1015',
    makeActor({ class: 2, experience: 0 }),
    ROOM_GUKSUL,
    '직업전환을 하려면 자신이 수련하는곳에서는 할 수 없습니다.',
  ],
  // command7.c:1142-1145 — 경험치 10만 미만
  [
    'C6 command7.c:1142-1145 경험치 99,999',
    makeActor({ experience: 99999 }),
    ROOM_GUKSUL,
    '직업전환을 하려면 경험치 10만이 필요합니다.',
  ],
]

/** 열기·확정 두 명령. 확정도 대화 상태 없이 게이트를 타므로 열기 없이 바로 보낸 확정(조작 프레임)도 같은 표로 본다. */
const COMMANDS: ReadonlyArray<readonly [string, ClientCommand, string]> = [
  ['열기', OPEN, 'open-1'],
  ['확정(열기 없이)', CONFIRM, 'confirm-1'],
]

const GATE_CASES = COMMANDS.flatMap(([label, command, correlationId]) =>
  GATE_ROWS.map(
    ([name, character, room, text]) =>
      [`${label} ${name}`, command, correlationId, character, room, text] as const,
  ),
)

/** 라이브 없음·방 없음 — error{internal}로 격리되는 두 시나리오. */
const INTERNAL_SCENARIOS: ReadonlyArray<readonly [string, () => ClassChangeHarness]> = [
  // 다른 캐릭터만 등록해 행위자의 라이브 엔트리가 없게 한다.
  ['라이브 없음', () => setup({ character: makeActor({ _id: 'someone-else' }) })],
  [
    '방 없음',
    () => {
      const h = setup()
      h.setRoom(undefined)
      return h
    },
  ],
]

const INTERNAL_CASES = COMMANDS.flatMap(([label, command, correlationId]) =>
  INTERNAL_SCENARIOS.map(
    ([name, arrange]) => [`${label} ${name}`, command, correlationId, arrange] as const,
  ),
)

describe('createClassChangeHandler — 진입 게이트(열기·확정)', () => {
  it.each(GATE_CASES)(
    '%s → rule_rejected 원문 1건, 상태 불변',
    (_name, command, correlationId, character, room, text) => {
      const h = setup({ character, room })

      const events = h.run(command)

      expect(events).toEqual(rejection(text, correlationId))
      expect(Object.values(CLASS_CHANGE_TEXT)).toContain(text)
      expect(sideEffectCounts(h)).toEqual(NO_SIDE_EFFECTS)
      expect(h.current()).toBe(character)
    },
  )

  it.each(INTERNAL_CASES)(
    '%s → error{internal}, 부수효과 0',
    (_name, command, correlationId, arrange) => {
      const h = arrange()

      expect(h.run(command)).toEqual([
        expect.objectContaining({ type: 'error', code: 'internal', correlationId }),
      ])
      expect(sideEffectCounts(h)).toEqual(NO_SIDE_EFFECTS)
    },
  )
})

describe('createClassChangeHandler — 열기(progress:classChangeOpen)', () => {
  it('id가 없으면 correlationId 키 없이 거부한다', () => {
    const h = setup({ room: ROOM_PLAZA })

    expect(h.run({ type: 'progress:classChangeOpen' })).toEqual([
      { type: 'error', code: 'rule_rejected', message: '이 곳은 수련장이 아닙니다!' },
    ])
  })

  // command7.c:1146 — 통과하면 확인 질문(:1181-1187)으로 넘어간다
  it('C7 command7.c:1146·:1181-1187 통과 → progress:classChangeComposing 1건, 상태 불변', () => {
    const character = makeActor()
    const h = setup({ character, combat: { hpCurrent: 10, mpCurrent: 5 } })
    const combatBefore = h.realCombat.get(ACTOR_ID)

    const events = h.run(OPEN)

    expect(events).toEqual([{ type: 'progress:classChangeComposing' }])
    expect(sideEffectCounts(h)).toEqual(NO_SIDE_EFFECTS)
    expect(h.current()).toBe(character)
    expect(h.realCombat.get(ACTOR_ID)).toBe(combatBefore)
  })
})

describe('createClassChangeHandler — 확정(progress:classChange) 재검사', () => {
  // command7.c:1158-1162 — 새 직업은 확정 시점 방에서 다시 계산한다
  it('K3 command7.c:1158-1162 1015에서 열고 1017로 옮겨 확정 → 새 직업 4', () => {
    const h = setup({ character: makeActor({ class: 1 }) })
    expect(h.run(OPEN)).toEqual([{ type: 'progress:classChangeComposing' }])

    h.setRoom(ROOM_GEOMMU)
    const events = h.run(CONFIRM)

    expect(events.map((event) => event.type)).toEqual(['progress:classChanged', 'character:stats'])
    expect(h.current()).toMatchObject({ class: 4, level: 1, experience: 0 })
  })

  // command7.c:1158-1162 — 확정 시점 방의 직업이 자기 직업이면 C5 문구
  it('K3 command7.c:1158-1162 검사(4)가 1015에서 열고 1017에서 확정 → C5 문구로 거부', () => {
    const h = setup()
    h.run(OPEN)

    h.setRoom(ROOM_GEOMMU)

    expect(h.run(CONFIRM)).toEqual(rejection(CLASS_CHANGE_TEXT.sameClass, 'confirm-1'))
    expect(sideEffectCounts(h)).toEqual(NO_SIDE_EFFECTS)
  })

  it.each<readonly [string, (h: ClassChangeHarness) => void, string]>([
    [
      'C1 열고 나서 실명',
      (h) => h.setCharacter(makeActor({ statusEffects: BLIND })),
      CLASS_CHANGE_TEXT.blind,
    ],
    ['C2 수련장 밖으로 이동', (h) => h.setRoom(ROOM_PLAZA), CLASS_CHANGE_TEXT.notTrainingRoom],
    [
      'C6 경험치가 99,999로 줄어듦',
      (h) => h.setCharacter(makeActor({ experience: 99999 })),
      CLASS_CHANGE_TEXT.insufficientExp,
    ],
    [
      'C4 직업이 9로 바뀜',
      (h) => h.setCharacter(makeActor({ class: 9 })),
      CLASS_CHANGE_TEXT.classLocked,
    ],
  ])('재검사(D7) %s → 확정이 원문으로 거부, 상태·마킹 불변', (_name, change, text) => {
    const h = setup()
    expect(h.run(OPEN)).toEqual([{ type: 'progress:classChangeComposing' }])
    change(h)
    const before = h.current()

    expect(h.run(CONFIRM)).toEqual(rejection(text, 'confirm-1'))
    expect(sideEffectCounts(h)).toEqual(NO_SIDE_EFFECTS)
    expect(h.current()).toBe(before)
  })
})

describe('createClassChangeHandler — 확정 성공', () => {
  // command7.c:1163-1167 — 경험치 차감·직업 변경·강등, command7.c:1168 — 결과 통지
  it('K4·K6·K7 command7.c:1163-1168 검사 37레벨 → 권법가 1레벨·경험치 0, 응답 [classChanged, stats]', () => {
    const h = setup()

    const events = h.run(CONFIRM)

    expect(events).toHaveLength(2)
    expect(events[0]).toEqual({ type: 'progress:classChanged' })
    const expectedMax = {
      hpMax: resolveHpMax({ class: 2, level: 1 }),
      mpMax: resolveMpMax({ class: 2, level: 1 }),
    }
    expect(events[1]).toMatchObject({
      type: 'character:stats',
      class: 2,
      level: 1,
      experience: 0,
      ...expectedMax,
    })
    expect(h.current()).toMatchObject({ class: 2, level: 1, experience: 0 })
    for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(sideEffectCounts(h)).toEqual({ register: 1, mark: 1, combatRegister: 0 })
  })

  // command7.c:1168 — 응답은 결과 이벤트와 스탯 두 개뿐(은신 유지, 방·관찰 통지 없음)
  it('command7.c:1168 은신 행위자는 은신을 유지하고 응답 이벤트 타입이 정확히 두 개다', () => {
    const hidden = { until: NOW + 500 }
    const h = setup({ character: makeActor({ hidden }) })

    const events = h.run(CONFIRM)

    expect(events.map((event) => event.type)).toEqual(['progress:classChanged', 'character:stats'])
    expect(h.current()?.hidden).toEqual(hidden)
  })

  it('입력은 등록 전투상태 값이다 — 전투상태 hp가 문서보다 낮으면 결과 hp가 전투상태 기준', () => {
    const h = setup({
      character: makeActor({ hpCurrent: 40, mpCurrent: 12 }),
      combat: { hpCurrent: 3, mpCurrent: 2 },
    })

    const events = h.run(CONFIRM)

    expect(events[1]).toMatchObject({ type: 'character:stats', hpCurrent: 3, mpCurrent: 2 })
    expect(h.current()).toMatchObject({ hpCurrent: 3, mpCurrent: 2 })
    expect(h.realCombat.get(ACTOR_ID)).toMatchObject({ hpCurrent: 3, mpCurrent: 2 })
    expect(sideEffectCounts(h)).toEqual({ register: 1, mark: 1, combatRegister: 1 })
  })

  // 강등이 있으면 강등 단계도 최대치로 줄이므로, 강등이 없는 행이 마무리 클램프를 따로 고정한다.
  // 그 행의 체력·도력은 새 최대치를 확실히 넘기려고 100을 더한 값이다.
  it.each([
    [
      '37레벨에서 강등',
      37,
      resolveHpMax({ class: 4, level: 37 }),
      resolveMpMax({ class: 4, level: 37 }),
    ],
    [
      '1레벨이라 강등 없음',
      1,
      resolveHpMax({ class: 2, level: 1 }) + 100,
      resolveMpMax({ class: 2, level: 1 }) + 100,
    ],
  ])(
    '전투 중 체력·도력이 새 최대치보다 크면 응답·라이브 문서·전투상태가 모두 새 최대치다 — %s',
    (_name, level, hpCurrent, mpCurrent) => {
      const h = setup({ character: makeActor({ level }), combat: { hpCurrent, mpCurrent } })
      const expected = {
        hpCurrent: resolveHpMax({ class: 2, level: 1 }),
        mpCurrent: resolveMpMax({ class: 2, level: 1 }),
      }
      // 사전 조건: 등록된 전투상태가 옛 직업·레벨이고 체력·도력이 새 최대치보다 크다.
      const before = h.realCombat.get(ACTOR_ID)
      expect(before).toMatchObject({ class: 4, level, hpCurrent, mpCurrent })
      expect(before?.hpCurrent).toBeGreaterThan(expected.hpCurrent)
      expect(before?.mpCurrent).toBeGreaterThan(expected.mpCurrent)

      const events = h.run(CONFIRM)

      expect(events[1]).toMatchObject({ type: 'character:stats', level: 1, ...expected })
      expect(h.current()).toMatchObject({ class: 2, level: 1, ...expected })
      expect(h.realCombat.get(ACTOR_ID)).toMatchObject({ class: 2, level: 1, ...expected })
    },
  )

  it('전투상태가 없으면 라이브 문서가 입력이다', () => {
    const h = setup({ character: makeActor({ hpCurrent: 4, mpCurrent: 1 }) })

    const events = h.run(CONFIRM)

    expect(events[1]).toMatchObject({ hpCurrent: 4, mpCurrent: 1 })
  })

  it('착용 물건·spells·gold·realm은 그대로다(D11)', () => {
    const worn = makeObjectInstance({ _id: 'obj-worn', equipped: true })
    const spells = new Array<number>(16).fill(0).map((_, i) => (i % 3 === 0 ? 1 : 0))
    const character = makeActor({ spells, gold: 1234, realm: [1, 2, 3, 4] })
    const h = setup({ character, inventory: [worn] })

    h.run(CONFIRM)

    const live = h.registry.get(ACTOR_ID)
    expect(live?.inventory).toEqual([worn])
    expect(live?.character).toMatchObject({ spells, gold: 1234, realm: [1, 2, 3, 4] })
  })

  it('입력 라이브 문서를 바꾸지 않고 새 문서로 교체한다', () => {
    const character = makeActor()
    const snapshot = structuredClone(character)
    const h = setup({ character })

    h.run(CONFIRM)

    expect(character).toEqual(snapshot)
    expect(h.current()).not.toBe(character)
  })

  it('다른 명령 타입에는 undefined를 돌려준다', () => {
    const h = setup()
    expect(h.run({ type: 'progress:train' })).toEqual([])
    expect(sideEffectCounts(h)).toEqual(NO_SIDE_EFFECTS)
  })

  it('경험치 100,001이면 1을 남기고 레벨 1이 된다', () => {
    const h = setup({ character: makeActor({ experience: 100001 }) })

    h.run(CONFIRM)

    expect(h.current()).toMatchObject({ class: 2, experience: 1, level: 1 })
    expect(h.current()?._id).toBe(ACTOR_ID)
  })
})
