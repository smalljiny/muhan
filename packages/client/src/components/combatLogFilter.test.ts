import { describe, expect, it } from 'vitest'
import {
  serverEventSchema,
  type ServerEvent,
  type TalkActorAction,
  type TalkSeenAction,
} from 'shared/protocol'

import { SERVER_EVENT_SAMPLES } from '../test/serverEventSamples.testutil'
import { isCombatLogEvent } from './combatLogFilter'

type EventType = ServerEvent['type']

// 기대표 — Record<ServerEvent['type'], boolean>이라 shared 프로토콜에 이벤트 타입이 추가되면 분류하지 않은
// 키가 컴파일 오류로 드러난다. 전투 탭 대상은 전투·주문 타입뿐이다(스펙 G5, combat:flee·combat:weaponDropped·잠력격발 3종·자기 강화 기술 3종,
// #229 버프 통지 2종·투명 해제, pvp-gate-opening PvP 3종, pvp-spell-debuff-opening 주문 PvP 3종 포함).
const EXPECTED: Readonly<Record<EventType, boolean>> = {
  'combat:attacked': true,
  'combat:round': true,
  'combat:observed': true,
  'combat:aggro': true,
  'combat:drainObserved': true,
  'combat:flee': true,
  'combat:weaponDropped': true,
  'combat:upDmgResult': true,
  'combat:upDmgObserved': true,
  'combat:upDmgExpired': true,
  'skill:selfBuffResult': true,
  'skill:selfBuffObserved': true,
  'skill:selfBuffExpired': true,
  'skill:meleeResult': true,
  'skill:meleeReceived': true,
  'skill:meleeObserved': true,
  'skill:turnCooldownResult': true,
  'skill:turnCooldownObserved': true,
  'combat:pvpAttacked': true,
  'combat:pvpReceived': true,
  'combat:pvpObserved': true,
  'magic:cast': true,
  'magic:received': true,
  'magic:observed': true,
  'magic:debuffObserved': true,
  'magic:buffReceived': true,
  'magic:buffObserved': true,
  'magic:pvpReceived': true,
  'magic:pvpObserved': true,
  'magic:debuffReceived': true,
  'world:unveiled': true,
  'system:hello': false,
  'system:reload': false,
  'debug:echo:result': false,
  error: false,
  'session:characterList': false,
  'session:nameRejected': false,
  'session:entered': false,
  'session:resumed': false,
  'world:room': false,
  'world:presence': false,
  'world:wandered': false,
  'world:hid': false,
  'world:hideObserved': false,
  'world:itemHid': false,
  'world:itemHideObserved': false,
  'world:searched': false,
  'world:searchObserved': false,
  'world:tracked': false,
  'world:trackObserved': false,
  // 엿봐·훔쳐 본인 결과·대상 통지·관찰자 통지는 비전투 기술이라 로그에 남는다(#344).
  'world:peeked': false,
  'world:peekNoticed': false,
  'world:peekObserved': false,
  'world:stole': false,
  'world:stealNoticed': false,
  'world:stealObserved': false,
  'world:doorResult': false,
  'world:doorObserved': false,
  'world:fell': false,
  'world:fellObserved': false,
  'world:recalled': false,
  'world:recallObserved': false,
  'world:prepared': false,
  'world:prepareObserved': false,
  'shop:list': false,
  'shop:result': false,
  'shop:observed': false,
  'bank:list': false,
  'bank:result': false,
  'bank:observed': false,
  'merchant:list': false,
  'merchant:result': false,
  'merchant:observed': false,
  'info:result': false,
  'info:observed': false,
  'world:stealthFailed': false,
  'chat:said': false,
  'chat:yellEchoed': false,
  'chat:tellSent': false,
  'chat:told': false,
  'chat:ignoreList': false,
  'chat:ignoreChanged': false,
  'chat:acted': false,
  'chat:notice': false,
  'progress:trained': false,
  'progress:studied': false,
  'progress:taught': false,
  'progress:learned': false,
  'progress:teachObserved': false,
  'progress:classChangeComposing': false,
  'progress:classChanged': false,
  'character:title': false,
  'character:described': false,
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
  'item:incinerated': false,
  'item:incinerateObserved': false,
  'item:traded': false,
  'item:tradeObserved': false,
  // 대화(monster-keyword-talk) — 표본에는 action이 없다. action이 있는 대화는 아래에서 따로 본다.
  'talk:replied': false,
  'talk:observed': false,
  // 대장간(smithy-forge-commands) — 허락·결과·관찰 모두 비전투 물건 제작 문구다.
  'forge:composing': false,
  'forge:made': false,
  'forge:observed': false,
  // 명명·기억(item-rename-stone-memory) — 결과·관찰 모두 비전투 물건 새김 문구다.
  'item:renamed': false,
  'item:renameObserved': false,
  'item:remembered': false,
  'item:rememberObserved': false,
  // 메모(offline-memo-notes) — 본인 결과·접속 때 전달 모두 비전투 개인 통지다.
  'memo:written': false,
  'memo:delivered': false,
  // 향상(stat-upgrade-purchase) — 본인 성장 결과라 비전투다.
  'progress:statUpgraded': false,
  'finger:result': false,
  'admin:result': false,
  'vote:composing': false,
  'vote:recorded': false,
  'item:bounced': false,
  'item:consumed': false,
  'item:given': false,
  'item:received': false,
  'item:giveObserved': false,
  'character:stats': false,
  'character:spells': false,
  'combat:state': false,
  'character:options': false,
  'alias:table': false,
  'character:optionCleared': false,
  'character:optionSet': false,
  'session:farewell': false,
  'character:saved': false,
  'mail:composing': false,
  'mail:sent': false,
  'mail:letters': false,
  'mail:deleted': false,
  'mail:waiting': false,
  // 추종·그룹 결과·그룹말·통지는 전투가 아니다.
  'group:followed': false,
  'group:lost': false,
  'group:members': false,
  'group:said': false,
  'group:notice': false,
  // 패거리 대화 단계·결과·통지·목록은 전투가 아니다.
  'family:composing': false,
  'family:result': false,
  'family:notice': false,
  'family:listing': false,
  'family:said': false,
  'family:newsShown': false,
  'marriage:result': false,
  'marriage:notice': false,
  'marriage:said': false,
  'house:inviteList': false,
  'house:inviteChanged': false,
  'map:result': false,
  'quest:completed': false,
  'quest:alreadyCompleted': false,
  'board:listing': false,
  'board:composing': false,
  'board:posted': false,
  'board:article': false,
  'board:deleted': false,
  'board:observed': false,
}

