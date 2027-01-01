import { describe, it, expect } from 'vitest'
import {
  errorCodeSchema,
  serverEventSchema,
  type ErrorCode,
  type ServerEvent,
} from 'shared/protocol'
import { mapEvent } from '../test/mapFixtures.testutil.js'
import {
  CLEARS_TRANSIENT_ERROR,
  ERROR_LIFETIME,
  clearsTransientError,
  clearsTransientErrorOn,
  isStickyError,
  type ErrorLifetime,
} from './errorLifetime.js'

const EXPECTED_LIFETIMES: ReadonlyArray<readonly [ErrorCode, ErrorLifetime]> = [
  ['handshake_required', 'transient'],
  ['unknown_type', 'transient'],
  ['bad_payload', 'transient'],
  ['internal', 'transient'],
  ['unauthorized', 'sticky'],
  ['session_state', 'transient'],
  ['forbidden', 'sticky'],
  ['rate_limited', 'transient'],
  ['rule_rejected', 'transient'],
]

const CLEARING_TYPES: ReadonlyArray<ServerEvent['type']> = [
  'world:room',
  'session:nameRejected',
  'session:entered',
  'session:resumed',
  'progress:trained',
  'progress:studied',
  'progress:taught',
  'progress:classChangeComposing',
  'progress:classChanged',
  'character:title',
  'character:described',
  'combat:attacked',
  'combat:pvpAttacked',
  'item:gotGold',
  'item:got',
  'inventory:added',
  'inventory:snapshot',
  'inventory:removed',
  'item:dropped',
  'item:droppedGold',
  'item:put',
  'item:taken',
  'item:gotAll',
  'inventory:updated',
  'item:equipped',
  'item:unequipped',
  'item:burned',
  'item:incinerated',
  'item:traded',
  'talk:replied',
  'forge:composing',
  'forge:made',
  'item:renamed',
  'item:remembered',
  'memo:written',
  'progress:statUpgraded',
  'finger:result',
  'admin:result',
  'vote:composing',
  'vote:recorded',
  'item:bounced',
  'item:consumed',
  'item:given',
  'magic:cast',
  'combat:flee',
  'combat:upDmgResult',
  'skill:selfBuffResult',
  'skill:meleeResult',
  'skill:turnCooldownResult',
  'world:hid',
  'world:itemHid',
  'world:searched',
  'world:tracked',
  'world:peeked',
  'world:stole',
  'world:doorResult',
  'world:fell',
  'world:recalled',
  'world:prepared',
  'shop:list',
  'shop:result',
  'bank:list',
  'bank:result',
  'merchant:list',
  'merchant:result',
  'info:result',
  'world:stealthFailed',
  'character:options',
  'alias:table',
  'character:optionCleared',
  'character:optionSet',
  'session:farewell',
  'character:saved',
  'chat:tellSent',
  'chat:ignoreList',
  'chat:ignoreChanged',
  'mail:composing',
  'mail:sent',
  'mail:letters',
  'mail:deleted',
  'group:followed',
  'group:lost',
  'group:members',
  'family:composing',
  'family:result',
  'family:listing',
  'family:newsShown',
  'marriage:result',
  'house:inviteList',
  'house:inviteChanged',
  'map:result',
  'quest:completed',
  'board:listing',
  'board:composing',
  'board:posted',
  'board:article',
  'board:deleted',
]

const NON_CLEARING_TYPES: ReadonlyArray<ServerEvent['type']> = [
  'world:presence',
  'world:wandered',
  'chat:said',
  'chat:told',
  'chat:yellEchoed',
  'chat:acted',
  'chat:notice',
  'character:stats',
  'character:spells',
  'combat:state',
  'combat:round',
  'combat:observed',
  'combat:pvpReceived',
  'combat:pvpObserved',
  'combat:aggro',
  'combat:drainObserved',
  'combat:weaponDropped',
  'combat:upDmgObserved',
  'combat:upDmgExpired',
  'skill:selfBuffObserved',
  'skill:selfBuffExpired',
  'skill:meleeReceived',
  'skill:meleeObserved',
  'skill:turnCooldownObserved',
  'item:observed',
  'info:observed',
  'world:hideObserved',
  'world:itemHideObserved',
  'world:searchObserved',
  'world:trackObserved',
  'world:peekNoticed',
  'world:peekObserved',
  'world:stealNoticed',
  'world:stealObserved',
  'world:doorObserved',
  'world:fellObserved',
  'world:recallObserved',
  'world:prepareObserved',
  'shop:observed',
  'merchant:observed',
  'bank:observed',
  'magic:observed',
  'magic:debuffObserved',
  'magic:received',
  'progress:learned',
  'progress:teachObserved',
  'magic:buffReceived',
  'magic:buffObserved',
  'magic:pvpReceived',
  'magic:pvpObserved',
  'magic:debuffReceived',
  'world:unveiled',
  'system:hello',
  'system:reload',
  'debug:echo:result',
  'session:characterList',
  'error',
  'mail:waiting',
  'group:said',
  'group:notice',
  'family:notice',
  'family:said',
  'marriage:notice',
  'marriage:said',
  'board:observed',
  'item:received',
  'item:giveObserved',
  'item:incinerateObserved',
  'item:tradeObserved',
  'talk:observed',
  'forge:observed',
  'item:renameObserved',
  'item:rememberObserved',
  'memo:delivered',
  'quest:alreadyCompleted',
]

