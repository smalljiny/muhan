import { describe, expect, it } from 'vitest'
import {
  serverEventSchema,
  type ServerEvent,
  type TalkActorAction,
  type TalkSeenAction,
} from 'shared/protocol'

import { SERVER_EVENT_SAMPLES, SERVER_EVENT_TYPES } from '../test/serverEventSamples.testutil'
import { isCombatLogEvent } from './combatLogFilter'
import { isEmphasized, LOG_GROUP, logCategoryOf } from './logCategory'
import { CHAT_STREAM_CHANNELS, streamChannelOf } from './streamChannel'

type EventOf<T extends ServerEvent['type']> = Extract<ServerEvent, { type: T }>
type Case = readonly [name: string, event: ServerEvent]

const SELF = 'c1'
const S = SERVER_EVENT_SAMPLES
const ME = { characterId: SELF, name: '용사' }
const OTHER = { characterId: 'c2', name: '나래' }

const labelOf = (event: ServerEvent, self: string | null = SELF): string => {
  expect(serverEventSchema.safeParse(event).success).toBe(true)
  return logCategoryOf(event, self).label
}

const round = (overrides: Partial<EventOf<'combat:round'>>): ServerEvent => ({
  ...S['combat:round'],
  ...overrides,
})
const STRIKE = { hit: true, damage: 3, critical: false, fumble: false }
/** 반격에만 대상의 체력 막대가 있다. */
const COUNTER = { ...STRIKE, targetHealth: { cells: 8, tier: 'yellow' } } as const
const RECEIVED = { kind: 'melee', ...STRIKE, expDrained: null } as const

const restored = (effect: EventOf<'magic:received'>['effect']): ServerEvent => ({
  type: 'magic:cast',
  outcome: 'restored',
  spellName: '주문',
  target: { kind: 'self' },
  effect,
})
const received = (effect: EventOf<'magic:received'>['effect']): ServerEvent => ({
  ...S['magic:received'],
  effect,
})
const HIT = {
  type: 'magic:cast',
  outcome: 'hit',
  spellName: '화염',
  targetName: '들쥐',
  damage: 5,
  killed: false,
  targetHealth: { cells: 8, tier: 'yellow' },
} as const

describe('물건 숨기기의 분류', () => {
  it.each([
    ['world:itemHid', 'world:hid'],
    ['world:itemHideObserved', 'world:hideObserved'],
  ] as const)('%s의 분류가 %s와 같고 전투 줄이 아니다', (type, selfHideType) => {
    expect(LOG_GROUP[type]).toBe(LOG_GROUP[selfHideType])
    expect(logCategoryOf(S[type], SELF)).toEqual(logCategoryOf(S[selfHideType], SELF))
    expect(isEmphasized(S[type], logCategoryOf(S[type], SELF))).toBe(false)
    expect(isCombatLogEvent(S[type])).toBe(false)
  })
})

describe('LOG_GROUP', () => {
  it.each(SERVER_EVENT_TYPES)('%s의 표지가 채팅·전투 판정과 맞는다', (type) => {
    const event = S[type]
    expect(LOG_GROUP[type] === 'chat').toBe(streamChannelOf(event) !== 'game')
    expect(LOG_GROUP[type] === 'combat').toBe(isCombatLogEvent(event))
  })

  it.each(SERVER_EVENT_TYPES)('%s의 탭이 표지와 맞는다', (type) => {
    const group = LOG_GROUP[type]
    const expected = group === 'chat' || group === 'combat' ? group : 'all'
    expect(logCategoryOf(S[type], SELF).tab).toBe(expected)
  })
})

describe('logCategoryOf 채팅', () => {
  it.each<[string, string, ServerEvent]>([
    ['말', 'say', { ...S['chat:said'], channel: 'say' }],
    ['표현', 'chat', { ...S['chat:said'], channel: 'pose' }],
    ['외침', 'chat', { ...S['chat:said'], channel: 'yell' }],
    ['잡담', 'chat', { ...S['chat:said'], channel: 'broadcast' }],
    ['환호', 'chat', { ...S['chat:said'], channel: 'cheer' }],
    ['외침', 'chat', S['chat:yellEchoed']],
    ['감정표현', 'chat', S['chat:acted']],
    ['이야기', 'tell', S['chat:told']],
    ['이야기', 'tell', S['chat:tellSent']],
    ['그룹말', 'chat', S['group:said']],
    ['패거리말', 'chat', S['family:said']],
    ['사랑말', 'chat', S['marriage:said']],
    ['공지', 'chat', S['chat:notice']],
  ])('%s 줄은 대화 탭이고 색은 %s다', (label, tone, event) => {
    expect(logCategoryOf(event, SELF)).toEqual({ label, tab: 'chat', tone })
    expect(CHAT_STREAM_CHANNELS.map((channel) => channel.label)).toContain(label)
  })
})

