import { describe, it, expect } from 'vitest'
import { FORGE_TEXT, type ServerEvent } from 'shared'
import { CLERIC, FIGHTER, MAGE, PALADIN } from '../../combat/constants.js'
import { OENCHA } from '../../items/flags.js'
import { forgeCost } from '../../items/forge.js'
import { F_ISSET, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { flagsHex, roomFlags } from '../../world/roomFixtures.testutil.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import {
  actorEntry,
  ANVIL_ROOM_ID,
  FORGE_ROOM_FLAGS,
  FORGE_TEMPLATES,
  makeCommand,
  NEW_OBJECT_ID,
  openCommand,
  rejected,
  runForge,
  setupForge,
  type ForgeHarness,
  type ForgeSetupOptions,
} from './forge.testutil.js'
import { ACTOR_ID, NOW, OBSERVER_ID, SEER_ID, receivedBy } from './itemHandler.testutil.js'

/**
 * `forge:open`·`forge:make` 핸들러 — 스펙 §3.3 단계 표. 판정 함수·재료 표 자체는 `items/forge.test.ts`가 고정한다.
 */

const RICH = 100_000_000
const HIDDEN = { hidden: { until: NOW + 1000 } }
const ACTOR_NAME = '무한도사'
const OBSERVED: ServerEvent = {
  type: 'forge:observed',
  actor: { characterId: ACTOR_ID, name: ACTOR_NAME },
}

/** 일반 방(RFORGE 없음). */
const PLAIN_ROOM = { roomId: 1, flags: roomFlags() }
/** 동쪽 상가 대장간(RFORGE, 611 아님). */
const ANVIL_ROOM = { roomId: ANVIL_ROOM_ID, flags: FORGE_ROOM_FLAGS }

function setup(options: ForgeSetupOptions = {}): ForgeHarness {
  return setupForge({ ...options, character: { gold: RICH, ...options.character } })
}

/** 거부 경로의 부작용 0 — register·마킹·방 전송 없음. */
function expectNoSideEffects(h: ForgeHarness): void {
  expect(h.register).not.toHaveBeenCalled()
  expect(h.marks).toEqual([])
  expect(h.sendToRoom).not.toHaveBeenCalled()
}

describe('forge:open — 진입 게이트', () => {
  it('대장간이 아닌 방이면 두 명령 모두 "여기는 대장간이 아닙니다."로 거부한다', () => {
    for (const variant of ['forge', 'newforge'] as const) {
      const h = setup({ room: PLAIN_ROOM })
      expect(runForge(h.deps, openCommand(variant))).toEqual(rejected(FORGE_TEXT.notForge))
      expectNoSideEffects(h)
    }
  })

  it('1042(RFORGE) 무기만들기는 "여기서는 무기를 만들 수가 없습니다."로 거부한다', () => {
    const h = setup({ room: ANVIL_ROOM })
    expect(runForge(h.deps, openCommand('newforge'))).toEqual(rejected(FORGE_TEXT.cannotMakeHere))
    expectNoSideEffects(h)
  })

  it('1042 제련은 forge:composing을 돌려준다', () => {
    const h = setup({ room: ANVIL_ROOM, character: { class: FIGHTER } })
    expect(runForge(h.deps, openCommand('forge'))).toEqual([
      { type: 'forge:composing', variant: 'forge', classBarred: false },
    ])
    expectNoSideEffects(h)
  })

  it('611 제련은 불제자·무사·도술사면 classBarred true, 무기만들기는 늘 false다', () => {
    for (const cls of [CLERIC, PALADIN, MAGE]) {
      const h = setup({ character: { class: cls } })
      expect(runForge(h.deps, openCommand('forge'))).toEqual([
        { type: 'forge:composing', variant: 'forge', classBarred: true },
      ])
      expect(runForge(h.deps, openCommand('newforge'))).toEqual([
        { type: 'forge:composing', variant: 'newforge', classBarred: false },
      ])
      expectNoSideEffects(h)
    }
  })

  it('상태를 바꾸지 않는다 — 엔트리가 참조까지 그대로다', () => {
    const h = setup()
    const before = actorEntry(h)
    runForge(h.deps, openCommand('forge'))
    expect(actorEntry(h)).toBe(before)
  })

  it('라이브 엔트리가 없으면 error{internal}', () => {
    const h = setup({ registered: false })
    expect(runForge(h.deps, openCommand('forge'))).toMatchObject([
      { type: 'error', code: 'internal', correlationId: 'f1' },
    ])
  })
})

