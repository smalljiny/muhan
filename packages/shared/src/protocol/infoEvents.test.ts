import { describe, it, expect } from 'vitest'
import { infoObservedEventSchema, infoResultEventSchema } from './infoEvents.js'
import { serverEventSchema } from './events.js'
import {
  infoObservedEventSchema as reexportedObserved,
  infoResultEventSchema as reexported,
} from './index.js'

/**
 * 정보 명령 결과 이벤트(`info:result`) 계약 테스트(info-compare-status-time 스펙 §3.3, 계획 P2).
 *
 * compare는 strictObject 하나에 kind로 방어구·무기 모양을 가르고 refine으로 강제한다: armor면 perClass 키가
 * 없고, weapon이면 perClass 키가 있으며(객체 또는 null), perClass가 객체면 minLevel은 null이다.
 */
const PER_CLASS = { fighter: 27, assassinThief: 39, paladinRanger: 42, others: 48 }

const VALID: ReadonlyArray<Record<string, unknown>> = [
  { type: 'info:result', action: 'compare', item: '갑옷', kind: 'armor', minLevel: 30 },
  { type: 'info:result', action: 'compare', item: '갑옷', kind: 'armor', minLevel: null },
  {
    type: 'info:result',
    action: 'compare',
    item: '장검',
    kind: 'weapon',
    minLevel: 51,
    perClass: null,
  },
  {
    type: 'info:result',
    action: 'compare',
    item: '장검',
    kind: 'weapon',
    minLevel: null,
    perClass: PER_CLASS,
  },
  { type: 'info:result', action: 'status', name: '오크', cells: 0, tier: 'red' },
  { type: 'info:result', action: 'status', name: '오크', cells: 15, tier: 'cyan' },
  { type: 'info:result', action: 'time', gameHour: 0, realTimeMs: 1766188800000 },
  { type: 'info:result', action: 'time', gameHour: 23, realTimeMs: 1766188800000 },
]

const INVALID: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
  [
    'armor에 perClass 키가 있음',
    {
      type: 'info:result',
      action: 'compare',
      item: '갑옷',
      kind: 'armor',
      minLevel: 30,
      perClass: null,
    },
  ],
  [
    'weapon에 perClass 키가 없음',
    { type: 'info:result', action: 'compare', item: '장검', kind: 'weapon', minLevel: 51 },
  ],
  [
    'weapon perClass 객체 + minLevel 48',
    {
      type: 'info:result',
      action: 'compare',
      item: '장검',
      kind: 'weapon',
      minLevel: 48,
      perClass: PER_CLASS,
    },
  ],
  [
    '알 수 없는 kind',
    { type: 'info:result', action: 'compare', item: '물약', kind: 'potion', minLevel: null },
  ],
  [
    'compare item 빈 문자열',
    { type: 'info:result', action: 'compare', item: '', kind: 'armor', minLevel: null },
  ],
  [
    'perClass 필드 누락',
    {
      type: 'info:result',
      action: 'compare',
      item: '장검',
      kind: 'weapon',
      minLevel: null,
      perClass: { fighter: 27, assassinThief: 39, paladinRanger: 42 },
    },
  ],
  [
    'status cells 16',
    { type: 'info:result', action: 'status', name: '오크', cells: 16, tier: 'cyan' },
  ],
  [
    'status cells -1',
    { type: 'info:result', action: 'status', name: '오크', cells: -1, tier: 'red' },
  ],
  [
    'status tier blue',
    { type: 'info:result', action: 'status', name: '오크', cells: 3, tier: 'blue' },
  ],
  [
    'status name 빈 문자열',
    { type: 'info:result', action: 'status', name: '', cells: 3, tier: 'red' },
  ],
  ['time gameHour 24', { type: 'info:result', action: 'time', gameHour: 24, realTimeMs: 0 }],
  ['time realTimeMs -1', { type: 'info:result', action: 'time', gameHour: 1, realTimeMs: -1 }],
  ['알 수 없는 키', { type: 'info:result', action: 'time', gameHour: 1, realTimeMs: 0, extra: 1 }],
  ['kind 없는 look', { type: 'info:result', action: 'look', name: '오크' }],
  ['알 수 없는 action', { type: 'info:result', action: 'who', name: '오크' }],
]

describe('infoResultEventSchema', () => {
  it.each(VALID)('유효한 결과를 받는다: %o', (event) => {
    expect(infoResultEventSchema.safeParse(event).success).toBe(true)
  })

  it.each(INVALID)('%s → 거부한다', (_label, event) => {
    expect(infoResultEventSchema.safeParse(event).success).toBe(false)
  })
})

