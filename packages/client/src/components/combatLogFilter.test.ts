import { describe, expect, it } from 'vitest'
import { serverEventSchema, type ServerEvent } from 'shared/protocol'

import { makeRoom, roomEvent } from '../test/roomFixtures.testutil'
import { makeStats, statsEvent } from '../test/statsFixtures.testutil'
import { isCombatLogEvent } from './combatLogFilter'

type EventType = ServerEvent['type']

// 기대표 — Record<ServerEvent['type'], boolean>이라 shared 프로토콜에 이벤트 타입이 추가되면 분류하지 않은
// 키가 컴파일 오류로 드러난다. 전투 로그 대상은 전투·주문 15타입뿐이다(스펙 G5, combat:flee·잠력격발 3종,
// #229 버프 통지 2종·투명 해제 포함).
const EXPECTED: Readonly<Record<EventType, boolean>> = {
  'combat:attacked': true,
  'combat:round': true,
  'combat:observed': true,
  'combat:aggro': true,
  'combat:flee': true,
  'combat:upDmgResult': true,
  'combat:upDmgObserved': true,
  'combat:upDmgExpired': true,
  'magic:cast': true,
  'magic:received': true,
  'magic:observed': true,
  'magic:debuffObserved': true,
  'magic:buffReceived': true,
  'magic:buffObserved': true,
  'world:unveiled': true,
  'system:hello': false,
  'system:reload': false,
  'debug:echo:result': false,
  error: false,
  'session:prompt': false,
  'session:characterList': false,
  'session:entered': false,
  'session:resumed': false,
  'world:room': false,
  'world:presence': false,
  'world:hid': false,
  'world:hideObserved': false,
  'world:doorResult': false,
  'world:doorObserved': false,
  'shop:list': false,
  'shop:result': false,
  'shop:observed': false,
  'world:stealthFailed': false,
  'chat:said': false,
  'progress:trained': false,
  'progress:studied': false,
  'progress:taught': false,
  'progress:learned': false,
  'progress:teachObserved': false,
  'item:gotGold': false,
  'item:observed': false,
  'item:got': false,
  'inventory:snapshot': false,
  'inventory:added': false,
  'inventory:removed': false,
  'item:dropped': false,
  'item:droppedGold': false,
  'item:put': false,
  'item:taken': false,
  'item:gotAll': false,
  'inventory:updated': false,
  'item:equipped': false,
  'item:unequipped': false,
  'item:burned': false,
  'item:bounced': false,
  'item:consumed': false,
  'character:stats': false,
  'character:options': false,
  'character:optionCleared': false,
}