describe('logCategoryOf 처치', () => {
  const DIED = { died: true }
  it.each<Case>([
    ['내 공격', { ...S['combat:attacked'], ...DIED }],
    ['남의 공격', { ...S['combat:observed'], ...DIED }],
    ['내 사람 공격', { ...S['combat:pvpAttacked'], ...DIED }],
    ['남의 사람 공격', { ...S['combat:pvpObserved'], ...DIED }],
    ['반격', round({ counter: COUNTER, monsterDied: true })],
    ['맞고 나서 반격', round({ received: RECEIVED, counter: COUNTER, monsterDied: true })],
    ['함께 죽음', round({ received: RECEIVED, monsterDied: true, youDied: true })],
    ['내 기술', { ...S['skill:meleeResult'], ...DIED }],
    ['남의 기술', { ...S['skill:meleeObserved'], skill: 'bash', ...DIED }],
    ['내 대기 공유 기술', S['skill:turnCooldownResult']],
    [
      '남의 대기 공유 기술',
      { ...S['skill:turnCooldownObserved'], outcome: 'damaged', damage: 9, ...DIED },
    ],
    ['내 주문', { ...HIT, killed: true }],
    [
      '남의 주문',
      { ...S['magic:observed'], target: { kind: 'creature', name: '들쥐' }, killed: true },
    ],
    ['남의 사람 대상 주문', { ...S['magic:pvpObserved'], ...DIED }],
  ])('%s', (_name, event) => {
    expect(labelOf(event)).toBe('처치')
    expect(logCategoryOf(event, SELF)).toMatchObject({ tab: 'combat', tone: 'kill' })
  })
})

describe('logCategoryOf 피격', () => {
  it.each<Case>([
    ['몬스터의 공격', round({ received: RECEIVED })],
    ['몬스터의 빗나간 공격', round({ received: { ...RECEIVED, hit: false, damage: 0 } })],
    ['몬스터의 주문', round({ received: { kind: 'cast', damage: 4 } })],
    ['맞고 되받아침', round({ received: RECEIVED, counter: COUNTER })],
    ['맞고 죽음', round({ received: RECEIVED, youDied: true })],
    ['선공', { ...S['combat:aggro'], target: ME }],
    ['사람의 공격', S['combat:pvpReceived']],
    ['사람의 공격에 죽음', { ...S['combat:pvpReceived'], died: true }],
    ['사람의 기술', S['skill:meleeReceived']],
    ['사람의 기술에 죽음', { ...S['skill:meleeReceived'], died: true }],
    ['사람의 공격 주문', S['magic:pvpReceived']],
    ['사람의 공격 주문에 죽음', { ...S['magic:pvpReceived'], died: true }],
    ['사람의 디버프', S['magic:debuffReceived']],
  ])('%s', (_name, event) => {
    expect(labelOf(event)).toBe('피격')
    expect(logCategoryOf(event, SELF)).toMatchObject({ tab: 'combat', tone: 'hurt' })
  })
})

describe('logCategoryOf 회복', () => {
  it.each<Case>([
    ['내가 건 heal', restored({ kind: 'heal', amount: 10 })],
    ['내가 건 fullHeal', restored({ kind: 'fullHeal' })],
    ['내가 건 restore', restored({ kind: 'restore', amount: 5, manaRestored: true })],
    ['받은 heal', received({ kind: 'heal', amount: 10 })],
    ['받은 fullHeal', received({ kind: 'fullHeal' })],
    ['받은 restore', received({ kind: 'restore', amount: 5, manaRestored: false })],
  ])('%s', (_name, event) => {
    expect(labelOf(event)).toBe('회복')
    expect(logCategoryOf(event, SELF)).toMatchObject({ tab: 'combat', tone: 'heal' })
  })
})