describe('serverEventSchema (info:result)', () => {
  it.each(VALID)('봉투 유니온이 info:result를 받는다: %o', (event) => {
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it.each(INVALID)('봉투 유니온도 %s를 거부한다', (_label, event) => {
    expect(serverEventSchema.safeParse(event).success).toBe(false)
  })

  it('protocol barrel이 같은 스키마를 재노출한다', () => {
    expect(reexported).toBe(infoResultEventSchema)
  })
})

const ROOM_CREATURE = { instanceId: 'm1', name: '노동자', level: 3, unkillable: false }

/**
 * 봐(look) 결과 계약(info-look-target 스펙 §3.3, 계획 P1). action 'look' 안에서 kind(room·item·creature)로
 * 다시 가르는 중첩 판별 유니온이다. creature는 refine 1개 — consider가 null인 것은 subject가 player일 때뿐이다.
 */
const ROOM_VIEW = {
  roomId: 1001,
  name: '광장',
  longDesc: '넓은 광장이다.',
  exits: ['북', '남'],
  exitPlaces: ['분수대', null],
  occupants: [{ characterId: 'c1', name: '홍길동' }],
  items: [{ instanceId: 'i1', name: '장검' }],
  creatures: [ROOM_CREATURE],
  trainingClass: null,
  services: [],
}

const LOOK_ITEM = {
  type: 'info:result',
  action: 'look',
  kind: 'item',
  name: '장검',
  description: '날이 선 장검이다.',
  goodGlow: false,
  evilGlow: false,
  contents: null,
  weaponClass: 'sharp',
  condition: null,
}

const LOOK_MONSTER = {
  type: 'info:result',
  action: 'look',
  kind: 'creature',
  subject: 'monster',
  name: '노동자',
  mirror: false,
  male: true,
  description: '억세보이는 노동자가 서있습니다.',
  glow: null,
  wound: 'light',
  angry: true,
  fighting: { you: true },
  consider: -4,
  equipment: [],
}

const LOOK_VALID: ReadonlyArray<Record<string, unknown>> = [
  { type: 'info:result', action: 'look', kind: 'room', view: ROOM_VIEW },
  {
    type: 'info:result',
    action: 'look',
    kind: 'room',
    view: {
      ...ROOM_VIEW,
      name: '',
      longDesc: '',
      exits: [],
      exitPlaces: [],
      occupants: [],
      items: [],
      creatures: [],
      trainingClass: null,
      services: [],
    },
  },
  { type: 'info:result', action: 'look', kind: 'room', view: { ...ROOM_VIEW, obscured: 'dark' } },
  { type: 'info:result', action: 'look', kind: 'room', view: { ...ROOM_VIEW, obscured: 'blind' } },
  {
    type: 'info:result',
    action: 'look',
    kind: 'room',
    view: { ...ROOM_VIEW, creatures: [{ ...ROOM_CREATURE, unkillable: true }] },
  },
  { type: 'info:result', action: 'look', kind: 'room', view: { ...ROOM_VIEW, trainingClass: 8 } },
  {
    type: 'info:result',
    action: 'look',
    kind: 'room',
    view: { ...ROOM_VIEW, services: ['shop', 'bank', 'post', 'board', 'pawn', 'repair'] },
  },
  LOOK_ITEM,
  {
    ...LOOK_ITEM,
    name: '보따리',
    description: '',
    goodGlow: true,
    evilGlow: true,
    contents: ['물약', '빵'],
    weaponClass: null,
    condition: 'worn',
  },
  { ...LOOK_ITEM, contents: [], weaponClass: 'missile', condition: 'broken' },
  LOOK_MONSTER,
  { ...LOOK_MONSTER, fighting: { name: '홍길동' }, glow: 'red', wound: null, consider: 4 },
  { ...LOOK_MONSTER, angry: false, fighting: null, wound: 'dying', consider: 0 },
  {
    ...LOOK_MONSTER,
    subject: 'self',
    name: '홍길동',
    mirror: true,
    description: '',
    glow: 'blue',
    wound: null,
    angry: false,
    fighting: null,
    consider: 0,
    equipment: [
      { slot: 0, name: '가죽모자' },
      { slot: 19, name: '반지' },
    ],
  },
  {
    ...LOOK_MONSTER,
    subject: 'player',
    name: '임꺽정',
    male: false,
    description: '',
    glow: 'blue',
    wound: 'light',
    angry: false,
    fighting: null,
    consider: null,
    equipment: [{ slot: 5, name: '장검' }],
  },
]

const LOOK_INVALID: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
  ['알 수 없는 kind', { type: 'info:result', action: 'look', kind: 'exit', view: ROOM_VIEW }],
  ['room view 누락', { type: 'info:result', action: 'look', kind: 'room' }],
  [
    'room view에 refresh',
    { type: 'info:result', action: 'look', kind: 'room', view: { ...ROOM_VIEW, refresh: true } },
  ],
  [
    'room view obscured light',
    {
      type: 'info:result',
      action: 'look',
      kind: 'room',
      view: { ...ROOM_VIEW, obscured: 'light' },
    },
  ],
  [
    'room view obscured 빈 문자열',
    { type: 'info:result', action: 'look', kind: 'room', view: { ...ROOM_VIEW, obscured: '' } },
  ],
  [
    'room view obscured 숫자',
    { type: 'info:result', action: 'look', kind: 'room', view: { ...ROOM_VIEW, obscured: 1 } },
  ],
  ...[['분수대'], ['분수대', null, null], [], undefined].map(
    (exitPlaces) =>
      [
        `room view exitPlaces ${JSON.stringify(exitPlaces)}`,
        { type: 'info:result', action: 'look', kind: 'room', view: { ...ROOM_VIEW, exitPlaces } },
      ] as const,
  ),
  ...[null, 'true', 1].map(
    (unkillable) =>
      [
        `room view 몬스터 unkillable ${JSON.stringify(unkillable)}`,
        {
          type: 'info:result',
          action: 'look',
          kind: 'room',
          view: { ...ROOM_VIEW, creatures: [{ ...ROOM_CREATURE, unkillable }] },
        },
      ] as const,
  ),
  [
    'room view 몬스터 unkillable 누락',
    {
      type: 'info:result',
      action: 'look',
      kind: 'room',
      view: { ...ROOM_VIEW, creatures: [{ instanceId: 'm1', name: '노동자', level: 3 }] },
    },
  ],
  ...[0, 9, 1.5, undefined].map(
    (trainingClass) =>
      [
        `room view trainingClass ${JSON.stringify(trainingClass)}`,
        {
          type: 'info:result',
          action: 'look',
          kind: 'room',
          view: { ...ROOM_VIEW, trainingClass },
        },
      ] as const,
  ),
  ...[['inn'], undefined].map(
    (services) =>
      [
        `room view services ${JSON.stringify(services)}`,
        { type: 'info:result', action: 'look', kind: 'room', view: { ...ROOM_VIEW, services } },
      ] as const,
  ),
  [
    'room에 item 필드',
    { type: 'info:result', action: 'look', kind: 'room', view: ROOM_VIEW, name: '광장' },
  ],
  ['item에 creature 필드', { ...LOOK_ITEM, subject: 'monster' }],
  ['item에 room 필드', { ...LOOK_ITEM, view: ROOM_VIEW }],
  ['item name 빈 문자열', { ...LOOK_ITEM, name: '' }],
  ['item weaponClass axe', { ...LOOK_ITEM, weaponClass: 'axe' }],
  ['item condition new', { ...LOOK_ITEM, condition: 'new' }],
  ['item goodGlow 누락', { ...LOOK_ITEM, goodGlow: undefined }],
  ['creature에 item 필드', { ...LOOK_MONSTER, weaponClass: null }],
  ['creature consider 5', { ...LOOK_MONSTER, consider: 5 }],
  ['creature consider -5', { ...LOOK_MONSTER, consider: -5 }],
  ['creature consider 1.5', { ...LOOK_MONSTER, consider: 1.5 }],
  ['player인데 consider 정수', { ...LOOK_MONSTER, subject: 'player', consider: 0 }],
  ['monster인데 consider null', { ...LOOK_MONSTER, consider: null }],
  ['self인데 consider null', { ...LOOK_MONSTER, subject: 'self', consider: null }],
  ['fighting you false', { ...LOOK_MONSTER, fighting: { you: false } }],
  ['fighting name 빈 문자열', { ...LOOK_MONSTER, fighting: { name: '' } }],
  ['equipment slot 20', { ...LOOK_MONSTER, equipment: [{ slot: 20, name: '반지' }] }],
  ['equipment slot -1', { ...LOOK_MONSTER, equipment: [{ slot: -1, name: '반지' }] }],
  ['wound fatal', { ...LOOK_MONSTER, wound: 'fatal' }],
  ['glow green', { ...LOOK_MONSTER, glow: 'green' }],
  ['subject npc', { ...LOOK_MONSTER, subject: 'npc' }],
  ['creature name 빈 문자열', { ...LOOK_MONSTER, name: '' }],
]

describe('infoResultEventSchema (look)', () => {
  it.each(LOOK_VALID)('유효한 봐 결과를 받는다: %o', (event) => {
    expect(infoResultEventSchema.safeParse(event).success).toBe(true)
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it.each(LOOK_INVALID)('%s → 거부한다', (_label, event) => {
    expect(infoResultEventSchema.safeParse(event).success).toBe(false)
    expect(serverEventSchema.safeParse(event).success).toBe(false)
  })
})

/**
 * 누구(who)·사용자검색(whois) 결과(info-who-list 스펙 §3.3). 서버는 정수 코드만 싣고 문구·열 배치는
 * 클라이언트가 그린다. familyId 0("패거리 없음")은 null로, 모르는 familyName도 null로 싣는다.
 */
const WHO_PLAYER = {
  name: 'Alice',
  marked: false,
  level: 7,
  class: 4,
  race: 1,
  familyId: 3,
  familyName: '낭인',
}
const WHOIS_BASE = {
  type: 'info:result',
  action: 'whois',
  name: 'Alice',
  level: 7,
  class: 4,
  race: 1,
  age: 18,
}

const WHO_VALID: ReadonlyArray<Record<string, unknown>> = [
  { type: 'info:result', action: 'who', layout: 'wide', players: [WHO_PLAYER] },
  { type: 'info:result', action: 'who', layout: 'compact', players: [WHO_PLAYER] },
  { type: 'info:result', action: 'who', layout: 'wide', players: [] },
  {
    type: 'info:result',
    action: 'who',
    layout: 'wide',
    players: [{ ...WHO_PLAYER, marked: true, familyId: null }],
  },
  { ...WHOIS_BASE, gender: 'male' },
  { ...WHOIS_BASE, gender: 'female' },
]

const WHO_INVALID: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
  [
    'who level 0',
    { type: 'info:result', action: 'who', layout: 'wide', players: [{ ...WHO_PLAYER, level: 0 }] },
  ],
  [
    'who familyId 0',
    {
      type: 'info:result',
      action: 'who',
      layout: 'wide',
      players: [{ ...WHO_PLAYER, familyId: 0 }],
    },
  ],
  ['who layout other', { type: 'info:result', action: 'who', layout: 'other', players: [] }],
  [
    'who 항목 추가 키',
    {
      type: 'info:result',
      action: 'who',
      layout: 'wide',
      players: [{ ...WHO_PLAYER, extra: 1 }],
    },
  ],
  ['whois gender other', { ...WHOIS_BASE, gender: 'other' }],
  ['whois 추가 키', { ...WHOIS_BASE, gender: 'male', extra: 1 }],
]

describe('infoResultEventSchema (who·whois)', () => {
  it.each(WHO_VALID)('유효한 결과를 받는다: %o', (event) => {
    expect(infoResultEventSchema.safeParse(event).success).toBe(true)
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it.each(WHO_INVALID)('%s → 거부한다', (_label, event) => {
    expect(infoResultEventSchema.safeParse(event).success).toBe(false)
    expect(serverEventSchema.safeParse(event).success).toBe(false)
  })
})

/**
 * 봐 관찰 통지(계획 P2) — mirror가 참이면 거울(target은 null), 거울이 아닌데 target이 null이면 대상 플레이어가
 * 수신자에게 투명해 "누군가"로 가린 것이다(원본 crt_str, misc.c:138-140).
 */
describe('infoObservedEventSchema', () => {
  it.each([
    { type: 'info:observed', actor: '홍길동', mirror: false, target: '노동자' },
    { type: 'info:observed', actor: '홍길동', mirror: true, target: null },
    { type: 'info:observed', actor: '홍길동', mirror: false, target: null },
  ])('유효한 관찰 통지를 받는다: %o', (event) => {
    expect(infoObservedEventSchema.safeParse(event).success).toBe(true)
    expect(serverEventSchema.parse(event)).toEqual(event)
  })

  it.each([
    ['빈 actor', { type: 'info:observed', actor: '', mirror: false, target: '노동자' }],
    ['빈 target', { type: 'info:observed', actor: '홍길동', mirror: false, target: '' }],
    ['target 누락', { type: 'info:observed', actor: '홍길동', mirror: false }],
    ['mirror 누락', { type: 'info:observed', actor: '홍길동', target: null }],
    [
      '거울인데 target 있음',
      { type: 'info:observed', actor: '홍길동', mirror: true, target: '노동자' },
    ],
    [
      '알 수 없는 키',
      { type: 'info:observed', actor: '홍길동', mirror: true, target: null, extra: 1 },
    ],
  ] as const)('%s → 거부한다', (_label, event) => {
    expect(infoObservedEventSchema.safeParse(event).success).toBe(false)
    expect(serverEventSchema.safeParse(event).success).toBe(false)
  })

  it('protocol barrel이 같은 스키마를 재노출한다', () => {
    expect(reexportedObserved).toBe(infoObservedEventSchema)
  })
})
