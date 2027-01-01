// 싸우는 동안의 버튼(fight-buttons 스펙 §3.1, fight-drink-button 스펙 §3.1). 기대값은 리터럴로 적는다.
import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { makeItemView } from '../test/inventoryFixtures.testutil.js'
import {
  makeCreatures,
  makeEmptyRoom,
  talkPartner,
  type CreatureSpec,
} from '../test/roomFixtures.testutil.js'
import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil.js'
import { FLAME, HEAL } from '../test/spellFixtures.testutil.js'
import type { CombatState } from '../transport/combatState.js'
import type { InventoryState } from '../transport/inventoryState.js'
import type { KnownSpells } from '../transport/knownSpellsState.js'
import type { RoomState } from '../transport/roomState.js'
import type { LoggedEvent } from '../transport/wsClient.js'
import { fightButtonsFor, fightKeyOf } from './fightButtons.js'
import { suggestionTargets } from './suggestionTargets.js'

type EventOf<T extends ServerEvent['type']> = Extract<ServerEvent, { type: T }>
type MeleeResult = EventOf<'skill:meleeResult'>
type TurnCooldownResult = EventOf<'skill:turnCooldownResult'>
type CastOf<O extends string> = Extract<EventOf<'magic:cast'>, { outcome: O }>

interface World {
  /** id는 차례대로 `m0`, `m1`이다. */
  readonly creatures?: readonly CreatureSpec[]
  readonly opponents?: readonly string[]
  readonly obscured?: RoomState['obscured']
  readonly spells?: KnownSpells | null
  readonly mana?: number | null
  /** 정하지 않으면 모르는 것(null)이다. */
  readonly inventory?: InventoryState | null
  /** 받은 차례다. 뒤의 것이 나중이다. */
  readonly events?: readonly ServerEvent[]
}

function logged(events: readonly ServerEvent[]): readonly LoggedEvent[] {
  return events.map((event, seq) => ({ seq, event }))
}

function roomOf({ creatures = ['해적', '들쥐'], obscured }: World): RoomState {
  return makeEmptyRoom({
    creatures: makeCreatures(creatures),
    ...(obscured === undefined ? {} : { obscured }),
  })
}

function buttons(world: World = {}): ReturnType<typeof fightButtonsFor> {
  const {
    opponents = ['m0', 'm1'],
    spells = [FLAME, HEAL],
    mana = 100,
    inventory = null,
    events = [],
  } = world
  return fightButtonsFor({
    combat: { fighting: true, opponentIds: [...opponents] },
    room: roomOf(world),
    knownSpells: spells,
    mana,
    inventory,
    events: logged(events),
  })
}

function attacked(targetInstanceId: string): ServerEvent {
  return { ...SERVER_EVENT_SAMPLES['combat:attacked'], targetInstanceId }
}

function melee(
  skill: MeleeResult['skill'],
  instanceId = 'm0',
  patch: Partial<MeleeResult> = {},
): ServerEvent {
  return {
    ...SERVER_EVENT_SAMPLES['skill:meleeResult'],
    skill,
    target: { kind: 'creature', instanceId, name: '해적' },
    ...patch,
  }
}

function meleePlayer(skill: MeleeResult['skill']): ServerEvent {
  return melee(skill, 'm0', { target: { kind: 'player', characterId: 'm1', name: '타이' } })
}

function turnCooldown(
  skill: TurnCooldownResult['skill'],
  instanceId = 'm0',
  patch: Partial<TurnCooldownResult> = {},
): ServerEvent {
  return {
    type: 'skill:turnCooldownResult',
    skill,
    target: { instanceId, name: '해적' },
    outcome: 'damaged',
    damage: 3,
    died: false,
    ...patch,
  }
}

function failedCast(): CastOf<'failed'> {
  return { type: 'magic:cast', outcome: 'failed', spellName: '화염' }
}

