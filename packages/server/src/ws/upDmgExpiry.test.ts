import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Character, ServerEvent } from 'shared'
import { composeCharacterFlags } from '../character/flags.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry, type CombatRegistry } from '../combat/combatRegistry.js'
import type { PlayerCombatState } from '../combat/playerState.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { F_ISSET, PUPDMG } from '../world/hexFlags.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacter,
  type LiveCharacterRegistry,
} from '../world/liveCharacterRegistry.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import { createUpDmgExpiry, type UpDmgExpiryDeps } from './upDmgExpiry.js'

/**
 * 잠력격발 만료 정리 루틴(스펙 §3.5 "처리 단계" (a)–(f)·실패 경계, D20). 라이브·전투 레지스트리는 실물을
 * 감싸 호출 순서를 기록하고, 마킹·전송·로거만 fake로 둔다.
 */

const ID = 'char-up'
const UNTIL = 1120
const READY_AT = 2200
/** 정리 전 만료값이 되는 첫 틱. */
const EXPIRED_NOW = UNTIL + 1

interface SetupOptions {
  readonly markCharacterDirty?: UpDmgExpiryDeps['markCharacterDirty']
  readonly sendToCharacter?: UpDmgExpiryDeps['sendToCharacter']
  /** 전투상태 register를 던지게 한다 — (b) 재조립 실패 주입. */
  readonly failCombatRegister?: boolean
}

