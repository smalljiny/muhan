import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SPELL_NO, serverEventSchema, type Character, type ServerEvent } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { flagsHex, roomFlags } from '../../world/roomFixtures.testutil.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { ARMOR } from '../../items/taxonomy.js'
import { PDINVI, PINVIS } from '../../world/hexFlags.js'
import { RNOKIL, RSUVIV } from '../../world/moveGates.js'
import { CARETAKER } from '../../combat/constants.js'
import { minRollRng } from '../../combat/dice.testutil.js'
import { grantBlind } from '../../combat/statusEffects.js'
import { assemblePlayerCombatState } from '../../combat/assemblePlayerCombatState.js'
import { composeCharacterFlags } from '../../character/flags.js'
import {
  NOW,
  WEAPON_DROP_NOTICES,
  attackCommand,
  dropsWeapon,
  receivedBy,
  receivedByOthers,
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
 * 근접 공격의 사람 대상 경로(pvp-gate-opening 스펙 §3.1·§3.5, D3·D4·D6·D7·D13) — 게이트 앞 거부, 피해자 조회,
 * 은신·투명 해제와 쿨다운 소모, 안전지대·선악·패거리 게이트, 피해자 생존 갈래의 통지·되쓰기.
 * 사망 갈래는 `attack.pvpDeath.test.ts`가 맡는다.
 *
 * 이름은 레지스트리와 독립된 정적 리졸버로 준다 — 이름 조회가 `liveRegistry.get` 계수에 섞이지 않는다.
 */

const ATTACKER = 'char-1'
const VICTIM = 'char-2'
const OBSERVER = 'char-3'
const SEER = 'char-4'
const NAMES: ReadonlyMap<string, string> = new Map([
  [ATTACKER, '공격자'],
  [VICTIM, '홍길동'],
  [OBSERVER, '구경꾼'],
  [SEER, '감지자'],
])
const names = (id: string): string | undefined => NAMES.get(id)

const NOT_FOUND = '그런 것이 여기에 없습니다'
const SINVIS_KEY = String(SPELL_NO.SINVIS)
const SDINVI_KEY = String(SPELL_NO.SDINVI)

function attacker(over: Partial<Character> = {}): Character {
  return makeCharacter({ _id: ATTACKER, name: '공격자', chaos: true, ...over })
}
function victim(over: Partial<Character> = {}): Character {
  return makeCharacter({ _id: VICTIM, name: '홍길동', accountId: 'acc-2', chaos: true, ...over })
}
const observer = (): Character =>
  makeCharacter({ _id: OBSERVER, name: '구경꾼', accountId: 'acc-3' })

/** 숨고 투명한 공격자 — 해제 여부를 관측한다. */
const veiled = (over: Partial<Character> = {}): Character =>
  attacker({ hidden: { until: NOW + 100 }, buffs: { [SINVIS_KEY]: { until: NOW + 30 } }, ...over })

/** 공격자·피해자·관찰자가 한 방에 있고 피해자 전투상태가 등록된 하네스. */
function pvpSetup(options: SetupOptions = {}): AttackHarness {
  return setup({
    character: attacker(),
    others: [victim(), observer()],
    othersInCombat: true,
    resolveCharacterName: names,
    ...options,
  })
}

const unveiledEvent: ServerEvent = {
  type: 'world:unveiled',
  actor: { characterId: ATTACKER, name: '공격자' },
  cause: 'attack',
}

function isHidden(h: AttackHarness): boolean {
  return h.liveRegistry.get(ATTACKER)?.character.hidden != null
}

const PVP_TYPES: ReadonlySet<ServerEvent['type']> = new Set([
  'combat:pvpAttacked',
  'combat:pvpReceived',
  'combat:pvpObserved',
])

/** sendToCharacter로 나간 PvP 이벤트(방 송신기 포함) 수. */
function pushedPvpCount(h: AttackHarness): number {
  return h.sendToCharacter.mock.calls.filter(([, event]) => PVP_TYPES.has(event.type)).length
}

// ── (7) 게이트 앞 거부 ──────────────────────────────────────────────────────

describe('사람 대상 — 자기·짧은 질의 거부(D3)', () => {
  it('자기 자신을 지목하면 not-found이고 은신·쿨다운이 그대로다', () => {
    const h = pvpSetup({
      character: veiled(),
      carry: {
        hpCurrent: 42,
        mpCurrent: 15,
        nextAttackAt: 0,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
      invisibilityRelease: true,
    })

    const events = run(h.handler, attackCommand('공격자'))

    expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message: NOT_FOUND }])
    expect(isHidden(h)).toBe(true)
    expect(h.combatRegistry.get(ATTACKER)?.nextAttackAt).toBe(0)
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
  })

  it('ASCII 한 글자 질의는 사람이 해석돼도 not-found이고 은신·쿨다운이 그대로다', () => {
    const h = pvpSetup({
      character: veiled(),
      others: [victim({ name: 'Kim' }), observer()],
      resolveCharacterName: (id) => (id === VICTIM ? 'Kim' : names(id)),
      carry: {
        hpCurrent: 42,
        mpCurrent: 15,
        nextAttackAt: 0,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
      invisibilityRelease: true,
    })

    const events = run(h.handler, attackCommand('K'))

    expect(events).toEqual([{ type: 'error', code: 'rule_rejected', message: NOT_FOUND }])
    expect(isHidden(h)).toBe(true)
    expect(h.combatRegistry.get(ATTACKER)?.nextAttackAt).toBe(0)
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
  })

  it('ASCII 두 글자 질의는 같은 사람을 공격한다(경계)', () => {
    const h = pvpSetup({
      others: [victim({ name: 'Kim' }), observer()],
      resolveCharacterName: (id) => (id === VICTIM ? 'Kim' : names(id)),
    })

    const events = run(h.handler, attackCommand('Ki'))

    expect(events[0]).toMatchObject({ type: 'combat:pvpAttacked' })
  })

  it('한글 한 글자 질의(2바이트)는 통과한다', () => {
    const h = pvpSetup()

    const events = run(h.handler, attackCommand('홍'))

    expect(events[0]).toMatchObject({
      type: 'combat:pvpAttacked',
      target: { characterId: VICTIM, name: '홍길동' },
    })
  })
})