function hitCast(): CastOf<'hit'> {
  return {
    type: 'magic:cast',
    outcome: 'hit',
    spellName: '화염',
    targetName: '해적',
    damage: 12,
    killed: false,
    targetHealth: { cells: 8, tier: 'yellow' },
  }
}

const DEBUFFED_CAST: CastOf<'debuffed'> = {
  type: 'magic:cast',
  outcome: 'debuffed',
  spellName: '화염',
  targetName: '해적',
  effect: 'fear',
  resisted: true,
}

const potion = (id: string, patch: Partial<InventoryState[number]> = {}) =>
  makeItemView({ id, name: '푸른 회복수', useVerb: 'drink', ...patch })
const consumed = (itemName: string, action: 'drink' | 'read' = 'drink'): ServerEvent => ({
  type: 'item:consumed',
  action,
  itemName,
})
const DRANK = consumed('푸른 회복수')
const drinkOf = (objectId: string) => ({
  kind: 'drink',
  label: '푸른 회복수 마셔',
  name: '푸른 회복수',
  objectId,
})
const DRINK = drinkOf('p1')

const ATTACK = { kind: 'attack', label: '해적 공격', instanceId: 'm0' } as const
const ATTACK_SECOND = { kind: 'attack', label: '들쥐 공격', instanceId: 'm1' } as const
const KICK = { kind: 'skill', label: '해적 차기', verb: '차기', text: '해적 차기' } as const
const CAST = { kind: 'spell', label: '해적에게 화염', spell: '화염', instanceId: 'm0' } as const

describe('상대', () => {
  it('때린 것이 없으면 opponentIds의 차례에서 첫째다', () => {
    expect(buttons()).toStrictEqual([ATTACK])
    expect(buttons({ opponents: ['m1', 'm0'] })).toStrictEqual([ATTACK_SECOND])
  })

  it.each<[string, ServerEvent]>([
    ['공격', attacked('m1')],
    ['기습', melee('backstab', 'm1')],
    ['맹공', melee('bash', 'm1')],
    ['차기', melee('kick', 'm1')],
    ['혈도봉쇄', turnCooldown('magic_stop', 'm1')],
  ])('%s(으)로 마지막에 때린 것이 첫째보다 먼저다', (_name, event) => {
    expect(buttons({ events: [attacked('m0'), event] })[0]).toStrictEqual(ATTACK_SECOND)
  })

  it('때린 것이 후보에 없으면 더 앞에 때린 것이 아니라 첫 후보다', () => {
    const events = [attacked('m1'), attacked('죽은 것')]
    expect(buttons({ events })).toStrictEqual([ATTACK])
  })

  it('방에 있어도 나와 싸우지 않으면 때린 것을 고르지 않는다', () => {
    expect(buttons({ opponents: ['m0'], events: [attacked('m1')] })).toStrictEqual([ATTACK])
  })

  it('사람을 때린 기술은 건너뛰고 그 앞에 때린 몬스터를 고른다', () => {
    // 사람의 식별자는 둘째 몬스터와 같다. 그것으로 고르면 아래 줄이 들쥐가 된다.
    const events = [attacked('m1'), meleePlayer('backstab')]
    expect(buttons({ events })).toStrictEqual([ATTACK_SECOND])
    expect(buttons({ events: [meleePlayer('backstab')] })).toStrictEqual([ATTACK])
  })

  it('방에 없는 식별자와 이야기 상대는 건너뛴다', () => {
    const creatures = [talkPartner('계석치무'), '해적']
    const opponents = ['없는 것', 'm0', 'm1']
    const expected = [{ kind: 'attack', label: '해적 공격', instanceId: 'm1' }]
    expect(buttons({ creatures, opponents })).toStrictEqual(expected)
    expect(buttons({ creatures, opponents, events: [attacked('m0')] })).toStrictEqual(expected)
  })

  it.each<[string, World]>([
    ['상대의 목록이 빔', { opponents: [] }],
    ['상대가 모두 방에 없음', { opponents: ['없는 것'] }],
    ['가려진 방', { obscured: 'dark' }],
  ])('버튼이 없다: %s', (_name, world) => {
    expect(buttons({ ...world, events: [attacked('m0'), melee('kick')] })).toStrictEqual([])
  })

  it('방을 모르면 버튼이 없다', () => {
    expect(
      fightButtonsFor({
        combat: { fighting: true, opponentIds: ['m0'] },
        room: null,
        knownSpells: [FLAME],
        mana: 100,
        inventory: null,
        events: logged([attacked('m0')]),
      }),
    ).toStrictEqual([])
  })

  it.each<[string, CombatState | null]>([
    ['싸우지 않음', { fighting: false, opponentIds: [] }],
    // 상대가 남아 있어도 싸움 여부를 따른다.
    ['싸우지 않는데 상대가 있음', { fighting: false, opponentIds: ['m0'] }],
    ['모름', null],
  ])('이벤트를 훑지 않고 빈 배열이다: %s', (_name, combat) => {
    const events = new Proxy<readonly LoggedEvent[]>([], {
      get: () => {
        throw new Error('이벤트를 훑었다')
      },
    })
    expect(
      fightButtonsFor({
        combat,
        room: roomOf({}),
        knownSpells: [FLAME],
        mana: 100,
        // 마실 것이 있어도 싸우지 않으면 비어 있다.
        inventory: [potion('p1')],
        events,
      }),
    ).toStrictEqual([])
  })

  it('같은 이름의 둘째는 번호를 붙인다', () => {
    expect(buttons({ creatures: ['해적', '해적'], opponents: ['m1'] })).toStrictEqual([
      { kind: 'attack', label: '해적 2 공격', instanceId: 'm1' },
    ])
  })

  it('앞에 이야기 상대가 섞여도 번호가 추천의 이름 버튼과 같다', () => {
    const world = { creatures: [talkPartner('해적'), '해적'], opponents: ['m1'] }
    const names = suggestionTargets({ room: roomOf(world), inventory: null, selfCharacterId: null })
    expect(names[1]?.label).toBe('해적 2')
    expect(buttons(world)[0]?.label).toBe('해적 2 공격')
  })
})

