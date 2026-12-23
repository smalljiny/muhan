import { describe, expect, it, vi } from 'vitest'
import type { ClientCommand, RoomNode } from 'shared'
import { makeCreature, makeRoom } from '../../world/roomFixtures.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { normalizeHandlerEvents } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { QuitHandlerDeps } from '../accountCommandDeps.js'
import { createQuitHandler } from './quit.js'

/**
 * session:quit 핸들러 — 스펙 §3.3 1~3단계(라이브·방 해석 → 전투 직후 게이트 → 작별)를 고정한다. 핸들러는 상태를
 * 바꾸지 않는다 — 종결·되쓰기·마킹은 `gameFrame.ts`의 `endSessionOnFarewell` → `resolveDisconnect` 경로가 맡는다.
 */

const ME = 'char-me'
const ROOM = 500
const NOW = 1000

const actor: ActorContext = { accountId: 'acct-me', characterId: ME }
const quit = (id?: string): ClientCommand =>
  id === undefined ? { type: 'session:quit' } : { type: 'session:quit', id }

interface Fixture {
  /** 방 몬스터의 적 목록에 ME를 넣는다. */
  readonly fighting?: boolean
  /** 전투상태를 등록하고 nextAttackAt을 덮어쓴다. undefined면 전투상태 없음. */
  readonly nextAttackAt?: number
  readonly noLive?: boolean
  readonly noRoom?: boolean
}

function setup(fixture: Fixture = {}) {
  const room = makeRoom({
    roomId: ROOM,
    occupants: new Set([ME]),
    creatures:
      fixture.fighting === true ? [makeCreature(`${ROOM}:c0`, '고블린', { enemies: [ME] })] : [],
  })
  const graph = new Map<number, RoomNode>(fixture.noRoom === true ? [] : [[ROOM, room]])
  const character = makeCharacter({ _id: ME, currentRoom: ROOM, hpCurrent: 40 })
  const liveRegistry = createLiveCharacterRegistry()
  if (fixture.noLive !== true) liveRegistry.register({ character, inventory: [] })
  const combatRegistry = createCombatRegistry()
  if (fixture.nextAttackAt !== undefined) {
    const state = assemblePlayerCombatState(
      { character, inventory: [] },
      composeCharacterFlags(character, NOW),
    )
    combatRegistry.register({ ...state, hpCurrent: 33, nextAttackAt: fixture.nextAttackAt })
  }
  const register = vi.spyOn(liveRegistry, 'register')
  const combatRegister = vi.spyOn(combatRegistry, 'register')
  // 마킹 0회의 실제 보장은 타입이다 — QuitHandlerDeps에 마킹 함수가 없다(accountCommandDeps.test.ts 키 단언).
  // 이 스파이는 deps 밖에 끼워 그 경계가 바뀌면 드러나게 하는 표지일 뿐이다.
  const markCharacterDirty = vi.fn()
  const deps: QuitHandlerDeps = {
    liveRegistry,
    combatRegistry,
    tryMoveDeps: { resolveRoom: (id) => graph.get(id) },
    now: () => NOW,
  }
  // 핸들러 deps 밖의 마킹 스파이 — 핸들러가 어떤 경로로도 마킹하지 않음을 본다.
  const handler = createQuitHandler({ ...deps, markCharacterDirty } as QuitHandlerDeps)
  const run = (command: ClientCommand) => normalizeHandlerEvents(handler(command, actor))
  return { run, liveRegistry, combatRegistry, register, combatRegister, markCharacterDirty, room }
}

describe('createQuitHandler — 전투 직후 거부', () => {
  it('싸우는 중이고 10초 남았으면 원문 대기 문구로 거부하고 상태를 바꾸지 않는다', () => {
    const h = setup({ fighting: true, nextAttackAt: NOW - 10 })
    const liveBefore = h.liveRegistry.get(ME)
    const combatBefore = h.combatRegistry.get(ME)

    expect(h.run(quit('q1'))).toEqual([
      {
        type: 'error',
        code: 'rule_rejected',
        message: '10초동안 기다리세요.',
        correlationId: 'q1',
      },
    ])
    expect(h.liveRegistry.get(ME)).toBe(liveBefore)
    expect(h.combatRegistry.get(ME)).toBe(combatBefore)
    expect(h.combatRegistry.get(ME)?.hpCurrent).toBe(33)
    expect(h.register).not.toHaveBeenCalled()
    expect(h.combatRegister).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.room.occupants.has(ME)).toBe(true)
  })

  it('1초 남았으면 "1초만 기다리세요."다', () => {
    const h = setup({ fighting: true, nextAttackAt: NOW - 19 })

    expect(h.run(quit('q2'))).toEqual([
      { type: 'error', code: 'rule_rejected', message: '1초만 기다리세요.', correlationId: 'q2' },
    ])
  })
})

describe('createQuitHandler — 통과', () => {
  it('싸우지 않으면 정확히 session:farewell 하나를 돌려주고 등록·마킹하지 않는다', () => {
    const h = setup({ nextAttackAt: NOW + 5 })

    expect(h.run(quit('q3'))).toEqual([{ type: 'session:farewell' }])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.combatRegister).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
    expect(h.room.occupants.has(ME)).toBe(true)
  })

  it('싸우는 중이어도 20초가 지났으면 통과한다', () => {
    const h = setup({ fighting: true, nextAttackAt: NOW - 20 })

    expect(h.run(quit())).toEqual([{ type: 'session:farewell' }])
  })

  it('전투상태가 없으면 nextAttackAt을 0으로 보고 통과한다', () => {
    const h = setup({ fighting: true })

    expect(h.run(quit('q4'))).toEqual([{ type: 'session:farewell' }])
  })
})

describe('createQuitHandler — 조립 오류', () => {
  it('라이브 미등록이면 error{internal}이고 작별을 보내지 않는다', () => {
    const h = setup({ noLive: true })

    expect(h.run(quit('q5'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'q5' }),
    ])
  })

  it('현재 방을 해석하지 못하면 error{internal}이다', () => {
    const h = setup({ noRoom: true })

    expect(h.run(quit('q6'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'q6' }),
    ])
  })

  it('다른 명령 type이면 undefined다(라우터는 session:quit에만 연결한다)', () => {
    const h = setup()

    expect(h.run({ type: 'world:recall' })).toEqual([])
  })
})