describe('logCategoryOf 주문', () => {
  it.each<Case>([
    ['죽이지 못한 공격 주문', HIT],
    [
      '나에게 건 공격 주문',
      { type: 'magic:cast', outcome: 'self', spellName: '화염', damage: 5, clampedToOne: false },
    ],
    ['실패한 주문', S['magic:cast']],
    ['해독', restored({ kind: 'cure', status: 'poison' })],
    ['저주 해제', restored({ kind: 'uncurse' })],
    ['순간이동', restored({ kind: 'teleport', resisted: false })],
    ['받은 해독', received({ kind: 'cure', status: 'blind' })],
    ['남의 주문', S['magic:observed']],
    ['남의 사람 대상 주문', { ...S['magic:pvpObserved'], died: false }],
    ['남의 디버프', S['magic:debuffObserved']],
    ['받은 버프', S['magic:buffReceived']],
    ['남의 버프', S['magic:buffObserved']],
  ])('%s', (_name, event) => {
    expect(labelOf(event)).toBe('주문')
    expect(logCategoryOf(event, SELF)).toMatchObject({ tab: 'combat', tone: 'magic' })
  })
})

describe('logCategoryOf 공격', () => {
  it.each<Case>([
    ['내 공격', S['combat:attacked']],
    ['남의 공격', S['combat:observed']],
    ['반격만 있는 라운드', round({ counter: COUNTER })],
    ['남을 노린 선공', { ...S['combat:aggro'], target: OTHER }],
    ['남이 당한 경험치 흡수', S['combat:drainObserved']],
    ['도망', S['combat:flee']],
    ['내 무기 떨굼', S['combat:weaponDropped']],
    ['잠력격발', S['combat:upDmgResult']],
    ['자기 강화 기술', S['skill:selfBuffResult']],
    ['기술 결과', S['skill:meleeResult']],
    ['투명 해제', S['world:unveiled']],
  ])('%s', (_name, event) => {
    expect(labelOf(event)).toBe('공격')
    expect(logCategoryOf(event, SELF)).toMatchObject({ tab: 'combat', tone: 'attack' })
  })

  it('내 id를 모르면 선공은 공격이다', () => {
    expect(labelOf({ ...S['combat:aggro'], target: ME }, null)).toBe('공격')
  })
})