describe('마지막에 쓴 기술', () => {
  it.each<[string, ServerEvent]>([
    ['교란', melee('circle')],
    ['차기', melee('kick')],
    ['혈도봉쇄', turnCooldown('magic_stop')],
    ['독살포', turnCooldown('poison_mon')],
    ['방혼술', turnCooldown('turn')],
    ['흡성대법', turnCooldown('absorb')],
  ])('%s', (verb, event) => {
    expect(buttons({ events: [event] })).toStrictEqual([
      ATTACK,
      { kind: 'skill', label: `해적 ${verb}`, verb, text: `해적 ${verb}` },
    ])
  })

  it('이름표는 이름 전체이고 글은 첫 단어와 번호다', () => {
    expect(
      buttons({
        creatures: [talkPartner('늙은 어부'), '늙은 해적'],
        opponents: ['m1'],
        events: [melee('kick', 'm1')],
      })[1],
    ).toStrictEqual({ kind: 'skill', label: '늙은 해적 차기', verb: '차기', text: '늙은 2 차기' })
  })

  it.each<[string, ServerEvent, string]>([
    ['차기', melee('kick', 'm0', { succeeded: false, damage: 0 }), '해적 차기'],
    ['방혼술', turnCooldown('turn', 'm0', { outcome: 'resisted', damage: 0 }), '해적 방혼술'],
  ])('빗나간 %s도 센다', (_name, event, label) => {
    expect(buttons({ events: [event] })[1]?.label).toBe(label)
  })

  it('다른 상대에게 쓴 것도 지금 상대에게 다시 쓴다', () => {
    expect(buttons({ events: [melee('kick', '죽은 것')] })).toStrictEqual([ATTACK, KICK])
    expect(buttons({ events: [meleePlayer('kick')] })).toStrictEqual([ATTACK, KICK])
  })

  // 이미 싸우는 몬스터에게는 서버가 늘 거부한다.
  it.each([
    ['기습', 'backstab'],
    ['맹공', 'bash'],
  ] as const)('싸움을 여는 %s은 세지 않고 그 앞의 것을 찾는다', (_name, skill) => {
    expect(buttons({ events: [melee('kick'), melee(skill)] })).toStrictEqual([ATTACK, KICK])
    expect(buttons({ events: [hitCast(), melee(skill)] })).toStrictEqual([ATTACK, CAST])
    expect(buttons({ events: [melee(skill)] })).toStrictEqual([ATTACK])
  })

  it('부를 수 없는 상대면 두지 않고 앞에 쓴 주문으로 대신하지 않는다', () => {
    expect(
      buttons({ creatures: ['30 백금 조각들'], events: [hitCast(), melee('kick')] }),
    ).toStrictEqual([{ kind: 'attack', label: '30 백금 조각들 공격', instanceId: 'm0' }])
  })
})

