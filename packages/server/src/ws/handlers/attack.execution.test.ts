import { describe, it, expect, vi, beforeEach } from 'vitest'
import { serverEventSchema, type Character } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { MUNKIL } from '../../world/hexFlags.js'
import { grantBlind } from '../../combat/statusEffects.js'
import { minRollRng } from '../../combat/dice.testutil.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { createTickAwardCollector, type TickAwardCollector } from '../tickAwardCollector.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { initiateAttack } from '../../combat/initiateAttack.js'
import {
  DOUBLE_STRIKER,
  NOW,
  WEAPON_DROP_NOTICES,
  attackCommand,
  dropsThenHits,
  dropsWeapon,
  makeFragileCreature,
  makeToughCreature,
  receivedBy,
  run,
  setup,
  staticNames,
  sentEventType,
  statsCalls,
} from './attack.testutil.js'

/**
 * combat:attack 핸들러 스펙 — 대상 지목 2단(몬스터 우선)·쿨다운 게이트·전투상태 재조립·공격 판정·
 * 되쓰기·이벤트 변환을 하나의 명령 경로로 연결한다.
 *
 * ## 킬 경로는 mock이 아니라 실 구현을 태운다
 * 사망 seam(`assembleDeathSeams`)·원장(`createCreatureLedgers`)·라이브 레지스트리를 전부 실 구현으로
 * 조립한다. 이 Story의 핵심 계약이 "공격 도중 사망 seam이 레지스트리 엔트리를 갈아끼우므로 되쓰기
 * 직전에 다시 읽어야 한다"인데, 그 seam을 mock으로 갈아끼우면 재조회를 없애도 테스트가 통과한다.
 *
 * ## 세 모듈만 부분 mock한다
 * `composeCharacterFlags`(호출 횟수)·`checkPvpGate`(미호출)·`initiateAttack`(미호출·반환 사유)은
 * 관측이 필요해 spy로 감싸되 **실 구현에 위임**한다. 동작을 바꾸는 mock은 두지 않는다.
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

// ── 연결 격리 ────────────────────────────────────────────────────────────────

describe('createAttackHandler — 성공 경로', () => {
  it('combat:attacked·character:stats 2개를 순서대로 낸다', () => {
    const { handler } = setup({ creatures: [makeToughCreature()] })

    const events = run(handler, attackCommand('고블린'))

    expect(events).toHaveLength(2)
    expect(events[0]).toMatchObject({
      type: 'combat:attacked',
      targetInstanceId: '1:c0',
      targetName: '고블린',
      hit: true,
      died: false,
    })
    expect(events[1]).toMatchObject({ type: 'character:stats' })
  })

  it('발생한 이벤트가 전부 와이어 계약(serverEventSchema)을 통과한다', () => {
    const { handler } = setup({ creatures: [makeToughCreature()] })

    const events = run(handler, attackCommand('고블린'))

    expect(events).toHaveLength(2) // 빈 배열을 순회하며 통과하는 공허한 단언 방지.
    for (const event of events) {
      expect(serverEventSchema.safeParse(event).success).toBe(true)
    }
  })

  it('attacks 원소는 와이어 6필드만 싣는다 (specialAttack 제외)', () => {
    const { handler } = setup({ creatures: [makeToughCreature()] })

    const event = run(handler, attackCommand('고블린'))[0]
    const attacks = event !== undefined && 'attacks' in event ? event.attacks : []

    expect(attacks.length).toBeGreaterThan(0)
    for (const attack of attacks) {
      expect(Object.keys(attack).sort()).toEqual(
        ['critical', 'damage', 'durabilityHit', 'fumble', 'hit', 'weaponDropped'].sort(),
      )
    }
  })

  it('빗나가도 combat:attacked·character:stats 2개를 낸다', () => {
    const { handler } = setup({ creatures: [makeToughCreature()], rng: minRollRng })

    const events = run(handler, attackCommand('고블린'))

    expect(events).toHaveLength(2)
    expect(events[0]).toMatchObject({ type: 'combat:attacked', hit: false, damage: 0 })
  })

  it('nextAttackAt = now + ATTACK_COOLDOWN_INTERVAL + cooldownIncrement (실명 없음)', () => {
    const { handler, combatRegistry } = setup({ creatures: [makeToughCreature()] })

    run(handler, attackCommand('고블린'))

    expect(combatRegistry.get('char-1')?.nextAttackAt).toBe(NOW + 1)
  })

  it('PBLIND 보유 시 nextAttackAt = now + ATTACK_COOLDOWN_BLIND', () => {
    const { handler, combatRegistry } = setup({
      character: grantBlind(makeCharacter({ _id: 'char-1' }), NOW + 50),
      creatures: [makeToughCreature()],
    })

    run(handler, attackCommand('고블린'))

    expect(combatRegistry.get('char-1')?.nextAttackAt).toBe(NOW + 6)
  })

  it('composeCharacterFlags를 명령당 정확히 1회 호출한다', () => {
    const { handler } = setup({ creatures: [makeToughCreature()] })

    run(handler, attackCommand('고블린'))

    expect(vi.mocked(composeCharacterFlags)).toHaveBeenCalledTimes(1)
  })
})

// ── 대상의 체력 막대 ──────────────────────────────────────────────────────────

describe('createAttackHandler — 대상의 체력 막대', () => {
  it('명중하면 피해를 뺀 체력의 막대를 싣는다', () => {
    // 때리기 전 801은 9칸, 때린 뒤 800 아래는 8칸이다.
    const { handler, room } = setup({
      creatures: [makeToughCreature({ hpmax: 1500, hpcur: 801 })],
    })

    const events = run(handler, attackCommand('고블린'))

    expect(room.creatures[0]?.hpcur).toBeLessThan(800)
    expect(events[0]).toMatchObject({ hit: true, targetHealth: { cells: 8, tier: 'yellow' } })
  })

  it('빗나가면 null이다', () => {
    const { handler } = setup({ creatures: [makeToughCreature()], rng: minRollRng })

    const events = run(handler, attackCommand('고블린'))

    expect(events[0]).toMatchObject({ hit: false, targetHealth: null })
  })

  it('처치하면 빈 막대다', () => {
    const { handler } = setup({ creatures: [makeFragileCreature()] })

    const events = run(handler, attackCommand('고블린'))

    expect(events[0]).toMatchObject({ died: true, targetHealth: { cells: 0, tier: 'red' } })
  })
})

// ── 되쓰기 ───────────────────────────────────────────────────────────────────

describe('createAttackHandler — hp·mp 되쓰기', () => {
  it('전투상태의 hp·mp를 캐릭터 문서로 되쓰고 markCharacterDirty를 부른다', () => {
    const { handler, liveRegistry, markCharacterDirty } = setup({
      character: makeCharacter({ _id: 'char-1', hpCurrent: 42, mpCurrent: 15 }),
      creatures: [makeToughCreature()],
      // 몬스터 반격으로 이미 깎인 전투상태(캐릭터 문서와 다른 값).
      carry: {
        hpCurrent: 20,
        mpCurrent: 5,
        nextAttackAt: NOW,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
    })

    const events = run(handler, attackCommand('고블린'))

    expect(liveRegistry.get('char-1')?.character).toMatchObject({ hpCurrent: 20, mpCurrent: 5 })
    expect(markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(markCharacterDirty).toHaveBeenCalledWith(
      'char-1',
      expect.objectContaining({ hpCurrent: 20, mpCurrent: 5 }),
    )
    expect(events[1]).toMatchObject({ type: 'character:stats', hpCurrent: 20, mpCurrent: 5 })
  })

  it('인벤토리를 보존한다 (되쓰기가 라이브 엔트리를 통째로 갈아치우지 않는다)', () => {
    const item = makeObjectInstance({ _id: 'obj-7' })
    const { handler, liveRegistry } = setup({
      inventory: [item],
      creatures: [makeToughCreature()],
    })

    const events = run(handler, attackCommand('고블린'))

    // 되쓰기가 실제로 일어난 명령에서만 의미 있는 단언이다(공허한 통과 방지).
    expect(events[0]).toMatchObject({ type: 'combat:attacked' })
    expect(liveRegistry.get('char-1')?.inventory).toEqual([item])
  })

  it('되쓰기 직전에 라이브 엔트리를 다시 읽는다 (명령당 get 2회 이상)', () => {
    // 독립 이름 리졸버 — 이름 조회가 get 계수에 섞이면 재조회를 지워도 2회가 채워진다.
    const { handler, liveGet } = setup({
      creatures: [makeToughCreature()],
      resolveCharacterName: staticNames,
    })

    run(handler, attackCommand('고블린'))

    const selfReads = liveGet.mock.calls.filter(([id]) => id === 'char-1')
    expect(selfReads.length).toBeGreaterThanOrEqual(2)
  })
})

// ── 킬 경로 ──────────────────────────────────────────────────────────────────

describe('createAttackHandler — 킬 경로', () => {
  it('사망 seam이 올린 경험치를 되쓰기가 덮어쓰지 않는다', () => {
    const { handler, liveRegistry } = setup({
      character: makeCharacter({ _id: 'char-1', experience: 30, hpCurrent: 42, mpCurrent: 15 }),
      creatures: [makeFragileCreature()],
      carry: {
        hpCurrent: 20,
        mpCurrent: 5,
        nextAttackAt: NOW,
        nextCastAt: 0,
        charmList: [],
        charmedPlayers: [],
        charmedUntil: 0,
      },
    })

    run(handler, attackCommand('고블린'))

    // E(30) + A(100) — 공격 시작 시점 스냅샷(30)으로 되쓰면 이 단언이 깨진다.
    expect(liveRegistry.get('char-1')?.character).toMatchObject({
      experience: 130,
      hpCurrent: 20,
      mpCurrent: 5,
    })
  })

  it('character:stats.experience가 되쓰기 후 문서와 같은 값이다', () => {
    const { handler, liveRegistry } = setup({
      character: makeCharacter({ _id: 'char-1', experience: 30 }),
      creatures: [makeFragileCreature()],
    })

    const events = run(handler, attackCommand('고블린'))

    expect(events[1]).toMatchObject({ type: 'character:stats', experience: 130 })
    expect(liveRegistry.get('char-1')?.character.experience).toBe(130)
  })

  it('사망 시 world:room을 세 번째 이벤트로 덧붙이고 죽은 몬스터를 뺀다', () => {
    const { handler } = setup({ creatures: [makeFragileCreature()] })

    const events = run(handler, attackCommand('고블린'))

    expect(events).toHaveLength(3)
    expect(events[0]).toMatchObject({
      type: 'combat:attacked',
      died: true,
      targetInstanceId: '1:c0',
    })
    const roomEvent = events[2]
    expect(roomEvent).toMatchObject({ type: 'world:room', roomId: 1 })
    const creatures =
      roomEvent !== undefined && 'creatures' in roomEvent ? roomEvent.creatures : undefined
    expect(creatures).toEqual([])
  })

  it('사망 경로 이벤트도 와이어 계약을 통과한다', () => {
    const { handler } = setup({ creatures: [makeFragileCreature()] })

    const events = run(handler, attackCommand('고블린'))

    expect(events).toHaveLength(3) // 빈 배열을 순회하며 통과하는 공허한 단언 방지.
    for (const event of events) {
      expect(serverEventSchema.safeParse(event).success).toBe(true)
    }
  })

  it('원장이 사망 후 폐기된다 (같은 instanceId 재조회가 빈 원장)', () => {
    const { handler, ledgers } = setup({ creatures: [makeFragileCreature()] })

    const events = run(handler, attackCommand('고블린'))

    expect(events[0]).toMatchObject({ type: 'combat:attacked', died: true })
    expect(ledgers.for('1:c0').size).toBe(0)
  })
})

// ── 연결 계약 (스냅샷 1회·도달 불가 갈래) ──────────────────────────────────────

describe('createAttackHandler — 오프너 처치 기여자 통지', () => {
  /**
   * 공격자(char-1) 외 기여자 B — 몬스터 enemies에 있고 원장에 데미지가 있어(분배 기여자 게이트) 처치 시
   * 경험치를 나눠 받는다.
   */
  const contributor = (): Character =>
    makeCharacter({ _id: 'char-2', name: '조력자', accountId: 'acc-2', experience: 7 })

  it('공격자를 뺀 기여자에게 최신 라이브 문서로 character:stats를 1건씩 보낸다', () => {
    const { handler, ledgers, liveRegistry, sendToCharacter } = setup({
      creatures: [makeFragileCreature({ enemies: ['char-2'] })],
      others: [contributor()],
    })
    ledgers.for('1:c0').set('char-2', 1)

    run(handler, attackCommand('고블린'))

    const latest = liveRegistry.get('char-2')?.character
    expect(latest?.experience).toBeGreaterThan(7)
    // character:stats 호출 목록 완전 일치 — 공격자(char-1)에게 sendToCharacter로 중복 stats가 가지 않는다
    // (공격자는 반환 이벤트로만 받는다). 같은 방 char-2가 받는 관찰자 이벤트는 아래 관찰자 전송 describe가 본다.
    expect(statsCalls(sendToCharacter)).toEqual([
      ['char-2', characterStatsEvent(latest as Character, NOW)],
    ])
  })

  it('처치하지 못하면 기여자 통지를 보내지 않는다', () => {
    const { handler, ledgers, sendToCharacter } = setup({
      creatures: [makeToughCreature({ enemies: ['char-2'] })],
      others: [contributor()],
    })
    ledgers.for('1:c0').set('char-2', 1)

    const events = run(handler, attackCommand('고블린'))

    expect(events[0]).toMatchObject({ type: 'combat:attacked', died: false })
    // 기여자 통지(character:stats)가 없다 — 같은 방 char-2는 관찰자 통지만 받는다.
    expect(statsCalls(sendToCharacter)).toEqual([])
  })

  it('라이브 레지스트리에 없는 수령자 id는 건너뛴다', () => {
    // 사망 seam은 미등록 기여자를 관찰자에 넘기지 않으므로, 수집 결과에 직접 끼워 넣어 갈래를 연다.
    const real = createTickAwardCollector()
    const openerAwards: TickAwardCollector = {
      ...real,
      current: () => new Set([...real.current(), 'ghost']),
    }
    const { handler, sendToCharacter } = setup({
      creatures: [makeFragileCreature()],
      openerAwards,
    })

    run(handler, attackCommand('고블린'))

    expect(sendToCharacter).not.toHaveBeenCalled()
  })

  // 기여자 통지는 공격자 되쓰기 앞에 있다 — 공격자 재조회가 빈손(internal)이어도 처치는 확정이므로 보낸다.
  it('공격자 재조회가 빈손이어도 기여자에게는 보낸다', () => {
    // 2b 관찰자 world:room 위임이 끝난 뒤에만 공격자 조회를 빈손으로 만든다 — 호출 횟수로 겨누면 사망 seam의
    // 보상 적립 조회까지 깨진다(공격자도 원장 기여자다).
    let armed = false
    const { handler, ledgers, liveRegistry, liveGet, sendToCharacter } = setup({
      creatures: [makeFragileCreature({ enemies: ['char-2'] })],
      others: [contributor()],
      resolveCharacterName: staticNames,
      sendToRoom: (real) => (room, event, exclude) => {
        real(room, event, exclude)
        if (sentEventType(event) === 'world:room') armed = true
      },
    })
    ledgers.for('1:c0').set('char-2', 1)
    const expBefore = liveRegistry.get('char-1')?.character.experience ?? 0
    liveGet.mockRestore() // setup의 관측 spy를 걷어 실 get을 잡는다(spy를 bind하면 재귀한다).
    const real = liveRegistry.get.bind(liveRegistry)
    vi.spyOn(liveRegistry, 'get').mockImplementation((id) =>
      id === 'char-1' && armed ? undefined : real(id),
    )

    const events = run(handler, attackCommand('고블린'))

    expect(events[0]).toMatchObject({ type: 'error', code: 'internal' })
    expect(statsCalls(sendToCharacter)).toEqual([
      ['char-2', characterStatsEvent(real('char-2')?.character as Character, NOW)],
    ])
    // 보상 적립 조회는 통과했다 — 사망 seam이 공격자 적립 문서를 등록했다.
    expect(real('char-1')?.character.experience ?? 0).toBeGreaterThan(expBefore)
  })

  it('initiateAttack(사망 seam 포함)이 throw하면 end를 부르고 예외를 전파한다', () => {
    const openerAwards = createTickAwardCollector()
    const end = vi.spyOn(openerAwards, 'end')
    const { handler, sendToCharacter } = setup({
      creatures: [makeFragileCreature()],
      openerAwards,
    })
    vi.mocked(initiateAttack).mockImplementationOnce(() => {
      throw new Error('사망 seam 실패')
    })

    expect(() => run(handler, attackCommand('고블린'))).toThrow('사망 seam 실패')
    expect(end).toHaveBeenCalledTimes(1)
    expect(sendToCharacter).not.toHaveBeenCalled()
  })

  // begin은 핸들러 게이트(쿨다운·대상 해석) 뒤, `initiateAttack` 직전에 부른다. 그래서 여기서 말하는
  // "게이트"는 initiateAttack 내부 게이트(MUNKIL)다 — 범위를 연 뒤 거부되어도 finally가 닫아야 한다.
  it('initiateAttack 게이트 실패에도 begin 뒤 end가 호출된다', () => {
    const openerAwards = createTickAwardCollector()
    const begin = vi.spyOn(openerAwards, 'begin')
    const end = vi.spyOn(openerAwards, 'end')
    const { handler, sendToCharacter } = setup({
      creatures: [makeToughCreature({ flags: flagsHex(MUNKIL) })],
      openerAwards,
    })

    const events = run(handler, attackCommand('고블린'))

    expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
    expect(begin).toHaveBeenCalledTimes(1)
    expect(end).toHaveBeenCalledTimes(1)
    expect(begin.mock.invocationCallOrder[0]).toBeLessThan(
      end.mock.invocationCallOrder[0] ?? Number.NEGATIVE_INFINITY,
    )
    expect(sendToCharacter).not.toHaveBeenCalled()
  })
})