describe('forge:make — 단계 순서(방 → 611 → 직업 → 템플릿 → 금화)', () => {
  it('라이브 엔트리가 없으면 error{internal}', () => {
    const h = setup({ registered: false })
    expect(runForge(h.deps, makeCommand())).toMatchObject([
      { type: 'error', code: 'internal', correlationId: 'f1' },
    ])
    expect(h.marks).toEqual([])
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  /** 모든 단계가 거부될 조건 — 불제자·금강석·템플릿 없음·금화 0. */
  const ALL_BAD: ForgeSetupOptions = { character: { class: CLERIC, gold: 0 }, templates: [] }

  it('방이 먼저다 — 대장간이 아니면 다른 조건과 무관하게 대장간 아님 문구', () => {
    const h = setupForge({ ...ALL_BAD, room: PLAIN_ROOM })
    expect(runForge(h.deps, makeCommand({ variant: 'newforge', material: 3 }))).toEqual(
      rejected(FORGE_TEXT.notForge),
    )
    expectNoSideEffects(h)
  })

  it('611이 다음이다 — 1042 무기만들기는 만들 수 없음 문구', () => {
    const h = setupForge({ ...ALL_BAD, room: ANVIL_ROOM })
    expect(runForge(h.deps, makeCommand({ variant: 'newforge', material: 3 }))).toEqual(
      rejected(FORGE_TEXT.cannotMakeHere),
    )
    expectNoSideEffects(h)
  })

  it('직업이 다음이다 — 제련 금강석 불제자는 첫 문장만으로 거부', () => {
    const h = setupForge(ALL_BAD)
    expect(runForge(h.deps, makeCommand({ material: 3 }))).toEqual(
      rejected('당신은 이런 무기를 사용할 능력이 없습니다.'),
    )
    expectNoSideEffects(h)
  })

  it('템플릿이 다음이다 — 없으면 로그 + error{internal}', () => {
    const h = setupForge({ ...ALL_BAD, character: { class: FIGHTER, gold: 0 } })
    expect(runForge(h.deps, makeCommand({ material: 3 }))).toMatchObject([
      { type: 'error', code: 'internal', correlationId: 'f1' },
    ])
    expect(h.deps.logger.error).toHaveBeenCalledTimes(1)
    expectNoSideEffects(h)
  })

  it('금화가 마지막이다 — 외상 문구(안쪽 줄바꿈 공백 하나, 겹친 공백 보존)', () => {
    const h = setupForge({ character: { class: FIGHTER, gold: 0 } })
    expect(runForge(h.deps, makeCommand())).toEqual(
      rejected(
        '당신은 그 조건의 무기를  만들 만한 돈이 없습니다. 주인이 당신에게 "외상은 안되요~"라고 말합니다.',
      ),
    )
    expectNoSideEffects(h)
  })

  it('금강석 직업 제한은 제련 재료 3에만 걸린다', () => {
    for (const command of [
      makeCommand({ material: 1 }),
      makeCommand({ material: 2 }),
      makeCommand({ variant: 'newforge', material: 3 }),
    ]) {
      const h = setup({ character: { class: CLERIC } })
      expect(runForge(h.deps, command)[0]?.type).toBe('inventory:added')
    }
    const fighter = setup({ character: { class: FIGHTER } })
    expect(runForge(fighter.deps, makeCommand({ material: 3 }))[0]?.type).toBe('inventory:added')
  })
})

describe('forge:make — 금화 경계', () => {
  const command = makeCommand({ variant: 'newforge', kind: 2, material: 3, temper: 5 })
  const cost = forgeCost('newforge', 3, 5)

  it('금화 = 합계면 만들고 금화가 0이 된다', () => {
    const h = setupForge({ character: { gold: cost } })
    expect(runForge(h.deps, command)[0]?.type).toBe('inventory:added')
    expect(actorEntry(h).character.gold).toBe(0)
  })

  it('금화 = 합계 − 1이면 외상 문구로 거부한다', () => {
    const h = setupForge({ character: { gold: cost - 1 } })
    expect(runForge(h.deps, command)).toEqual(rejected(FORGE_TEXT.noGold))
    expectNoSideEffects(h)
  })
})

describe('forge:make — 성공', () => {
  it('[inventory:added, character:stats, forge:made] 순서로 돌려주고 합계만큼 금화를 뺀다', () => {
    const h = setup()
    const events = runForge(
      h.deps,
      makeCommand({ variant: 'newforge', kind: 2, material: 3, temper: 5 }),
    )

    expect(events.map((e) => e.type)).toEqual(['inventory:added', 'character:stats', 'forge:made'])
    expect(events[2]).toEqual({ type: 'forge:made' })
    const after = actorEntry(h)
    expect(after.character.gold).toBe(RICH - 8_000_000)
    expect(events[1]).toEqual(characterStatsEvent(after.character, NOW))
  })

  it('새 문서는 템플릿 복사본에 재료·담금질·이름을 덮어쓴다', () => {
    const h = setup()
    runForge(h.deps, makeCommand({ variant: 'newforge', kind: 2, material: 3, temper: 5 }))

    const doc = actorEntry(h).inventory.find((d) => d._id === NEW_OBJECT_ID)
    expect(doc).toMatchObject({
      name: '용검',
      type: FORGE_TEMPLATES[1]?.type,
      ndice: 6,
      sdice: 5,
      pdice: 5,
      shotsmax: 500,
      shotscur: 500,
      value: 100000,
      adjustment: 10,
      weight: 5,
      owner: { type: 'character', id: ACTOR_ID },
    })
    expect(F_ISSET(doc?.flags ?? '', OENCHA)).toBe(true)
  })

  it('새 문서 먼저, 금화 차감 캐릭터를 꼬리로 마킹하고 register는 한 번이다', () => {
    const h = setup()
    runForge(h.deps, makeCommand())
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.marks).toEqual([
      ['objectDirty', NEW_OBJECT_ID],
      ['characterRelocating', ACTOR_ID],
    ])
  })

  it('관찰자에게 forge:observed{actor}를 보내고 본인은 받지 않는다', () => {
    const h = setup()
    runForge(h.deps, makeCommand())
    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([OBSERVED])
    expect(receivedBy(h.sendToRoom, SEER_ID)).toEqual([OBSERVED])
    expect(receivedBy(h.sendToRoom, ACTOR_ID)).toEqual([])
  })

  it('투명 행위자를 못 보는 관찰자는 건너뛴다', () => {
    const h = setup({
      actorFlags: { [ACTOR_ID]: flagsHex(PINVIS), [SEER_ID]: flagsHex(PDINVI) },
    })
    runForge(h.deps, makeCommand())
    expect(receivedBy(h.sendToRoom, OBSERVER_ID)).toEqual([])
    expect(receivedBy(h.sendToRoom, SEER_ID)).toEqual([OBSERVED])
  })

  it('행위자 이름이 해석되지 않으면 관찰 통지를 생략하고 본인 결과는 그대로다', () => {
    const h = setup()
    const events = runForge({ ...h.deps, resolveCharacterName: () => undefined }, makeCommand())
    expect(events.map((e) => e.type)).toEqual(['inventory:added', 'character:stats', 'forge:made'])
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it('은신을 풀지 않고 world:room을 보내지 않는다', () => {
    const h = setup({ character: HIDDEN })
    const events = runForge(h.deps, makeCommand())
    expect(actorEntry(h).character.hidden).toEqual(HIDDEN.hidden)
    expect(events.map((e) => e.type)).not.toContain('world:room')
    expect(receivedBy(h.sendToRoom, OBSERVER_ID).map((e) => e.type)).not.toContain('world:room')
  })

  it('소유 문서 변환이 실패하면 applyBuy의 error{internal}을 그대로 돌려주고 forge 출처로 로그를 남긴다', () => {
    // 저장 스키마 범위 밖 type(99)인 템플릿 — toOwnedObject가 거부한다(shopTrade.test.ts 선례).
    const broken = FORGE_TEMPLATES.map((t) => (t.objnum === 900 ? { ...t, type: 99 } : t))
    const h = setup({ templates: broken })
    const events = runForge(h.deps, makeCommand())
    expect(events).toEqual([
      {
        type: 'error',
        code: 'internal',
        message: '산 물건을 소지품으로 옮길 수 없습니다',
        correlationId: 'f1',
      },
    ])
    expect(h.deps.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'forge' }),
      '대장간 무기 제작 소유 문서 변환 실패',
    )
    expectNoSideEffects(h)
  })
})

describe('forge:make — 이름의 이어진 결합 문자', () => {
  it.each([
    ['제련', 'forge'],
    ['무기만들기', 'newforge'],
  ] as const)('%s: 셋은 두고 넷째부터 지운 이름을 저장한다', (_label, variant) => {
    const stored = `용${'\u0301'.repeat(3)}검`
    for (const marks of [3, 4, 8]) {
      const h = setup()
      runForge(h.deps, makeCommand({ variant, name: `용${'\u0301'.repeat(marks)}검` }))

      expect(actorEntry(h).inventory.map(({ name }) => name)).toEqual([stored])
    }
  })

  it('색 표시와 이모지의 연결자는 지우지 않는다', () => {
    const name = '{빨👩\u200D🚀}'
    const h = setup()
    runForge(h.deps, makeCommand({ name }))

    expect(actorEntry(h).inventory[0]?.name).toBe(name)
  })
})
