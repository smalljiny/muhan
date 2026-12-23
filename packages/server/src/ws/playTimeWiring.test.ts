import { describe, it, expect, vi } from 'vitest'
import { PLAYED_SECONDS_MAX, type Character } from 'shared'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { composeCharacterFlags } from '../character/flags.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import {
  PLAY_TIME_ACCRUAL_INTERVAL_SEC,
  PLAY_TIME_STEP_MAX_SEC,
  createPlayTimeLedger,
} from './playTimeWiring.js'

/**
 * 누적 접속 시간 원장(vote-booth-ballot 스펙 §3.2.2) — 원본 `update_ply`의 `interval += t - ltime`
 * (player.c:348-358)과 20초 주기(update.c:49-50), 종료 정산 `uninit_ply`(player.c:325)를 가짜 벽시계로 고정한다.
 */

const START_MS = 1_765_000_000_000
const ID = 'char-1'

function setup(...characters: Character[]) {
  const liveRegistry = createLiveCharacterRegistry()
  const combatRegistry = createCombatRegistry()
  const markCharacterDirty = vi.fn<(id: string, character: Character) => void>()
  const logger = { warn: vi.fn(), error: vi.fn() }
  const clock = { ms: START_MS }
  for (const character of characters) liveRegistry.register({ character, inventory: [] })
  const ledger = createPlayTimeLedger({
    liveRegistry,
    combatRegistry,
    markCharacterDirty,
    wallNowMs: () => clock.ms,
    logger,
  })
  const played = (id = ID): number | undefined => liveRegistry.get(id)?.character.playedSeconds
  /** 벽시계를 옮기고 처리기를 한 번 부른다. */
  const advance = (ms: number): void => {
    clock.ms += ms
    ledger.tick()
  }
  return {
    liveRegistry,
    combatRegistry,
    markCharacterDirty,
    logger,
    clock,
    ledger,
    played,
    advance,
  }
}