// 몬스터 대화의 행동(talk-combat-log 스펙 §3.1). 이벤트 타입이 아니라 action이 분류를 정한다.
describe('logCategoryOf 대화의 행동', () => {
  type RepliedResult = Extract<TalkActorAction, { kind: 'cast' }>['result']
  type ObservedResult = Extract<TalkSeenAction, { kind: 'cast' }>['result']

  const replied = (action: TalkActorAction): ServerEvent => ({ ...S['talk:replied'], action })
  const observed = (action: TalkSeenAction): ServerEvent => ({ ...S['talk:observed'], action })
  const repliedCast = (result: RepliedResult): ServerEvent =>
    replied({ kind: 'cast', spellName: '주문', result })
  const observedCast = (result: ObservedResult): ServerEvent =>
    observed({ kind: 'cast', spellName: '주문', result })
  const support = (effect: EventOf<'magic:received'>['effect']): ServerEvent =>
    repliedCast({ kind: 'support', effect })

  const KILL = { label: '처치', tab: 'combat', tone: 'kill' }
  const HURT = { label: '피격', tab: 'combat', tone: 'hurt' }
  const HEAL = { label: '회복', tab: 'combat', tone: 'heal' }
  const MAGIC = { label: '주문', tab: 'combat', tone: 'magic' }
  const ATTACK = { label: '공격', tab: 'combat', tone: 'attack' }
  const NOTICE = { label: '알림', tab: 'all', tone: 'notice' }

  const DEAD_SELF = repliedCast({ kind: 'offensive', damage: 9, died: true })
  const DEAD_OTHER = observedCast({ kind: 'offensive', died: true })

  it.each<[string, ServerEvent, typeof KILL]>([
    ['공격', replied({ kind: 'attack' }), HURT],
    ['공격 주문', repliedCast({ kind: 'offensive', damage: 9, died: false }), HURT],
    ['공격 주문에 죽음', DEAD_SELF, HURT],
    ['디버프', repliedCast({ kind: 'debuff', effect: 'fear' }), HURT],
    ['heal', support({ kind: 'heal', amount: 10 }), HEAL],
    ['fullHeal', support({ kind: 'fullHeal' }), HEAL],
    ['restore', support({ kind: 'restore', amount: 5, manaRestored: true }), HEAL],
    ['해독', support({ kind: 'cure', status: 'poison' }), MAGIC],
    ['저주 해제', support({ kind: 'uncurse' }), MAGIC],
    ['순간이동', support({ kind: 'teleport', resisted: false }), MAGIC],
    ['버프', repliedCast({ kind: 'buff', effect: 'bless' }), MAGIC],
    ['발광', repliedCast({ kind: 'light' }), MAGIC],
    ['주문 거절', replied({ kind: 'castRefused' }), NOTICE],
    ['주문 사과', replied({ kind: 'castApology' }), NOTICE],
    ['감정표현', replied({ kind: 'social', verb: '미소', perspective: 'target' }), NOTICE],
    ['주기', replied({ kind: 'given', itemName: '단검' }), NOTICE],
    ['주기 거부', replied({ kind: 'giveRefused', reason: 'full' }), NOTICE],
    ['행동 없음', S['talk:replied'], NOTICE],
    ['무응답', { ...S['talk:replied'], reply: { kind: 'silent' } }, NOTICE],
  ])('본인: %s', (_name, event, expected) => {
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(logCategoryOf(event, SELF)).toEqual(expected)
  })

  it.each<[string, ServerEvent, typeof KILL]>([
    ['공격', observed({ kind: 'attack' }), ATTACK],
    ['공격 주문', observedCast({ kind: 'offensive', died: false }), MAGIC],
    ['공격 주문에 죽음', DEAD_OTHER, KILL],
    ['디버프', observedCast({ kind: 'debuff', effect: 'fear' }), MAGIC],
    ['지원', observedCast({ kind: 'support' }), MAGIC],
    ['버프', observedCast({ kind: 'buff', effect: 'bless' }), MAGIC],
    ['발광', observedCast({ kind: 'light' }), MAGIC],
    ['감정표현', observed({ kind: 'social', verb: '미소', targeted: true }), NOTICE],
    ['주기', observed({ kind: 'given', itemName: '단검' }), NOTICE],
    ['행동 없음', S['talk:observed'], NOTICE],
  ])('다른 사람: %s', (_name, event, expected) => {
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(logCategoryOf(event, SELF)).toEqual(expected)
  })

  it('공격 주문에 죽은 줄은 다른 사람에게만 굵다', () => {
    expect(isEmphasized(DEAD_OTHER, logCategoryOf(DEAD_OTHER, SELF))).toBe(true)
    expect(isEmphasized(DEAD_SELF, logCategoryOf(DEAD_SELF, SELF))).toBe(false)
  })
})

describe('logCategoryOf 그 밖', () => {
  const MOVE_TYPES = [
    'world:room',
    'world:presence',
    'world:wandered',
    'world:recalled',
    'world:recallObserved',
  ]
  const ITEM_PREFIX = /^(item|inventory|shop|bank|merchant|forge):/
  const OTHER_TYPES = SERVER_EVENT_TYPES.filter(
    (type) => streamChannelOf(S[type]) === 'game' && !isCombatLogEvent(S[type]),
  )

  it.each(OTHER_TYPES)('%s', (type) => {
    const expected = MOVE_TYPES.includes(type)
      ? { label: '이동', tab: 'all', tone: 'move' }
      : ITEM_PREFIX.test(type)
        ? { label: '물건', tab: 'all', tone: 'item' }
        : { label: '알림', tab: 'all', tone: 'notice' }
    expect(logCategoryOf(S[type], SELF)).toEqual(expected)
  })
})

describe('isEmphasized', () => {
  const emphasized = (event: ServerEvent): boolean =>
    isEmphasized(event, logCategoryOf(event, SELF))

  it.each<Case>([
    ['처치', { ...S['combat:attacked'], died: true }],
    ['내 치명타', { ...S['combat:attacked'], critical: true }],
    ['남의 치명타', { ...S['combat:observed'], critical: true }],
    ['반격의 치명타', round({ counter: { ...COUNTER, critical: true } })],
    ['사람에게 낸 치명타', { ...S['combat:pvpAttacked'], critical: true }],
  ])('%s는 굵다', (_name, event) => {
    expect(emphasized(event)).toBe(true)
  })

  it.each<Case>([
    ['보통 공격', S['combat:attacked']],
    ['치명타로 맞은 줄', { ...S['combat:pvpReceived'], critical: true }],
    ['기술', S['skill:meleeResult']],
    ['말', S['chat:said']],
    ['알림', S['error']],
  ])('%s는 굵지 않다', (_name, event) => {
    expect(emphasized(event)).toBe(false)
  })
})