describe('마지막에 쓴 공격 주문', () => {
  it.each<[string, ServerEvent]>([
    ['hit', hitCast()],
    ['failed', failedCast()],
    ['debuffed', DEBUFFED_CAST],
  ])('%s', (_outcome, event) => {
    expect(buttons({ events: [event] })).toStrictEqual([ATTACK, CAST])
  })

  it('부를 수 없는 상대에게도 식별자로 건다', () => {
    expect(buttons({ creatures: ['30 백금 조각들'], events: [hitCast()] })[1]).toStrictEqual({
      kind: 'spell',
      label: '30 백금 조각들에게 화염',
      spell: '화염',
      instanceId: 'm0',
    })
  })

  it('주문은 상대를 고르는 데 쓰지 않고 고른 상대에게 건다', () => {
    expect(buttons({ events: [attacked('m1'), hitCast()] })).toStrictEqual([
      ATTACK_SECOND,
      { kind: 'spell', label: '들쥐에게 화염', spell: '화염', instanceId: 'm1' },
    ])
  })

  it('기술과 주문 가운데 나중에 쓴 하나만 둔다', () => {
    expect(buttons({ events: [melee('kick'), hitCast()] })).toStrictEqual([ATTACK, CAST])
    expect(buttons({ events: [hitCast(), melee('kick')] })).toStrictEqual([ATTACK, KICK])
    expect(buttons({ events: [melee('kick'), hitCast(), attacked('m0')] })).toStrictEqual([
      ATTACK,
      CAST,
    ])
  })

  // 결과의 종류를 볼 때는 주문이 공격 주문이어야 다른 까닭으로 빠지지 않는다.
  it.each<[string, ServerEvent, KnownSpells | null]>([
    ['아이템으로 건 hit', { ...hitCast(), delivery: 'wand' }, [FLAME]],
    ['아이템으로 건 failed', { ...failedCast(), delivery: 'wand' }, [FLAME]],
    ['아이템으로 건 debuffed', { ...DEBUFFED_CAST, delivery: 'wand' }, [FLAME]],
    [
      'self',
      { type: 'magic:cast', outcome: 'self', spellName: '화염', damage: 3, clampedToOne: false },
      [FLAME],
    ],
    [
      'restored',
      {
        type: 'magic:cast',
        outcome: 'restored',
        spellName: '화염',
        target: { kind: 'self' },
        effect: { kind: 'fullHeal' },
      },
      [FLAME],
    ],
    [
      'buffed',
      {
        type: 'magic:cast',
        outcome: 'buffed',
        spellName: '화염',
        target: { kind: 'self' },
        effect: 'bless',
        extended: false,
      },
      [FLAME],
    ],
    ['mage-only', { type: 'magic:cast', outcome: 'mage-only', spellName: '화염' }, [FLAME]],
    ['배우지 않은 주문', failedCast(), [HEAL]],
    ['공격이 아닌 주문', failedCast(), [{ ...FLAME, group: 'aid' }]],
    ['몬스터에게 걸 수 없는 주문', failedCast(), [{ ...FLAME, targets: ['self', 'player'] }]],
    ['배운 주문을 모름', failedCast(), null],
  ])('세지 않고 그 앞의 것을 찾는다: %s', (_name, event, spells) => {
    expect(buttons({ spells, events: [melee('kick'), event] })).toStrictEqual([ATTACK, KICK])
    expect(buttons({ spells, events: [event] })).toStrictEqual([ATTACK])
  })

  it('도력이 모자라면 두지 않고 앞에 쓴 기술로 대신하지 않는다', () => {
    expect(buttons({ mana: 4, events: [melee('kick'), hitCast()] })).toStrictEqual([ATTACK])
    expect(buttons({ mana: 0, events: [hitCast()] })).toStrictEqual([ATTACK])
  })

  it.each([5, null])('도력이 %s이면 둔다', (mana) => {
    expect(buttons({ mana, events: [hitCast()] })).toStrictEqual([ATTACK, CAST])
  })
})