describe('createPlayTimeLedger — tick', () => {
  it('주기는 20초(update.c:49-50), 한 번에 더하는 상한은 300초다', () => {
    expect(PLAY_TIME_ACCRUAL_INTERVAL_SEC).toBe(20)
    expect(PLAY_TIME_STEP_MAX_SEC).toBe(300)
  })

  it('첫 관측은 기준점만 세우고 누적하지 않는다(player.c:121-126, 접속 전 시간 제외)', () => {
    const h = setup(makeCharacter())

    h.ledger.tick()

    expect(h.played()).toBeUndefined()
    expect(h.markCharacterDirty).not.toHaveBeenCalled()
  })

  it('19.999초는 누적하지 않고 20초에 20을 더해 등록·마킹한다', () => {
    const h = setup(makeCharacter({ playedSeconds: 100 }))
    h.ledger.tick()

    h.advance(19_999)
    expect(h.played()).toBe(100)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()

    h.advance(1)
    expect(h.played()).toBe(120)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(ID, h.liveRegistry.get(ID)?.character)
  })

  it('20.7초는 20을 더하고 남는 0.7초를 다음 주기로 넘긴다', () => {
    const h = setup(makeCharacter())
    h.ledger.tick()

    h.advance(20_700)
    expect(h.played()).toBe(20)

    // 기준점은 +20초다 — 19.3초만 더 지나도 다음 20초가 찬다.
    h.advance(19_299)
    expect(h.played()).toBe(20)
    h.advance(1)
    expect(h.played()).toBe(40)
  })

  it('벽시계가 역행하면 0을 더하고 역행한 시각부터 다시 센다', () => {
    const h = setup(makeCharacter())
    h.ledger.tick()

    h.advance(-3_600_000)
    expect(h.played()).toBeUndefined()

    h.advance(20_000)
    expect(h.played()).toBe(20)
  })

  it('300초 걸음은 그대로, 301초 걸음은 300으로 자르고 지금을 기준점으로 삼는다', () => {
    const h = setup(makeCharacter())
    h.ledger.tick()

    h.advance(300_000)
    expect(h.played()).toBe(300)

    h.advance(301_000)
    expect(h.played()).toBe(600)
    // 잘린 1초가 기준점에 남지 않는다.
    h.advance(19_999)
    expect(h.played()).toBe(600)
    h.advance(1)
    expect(h.played()).toBe(620)
  })

  it('누적은 32비트 상한에서 포화한다', () => {
    const h = setup(makeCharacter({ playedSeconds: PLAYED_SECONDS_MAX - 1 }))
    h.ledger.tick()

    h.advance(20_000)

    expect(h.played()).toBe(PLAYED_SECONDS_MAX)
  })

  it('레지스트리에서 빠진 플레이어의 기준점을 지운다 — 다시 나타나면 새 관측이다', () => {
    const character = makeCharacter()
    const h = setup(character)
    h.ledger.tick()

    h.liveRegistry.remove(ID)
    h.advance(10_000)
    h.liveRegistry.register({ character, inventory: [] })
    h.advance(15_000)
    expect(h.played()).toBeUndefined()

    h.advance(20_000)
    expect(h.played()).toBe(20)
  })

  it('확정 문서는 등록 전투상태의 hp·mp를 싣고 인벤토리는 그대로 둔다', () => {
    const character = makeCharacter({ hpCurrent: 42, mpCurrent: 15 })
    const h = setup(character)
    const state = assemblePlayerCombatState(
      { character, inventory: [] },
      composeCharacterFlags(character, 0),
    )
    state.hpCurrent = 9
    state.mpCurrent = 3
    h.combatRegistry.register(state)
    const inventory = h.liveRegistry.get(ID)?.inventory
    h.ledger.tick()

    h.advance(20_000)

    const saved = expect.objectContaining({
      hpCurrent: 9,
      mpCurrent: 3,
      playedSeconds: 20,
    }) as unknown
    expect(h.liveRegistry.get(ID)?.character).toEqual(saved)
    expect(h.markCharacterDirty).toHaveBeenCalledWith(ID, saved)
    expect(h.liveRegistry.get(ID)?.inventory).toBe(inventory)
    expect(h.combatRegistry.get(ID)).toBe(state)
  })

  it('한 플레이어의 등록이 throw해도 다른 플레이어를 누적하고 로그에 err·characterId를 남긴다', () => {
    const h = setup(makeCharacter({ _id: 'bad' }), makeCharacter({ _id: 'good' }))
    h.ledger.tick()
    const failure = new Error('등록 실패')
    const register = h.liveRegistry.register.bind(h.liveRegistry)
    vi.spyOn(h.liveRegistry, 'register').mockImplementation((live) => {
      if (live.character._id === 'bad') throw failure
      register(live)
    })

    expect(() => h.advance(20_000)).not.toThrow()

    expect(h.played('bad')).toBeUndefined()
    expect(h.played('good')).toBe(20)
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(h.logger.error).toHaveBeenCalledWith(
      { err: failure, characterId: 'bad' },
      expect.any(String),
    )

    // 기준점은 확정 전에 옮겨져 다음 1초 tick이 재시도·로그를 반복하지 않는다.
    h.advance(1_000)
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it('벽시계 읽기가 throw하면 로그만 남기고 tick이 던지지 않는다', () => {
    const logger = { warn: vi.fn(), error: vi.fn() }
    const failure = new Error('시계 실패')
    const ledger = createPlayTimeLedger({
      liveRegistry: createLiveCharacterRegistry(),
      combatRegistry: createCombatRegistry(),
      markCharacterDirty: vi.fn(),
      wallNowMs: () => {
        throw failure
      },
      logger,
    })

    expect(() => ledger.tick()).not.toThrow()
    expect(logger.error).toHaveBeenCalledWith({ err: failure }, expect.any(String))
  })
})

describe('createPlayTimeLedger — settle(세션 종료, player.c:325)', () => {
  it('기준점이 없으면 같은 문서를 돌려주고 키를 만들지 않는다', () => {
    const character = makeCharacter()
    const h = setup(character)

    const settled = h.ledger.settle(ID, character)

    expect(settled).toBe(character)
    expect('playedSeconds' in settled).toBe(false)
  })

  it('20초 미만도 정산하고, 입력 문서는 바꾸지 않으며, 다음 tick이 새로 관측한다', () => {
    const character = makeCharacter({ playedSeconds: 7 })
    const h = setup(character)
    h.ledger.tick()
    h.clock.ms += 5_900

    expect(h.ledger.settle(ID, character).playedSeconds).toBe(12)
    expect(character.playedSeconds).toBe(7)
    expect(h.markCharacterDirty).not.toHaveBeenCalled()

    // 기준점이 지워져 다시 정산해도 더하지 않는다.
    expect(h.ledger.settle(ID, character)).toBe(character)
    h.advance(20_000)
    expect(h.played()).toBe(7)
    h.advance(20_000)
    expect(h.played()).toBe(27)
  })

  it.each([
    { name: '같은 시각', stepMs: 0 },
    { name: '0.999초 뒤', stepMs: 999 },
    { name: '시각이 거꾸로 간 뒤', stepMs: -60_000 },
  ])('$name 정산은 받은 문서를 그대로 돌려주고 기준점을 지운다', ({ stepMs }) => {
    const character = makeCharacter()
    const h = setup(character)
    h.ledger.tick()
    h.clock.ms += stepMs

    const settled = h.ledger.settle(ID, character)

    expect('playedSeconds' in settled).toBe(false)
    expect(settled).toBe(character)
    // 기준점이 남아 있으면 여기서 시간이 더해진다.
    h.clock.ms += 100_000
    expect(h.ledger.settle(ID, character)).toBe(character)
  })

  it('키가 없던 문서도 1초부터는 정산한다', () => {
    const character = makeCharacter()
    const h = setup(character)
    h.ledger.tick()
    h.clock.ms += 1_000

    expect(h.ledger.settle(ID, character).playedSeconds).toBe(1)
  })

  it.each([
    { name: '역행', stepMs: -60_000, expected: 100 },
    { name: '301초', stepMs: 301_000, expected: 400 },
  ])('$name 걸음은 tick과 같은 규칙으로 정산한다', ({ stepMs, expected }) => {
    const character = makeCharacter({ playedSeconds: 100 })
    const h = setup(character)
    h.ledger.tick()
    h.clock.ms += stepMs

    expect(h.ledger.settle(ID, character).playedSeconds).toBe(expected)
  })
})