const replied = (action: TalkActorAction): ServerEvent => ({
  ...SERVER_EVENT_SAMPLES['talk:replied'],
  action,
})
const observed = (action: TalkSeenAction): ServerEvent => ({
  ...SERVER_EVENT_SAMPLES['talk:observed'],
  action,
})
const SPELL = { kind: 'cast', spellName: '주문' } as const

const ALL_TYPES = Object.keys(EXPECTED) as EventType[]

describe('isCombatLogEvent', () => {
  it('uses a wire-valid fixture for every event type', () => {
    for (const type of ALL_TYPES) {
      expect(serverEventSchema.safeParse(SERVER_EVENT_SAMPLES[type]).success, type).toBe(true)
    }
  })

  it.each(ALL_TYPES.filter((type) => EXPECTED[type]))('returns true for %s', (type) => {
    expect(isCombatLogEvent(SERVER_EVENT_SAMPLES[type])).toBe(true)
  })

  it.each(ALL_TYPES.filter((type) => !EXPECTED[type]))('returns false for %s', (type) => {
    expect(isCombatLogEvent(SERVER_EVENT_SAMPLES[type])).toBe(false)
  })

  it.each<[string, ServerEvent]>([
    ['본인 공격', replied({ kind: 'attack' })],
    ['본인 주문', replied({ ...SPELL, result: { kind: 'light' } })],
    ['관찰 공격', observed({ kind: 'attack' })],
    ['관찰 주문', observed({ ...SPELL, result: { kind: 'light' } })],
  ])('전투 줄이다: 대화의 %s', (_name, event) => {
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(isCombatLogEvent(event)).toBe(true)
  })

  it.each<[string, ServerEvent]>([
    ['본인 주문 거절', replied({ kind: 'castRefused' })],
    ['본인 주문 사과', replied({ kind: 'castApology' })],
    ['본인 감정표현', replied({ kind: 'social', verb: '미소', perspective: 'target' })],
    ['본인 주기', replied({ kind: 'given', itemName: '단검' })],
    ['본인 주기 거부', replied({ kind: 'giveRefused', reason: 'full' })],
    ['본인 무응답', { ...SERVER_EVENT_SAMPLES['talk:replied'], reply: { kind: 'silent' } }],
    ['관찰 감정표현', observed({ kind: 'social', verb: '미소', targeted: true })],
    ['관찰 주기', observed({ kind: 'given', itemName: '단검' })],
  ])('전투 줄이 아니다: 대화의 %s', (_name, event) => {
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(isCombatLogEvent(event)).toBe(false)
  })
})