describe('남이 한 일', () => {
  const target = { instanceId: 'm1', name: '들쥐' }
  it.each<ServerEvent>([
    { ...SERVER_EVENT_SAMPLES['combat:observed'], targetInstanceId: 'm1' },
    {
      ...SERVER_EVENT_SAMPLES['skill:meleeObserved'],
      skill: 'circle',
      target: { kind: 'creature', ...target },
    },
    { ...SERVER_EVENT_SAMPLES['skill:turnCooldownObserved'], target },
  ])('상대에도 마지막에 쓴 기술에도 세지 않는다: $type', (event) => {
    expect(buttons({ events: [melee('kick'), event] })).toStrictEqual([ATTACK, KICK])
  })
})

describe('게임에 들어온 때', () => {
  it.each(['session:entered', 'session:resumed'] as const)('%s 앞의 것은 쓰지 않는다', (type) => {
    const entry: ServerEvent = { type, characterId: 'c1' }
    expect(buttons({ events: [attacked('m1'), hitCast(), entry] })).toStrictEqual([ATTACK])
    expect(buttons({ events: [melee('kick', 'm1'), entry] })).toStrictEqual([ATTACK])
    expect(buttons({ events: [hitCast(), entry, attacked('m1'), melee('kick')] })).toStrictEqual([
      ATTACK,
      KICK,
    ])
  })
})

