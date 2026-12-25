import { describe, it, expect } from 'vitest'
import { dispatch, createCommandRegistry } from './router.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import { buildGameCommandDeps, type CommandDepsWiring } from './commandRegistryDeps.js'
import type { ClassChangeHandlerDeps } from './handlers/classChange.js'
import {
  CONFIRM,
  NOW,
  OPEN,
  ROOM_GUKSUL,
  actor,
  makeActor,
} from './handlers/classChange.testutil.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'

/**
 * 라우터 등록 — 직업전환 묶음(`deps.classChange`)이 주입되면 `progress:classChangeOpen`·`progress:classChange`가
 * 한 직업전환 핸들러로 디스패치된다. 묶음이 없으면 둘 다 미등록(unknown_type)이다. 부팅 조립
 * (`buildGameCommandDeps`)은 연마 deps(`wiring.trainDeps`)를 참조 그대로 싣는다(스펙 §3.4, D10). 핸들러 동작은
 * `handlers/classChange*.test.ts`가 고정한다.
 */

const channelPort: ChannelPort = { deliver: () => {} }
const permission: PermissionPort = { check: () => true }

/** 국술관(1015)에 선 검사(4)·레벨 37·경험치 100,000 — 열기는 통과, 확정은 권법가(2)로 바꾼다. */
function classChangeDeps(): ClassChangeHandlerDeps {
  const registry = createLiveCharacterRegistry()
  registry.register({ character: makeActor(), inventory: [] })
  return {
    liveRegistry: registry,
    combatRegistry: createCombatRegistry(),
    resolveRoom: () => ROOM_GUKSUL,
    markCharacterDirty: () => {},
    now: () => NOW,
  }
}

describe('createCommandRegistry — progress:classChangeOpen·progress:classChange', () => {
  it('classChange deps가 있으면 progress:classChangeOpen을 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { classChange: classChangeDeps() })

    const result = dispatch(registry, OPEN, actor, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events).toEqual([{ type: 'progress:classChangeComposing' }])
  })

  it('classChange deps가 있으면 progress:classChange를 같은 핸들러로 등록한다', () => {
    const registry = createCommandRegistry(channelPort, { classChange: classChangeDeps() })

    const result = dispatch(registry, CONFIRM, actor, permission)

    expect(result.outcome).toBe('handled')
    expect(result.events.map((e) => e.type)).toEqual(['progress:classChanged', 'character:stats'])
    expect(result.events[1]).toMatchObject({ level: 1, experience: 0 })
  })

  it.each([OPEN, CONFIRM])('없으면 $type은 unknown_type이다', (command) => {
    const result = dispatch(createCommandRegistry(channelPort), command, actor, permission)

    expect(result.outcome).toBe('rejected')
    expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
  })

  it('연마 deps만 있으면 연마는 등록되고 직업전환 두 명령은 미등록이다', () => {
    // 테스트 편의로 직업전환 deps를 연마 묶음 자리에 넣는다(연마 deps에서 공지 송신기만 빠진 모양이라 타입이 맞다).
    const registry = createCommandRegistry(channelPort, { train: classChangeDeps() })

    const trained = dispatch(registry, { type: 'progress:train', id: 't1' }, actor, permission)
    // 검사(4)가 권법가(2) 수련장에 섰으니 연마 핸들러의 규칙 거부다 — 미등록(unknown_type)이 아니다.
    expect(trained.events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })

    for (const command of [OPEN, CONFIRM]) {
      const result = dispatch(registry, command, actor, permission)
      expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
    }
  })
})

// 조립 함수는 참조만 옮기므로 식별 가능한 표지 객체로 충분하다(`commandRegistryDeps.test.ts`와 같은 모양).
const wiring = {
  liveWorldBinding: { resolveCharacterName: () => '이름' },
  moveDeps: {
    tag: 'move',
    tryMoveDeps: { tag: 'tryMove', resolveRoom: () => undefined, currentHour: () => 13 },
  },
  trainDeps: { tag: 'train' },
  studyDeps: { tag: 'study' },
  attackDeps: { tag: 'attack' },
  castDeps: {
    tag: 'cast',
    liveRegistry: { tag: 'live' },
    resolveRoomCreature: () => undefined,
    resolveActorFlags: () => '',
  },
  getDeps: { tag: 'get' },
  itemDeps: {
    tag: 'item',
    markObjectDirty: () => {},
    markObjectDeleted: () => {},
    markCharacterDirty: () => {},
    markCharacterDirtyRelocating: () => {},
    newObjectId: () => 'new-id',
  },
  inventoryDeps: { tag: 'inventory' },
  fleeDeps: { tag: 'flee' },
  hideDeps: { tag: 'hide' },
  upDmgDeps: { tag: 'upDmg' },
  optionsDeps: { tag: 'options' },
  releaseStealth: () => undefined,
  readCooldowns: { tag: 'readCooldowns' },
  pickCooldowns: { tag: 'pickCooldowns' },
  resolveRoomById: () => undefined,
  objectTemplates: new Map(),
} as unknown as CommandDepsWiring

describe('buildGameCommandDeps — classChange', () => {
  it('묶음이 있으면 classChange는 wiring.trainDeps와 같은 참조이고 전 서버 공지 송신기가 없다', () => {
    const deps = buildGameCommandDeps(wiring, wiring.liveWorldBinding)

    expect(deps?.classChange).toBe(wiring.trainDeps)
    expect(deps?.classChange).not.toHaveProperty('announce')
  })

  it('묶음이 없으면 classChange도 없다', () => {
    expect(buildGameCommandDeps(undefined, wiring.liveWorldBinding)?.classChange).toBeUndefined()
  })
})