// ── 무기 떨굼 ────────────────────────────────────────────────────────────────

describe('createAttackHandler — 무기 떨굼 알림', () => {
  const observer = (): Character =>
    makeCharacter({ _id: 'char-2', name: '조력자', accountId: 'acc-2' })

  it('공격 결과와 스탯 사이에 소지품 변경과 떨굼 알림을 싣고 관찰자에게는 보내지 않는다', () => {
    const { handler, sendToCharacter } = setup({
      ...dropsWeapon(),
      creatures: [makeToughCreature()],
      others: [observer()],
    })

    const events = run(handler, attackCommand('고블린'))

    expect(events.map((e) => e.type)).toEqual([
      'combat:attacked',
      'inventory:updated',
      'combat:weaponDropped',
      'character:stats',
    ])
    expect(events.slice(1, 3)).toEqual(WEAPON_DROP_NOTICES)
    for (const event of events) expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(receivedBy(sendToCharacter, 'char-1')).toEqual([])
    expect(receivedBy(sendToCharacter, 'char-2').map((e) => e.type)).toEqual(['combat:observed'])
  })

  it('떨어뜨린 뒤 다음 타격으로 처치해도 스탯과 방 뷰보다 먼저 싣는다', () => {
    const { handler } = setup({
      ...dropsThenHits(),
      character: makeCharacter({ _id: 'char-1', ...DOUBLE_STRIKER }),
      creatures: [makeFragileCreature()],
    })

    const events = run(handler, attackCommand('고블린'))

    expect(events[0]).toMatchObject({ died: true })
    expect(events.map((e) => e.type)).toEqual([
      'combat:attacked',
      'inventory:updated',
      'combat:weaponDropped',
      'character:stats',
      'world:room',
    ])
  })

  it('떨굼 함수가 undefined를 돌려주면 공격 결과와 스탯만 싣는다', () => {
    const { handler } = setup({
      ...dropsWeapon(),
      dropWeapon: () => undefined,
      creatures: [makeToughCreature()],
    })

    const events = run(handler, attackCommand('고블린'))

    expect(events.map((e) => e.type)).toEqual(['combat:attacked', 'character:stats'])
    expect(events[0]).toMatchObject({ hit: true, fumble: true, damage: 0 })
  })
})

// ── 은신 해제(#247) ──────────────────────────────────────────────────────────