// 버튼이 없다고 보는 줄은 구현 전에도 통과하는 회귀 시험이다. 다른 까닭으로 없는 것이 아님을, 조건 하나만 다른 때에
// 버튼이 있는 것으로 함께 본다.
describe('마지막에 마신 약', () => {
  const inventory = [potion('p1')]

  it.each<[string, readonly ServerEvent[], readonly unknown[]]>([
    ['공격', [], [ATTACK]],
    ['기술', [melee('kick')], [ATTACK, KICK]],
    ['주문', [hitCast()], [ATTACK, CAST]],
  ])('%s 뒤에 있다', (_name, events, before) => {
    expect(buttons({ inventory, events: [DRANK, ...events] })).toStrictEqual([...before, DRINK])
    expect(buttons({ inventory, events: [...events, DRANK] })).toStrictEqual([...before, DRINK])
  })

  it.each<[string, Parameters<typeof potion>[1]]>([
    ['착용한 것', { equipped: true }],
    ['읽는 것', { useVerb: 'read' }],
    ['쓸 수 없는 것', { useVerb: undefined }],
    ['이름의 앞부분만 같은 것', { name: '푸른 회복수 조각' }],
    ['이름이 앞부분인 것', { name: '푸른' }],
  ])('%s은 건너뛰고 첫째를 고른다', (_name, patch) => {
    const skipped = potion('p0', patch)
    const events = [DRANK]
    const found = buttons({ inventory: [skipped, potion('p1'), potion('p2')], events })
    expect(found).toStrictEqual([ATTACK, DRINK])
    expect(buttons({ inventory: [skipped], events })).toStrictEqual([ATTACK])
  })

  it('첫 병이 없어지면 둘째 병이고 키는 그대로다', () => {
    const last = (items: InventoryState) => buttons({ inventory: items, events: [DRANK] }).at(-1)
    const [first, second] = [last([potion('p1'), potion('p2')]), last([potion('p2')])]
    expect(first).toStrictEqual(DRINK)
    expect(second).toStrictEqual(drinkOf('p2'))
    if (first === undefined || second === undefined) throw new Error('버튼이 없다')
    expect(fightKeyOf(second)).toBe(fightKeyOf(first))
  })

  it('읽은 것은 세지 않고 그 앞에 마신 것을 찾는다', () => {
    // 읽은 것과 이름이 같은 마실 것도 있어, 읽은 것을 세면 그것이 나온다.
    const items = [potion('p0', { name: '귀환서' }), potion('p1')]
    const read = consumed('귀환서', 'read')
    expect(buttons({ inventory: items, events: [DRANK, read] })).toStrictEqual([ATTACK, DRINK])
    expect(buttons({ inventory: items, events: [read] })).toStrictEqual([ATTACK])
  })

  it('나중에 마신 것이 없으면, 그 앞에 마신 것이 있어도 두지 않는다', () => {
    const other = consumed('환단')
    expect(buttons({ inventory, events: [other, DRANK] })).toStrictEqual([ATTACK, DRINK])
    expect(buttons({ inventory, events: [DRANK, other] })).toStrictEqual([ATTACK])
  })

  it('남이 마신 것은 세지 않는다', () => {
    const items = [potion('p0', { name: '환단' }), potion('p1')]
    const observed: ServerEvent = {
      ...SERVER_EVENT_SAMPLES['item:observed'],
      action: 'drink',
      itemNames: ['환단'],
    }
    expect(buttons({ inventory: items, events: [DRANK, observed] })).toStrictEqual([ATTACK, DRINK])
    expect(buttons({ inventory: items, events: [observed] })).toStrictEqual([ATTACK])
  })

  it.each(['session:entered', 'session:resumed'] as const)('%s 앞의 것은 쓰지 않는다', (type) => {
    const entry: ServerEvent = { type, characterId: 'c1' }
    expect(buttons({ inventory, events: [entry, DRANK] })).toStrictEqual([ATTACK, DRINK])
    expect(buttons({ inventory, events: [DRANK, entry] })).toStrictEqual([ATTACK])
  })

  it('소지품을 모르거나 마신 적이 없으면 두지 않는다', () => {
    expect(buttons({ inventory, events: [DRANK] })).toStrictEqual([ATTACK, DRINK])
    expect(buttons({ inventory: null, events: [DRANK] })).toStrictEqual([ATTACK])
    expect(buttons({ inventory })).toStrictEqual([ATTACK])
  })

  it.each<[string, World]>([
    ['상대의 목록이 빔', { opponents: [] }],
    ['상대가 모두 방에 없음', { opponents: ['없는 것'] }],
    ['가려진 방', { obscured: 'dark' }],
  ])('보이는 상대가 없어도 하나만 있다: %s', (_name, world) => {
    const events = [attacked('m0'), melee('kick'), DRANK]
    expect(buttons({ ...world, inventory, events })).toStrictEqual([DRINK])
  })

  it('방을 몰라도 하나만 있다', () => {
    expect(
      fightButtonsFor({
        combat: { fighting: true, opponentIds: ['m0'] },
        room: null,
        knownSpells: [FLAME],
        mana: 100,
        inventory,
        events: logged([attacked('m0'), DRANK]),
      }),
    ).toStrictEqual([DRINK])
  })
})