// ── (7') 피해자 조회 ────────────────────────────────────────────────────────

describe('사람 대상 — 피해자 조회(D6)', () => {
  it('피해자 전투상태가 없으면 error{internal}이고 은신·쿨다운이 그대로다', () => {
    const h = pvpSetup({
      character: veiled(),
      othersInCombat: false,
      carry: {
        hpCurrent: 42,
        mpCurrent: 15,
        nextAttackAt: 0,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
      invisibilityRelease: true,
    })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'internal' })
    expect(isHidden(h)).toBe(true)
    expect(h.combatRegistry.get(ATTACKER)?.nextAttackAt).toBe(0)
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.releaseInvisibility).not.toHaveBeenCalled()
  })

  it('피해자 라이브 엔트리가 없으면 error{internal}이고 부작용이 없다', () => {
    const h = pvpSetup({
      character: veiled(),
      carry: {
        hpCurrent: 42,
        mpCurrent: 15,
        nextAttackAt: 0,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
      invisibilityRelease: true,
    })
    h.liveGet.mockImplementation((id) =>
      id === VICTIM ? undefined : h.liveRegistry.list().find((e) => e.character._id === id),
    )

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'internal' })
    expect(isHidden(h)).toBe(true)
    expect(h.combatRegistry.get(ATTACKER)?.nextAttackAt).toBe(0)
    expect(h.releaseStealth).not.toHaveBeenCalled()
  })

  it('피해자 재조립이 undefined면 해제 선두를 유지한 error{internal}이고 기본 쿨다운은 소모된다', () => {
    const h = pvpSetup({ character: veiled(), invisibilityRelease: true })
    const realGet = h.combatRegistry.get.bind(h.combatRegistry)
    let victimReads = 0
    vi.spyOn(h.combatRegistry, 'get').mockImplementation((id) => {
      if (id === VICTIM && ++victimReads === 2) return undefined
      return realGet(id)
    })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events).toHaveLength(2)
    expect(events[0]).toEqual(unveiledEvent)
    expect(events[1]).toMatchObject({ type: 'error', code: 'internal' })
    expect(realGet(ATTACKER)?.nextAttackAt).toBe(NOW + 1)
    expect(pushedPvpCount(h)).toBe(0)
  })
})

