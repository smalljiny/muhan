import { describe, it, expect, vi } from 'vitest'
import type { Character } from 'shared'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry, type CombatRegistry } from '../combat/combatRegistry.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import { composeCharacterFlags } from '../character/flags.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_ISSET, PUPDMG } from '../world/hexFlags.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacter,
  type LiveCharacterRegistry,
} from '../world/liveCharacterRegistry.js'
import { commitRefreshedCharacter } from './commitRefreshedCharacter.js'

/**
 * 결과 문서 확정 헬퍼 — (등록 시) 재조립 → 새 전투상태 hp·mp 동기 → 라이브 register → 마킹(#249 D5·D13).
 * 연마·잠력격발 핸들러가 공유한다. 레지스트리는 실물을 감싸 호출 순서를 기록한다.
 */

const ID = 'char-commit'
const NOW = 1000

function setup(options: { failCombatRegister?: boolean } = {}) {
  const calls: string[] = []
  const realLive = createLiveCharacterRegistry()
  const realCombat = createCombatRegistry()
  const liveRegistry: Pick<LiveCharacterRegistry, 'register'> = {
    register: vi.fn((live: LiveCharacter) => {
      calls.push('live.register')
      realLive.register(live)
    }),
  }
  const combatRegistry: Pick<CombatRegistry, 'get' | 'register'> = {
    get: (id) => realCombat.get(id),
    register: vi.fn((state: PlayerCombatState) => {
      calls.push('combat.register')
      if (options.failCombatRegister === true) throw new Error('재조립 실패 주입')
      realCombat.register(state)
    }),
  }
  const markCharacterDirty = vi.fn((_id: string, _character: Character) => {
    calls.push('mark')
  })
  const deps = { liveRegistry, combatRegistry, markCharacterDirty }
  return { deps, calls, realLive, realCombat, markCharacterDirty }
}

const live = (character: Character): LiveCharacter => ({ character, inventory: [] })

describe('commitRefreshedCharacter', () => {
  it('전투상태가 등록돼 있으면 재조립 → register → 마킹 순서이고 새 전투상태가 결과 문서 hp·mp·플래그를 싣는다', () => {
    const t = setup()
    const before = makeCharacter({ _id: ID, hpCurrent: 10, mpCurrent: 5 })
    const prevState = {
      ...assemblePlayerCombatState(live(before), composeCharacterFlags(before, NOW)),
      hpCurrent: 3,
      mpCurrent: 2,
    }
    t.realCombat.register(prevState)
    const result = {
      ...before,
      hpCurrent: 250,
      mpCurrent: 180,
      upDmg: { until: NOW + 120, readyAt: NOW + 1200 },
    }

    const state = commitRefreshedCharacter(t.deps, live(before), result, NOW)

    expect(t.calls).toEqual(['combat.register', 'live.register', 'mark'])
    expect(state).toBe(t.realCombat.get(ID))
    expect(state).not.toBe(prevState)
    expect(state?.hpCurrent).toBe(250)
    expect(state?.mpCurrent).toBe(180)
    expect(F_ISSET(state?.flags ?? '', PUPDMG)).toBe(true)
    // 기존 등록 상태는 변이하지 않는다.
    expect(prevState.hpCurrent).toBe(3)
    expect(prevState.mpCurrent).toBe(2)
    expect(t.realLive.get(ID)?.character).toBe(result)
    expect(t.markCharacterDirty).toHaveBeenCalledWith(ID, result)
  })

  it('전투상태가 없으면 재조립 없이 register → 마킹이고 undefined를 돌려준다', () => {
    const t = setup()
    const before = makeCharacter({ _id: ID })
    const result = { ...before, gold: 77 }

    expect(commitRefreshedCharacter(t.deps, live(before), result, NOW)).toBeUndefined()

    expect(t.calls).toEqual(['live.register', 'mark'])
    expect(t.realLive.get(ID)?.character).toBe(result)
  })

  it('라이브 엔트리의 나머지 필드(인벤토리)를 그대로 옮긴다', () => {
    const t = setup()
    const before = makeCharacter({ _id: ID })
    const inventory: LiveCharacter['inventory'] = []
    const entry: LiveCharacter = { character: before, inventory }

    commitRefreshedCharacter(t.deps, entry, { ...before, gold: 1 }, NOW)

    expect(t.realLive.get(ID)?.inventory).toBe(inventory)
    // 입력 라이브 엔트리는 교체하지 않는다(새 객체 register).
    expect(entry.character).toBe(before)
  })

  it('재조립이 던지면 그대로 전파하고 register·마킹 0회, 등록 전투상태 불변이다', () => {
    const t = setup({ failCombatRegister: true })
    const before = makeCharacter({ _id: ID })
    const prevState = assemblePlayerCombatState(live(before), composeCharacterFlags(before, NOW))
    t.realCombat.register(prevState)

    expect(() =>
      commitRefreshedCharacter(t.deps, live(before), { ...before, hpCurrent: 1 }, NOW),
    ).toThrow('재조립 실패 주입')

    expect(t.deps.liveRegistry.register).not.toHaveBeenCalled()
    expect(t.markCharacterDirty).not.toHaveBeenCalled()
    expect(t.realCombat.get(ID)).toBe(prevState)
  })
})
