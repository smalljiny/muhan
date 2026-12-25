import { afterEach, describe, expect, it, vi } from 'vitest'
import { SELF_BUFF_RULES, type Character, type ServerEvent } from 'shared'
import { composeCharacterFlags } from '../character/flags.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry, type CombatRegistry } from '../combat/combatRegistry.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_ISSET, PHASTE, PPOWER, PPRAYD, PUPDMG } from '../world/hexFlags.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacter,
  type LiveCharacterRegistry,
} from '../world/liveCharacterRegistry.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import { createUpDmgExpiry, type UpDmgExpiryDeps } from './upDmgExpiry.js'

/**
 * 만료 정리 루틴의 자기 강화 기술 확장(class-self-buff-skills D9, §3.5) — 잠력격발과 다섯 기술의 정리 전
 * 만료값을 최종 문서 하나·재조립 1회로 정리하고, 원본 `update_ply` 순서로 만료 이벤트를 보낸 뒤
 * `character:stats` 1개를 보낸다. 잠력격발 단독 동작은 기존 `upDmgExpiry.test.ts`가 고정한다.
 */

const ID = 'char-buff'
const UNTIL = 1120
const EXPIRED_NOW = UNTIL + 1

function setup() {
  const calls: string[] = []
  const realLive = createLiveCharacterRegistry()
  const realCombat = createCombatRegistry()
  let failCombatRegister = false
  let failFirstSend = false

  const liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'> = {
    get: (id) => realLive.get(id),
    register: vi.fn((live: LiveCharacter) => {
      calls.push('live.register')
      realLive.register(live)
    }),
  }
  const combatRegistry: Pick<CombatRegistry, 'get' | 'register'> = {
    get: (id) => realCombat.get(id),
    register: vi.fn((state: PlayerCombatState) => {
      calls.push('combat.register')
      if (failCombatRegister) throw new Error('재조립 실패 주입')
      realCombat.register(state)
    }),
  }
  const markCharacterDirty = vi.fn((_id: string, _character: Character) => {
    calls.push('mark')
  })
  const sent: ServerEvent[] = []
  const sendToCharacter = vi.fn((_to: string, event: ServerEvent) => {
    calls.push(`send:${event.type}`)
    if (failFirstSend) {
      failFirstSend = false
      throw new Error('송신 실패 주입')
    }
    sent.push(event)
  })
  const logger = {
    warn: vi.fn(),
    error: vi.fn<(context: Record<string, unknown>, message: string) => void>(),
  }
  const deps = {
    liveRegistry,
    combatRegistry,
    markCharacterDirty,
    sendToCharacter,
    logger,
  } satisfies UpDmgExpiryDeps
  const expire = createUpDmgExpiry(deps)

  const enterLiveOnly = (character: Character): LiveCharacter => {
    const live = { character, inventory: [] }
    realLive.register(live)
    return live
  }
  /** 라이브 엔트리와 (`UNTIL` 시각 활성 판정으로 합성한) 전투상태를 등록한다. */
  const enterWithCombat = (
    character: Character,
    vitals: { hpCurrent: number; mpCurrent: number },
  ): PlayerCombatState => {
    const live = enterLiveOnly(character)
    const state = {
      ...assemblePlayerCombatState(live, composeCharacterFlags(character, UNTIL)),
      ...vitals,
    }
    realCombat.register(state)
    return state
  }
  const setFail = (fail: boolean): void => {
    failCombatRegister = fail
  }
  const setFailFirstSend = (): void => {
    failFirstSend = true
  }

  return {
    expire,
    calls,
    sent,
    logger,
    markCharacterDirty,
    liveRegistry,
    combatRegistry,
    realLive,
    realCombat,
    enterLiveOnly,
    enterWithCombat,
    setFail,
    setFailFirstSend,
  }
}

/** 같은 틱에 활보법·잠력격발·신원법이 만료되고, 기공집결은 활성, 참선은 이미 꺼진 캐릭터. */
const mixedCharacter = (overrides: Partial<Character> = {}): Character =>
  makeCharacter({
    _id: ID,
    hpCurrent: 150,
    mpCurrent: 140,
    upDmg: { until: UNTIL, readyAt: 2200 },
    selfBuffs: {
      haste: { until: UNTIL, readyAt: 3000 },
      pray: { until: UNTIL - 10, readyAt: 3100 },
      power: { until: UNTIL + 100, readyAt: 3200 },
      meditate: { until: null, readyAt: 3300 },
    },
    ...overrides,
  })