// ── (10) 게이트 ─────────────────────────────────────────────────────────────

describe('사람 대상 — 안전지대·선악 게이트 거부(D4)', () => {
  const rejects: ReadonlyArray<{
    readonly label: string
    readonly options: SetupOptions
    readonly message: string
  }> = [
    {
      label: '안전지대(RNOKIL)',
      options: { roomFlags: roomFlags(RNOKIL) },
      message: '이 곳에서는 싸울 수 없습니다.',
    },
    {
      label: '공격자 선(¬PCHAOS)',
      options: { character: veiled({ chaos: false }) },
      message: '당신은 선하다는걸 아세요.',
    },
    {
      label: '대상 선(¬PCHAOS)',
      options: { others: [victim({ chaos: false }), observer()] },
      message: '그 사용자는 선해서 공격할 수 없습니다.',
    },
  ]

  it.each(rejects)(
    '$label — 원본 문구로 거부하고 은신·투명이 풀리며 기본 쿨다운만 소모한다',
    ({ options, message }) => {
      const h = pvpSetup({ character: veiled(), invisibilityRelease: true, ...options })

      const events = run(h.handler, attackCommand('홍길동'))

      expect(events).toEqual([unveiledEvent, { type: 'error', code: 'rule_rejected', message }])
      expect(isHidden(h)).toBe(false)
      expect(SINVIS_KEY in (h.liveRegistry.get(ATTACKER)?.character.buffs ?? {})).toBe(false)
      // 기본 1초만 — +3은 통과에서만 더한다.
      expect(h.combatRegistry.get(ATTACKER)?.nextAttackAt).toBe(NOW + 1)
      // 피해자·관찰자에게는 PvP 이벤트를 보내지 않는다.
      expect(pushedPvpCount(h)).toBe(0)
      expect(receivedBy(h.sendToCharacter, VICTIM).map((e) => e.type)).not.toContain(
        'character:stats',
      )
    },
  )

  it('실명 공격자의 거부는 기본 쿨다운 6초를 소모한다', () => {
    const h = pvpSetup({
      character: grantBlind(attacker({ chaos: false }), NOW + 50),
    })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: '당신은 선하다는걸 아세요.' },
    ])
    expect(h.combatRegistry.get(ATTACKER)?.nextAttackAt).toBe(NOW + 6)
  })

  it('RSUVIV 방에서는 양쪽이 선해도 선악 검사를 생략하고 통과한다', () => {
    const h = pvpSetup({
      character: attacker({ chaos: false }),
      others: [victim({ chaos: false }), observer()],
      roomFlags: roomFlags(RSUVIV),
    })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events[0]).toMatchObject({ type: 'combat:pvpAttacked' })
  })

  it('양쪽 패거리원이어도 비 PCHAOS면 거부한다(check_war 1 → 선악 검사 적용)', () => {
    const h = pvpSetup({
      character: attacker({ chaos: false, family: { id: 1 } }),
      others: [victim({ chaos: false, family: { id: 2 } }), observer()],
    })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: '당신은 선하다는걸 아세요.' },
    ])
  })
})

