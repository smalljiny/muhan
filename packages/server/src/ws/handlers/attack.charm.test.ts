import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, serverEventSchema, type Character } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { roomFlags } from '../../world/roomFixtures.testutil.js'
import { RNOKIL } from '../../world/moveGates.js'
import type { CombatStateCarry } from '../../combat/assemblePlayerCombatState.js'
import {
  NOW,
  attackCommand,
  makeToughCreature,
  run,
  setup,
  type AttackHarness,
  type SetupOptions,
} from './attack.testutil.js'

// 하네스가 `composeCharacterFlags` 호출 계수를 초기화하므로 attack.test.ts와 같은 부분 mock(실 구현 위임)을 둔다.
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

beforeEach(() => {
  vi.clearAllMocks()
})

/**
 * 근접 공격의 플레이어 매혹 거부(pvp-spell-debuff-opening 스펙 D13, G4 소비부).
 *
 * 원본 command5.c:121-128 — 대상이 사람이면 `is_charm_crt(공격자 이름, 대상) && F_ISSET(공격자, PCHARM)`일 때
 * "당신은 %S%j 너무 좋아해서 그럴수 없습니다."로 끊고, 아니면 `del_charm_crt(공격자 이름, 대상)`으로 대상의
 * 매혹 목록에서 공격자를 지운다. 둘 다 :130 은신 해제와 :176 PvP 게이트보다 앞이다.
 *
 * 전제: 피해자 B가 공격자 A에게 이혼대법을 걸었다 — B의 `charmedPlayers`에 A id, A의 `charmedUntil >= now`.
 */

const ATTACKER = 'char-1'
const VICTIM = 'char-2'
const OBSERVER = 'char-3'
const NAMES: ReadonlyMap<string, string> = new Map([
  [ATTACKER, '공격자'],
  [VICTIM, '홍길동'],
  [OBSERVER, '구경꾼'],
])
const names = (id: string): string | undefined => NAMES.get(id)

const SINVIS_KEY = String(SPELL_NO.SINVIS)
const REFUSED = '당신은 홍길동을(를) 너무 좋아해서 그럴수 없습니다.'

/** 숨고 투명한 공격자 — 거부 갈래가 해제하지 않는지 관측한다. */
function attacker(over: Partial<Character> = {}): Character {
  return makeCharacter({
    _id: ATTACKER,
    name: '공격자',
    chaos: true,
    hidden: { until: NOW + 100 },
    buffs: { [SINVIS_KEY]: { until: NOW + 30 } },
    ...over,
  })
}
const victim = (): Character =>
  makeCharacter({ _id: VICTIM, name: '홍길동', accountId: 'acc-2', chaos: true })
const observer = (): Character =>
  makeCharacter({ _id: OBSERVER, name: '구경꾼', accountId: 'acc-3' })

/** 공격자 carry — `charmedUntil`만 바꾼다. */
function carry(charmedUntil: number): CombatStateCarry {
  return {
    hpCurrent: 42,
    mpCurrent: 15,
    nextAttackAt: 0,
    nextCastAt: 0,
    charmList: [],
    charmedPlayers: [],
    charmedUntil,
  }
}

/** 공격자·피해자·관찰자가 한 방에 있고, 피해자 목록에 공격자가 든 하네스. */
function charmSetup(options: SetupOptions = {}): AttackHarness {
  const h = setup({
    character: attacker(),
    others: [victim(), observer()],
    othersInCombat: true,
    resolveCharacterName: names,
    invisibilityRelease: true,
    ...options,
  })
  // 이혼대법 결과를 등록 전투상태에 직접 심는다(가변 carve-out — 새 배열 재대입).
  const victimState = h.combatRegistry.get(VICTIM)
  if (victimState === undefined) throw new Error('피해자 전투상태 미등록')
  victimState.charmedPlayers = [ATTACKER]
  return h
}

function isHidden(h: AttackHarness): boolean {
  return h.liveRegistry.get(ATTACKER)?.character.hidden != null
}
function isInvisible(h: AttackHarness): boolean {
  return SINVIS_KEY in (h.liveRegistry.get(ATTACKER)?.character.buffs ?? {})
}
function victimList(h: AttackHarness): readonly string[] | undefined {
  return h.combatRegistry.get(VICTIM)?.charmedPlayers
}