function setup(options: SetupOptions = {}) {
  const calls: string[] = []
  const realLive = createLiveCharacterRegistry()
  const realCombat = createCombatRegistry()
  let failCombatRegister = false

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
  const markCharacterDirty = vi.fn((id: string, character: Character) => {
    calls.push('mark')
    options.markCharacterDirty?.(id, character)
  })
  const sent: Array<{ to: string; event: ServerEvent }> = []
  const sendToCharacter = vi.fn((to: string, event: ServerEvent) => {
    calls.push(`send:${event.type}`)
    sent.push({ to, event })
    options.sendToCharacter?.(to, event)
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

  /** 라이브 엔트리만 등록한다(전투상태 미등록). 기록은 비운다. */
  const enterLiveOnly = (character: Character): LiveCharacter => {
    const live = { character, inventory: [] }
    realLive.register(live)
    return live
  }
  /** 라이브 엔트리와 (활성 판정 시각 `assembleAt`으로 합성한) 전투상태를 등록한다. */
  const enterWithCombat = (
    character: Character,
    vitals: { hpCurrent: number; mpCurrent: number },
    assembleAt = UNTIL,
  ): { live: LiveCharacter; state: PlayerCombatState } => {
    const live = enterLiveOnly(character)
    const state = {
      ...assemblePlayerCombatState(live, composeCharacterFlags(character, assembleAt)),
      ...vitals,
    }
    realCombat.register(state)
    return { live, state }
  }
  const arm = (): void => {
    failCombatRegister = options.failCombatRegister === true
  }
  /** 재조립 실패 주입을 켜고 끈다 — 연속 실패·재시도 시나리오용. */
  const setFail = (fail: boolean): void => {
    failCombatRegister = fail
  }

  return {
    deps,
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
    arm,
    setFail,
  }
}

const expiredCharacter = (overrides: Partial<Character> = {}): Character =>
  makeCharacter({
    _id: ID,
    hpCurrent: 150,
    mpCurrent: 140,
    upDmg: { until: UNTIL, readyAt: READY_AT },
    ...overrides,
  })

afterEach(() => {
  vi.clearAllMocks()
})

describe('createUpDmgExpiry — 대상 아님', () => {
  const cases: Array<[string, Partial<Character>, number]> = [
    ['upDmg 키 부재', {}, EXPIRED_NOW],
    ['upDmg null', { upDmg: null }, EXPIRED_NOW],
    ['until null', { upDmg: { until: null, readyAt: READY_AT } }, EXPIRED_NOW],
    ['now < until', { upDmg: { until: UNTIL, readyAt: READY_AT } }, UNTIL - 1],
    ['now === until (아직 활성)', { upDmg: { until: UNTIL, readyAt: READY_AT } }, UNTIL],
  ]

  it.each(cases)('%s → none, 부작용 0', (_label, overrides, now) => {
    const t = setup()
    t.enterWithCombat(makeCharacter({ _id: ID, ...overrides }), { hpCurrent: 10, mpCurrent: 5 })

    expect(t.expire(ID, now)).toBe('none')
    expect(t.calls).toEqual([])
    expect(t.logger.error).not.toHaveBeenCalled()
  })

  it('라이브 엔트리가 없으면 none, 부작용 0', () => {
    const t = setup()

    expect(t.expire(ID, EXPIRED_NOW)).toBe('none')
    expect(t.calls).toEqual([])
  })
})

describe('createUpDmgExpiry — 전투상태 미등록', () => {
  it('최종 문서 하나로 register → mark → 만료 이벤트 → character:stats, hp·mp 클램프 없음(D6)', () => {
    const t = setup()
    // 기본 최대치를 넘는 현재치(활성 중 회복분) — 만료해도 깎지 않는다.
    const character = expiredCharacter({ hpCurrent: 999, mpCurrent: 888 })
    t.enterLiveOnly(character)

    expect(t.expire(ID, EXPIRED_NOW)).toBe('expired')

    const final = { ...character, upDmg: { until: null, readyAt: READY_AT } }
    expect(t.calls).toEqual([
      'live.register',
      'mark',
      'send:combat:upDmgExpired',
      'send:character:stats',
    ])
    expect(t.realLive.get(ID)?.character).toEqual(final)
    expect(t.markCharacterDirty).toHaveBeenCalledWith(ID, final)
    // register·mark가 같은 문서를 쓴다.
    expect(t.markCharacterDirty.mock.calls[0]?.[1]).toBe(t.realLive.get(ID)?.character)
    expect(t.sent).toEqual([
      { to: ID, event: { type: 'combat:upDmgExpired' } },
      { to: ID, event: characterStatsEvent(final, EXPIRED_NOW) },
    ])
    expect(t.realLive.get(ID)?.character.hpCurrent).toBe(999)
    expect(t.realLive.get(ID)?.character.mpCurrent).toBe(888)
    expect(t.combatRegistry.register).not.toHaveBeenCalled()
  })

  it('입력 라이브 엔트리·문서를 변형하지 않는다', () => {
    const t = setup()
    const character = expiredCharacter()
    const live = t.enterLiveOnly(character)
    const before = structuredClone(live)

    t.expire(ID, EXPIRED_NOW)

    expect(live).toEqual(before)
    expect(character.upDmg).toEqual({ until: UNTIL, readyAt: READY_AT })
  })

  it('정리 뒤 같은 now로 다시 부르면 none(같은 만료 재처리 없음)', () => {
    const t = setup()
    t.enterLiveOnly(expiredCharacter())

    expect(t.expire(ID, EXPIRED_NOW)).toBe('expired')
    expect(t.expire(ID, EXPIRED_NOW + 1)).toBe('none')
    expect(t.sent).toHaveLength(2)
  })
})

describe('createUpDmgExpiry — 전투상태 등록', () => {
  it('기준 문서는 applyVitals(live, 등록 상태), 재조립이 register 전, 새 flags에 PUPDMG 없음', () => {
    const t = setup()
    const character = expiredCharacter()
    const { state } = t.enterWithCombat(character, { hpCurrent: 42, mpCurrent: 7 })
    expect(F_ISSET(state.flags, PUPDMG)).toBe(true)

    expect(t.expire(ID, EXPIRED_NOW)).toBe('expired')

    const final = {
      ...character,
      hpCurrent: 42,
      mpCurrent: 7,
      upDmg: { until: null, readyAt: READY_AT },
    }
    expect(t.calls).toEqual([
      'combat.register',
      'live.register',
      'mark',
      'send:combat:upDmgExpired',
      'send:character:stats',
    ])
    expect(t.realLive.get(ID)?.character).toEqual(final)
    expect(t.markCharacterDirty).toHaveBeenCalledWith(ID, final)
    expect(t.sent[1]).toEqual({ to: ID, event: characterStatsEvent(final, EXPIRED_NOW) })

    const refreshed = t.realCombat.get(ID)
    expect(refreshed).not.toBe(state)
    expect(F_ISSET(refreshed?.flags ?? '', PUPDMG)).toBe(false)
    expect(refreshed?.hpCurrent).toBe(42)
    expect(refreshed?.mpCurrent).toBe(7)
  })

  it('전투상태 hp가 음수면 applyVitals가 0으로 클램프한 값을 쓴다(하한만, 상한 없음)', () => {
    const t = setup()
    t.enterWithCombat(expiredCharacter(), { hpCurrent: -3, mpCurrent: 900 })

    t.expire(ID, EXPIRED_NOW)

    expect(t.realLive.get(ID)?.character.hpCurrent).toBe(0)
    expect(t.realLive.get(ID)?.character.mpCurrent).toBe(900)
  })
})

describe('createUpDmgExpiry — 실패 경계(D20)', () => {
  it('(b) 재조립이 던지면 register·mark·send 0회, 라이브·전투상태 불변, 로그 1건, failed', () => {
    const t = setup({ failCombatRegister: true })
    const character = expiredCharacter()
    const { state } = t.enterWithCombat(character, { hpCurrent: 42, mpCurrent: 7 })
    t.arm()

    expect(t.expire(ID, EXPIRED_NOW)).toBe('failed')

    expect(t.liveRegistry.register).not.toHaveBeenCalled()
    expect(t.markCharacterDirty).not.toHaveBeenCalled()
    expect(t.sent).toEqual([])
    expect(t.realLive.get(ID)?.character).toBe(character)
    expect(t.realLive.get(ID)?.character.upDmg?.until).toBe(UNTIL)
    expect(t.realCombat.get(ID)).toBe(state)
    expect(t.logger.error).toHaveBeenCalledTimes(1)
    expect(t.logger.error.mock.calls[0]?.[0]).toMatchObject({ characterId: ID, step: 'rebuild' })
  })

  it('(d) 마킹이 던지면 로그를 남기고 (e)·(f)를 이어 간다, expired', () => {
    const t = setup({
      markCharacterDirty: () => {
        throw new Error('마킹 실패 주입')
      },
    })
    t.enterLiveOnly(expiredCharacter())

    expect(t.expire(ID, EXPIRED_NOW)).toBe('expired')

    expect(t.realLive.get(ID)?.character.upDmg).toEqual({ until: null, readyAt: READY_AT })
    expect(t.sent.map(({ event }) => event.type)).toEqual([
      'combat:upDmgExpired',
      'character:stats',
    ])
    expect(t.logger.error).toHaveBeenCalledTimes(1)
  })

  it('(e) 만료 이벤트 송신이 던져도 (f) character:stats를 보낸다', () => {
    const t = setup({
      sendToCharacter: (_to, event) => {
        if (event.type === 'combat:upDmgExpired') throw new Error('송신 실패 주입')
      },
    })
    t.enterLiveOnly(expiredCharacter())

    expect(t.expire(ID, EXPIRED_NOW)).toBe('expired')

    expect(t.sent.map(({ event }) => event.type)).toEqual([
      'combat:upDmgExpired',
      'character:stats',
    ])
    expect(t.logger.error).toHaveBeenCalledTimes(1)
  })

  it('(f) character:stats 송신이 던지면 로그만 남기고 예외가 밖으로 나가지 않는다', () => {
    const t = setup({
      sendToCharacter: (_to, event) => {
        if (event.type === 'character:stats') throw new Error('송신 실패 주입')
      },
    })
    t.enterLiveOnly(expiredCharacter())

    expect(() => t.expire(ID, EXPIRED_NOW)).not.toThrow()
    expect(t.logger.error).toHaveBeenCalledTimes(1)
  })

  it('로거 자체가 던져도 (e)·(f) 격리가 유지된다', () => {
    const t = setup({
      sendToCharacter: () => {
        throw new Error('송신 실패 주입')
      },
    })
    t.logger.error.mockImplementation(() => {
      throw new Error('로거 실패')
    })
    t.enterLiveOnly(expiredCharacter())

    expect(() => t.expire(ID, EXPIRED_NOW)).not.toThrow()
    expect(t.sent).toHaveLength(2)
  })
})

describe('createUpDmgExpiry — 재조립 연속 실패 로그 억제', () => {
  /** 재조립이 실패하도록 만료값 캐릭터와 전투상태를 등록한다. */
  const enterFailing = (t: ReturnType<typeof setup>): void => {
    t.enterWithCombat(expiredCharacter(), { hpCurrent: 42, mpCurrent: 7 })
    t.setFail(true)
  }

  it('같은 캐릭터의 연속 실패는 첫 실패와 이후 60회마다 1번만 error 로그를 남긴다', () => {
    const t = setup()
    enterFailing(t)

    for (let i = 0; i < 60; i++) expect(t.expire(ID, EXPIRED_NOW + i)).toBe('failed')
    expect(t.logger.error).toHaveBeenCalledTimes(1)
    expect(t.logger.error.mock.calls[0]?.[0]).toMatchObject({
      characterId: ID,
      step: 'rebuild',
      consecutiveFailures: 1,
    })

    expect(t.expire(ID, EXPIRED_NOW + 60)).toBe('failed')
    expect(t.logger.error).toHaveBeenCalledTimes(2)
    expect(t.logger.error.mock.calls[1]?.[0]).toMatchObject({
      characterId: ID,
      step: 'rebuild',
      consecutiveFailures: 61,
    })

    for (let i = 61; i < 120; i++) t.expire(ID, EXPIRED_NOW + i)
    expect(t.logger.error).toHaveBeenCalledTimes(2)
    t.expire(ID, EXPIRED_NOW + 120)
    expect(t.logger.error).toHaveBeenCalledTimes(3)
  })

  it('억제 중에도 매 호출이 재조립을 다시 시도한다(다음 틱 재시도 유지)', () => {
    const t = setup()
    enterFailing(t)

    for (let i = 0; i < 5; i++) t.expire(ID, EXPIRED_NOW + i)

    expect(t.combatRegistry.register).toHaveBeenCalledTimes(5)
  })

  it('실패 뒤 재시도가 성공하면 expired와 만료 통지 1회, 카운트가 초기화된다', () => {
    const t = setup()
    enterFailing(t)
    expect(t.expire(ID, EXPIRED_NOW)).toBe('failed')
    expect(t.expire(ID, EXPIRED_NOW + 1)).toBe('failed')
    expect(t.sent).toEqual([])

    t.setFail(false)
    expect(t.expire(ID, EXPIRED_NOW + 2)).toBe('expired')
    expect(t.expire(ID, EXPIRED_NOW + 3)).toBe('none')
    expect(t.sent.filter(({ event }) => event.type === 'combat:upDmgExpired')).toHaveLength(1)
    expect(t.realLive.get(ID)?.character.upDmg).toEqual({ until: null, readyAt: READY_AT })

    // 성공 뒤 새 만료가 다시 실패하면 첫 실패로 센다.
    t.enterWithCombat(expiredCharacter(), { hpCurrent: 42, mpCurrent: 7 })
    t.setFail(true)
    t.expire(ID, EXPIRED_NOW + 4)
    expect(t.logger.error).toHaveBeenCalledTimes(2)
    expect(t.logger.error.mock.calls[1]?.[0]).toMatchObject({ consecutiveFailures: 1 })
  })

  it('다른 경로가 정리해 대상이 아니게 되면(none) 카운트가 초기화된다', () => {
    const t = setup()
    enterFailing(t)
    t.expire(ID, EXPIRED_NOW)
    t.expire(ID, EXPIRED_NOW + 1)

    // 다른 경로(연마 해제 등)가 until을 null로 정리했다.
    t.realLive.register({
      character: expiredCharacter({ upDmg: { until: null, readyAt: READY_AT } }),
      inventory: [],
    })
    expect(t.expire(ID, EXPIRED_NOW + 2)).toBe('none')

    t.realLive.register({ character: expiredCharacter(), inventory: [] })
    t.expire(ID, EXPIRED_NOW + 3)
    expect(t.logger.error).toHaveBeenCalledTimes(2)
    expect(t.logger.error.mock.calls[1]?.[0]).toMatchObject({ consecutiveFailures: 1 })
  })

  it('퇴장(라이브 미등록)한 캐릭터의 카운트는 본인 호출이 없어도 다른 캐릭터 호출에서 지운다', () => {
    const t = setup()
    enterFailing(t)
    t.expire(ID, EXPIRED_NOW)
    t.expire(ID, EXPIRED_NOW + 1)

    t.realLive.remove(ID)
    t.enterLiveOnly(makeCharacter({ _id: 'char-other' }))
    expect(t.expire('char-other', EXPIRED_NOW + 2)).toBe('none')

    // 재진입 — 새 세션의 첫 실패로 센다.
    t.realLive.register({ character: expiredCharacter(), inventory: [] })
    t.expire(ID, EXPIRED_NOW + 3)
    expect(t.logger.error).toHaveBeenCalledTimes(2)
    expect(t.logger.error.mock.calls[1]?.[0]).toMatchObject({ consecutiveFailures: 1 })
  })

  it('캐릭터마다 따로 센다', () => {
    const t = setup()
    enterFailing(t)
    t.enterWithCombat(expiredCharacter({ _id: 'char-b' }), { hpCurrent: 1, mpCurrent: 1 })

    t.expire(ID, EXPIRED_NOW)
    t.expire('char-b', EXPIRED_NOW)
    t.expire(ID, EXPIRED_NOW + 1)
    t.expire('char-b', EXPIRED_NOW + 1)

    expect(t.logger.error.mock.calls.map(([fields]) => fields['characterId'])).toEqual([
      ID,
      'char-b',
    ])
  })
})