// 타입별 와이어 이벤트 표본 — 매핑 타입이라 모든 타입을 빠짐없이, 해당 타입의 정확한 형태로 채워야 한다.
const FIXTURES: { readonly [K in EventType]: Extract<ServerEvent, { type: K }> } = {
  'combat:attacked': {
    type: 'combat:attacked',
    targetInstanceId: 'm1',
    targetName: '들쥐',
    hit: true,
    damage: 5,
    critical: false,
    fumble: false,
    died: false,
    attacks: [],
  },
  'combat:round': {
    type: 'combat:round',
    creatureInstanceId: 'm1',
    creatureName: '고블린',
    received: null,
    counter: null,
    monsterDied: false,
    youDied: false,
  },
  'combat:observed': {
    type: 'combat:observed',
    attacker: { characterId: 'c2', name: '개발전사' },
    targetInstanceId: 'm1',
    targetName: '들쥐',
    hit: false,
    damage: 0,
    critical: false,
    died: false,
    attacks: [],
  },
  'combat:aggro': {
    type: 'combat:aggro',
    creature: { instanceId: 'm1', name: '들쥐' },
    target: { characterId: 'c1', name: '개발전사' },
  },
  'combat:flee': { type: 'combat:flee', outcome: { kind: 'failed' }, expLost: 0 },
  'combat:upDmgResult': { type: 'combat:upDmgResult', succeeded: true },
  'combat:upDmgObserved': {
    type: 'combat:upDmgObserved',
    actor: { characterId: 'c2', name: '개발전사' },
    succeeded: false,
  },
  'combat:upDmgExpired': { type: 'combat:upDmgExpired' },
  'magic:cast': { type: 'magic:cast', outcome: 'failed', spellName: '화염' },
  'magic:received': {
    type: 'magic:received',
    actor: { characterId: 'c2', name: '무한도사' },
    spellName: '회복',
    effect: { kind: 'fullHeal' },
  },
  'magic:observed': {
    type: 'magic:observed',
    actor: { characterId: 'c2', name: '무한도사' },
    spellName: '화염',
    target: { kind: 'self' },
  },
  'magic:debuffObserved': {
    type: 'magic:debuffObserved',
    actor: { characterId: 'c2', name: '무한도사' },
    spellName: '공포',
    effect: 'fear',
    targetName: '도깨비',
    resisted: false,
  },
  'magic:buffReceived': {
    type: 'magic:buffReceived',
    actor: null,
    spellName: '수호진',
    effect: 'protection',
  },
  'magic:buffObserved': {
    type: 'magic:buffObserved',
    actor: { characterId: 'c2', name: '무한도사' },
    spellName: '발광',
    effect: 'light',
    target: { kind: 'self' },
  },
  'world:unveiled': {
    type: 'world:unveiled',
    actor: { characterId: 'c2', name: '무한도사' },
    cause: 'attack',
  },
  'system:hello': { type: 'system:hello', protocolVersion: 17 },
  'system:reload': { type: 'system:reload', reason: '월드 리로드' },
  'debug:echo:result': { type: 'debug:echo:result', text: 'pong' },
  error: { type: 'error', code: 'rule_rejected', message: '거부' },
  'session:prompt': { type: 'session:prompt', promptId: 'create:class', kind: 'createField' },
  'session:characterList': { type: 'session:characterList', characters: [] },
  'session:entered': { type: 'session:entered', characterId: 'c1' },
  'session:resumed': { type: 'session:resumed', characterId: 'c1' },
  'world:room': roomEvent(makeRoom()),
  'world:presence': {
    type: 'world:presence',
    roomId: makeRoom().roomId,
    subject: { kind: 'player', characterId: 'c2', name: '개발전사' },
    change: { change: 'moved-in', announce: true },
  },
  'world:hid': { type: 'world:hid', succeeded: true },
  'world:hideObserved': {
    type: 'world:hideObserved',
    actor: { characterId: 'c2', name: '개발전사' },
    succeeded: false,
  },
  'world:doorResult': { type: 'world:doorResult', action: 'open', exit: '북', succeeded: true },
  'world:doorObserved': {
    type: 'world:doorObserved',
    action: 'pick',
    actor: { characterId: 'c2', name: '개발전사' },
    exit: '북',
    phase: 'attempt',
  },
  'shop:list': { type: 'shop:list', items: [{ name: '단검', price: 10 }] },
  'shop:result': { type: 'shop:result', action: 'buy', item: '단검', amount: 10 },
  'shop:observed': {
    type: 'shop:observed',
    action: 'repair',
    actor: { characterId: 'c2', name: '개발전사' },
    item: '갑옷',
    phase: 'handover',
  },
  'world:stealthFailed': { type: 'world:stealthFailed' },
  'chat:said': {
    type: 'chat:said',
    channel: 'say',
    speakerCharacterId: 'c2',
    speakerName: '가람',
    text: '안녕',
  },
  'progress:trained': {
    type: 'progress:trained',
    level: 2,
    levelsGained: 1,
    experience: 100,
    gold: 50,
    hpCurrent: 30,
    mpCurrent: 10,
    stats: [10, 11, 12, 13, 14],
    prestige: 'none',
  },
  'progress:studied': {
    type: 'progress:studied',
    spellNo: 3,
    spellName: '화염',
    spells: Array.from({ length: 16 }, () => 0),
    consumedObjectId: 'o1',
  },
  'progress:taught': {
    type: 'progress:taught',
    targetName: '가람',
    spellNo: 3,
    spellName: '화염',
  },
  'progress:learned': {
    type: 'progress:learned',
    teacherName: '무한도사',
    spellNo: 3,
    spellName: '화염',
    spells: Array.from({ length: 16 }, () => 0),
  },
  'progress:teachObserved': {
    type: 'progress:teachObserved',
    teacherName: '무한도사',
    targetName: '가람',
    spellName: '화염',
  },
  'item:gotGold': { type: 'item:gotGold', name: '37냥', amount: 37, gold: 537 },
  'item:observed': {
    type: 'item:observed',
    actor: { characterId: 'c2', name: '무한도사' },
    action: 'get',
    itemNames: ['37냥'],
    containerName: null,
    amount: null,
    wearflag: null,
  },
  'item:got': { type: 'item:got', itemName: '단검' },
  'inventory:snapshot': { type: 'inventory:snapshot', reason: 'list', items: [] },
  'inventory:added': {
    type: 'inventory:added',
    item: { id: 'o1', name: '단검', equipped: false, slot: null },
    index: 0,
  },
  'inventory:removed': { type: 'inventory:removed', ids: ['o1'] },
  'item:dropped': { type: 'item:dropped', items: ['단검'], sacrificed: false, all: false },
  'item:droppedGold': { type: 'item:droppedGold', amount: 10, gold: 527 },
  'item:put': { type: 'item:put', items: ['단검'], containerName: '자루', destroyed: [] },
  'item:taken': { type: 'item:taken', items: ['단검'], containerName: '자루', gold: null },
  'item:gotAll': { type: 'item:gotAll', items: ['단검', '37냥'], gold: 537 },
  'inventory:updated': {
    type: 'inventory:updated',
    items: [{ id: 'o1', name: '가죽갑옷', equipped: true, slot: 0 }],
  },
  'item:equipped': { type: 'item:equipped', action: 'wear', items: ['가죽갑옷'], wearflag: 1 },
  'item:unequipped': { type: 'item:unequipped', items: ['가죽갑옷'] },
  'item:burned': { type: 'item:burned', action: 'wear', itemName: '가죽갑옷' },
  'item:bounced': { type: 'item:bounced', action: 'hold', itemName: '횃불' },
  'item:consumed': { type: 'item:consumed', action: 'drink', itemName: '회복약' },
  'character:stats': statsEvent(makeStats()),
  'character:options': { type: 'character:options', wimpy: 30 },
  'character:optionCleared': { type: 'character:optionCleared', option: 'wimpy' },
}

const ALL_TYPES = Object.keys(EXPECTED) as EventType[]

describe('isCombatLogEvent', () => {
  it('uses a wire-valid fixture for every event type', () => {
    for (const type of ALL_TYPES) {
      expect(serverEventSchema.safeParse(FIXTURES[type]).success, type).toBe(true)
    }
  })

  it.each(ALL_TYPES.filter((type) => EXPECTED[type]))('returns true for %s', (type) => {
    expect(isCombatLogEvent(FIXTURES[type])).toBe(true)
  })

  it.each(ALL_TYPES.filter((type) => !EXPECTED[type]))('returns false for %s', (type) => {
    expect(isCombatLogEvent(FIXTURES[type])).toBe(false)
  })
})
