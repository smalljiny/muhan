import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, serverEventSchema, type Character, type ServerEvent } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { F_ISSET, MUNKIL, PINVIS } from '../../world/hexFlags.js'
import { minRollRng } from '../../combat/dice.testutil.js'
import { composeCharacterFlags } from '../../character/flags.js'
import {
  NOW,
  attackCommand,
  makeToughCreature,
  receivedBy,
  run,
  setup,
  type AttackHarness,
  type SetupOptions,
} from './attack.testutil.js'

/**
 * combat:attack 핸들러의 투명 해제(#229, 스펙 §3.8, D9·D10·D11).
 *
 * 오라클 `attack_crt`(command5.c:130-136)는 대상 확정 뒤 `F_CLR(PHIDDN)` 바로 다음에 PINVIS를 풀고 "당신의
 * 모습이 서서히 드러났습니다."를 본인에게, "%M의 모습이 서서히 드러났습니다."를 방에 낸다. 포트는 (7b) 은신
 * 해제 바로 뒤에 `releaseInvisibility(id, 'attack')`을 부르고, 활성 투명이었으면 응답 첫 자리에 `world:unveiled`를
 * 싣는다. 쿨다운·대상 미해석·자기 지목 거부는 해제 전에 끊긴다.
 *
 * attack.test.ts(881줄)에 더하지 않고 파일을 나눴다. 부분 mock은 attack.test.ts와 같다.
 */

vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})
vi.mock('../../combat/pvp.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../combat/pvp.js')>()
  return { ...actual, checkPvpGate: vi.fn(actual.checkPvpGate) }
})
vi.mock('../../combat/initiateAttack.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../combat/initiateAttack.js')>()
  return { ...actual, initiateAttack: vi.fn(actual.initiateAttack) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

const ATTACKER = 'char-1'
const OBSERVER = 'char-2'
const SINVIS_KEY = String(SPELL_NO.SINVIS)

function attacker(over: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: ATTACKER,
    name: '공격자',
    buffs: { [SINVIS_KEY]: { until: NOW + 30 } },
    ...over,
  })
}

const observer = (): Character =>
  makeCharacter({ _id: OBSERVER, name: '구경꾼', accountId: 'acc-2' })

/** 투명 해제를 실 헬퍼로 조립하고, flags 리졸버를 라이브 레지스트리 합성으로 둔다. */
function invisibleSetup(options: SetupOptions = {}): AttackHarness {
  // 리졸버가 하네스의 라이브 레지스트리를 읽는다 — 조립 뒤에 채우는 참조 칸.
  const ref: { harness?: AttackHarness } = {}
  const harness = setup({
    character: attacker(),
    others: [observer()],
    creatures: [makeToughCreature()],
    rng: minRollRng,
    invisibilityRelease: true,
    resolveActorFlags: (id) => {
      const live = ref.harness?.liveRegistry.get(id)
      return live === undefined ? '' : composeCharacterFlags(live.character, NOW)
    },
    ...options,
  })
  ref.harness = harness
  return harness
}

function hasSinvis(h: AttackHarness): boolean {
  return SINVIS_KEY in (h.liveRegistry.get(ATTACKER)?.character.buffs ?? {})
}

const UNVEILED: ServerEvent = {
  type: 'world:unveiled',
  actor: { characterId: ATTACKER, name: '공격자' },
  cause: 'attack',
}