describe('근접 매혹 거부 — 매혹된 사람이 매혹한 사람을 공격', () => {
  it('원본 문구로 거부하고 은신·투명·쿨다운·피해자 목록이 그대로이며 아무에게도 보내지 않는다', () => {
    const h = charmSetup({ carry: carry(NOW + 10) })

    const events = run(h.handler, attackCommand('홍길동', { id: 'c-1' }))

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: REFUSED, correlationId: 'c-1' },
    ])
    for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(isHidden(h)).toBe(true)
    expect(isInvisible(h)).toBe(true)
    expect(h.combatRegistry.get(ATTACKER)?.nextAttackAt).toBe(0)
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
    expect(victimList(h)).toEqual([ATTACKER])
  })

  it('charmedUntil = now 경계는 매혹 중이라 거부한다', () => {
    const h = charmSetup({ carry: carry(NOW) })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message: REFUSED }])
  })

  it('쿨다운 거부(command5.c:119)는 매혹 판정 앞이라 피해자 목록을 건드리지 않는다', () => {
    const h = charmSetup({ carry: { ...carry(0), nextAttackAt: NOW + 5 } })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: '아직 공격할 준비가 되지 않았습니다' },
    ])
    expect(victimList(h)).toEqual([ATTACKER])
  })
})

describe('근접 매혹 거부 — 거부되지 않은 사람 공격은 피해자 목록에서 공격자를 지운다', () => {
  it('매혹이 만료됐으면(charmedUntil = now - 1) 공격이 진행되고 목록에서 빠진다', () => {
    const h = charmSetup({ carry: carry(NOW - 1) })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events.map((e) => e.type)).toEqual([
      'world:unveiled',
      'combat:pvpAttacked',
      'character:stats',
    ])
    expect(victimList(h)).toEqual([])
  })

  it('목록에 있어도 공격자가 매혹 상태가 아니면(charmedUntil = 0) 진행하고 목록에서 빠진다', () => {
    const h = charmSetup({ carry: carry(0) })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events.map((e) => e.type)).toContain('combat:pvpAttacked')
    expect(victimList(h)).toEqual([])
  })

  it('공격자만 지우고 목록의 다른 사람은 남긴다', () => {
    const h = charmSetup({ carry: carry(0) })
    const victimState = h.combatRegistry.get(VICTIM)
    if (victimState === undefined) throw new Error('피해자 전투상태 미등록')
    victimState.charmedPlayers = ['char-9', ATTACKER]

    run(h.handler, attackCommand('홍길동'))

    expect(victimList(h)).toEqual(['char-9'])
  })

  it('PvP 게이트(RNOKIL)에 거부돼도 목록에서 빠진다(command5.c:126-127이 :176보다 앞)', () => {
    const h = charmSetup({ carry: carry(NOW - 1), roomFlags: roomFlags(RNOKIL) })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events).toEqual([
      {
        type: 'world:unveiled',
        actor: { characterId: ATTACKER, name: '공격자' },
        cause: 'attack',
      },
      { type: 'error', code: 'rule_rejected', message: '이 곳에서는 싸울 수 없습니다.' },
    ])
    expect(victimList(h)).toEqual([])
  })

  it('미등록 공격자(첫 공격)는 매혹 상태가 없어 거부되지 않고 목록에서 빠진다', () => {
    const h = charmSetup()
    expect(h.combatRegistry.get(ATTACKER)).toBeUndefined()

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events.map((e) => e.type)).toContain('combat:pvpAttacked')
    expect(victimList(h)).toEqual([])
  })
})

describe('근접 매혹 — 몬스터 대상', () => {
  it('몬스터 공격은 어느 매혹 목록도 건드리지 않는다', () => {
    const h = charmSetup({
      carry: { ...carry(NOW + 10), charmedPlayers: [VICTIM] },
      creatures: [makeToughCreature()],
    })

    const events = run(h.handler, attackCommand('고블린'))

    expect(events.map((e) => e.type)).toContain('combat:attacked')
    expect(victimList(h)).toEqual([ATTACKER])
    expect(h.combatRegistry.get(ATTACKER)?.charmedPlayers).toEqual([VICTIM])
    expect(h.combatRegistry.get(ATTACKER)?.charmedUntil).toBe(NOW + 10)
  })
})