afterEach(() => {
  vi.clearAllMocks()
})

describe('createUpDmgExpiry — 잠력격발과 자기 강화 기술 함께 정리', () => {
  it('같은 틱 만료는 원본 순서로 통지하고 character:stats 1개, 재조립·register·마킹 각 1회', () => {
    const t = setup()
    const character = mixedCharacter()
    const state = t.enterWithCombat(character, { hpCurrent: 42, mpCurrent: 7 })
    expect(F_ISSET(state.flags, PHASTE)).toBe(true)
    expect(F_ISSET(state.flags, PUPDMG)).toBe(true)

    expect(t.expire(ID, EXPIRED_NOW)).toBe('expired')

    expect(t.calls).toEqual([
      'combat.register',
      'live.register',
      'mark',
      'send:skill:selfBuffExpired',
      'send:combat:upDmgExpired',
      'send:skill:selfBuffExpired',
      'send:character:stats',
    ])
    const final: Character = {
      ...character,
      hpCurrent: 42,
      mpCurrent: 7,
      upDmg: { until: null, readyAt: 2200 },
      selfBuffs: {
        haste: { until: null, readyAt: 3000 },
        pray: { until: null, readyAt: 3100 },
        power: { until: UNTIL + 100, readyAt: 3200 },
        meditate: { until: null, readyAt: 3300 },
      },
    }
    expect(t.sent).toEqual([
      { type: 'skill:selfBuffExpired', skill: 'haste' },
      { type: 'combat:upDmgExpired' },
      { type: 'skill:selfBuffExpired', skill: 'pray' },
      characterStatsEvent(final, EXPIRED_NOW),
    ])
    expect(t.realLive.get(ID)?.character).toEqual(final)
    expect(t.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(t.markCharacterDirty.mock.calls[0]?.[1]).toBe(t.realLive.get(ID)?.character)

    // 재조립된 전투상태 — 만료 효과 비트는 꺼지고 활성 기공집결 비트는 남는다.
    const refreshed = t.realCombat.get(ID)
    expect(F_ISSET(refreshed?.flags ?? '', PHASTE)).toBe(false)
    expect(F_ISSET(refreshed?.flags ?? '', PPRAYD)).toBe(false)
    expect(F_ISSET(refreshed?.flags ?? '', PUPDMG)).toBe(false)
    expect(F_ISSET(refreshed?.flags ?? '', PPOWER)).toBe(true)
  })

  it('첫 만료 통지 송신이 던져도 나머지 효과 통지와 character:stats는 나간다(효과별 격리)', () => {
    const t = setup()
    t.enterLiveOnly(mixedCharacter())
    t.setFailFirstSend()

    expect(t.expire(ID, EXPIRED_NOW)).toBe('expired')

    expect(t.calls.filter((call) => call.startsWith('send:'))).toEqual([
      'send:skill:selfBuffExpired',
      'send:combat:upDmgExpired',
      'send:skill:selfBuffExpired',
      'send:character:stats',
    ])
    expect(t.sent.map((event) => event.type)).toEqual([
      'combat:upDmgExpired',
      'skill:selfBuffExpired',
      'character:stats',
    ])
    expect(t.logger.error).toHaveBeenCalledTimes(1)
    expect(t.markCharacterDirty).toHaveBeenCalledTimes(1)
  })

  it('일부만 만료되면 활성 엔트리는 유지하고 readyAt을 보존한다', () => {
    const t = setup()
    const character = makeCharacter({
      _id: ID,
      selfBuffs: {
        haste: { until: UNTIL, readyAt: 3000 },
        accurate: { until: UNTIL + 5, readyAt: 3100 },
        meditate: { until: null, readyAt: 3300 },
      },
    })
    t.enterLiveOnly(character)

    expect(t.expire(ID, EXPIRED_NOW)).toBe('expired')

    const selfBuffs = t.realLive.get(ID)?.character.selfBuffs
    expect(selfBuffs).toEqual({
      haste: { until: null, readyAt: 3000 },
      accurate: { until: UNTIL + 5, readyAt: 3100 },
      meditate: { until: null, readyAt: 3300 },
    })
    expect(selfBuffs?.accurate).toBe(character.selfBuffs?.accurate)
    expect(selfBuffs?.meditate).toBe(character.selfBuffs?.meditate)
  })

  it('upDmg 없이 selfBuffs만 만료된 캐릭터도 정리한다(전투상태 미등록이면 재조립 없음)', () => {
    const t = setup()
    t.enterLiveOnly(
      makeCharacter({ _id: ID, selfBuffs: { meditate: { until: UNTIL, readyAt: 3000 } } }),
    )

    expect(t.expire(ID, EXPIRED_NOW)).toBe('expired')

    expect(t.calls).toEqual([
      'live.register',
      'mark',
      'send:skill:selfBuffExpired',
      'send:character:stats',
    ])
    expect(t.sent[0]).toEqual({ type: 'skill:selfBuffExpired', skill: 'meditate' })
    expect(t.realLive.get(ID)?.character.selfBuffs?.meditate).toEqual({
      until: null,
      readyAt: 3000,
    })
    expect('upDmg' in (t.realLive.get(ID)?.character ?? {})).toBe(false)
    expect(t.combatRegistry.register).not.toHaveBeenCalled()
  })

  it('정리 대상이 없으면 none이고 송신 0회', () => {
    const t = setup()
    t.enterWithCombat(
      makeCharacter({
        _id: ID,
        upDmg: { until: null, readyAt: 2200 },
        selfBuffs: { haste: { until: EXPIRED_NOW, readyAt: 3000 } },
      }),
      { hpCurrent: 10, mpCurrent: 5 },
    )

    expect(t.expire(ID, EXPIRED_NOW)).toBe('none')
    expect(t.calls).toEqual([])
  })

  it('정리 뒤 같은 효과를 다시 처리하지 않는다', () => {
    const t = setup()
    t.enterLiveOnly(mixedCharacter())

    expect(t.expire(ID, EXPIRED_NOW)).toBe('expired')
    expect(t.expire(ID, EXPIRED_NOW + 1)).toBe('none')
  })

  it('재조립이 던지면 failed, 라이브 문서·등록 전투상태·마킹 불변, 연속 실패 로그는 60회마다 1번', () => {
    const t = setup()
    const character = mixedCharacter()
    const state = t.enterWithCombat(character, { hpCurrent: 42, mpCurrent: 7 })
    t.setFail(true)

    expect(t.expire(ID, EXPIRED_NOW)).toBe('failed')

    expect(t.liveRegistry.register).not.toHaveBeenCalled()
    expect(t.markCharacterDirty).not.toHaveBeenCalled()
    expect(t.sent).toEqual([])
    expect(t.realLive.get(ID)?.character).toBe(character)
    expect(t.realCombat.get(ID)).toBe(state)
    expect(t.logger.error).toHaveBeenCalledTimes(1)
    expect(t.logger.error.mock.calls[0]?.[0]).toMatchObject({
      characterId: ID,
      step: 'rebuild',
      consecutiveFailures: 1,
    })

    for (let i = 1; i < 60; i++) expect(t.expire(ID, EXPIRED_NOW + i)).toBe('failed')
    expect(t.logger.error).toHaveBeenCalledTimes(1)
    expect(t.expire(ID, EXPIRED_NOW + 60)).toBe('failed')
    expect(t.logger.error).toHaveBeenCalledTimes(2)
    expect(t.logger.error.mock.calls[1]?.[0]).toMatchObject({ consecutiveFailures: 61 })
  })

  it('마지막 character:stats.stats는 만료 뒤 유효값(base)이다', () => {
    const t = setup()
    const character = makeCharacter({
      _id: ID,
      selfBuffs: {
        haste: { until: UNTIL, readyAt: 3000 },
        pray: { until: UNTIL, readyAt: 3100 },
      },
    })
    // 만료 직전에는 가산이 붙어 있다.
    const before = characterStatsEvent(character, UNTIL)
    const hasteDelta = SELF_BUFF_RULES.haste.statDelta?.delta ?? 0
    expect(before.stats).not.toEqual(character.stats)
    expect(hasteDelta).toBeGreaterThan(0)
    t.enterLiveOnly(character)

    expect(t.expire(ID, EXPIRED_NOW)).toBe('expired')

    const last = t.sent.at(-1)
    expect(last?.type).toBe('character:stats')
    expect(last?.type === 'character:stats' ? last.stats : undefined).toEqual(character.stats)
  })
})