describe('createAttackHandler — 투명 해제 지점', () => {
  it('근접 공격 성공 응답의 첫 이벤트는 world:unveiled{cause: attack}이고 투명이 풀린다', () => {
    const h = invisibleSetup()

    const events = run(h.handler, attackCommand('고블린'))

    expect(events.map((e) => e.type)).toEqual([
      'world:unveiled',
      'combat:attacked',
      'character:stats',
    ])
    expect(events[0]).toEqual(UNVEILED)
    for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(h.releaseInvisibility).toHaveBeenCalledTimes(1)
    expect(h.releaseInvisibility).toHaveBeenCalledWith(ATTACKER, 'attack')
    expect(hasSinvis(h)).toBe(false)
  })

  it('방의 다른 점유자는 world:unveiled를 받고 그 뒤에 combat:observed를 받는다', () => {
    const h = invisibleSetup()

    run(h.handler, attackCommand('고블린'))

    const types = receivedBy(h.sendToCharacter, OBSERVER).map((e) => e.type)
    expect(types).toEqual(['world:unveiled', 'combat:observed'])
    expect(receivedBy(h.sendToCharacter, OBSERVER)[0]).toEqual(UNVEILED)
    expect(receivedBy(h.sendToCharacter, ATTACKER)).toEqual([])
    expect(h.broadcastVisibility).toHaveBeenCalledWith(
      h.room,
      { characterId: ATTACKER },
      'revealed',
      'invisibleTo',
    )
  })

  it('등록 전투상태 flags에 PINVIS가 없고 되쓴 문서에도 SINVIS가 없다', () => {
    const h = invisibleSetup()

    run(h.handler, attackCommand('고블린'))

    expect(F_ISSET(h.combatRegistry.get(ATTACKER)?.flags ?? '', PINVIS)).toBe(false)
    const saved = h.markCharacterDirty.mock.calls.filter(([id]) => id === ATTACKER).at(-1)?.[1]
    expect(SINVIS_KEY in (saved?.buffs ?? {})).toBe(false)
  })

  it('은신 해제 바로 뒤에 투명을 푼다(은신 해제 → 투명 해제 순)', () => {
    const h = invisibleSetup({ character: attacker({ hidden: { until: NOW + 30 } }) })

    run(h.handler, attackCommand('고블린'))

    expect(h.releaseStealth.mock.invocationCallOrder[0]).toBeLessThan(
      h.releaseInvisibility.mock.invocationCallOrder[0] ?? 0,
    )
    expect(h.liveRegistry.get(ATTACKER)?.character.hidden).toBeNull()
    expect(hasSinvis(h)).toBe(false)
  })

  it('무적(MUNKIL) 게이트 거부도 투명은 풀리고 응답은 [world:unveiled, error]다', () => {
    const h = invisibleSetup({
      creatures: [makeToughCreature({ flags: flagsHex(MUNKIL) })],
    })

    const events = run(h.handler, attackCommand('고블린', { id: 'c-1' }))

    expect(events.map((e) => e.type)).toEqual(['world:unveiled', 'error'])
    expect(events[0]).toEqual(UNVEILED)
    expect(events[1]).toMatchObject({ code: 'rule_rejected', correlationId: 'c-1' })
    expect(hasSinvis(h)).toBe(false)
  })

  it('만료된 SINVIS 엔트리는 키만 지우고 응답에 world:unveiled를 싣지 않는다', () => {
    const h = invisibleSetup({
      character: attacker({ buffs: { [SINVIS_KEY]: { until: NOW - 1 } } }),
    })

    const events = run(h.handler, attackCommand('고블린'))

    expect(events.map((e) => e.type)).toEqual(['combat:attacked', 'character:stats'])
    expect(hasSinvis(h)).toBe(false)
    expect(receivedBy(h.sendToCharacter, OBSERVER).map((e) => e.type)).toEqual(['combat:observed'])
  })

  it('투명이 아니면 응답·송신이 투명 해제와 무관하다', () => {
    const h = invisibleSetup({ character: attacker({ buffs: {} }) })

    const events = run(h.handler, attackCommand('고블린'))

    expect(events.map((e) => e.type)).toEqual(['combat:attacked', 'character:stats'])
    expect(h.releaseInvisibility).toHaveBeenCalledTimes(1)
    expect(h.broadcastVisibility).not.toHaveBeenCalled()
  })
})

describe('createAttackHandler — 투명 해제 없는 거부 (D10)', () => {
  it('쿨다운 거부는 해제하지 않는다', () => {
    const h = invisibleSetup({
      carry: {
        hpCurrent: 42,
        mpCurrent: 15,
        nextAttackAt: NOW + 5,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
    })

    const events = run(h.handler, attackCommand('고블린'))

    expect(events.map((e) => e.type)).toEqual(['error'])
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
    expect(hasSinvis(h)).toBe(true)
  })

  it('대상 미해석 거부는 해제하지 않는다', () => {
    const h = invisibleSetup()

    const events = run(h.handler, attackCommand('없는놈'))

    expect(events.map((e) => e.type)).toEqual(['error'])
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
    expect(hasSinvis(h)).toBe(true)
  })

  it('자기 지목 거부는 해제하지 않는다', () => {
    const h = invisibleSetup()

    const events = run(h.handler, attackCommand('공격자'))

    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'rule_rejected' })])
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
    expect(hasSinvis(h)).toBe(true)
    expect(receivedBy(h.sendToCharacter, OBSERVER)).toEqual([])
  })
})

describe('createAttackHandler — 투명 해제 뒤 재조회 실패', () => {
  it('되쓰기 직전 재조회가 빈손이어도 error{internal} 앞에 world:unveiled 선두를 유지한다', () => {
    const h = invisibleSetup()
    // 관찰자 통지(재조회 앞) 시점에 공격자 엔트리를 지워 되쓰기 직전 재조회를 빈손으로 만든다.
    h.sendToCharacter.mockImplementation((id, event) => {
      if (id === OBSERVER && event.type === 'combat:observed') h.liveRegistry.remove(ATTACKER)
    })

    const events = run(h.handler, attackCommand('고블린', { id: 'z' }))

    expect(events.map((e) => e.type)).toEqual(['world:unveiled', 'error'])
    expect(events[0]).toEqual(UNVEILED)
    expect(events[1]).toMatchObject({ code: 'internal', correlationId: 'z' })
  })
})