describe('사람 대상 — 피해자 전투상태 재조립(D6)', () => {
  it('등록 뒤 물약으로 켠 피해자 chaos가 게이트에 반영된다', () => {
    const h = pvpSetup({ others: [victim({ chaos: false }), observer()] })
    const entry = h.liveRegistry.get(VICTIM)
    if (entry === undefined) throw new Error('피해자 엔트리 없음')
    h.liveRegistry.register({ ...entry, character: { ...entry.character, chaos: true } })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events[0]).toMatchObject({ type: 'combat:pvpAttacked' })
  })

  it('등록 뒤 물약으로 끈 피해자 chaos가 게이트에 반영된다', () => {
    const h = pvpSetup()
    const entry = h.liveRegistry.get(VICTIM)
    if (entry === undefined) throw new Error('피해자 엔트리 없음')
    h.liveRegistry.register({ ...entry, character: { ...entry.character, chaos: false } })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events).toEqual([
      { type: 'error', code: 'rule_rejected', message: '그 사용자는 선해서 공격할 수 없습니다.' },
    ])
  })

  it('등록 뒤 벗은 장비의 armor가 피해자 전투상태에 반영된다', () => {
    const plate = makeObjectInstance({
      _id: 'obj-plate',
      name: '판금',
      owner: { type: 'character', id: VICTIM },
      type: ARMOR,
      equipped: true,
      slot: 0,
      armor: 40,
    })
    const h = pvpSetup({ otherInventories: { [VICTIM]: [plate] }, rng: minRollRng })
    const armored = h.combatRegistry.get(VICTIM)?.armor
    const entry = h.liveRegistry.get(VICTIM)
    if (entry === undefined) throw new Error('피해자 엔트리 없음')
    h.liveRegistry.register({ ...entry, inventory: [] })
    const bare = assemblePlayerCombatState(
      { character: entry.character, inventory: [] },
      composeCharacterFlags(entry.character, NOW),
    ).armor

    run(h.handler, attackCommand('홍길동'))

    expect(bare).not.toBe(armored)
    expect(h.combatRegistry.get(VICTIM)?.armor).toBe(bare)
  })
})

// ── 통과·생존 ───────────────────────────────────────────────────────────────