describe('ERROR_LIFETIME', () => {
  it.each(EXPECTED_LIFETIMES)('%s 코드는 %s 수명이다', (code, lifetime) => {
    expect(ERROR_LIFETIME[code]).toBe(lifetime)
  })

  it('분류표 키 집합이 errorCodeSchema의 코드 집합과 같다', () => {
    expect(Object.keys(ERROR_LIFETIME).sort()).toEqual([...errorCodeSchema.options].sort())
  })
})

describe('isStickyError', () => {
  it.each(EXPECTED_LIFETIMES)('%s 코드(%s)의 sticky 여부가 분류표와 일치한다', (code, lifetime) => {
    expect(isStickyError(code)).toBe(lifetime === 'sticky')
  })
})

describe('clearsTransientError', () => {
  it.each(CLEARING_TYPES)('%s 이벤트는 일시 오류를 해제한다', (type) => {
    expect(clearsTransientError(type)).toBe(true)
  })

  it.each(NON_CLEARING_TYPES)('%s 이벤트는 일시 오류를 해제하지 않는다', (type) => {
    expect(clearsTransientError(type)).toBe(false)
  })
})

describe('clearsTransientErrorOn', () => {
  it('처치로 이룬 임무 완료도 다른 갈래처럼 일시 오류를 해제한다', () => {
    expect(
      clearsTransientErrorOn({ type: 'quest:completed', source: 'kill', experience: 120 }),
    ).toBe(true)
  })

  it('배운 주문 목록은 일시 오류를 해제하지 않는다', () => {
    expect(clearsTransientErrorOn({ type: 'character:spells', spells: [] })).toBe(false)
  })

  it('싸움 상태는 일시 오류를 해제하지 않는다', () => {
    expect(clearsTransientErrorOn({ type: 'combat:state', fighting: false, opponentIds: [] })).toBe(
      false,
    )
  })

  it('이미 완료한 임무 안내는 일시 오류를 해제하지 않는다', () => {
    expect(clearsTransientErrorOn({ type: 'quest:alreadyCompleted' })).toBe(false)
  })

  const ROOM = {
    type: 'world:room',
    roomId: 1,
    name: '',
    longDesc: '',
    exits: [],
    exitPlaces: [],
    occupants: [],
    items: [],
    creatures: [],
    trainingClass: null,
    services: [],
  } as const satisfies ServerEvent

  it('일반 world:room 스냅샷(이동·진입 결과)은 일시 오류를 해제한다', () => {
    expect(clearsTransientErrorOn(ROOM)).toBe(true)
  })

  it('refresh 표지가 붙은 world:room(틱 경로 갱신)은 일시 오류를 해제하지 않는다', () => {
    expect(clearsTransientErrorOn({ ...ROOM, refresh: true })).toBe(false)
  })

  it('명령의 결과인 inventory:updated는 일시 오류를 해제하고, 자동 반격의 떨굼 알림 두 건은 남긴다', () => {
    const updated = {
      type: 'inventory:updated',
      items: [{ id: 'obj-1', name: '장검', equipped: false, slot: null }],
    } as const satisfies ServerEvent

    expect(clearsTransientErrorOn(updated)).toBe(true)
    expect(clearsTransientErrorOn({ ...updated, refresh: true })).toBe(false)
    expect(clearsTransientErrorOn({ type: 'combat:weaponDropped' })).toBe(false)
  })

  it('지역 지도는 사람이 청한 답이면 해제하고, 저절로 다시 청한 답이면 해제하지 않는다', () => {
    const answer = mapEvent()
    expect(clearsTransientErrorOn(answer)).toBe(true)
    expect(clearsTransientErrorOn(answer, true)).toBe(false)
    expect(clearsTransientErrorOn(ROOM, true)).toBe(true)
  })

  it('표지가 없는 이벤트는 타입 분류표를 따른다', () => {
    expect(clearsTransientErrorOn({ type: 'session:entered', characterId: 'c1' })).toBe(true)
    expect(clearsTransientErrorOn({ type: 'system:reload', reason: 'r' })).toBe(false)
  })
})

type EventSchemaNode =
  | { readonly shape: { readonly type: { readonly value: string } } }
  | { readonly options: readonly EventSchemaNode[] }

// 판별 유니언 트리의 잎(strictObject)마다 type 리터럴을 모은다.
function collectTypeLiterals(node: EventSchemaNode): string[] {
  return 'shape' in node ? [node.shape.type.value] : node.options.flatMap(collectTypeLiterals)
}

describe('CLEARS_TRANSIENT_ERROR', () => {
  it('키 집합이 serverEventSchema의 type 리터럴 집합과 같다', () => {
    // magic:cast처럼 판별 유니언이 중첩된 멤버는 모든 하위 멤버의 type을 펼쳐 모은다 — 하위 멤버마다 type이
    // 다르게 잘못 선언돼도 누락 없이 드러나도록 첫 멤버만 읽지 않는다. info:result{action:'look'}처럼 두 단계
    // 이상 중첩된 유니언도 재귀로 펼친다. 중복은 Set으로 합친다.
    const schemaTypes = new Set(serverEventSchema.options.flatMap(collectTypeLiterals))
    expect(Object.keys(CLEARS_TRANSIENT_ERROR).sort()).toEqual([...schemaTypes].sort())
  })

  it('포함·제외 목록이 이벤트 타입 전체를 빠짐없이 나눈다', () => {
    expect([...CLEARING_TYPES, ...NON_CLEARING_TYPES].sort()).toEqual(
      Object.keys(CLEARS_TRANSIENT_ERROR).sort(),
    )
  })
})
