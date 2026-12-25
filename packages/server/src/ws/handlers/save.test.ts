import { describe, expect, it, vi } from 'vitest'
import type { Character, ClientCommand } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../../world/liveCharacterRegistry.js'
import { createCombatRegistry } from '../../combat/combatRegistry.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { normalizeHandlerEvents } from '../router.js'
import type { ActorContext } from '../actorContext.js'
import type { SaveHandlerDeps } from '../accountCommandDeps.js'
import { createSaveHandler } from './save.js'

/**
 * character:save 핸들러 — 스펙 §3.4 1~3단계(라이브 해석 → 전투상태 hp·mp를 얹어 등록·마킹 → 저장 완료)를
 * 고정한다. 동기 저장은 쓰지 않는다(D4) — deps에 마킹 seam만 있다.
 */

const ME = 'char-me'
const NOW = 1000

const actor: ActorContext = { accountId: 'acct-me', characterId: ME }
const save = (id?: string): ClientCommand =>
  id === undefined ? { type: 'character:save' } : { type: 'character:save', id }

interface Fixture {
  /** 전투상태를 등록하고 hp·mp를 덮어쓴다. undefined면 전투상태 없음. */
  readonly vitals?: { readonly hpCurrent: number; readonly mpCurrent: number }
  readonly noLive?: boolean
}

function setup(fixture: Fixture = {}) {
  const character = makeCharacter({ _id: ME, currentRoom: 500, hpCurrent: 40, mpCurrent: 20 })
  const liveRegistry = createLiveCharacterRegistry()
  if (fixture.noLive !== true) liveRegistry.register({ character, inventory: [] })
  const combatRegistry = createCombatRegistry()
  if (fixture.vitals !== undefined) {
    const state = assemblePlayerCombatState(
      { character, inventory: [] },
      composeCharacterFlags(character, NOW),
    )
    combatRegistry.register({ ...state, ...fixture.vitals })
  }
  const register = vi.spyOn(liveRegistry, 'register')
  const markCharacterDirty = vi.fn<(id: string, doc: Character) => void>()
  const deps: SaveHandlerDeps = { liveRegistry, combatRegistry, markCharacterDirty }
  const handler = createSaveHandler(deps)
  const run = (command: ClientCommand) => normalizeHandlerEvents(handler(command, actor))
  return { run, liveRegistry, register, markCharacterDirty }
}

describe('createSaveHandler — 전투상태 hp·mp 반영', () => {
  it('전투상태 hp·mp를 얹은 문서를 등록하고 1회 마킹한 뒤 character:saved를 돌려준다', () => {
    const h = setup({ vitals: { hpCurrent: 33, mpCurrent: 7 } })

    expect(h.run(save('s1'))).toEqual([{ type: 'character:saved' }])

    const live = h.liveRegistry.get(ME)
    expect(live?.character.hpCurrent).toBe(33)
    expect(live?.character.mpCurrent).toBe(7)
    expect(h.register).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    // 등록이 마킹보다 먼저다(세션 종결 어댑터와 같은 순서).
    expect(h.register.mock.invocationCallOrder[0]).toBeLessThan(
      h.markCharacterDirty.mock.invocationCallOrder[0] ?? 0,
    )
    const [markedId, marked] = h.markCharacterDirty.mock.calls[0] ?? []
    expect(markedId).toBe(ME)
    expect(marked).toBe(live?.character)
    expect(marked).toMatchObject({ hpCurrent: 33, mpCurrent: 7, currentRoom: 500 })
  })

  it('음수 hp 전투상태는 applyVitals 하한 0으로 클램프한다', () => {
    const h = setup({ vitals: { hpCurrent: -5, mpCurrent: 3 } })

    expect(h.run(save())).toEqual([{ type: 'character:saved' }])

    expect(h.liveRegistry.get(ME)?.character.hpCurrent).toBe(0)
    expect(h.markCharacterDirty.mock.calls[0]?.[1]).toMatchObject({ hpCurrent: 0, mpCurrent: 3 })
  })

  it('전투상태가 없으면 문서 값 그대로 1회 마킹한다', () => {
    const h = setup()

    expect(h.run(save('s2'))).toEqual([{ type: 'character:saved' }])

    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty.mock.calls[0]?.[1]).toMatchObject({ hpCurrent: 40, mpCurrent: 20 })
    expect(h.liveRegistry.get(ME)?.character.hpCurrent).toBe(40)
  })
})

describe('createSaveHandler — 실패', () => {
  it('라이브 미등록이면 error{internal}이고 마킹하지 않는다', () => {
    const h = setup({ noLive: true })

    expect(h.run(save('s3'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 's3' }),
    ])
    expect(h.register).not.toHaveBeenCalled()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })
})