describe('사람 대상 — 통과와 피해자 생존(§3.5, D7)', () => {
  it('통과하면 nextAttackAt = now + 기본 + 3이다', () => {
    const h = pvpSetup()

    run(h.handler, attackCommand('홍길동'))

    expect(h.combatRegistry.get(ATTACKER)?.nextAttackAt).toBe(NOW + 1 + 3)
  })

  it('생존 응답은 [combat:pvpAttacked, character:stats]이고 와이어 스키마를 통과한다', () => {
    const h = pvpSetup()

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events.map((e) => e.type)).toEqual(['combat:pvpAttacked', 'character:stats'])
    expect(events[0]).toMatchObject({
      type: 'combat:pvpAttacked',
      target: { characterId: VICTIM, name: '홍길동' },
      hit: true,
      died: false,
    })
    for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
  })

  it('투명을 풀었으면 생존 응답 선두에 world:unveiled가 붙는다', () => {
    const h = pvpSetup({ character: veiled(), invisibilityRelease: true })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events.map((e) => e.type)).toEqual([
      'world:unveiled',
      'combat:pvpAttacked',
      'character:stats',
    ])
    expect(isHidden(h)).toBe(false)
  })

  it('피해자는 combat:pvpReceived → character:stats, 관찰자는 combat:pvpObserved를 받는다', () => {
    const h = pvpSetup()

    const events = run(h.handler, attackCommand('홍길동'))

    const attacked = events[0]
    if (attacked?.type !== 'combat:pvpAttacked') throw new Error('pvpAttacked 없음')
    const judgement = {
      hit: attacked.hit,
      damage: attacked.damage,
      critical: attacked.critical,
      died: false,
      attacks: attacked.attacks,
    }
    const toVictim = receivedBy(h.sendToCharacter, VICTIM)
    expect(toVictim.map((e) => e.type)).toEqual(['combat:pvpReceived', 'character:stats'])
    expect(toVictim[0]).toEqual({
      type: 'combat:pvpReceived',
      attacker: { characterId: ATTACKER, name: '공격자' },
      ...judgement,
    })
    expect(receivedBy(h.sendToCharacter, OBSERVER)).toEqual([
      {
        type: 'combat:pvpObserved',
        attacker: { characterId: ATTACKER, name: '공격자' },
        target: { characterId: VICTIM, name: '홍길동' },
        ...judgement,
      },
    ])
    // 공격자는 반환으로만 받는다.
    expect(receivedBy(h.sendToCharacter, ATTACKER)).toEqual([])
    for (const [, event] of h.sendToCharacter.mock.calls) {
      expect(serverEventSchema.safeParse(event).success).toBe(true)
    }
  })

  it('빗맞아도 관찰자에게 combat:pvpObserved를 보낸다', () => {
    const h = pvpSetup({ rng: minRollRng })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events[0]).toMatchObject({ type: 'combat:pvpAttacked', hit: false, damage: 0 })
    expect(receivedBy(h.sendToCharacter, OBSERVER)).toEqual([
      expect.objectContaining({ type: 'combat:pvpObserved', hit: false }),
    ])
  })

  it('피해자 라이브 문서 hp가 전투상태 hp와 같고 피해자 마킹은 1회다', () => {
    const h = pvpSetup()
    const before = h.combatRegistry.get(VICTIM)?.hpCurrent ?? 0

    run(h.handler, attackCommand('홍길동'))

    const stateHp = h.combatRegistry.get(VICTIM)?.hpCurrent
    expect(stateHp).toBeLessThan(before)
    expect(h.liveRegistry.get(VICTIM)?.character.hpCurrent).toBe(stateHp)
    const victimMarks = h.markCharacterDirty.mock.calls.filter(([id]) => id === VICTIM)
    expect(victimMarks).toHaveLength(1)
    expect(victimMarks[0]?.[1]).toMatchObject({ hpCurrent: stateHp })
    const stats = receivedBy(h.sendToCharacter, VICTIM)[1]
    expect(stats).toMatchObject({ type: 'character:stats' })
  })

  it('피해자를 못 보는 관찰자는 combat:pvpObserved를 받지 않는다(투명 필터)', () => {
    const h = pvpSetup({
      character: attacker({ buffs: { [SDINVI_KEY]: { until: NOW + 30 } } }),
      others: [
        victim(),
        observer(),
        makeCharacter({ _id: SEER, name: '감지자', accountId: 'acc-4' }),
      ],
      resolveActorFlags: (id) =>
        id === VICTIM ? flagsHex(PINVIS) : id === SEER ? flagsHex(PDINVI) : '',
    })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events[0]).toMatchObject({ type: 'combat:pvpAttacked' })
    expect(receivedBy(h.sendToCharacter, OBSERVER)).toEqual([])
    expect(receivedBy(h.sendToCharacter, SEER).map((e) => e.type)).toEqual(['combat:pvpObserved'])
  })

  it('몬스터 원장 라우터에 피해자 항목을 만들지 않는다(P5)', () => {
    const h = pvpSetup()
    const ledgerFor = vi.spyOn(h.ledgers, 'for')

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events[0]).toMatchObject({ type: 'combat:pvpAttacked', hit: true })
    expect(ledgerFor).not.toHaveBeenCalled()
  })

  it('피해자 되쓰기 재조회가 빈손이면 로그만 남기고 공격자 응답은 그대로다', () => {
    const h = pvpSetup()
    let victimReads = 0
    // 피해자 조회: (7') 1회 → 되쓰기 재조회 2회째.
    h.liveGet.mockImplementation((id) => {
      if (id === VICTIM && ++victimReads === 2) return undefined
      return h.liveRegistry.list().find((e) => e.character._id === id)
    })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events.map((e) => e.type)).toEqual(['combat:pvpAttacked', 'character:stats'])
    expect(h.logger.error).toHaveBeenCalledTimes(1)
    expect(receivedBy(h.sendToCharacter, VICTIM).map((e) => e.type)).toEqual(['combat:pvpReceived'])
    expect(h.markCharacterDirty.mock.calls.filter(([id]) => id === VICTIM)).toEqual([])
  })
})

// ── 대상의 체력 막대 ────────────────────────────────────────────────────────

describe('사람 대상 — 대상의 체력 막대', () => {
  /** 기본 최대 체력이 1400인 피해자. 때린 뒤의 체력은 1400에서 9칸, 1500에서 8칸이다. */
  const sturdy = (over: Partial<Character> = {}): Character =>
    victim({ class: CARETAKER, hpMaxBonus: 600, hpCurrent: 801, ...over })

  it.each([
    ['기본 최대치', {}, 9],
    ['잠력격발 중이면 최대치 +100', { upDmg: { until: NOW + 600, readyAt: NOW + 1200 } }, 8],
  ])('명중하면 피해를 뺀 체력의 막대를 싣는다 — %s', (_label, over, cells) => {
    const h = pvpSetup({ others: [sturdy(over), observer()] })

    const events = run(h.handler, attackCommand('홍길동'))

    const hp = h.combatRegistry.get(VICTIM)?.hpCurrent ?? 0
    // 전제 — 이 범위에서만 두 최대치의 칸 수가 9와 8로 갈린다.
    expect(hp).toBeGreaterThan(750)
    expect(hp).toBeLessThan(800)
    expect(events[0]).toMatchObject({ hit: true, targetHealth: { cells, tier: 'yellow' } })
  })

  it('빗나가면 null이다', () => {
    const h = pvpSetup({ rng: minRollRng })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events[0]).toMatchObject({ hit: false, targetHealth: null })
  })

  it('공격자만 받고 피해자와 구경꾼에게는 새지 않는다', () => {
    const h = pvpSetup({ others: [sturdy(), observer()] })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events[0]).toMatchObject({ targetHealth: { cells: 9, tier: 'yellow' } })
    expect(receivedBy(h.sendToCharacter, VICTIM).length).toBeGreaterThan(0)
    expect(receivedBy(h.sendToCharacter, OBSERVER).length).toBeGreaterThan(0)
    expect(JSON.stringify(receivedByOthers(h.sendToCharacter, ATTACKER))).not.toContain(
      'targetHealth',
    )
  })
})

// ── 무기 떨굼 ───────────────────────────────────────────────────────────────

describe('사람 대상 — 무기 떨굼 알림', () => {
  it('공격 결과와 스탯 사이에 소지품 변경과 떨굼 알림을 싣고 피해자·관찰자에게는 보내지 않는다', () => {
    const h = pvpSetup(dropsWeapon())

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events.map((e) => e.type)).toEqual([
      'combat:pvpAttacked',
      'inventory:updated',
      'combat:weaponDropped',
      'character:stats',
    ])
    expect(events.slice(1, 3)).toEqual(WEAPON_DROP_NOTICES)
    expect(receivedBy(h.sendToCharacter, ATTACKER)).toEqual([])
    expect(receivedBy(h.sendToCharacter, VICTIM).map((e) => e.type)).toEqual([
      'combat:pvpReceived',
      'character:stats',
    ])
    expect(receivedBy(h.sendToCharacter, OBSERVER).map((e) => e.type)).toEqual([
      'combat:pvpObserved',
    ])
  })

  it('떨굼 함수가 undefined를 돌려주면 공격 결과와 스탯만 싣는다', () => {
    const h = pvpSetup({ ...dropsWeapon(), dropWeapon: () => undefined })

    const events = run(h.handler, attackCommand('홍길동'))

    expect(events.map((e) => e.type)).toEqual(['combat:pvpAttacked', 'character:stats'])
    expect(events[0]).toMatchObject({ hit: true, fumble: true, damage: 0 })
  })
})

// ── 디버그 로그 ─────────────────────────────────────────────────────────────

describe('사람 대상 — 디버그 로그', () => {
  it('공격 결과와 피해자의 남은 체력을 남긴다', () => {
    const h = pvpSetup()

    const attacked = run(h.handler, attackCommand('홍길동')).find(
      (event) => event.type === 'combat:pvpAttacked',
    )

    expect(attacked).toBeDefined()
    expect(h.logger.debug).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        characterId: ATTACKER,
        targetId: VICTIM,
        targetName: '홍길동',
        targetHp: h.combatRegistry.get(VICTIM)?.hpCurrent,
        hit: attacked?.hit,
        damage: attacked?.damage,
        died: false,
      }),
      '공격',
    )
  })

  it('안전지대 거부는 사유를 남긴다', () => {
    const h = pvpSetup({ roomFlags: roomFlags(RNOKIL) })

    const [rejected] = run(h.handler, attackCommand('홍길동'))

    expect(h.logger.debug).toHaveBeenCalledExactlyOnceWith(
      {
        characterId: ATTACKER,
        code: 'rule_rejected',
        reason: rejected?.type === 'error' ? rejected.message : undefined,
      },
      '공격 거부',
    )
  })
})
