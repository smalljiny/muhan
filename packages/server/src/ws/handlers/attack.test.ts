import { describe, it, expect, vi, beforeEach } from 'vitest'
import { serverEventSchema, type Character } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { makeObjectInstance } from '../../items/objectFixtures.testutil.js'
import { F_ISSET, MHIDDN, MINVIS, MUNKIL, PHIDDN } from '../../world/hexFlags.js'
import { grantBlind } from '../../combat/statusEffects.js'
import { minRollRng } from '../../combat/dice.testutil.js'
import { characterStatsEvent } from '../characterStatsEvent.js'
import { createTickAwardCollector, type TickAwardCollector } from '../tickAwardCollector.js'
import { composeCharacterFlags } from '../../character/flags.js'
import { checkPvpGate } from '../../combat/pvp.js'
import { initiateAttack } from '../../combat/initiateAttack.js'
import {
  NOW,
  attackByIdCommand,
  attackCommand,
  makeFragileCreature,
  makeToughCreature,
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

describe('createAttackHandler — 연결 격리', () => {
  it('라이브 미등록 actor는 error{internal} 1개를 낸다', () => {
    const { handler } = setup({ creatures: [makeToughCreature()] })

    const events = run(handler, attackCommand('고블린'), {
      accountId: 'acc-9',
      characterId: 'ghost',
    })

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'internal' })
    expect(vi.mocked(initiateAttack)).not.toHaveBeenCalled()
  })

  it('방이 해석되지 않으면 error{internal}을 낸다', () => {
    const { handler } = setup({ roomless: true })

    const events = run(handler, attackCommand('고블린'))

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'internal' })
  })

  it('correlationId(id)를 거부 이벤트에 반향한다', () => {
    const { handler } = setup({ roomless: true })

    const events = run(handler, attackCommand('고블린', { id: 'cmd-7' }))

    expect(events[0]).toMatchObject({ type: 'error', correlationId: 'cmd-7' })
  })
})

// ── 쿨다운 게이트 ────────────────────────────────────────────────────────────

describe('createAttackHandler — 쿨다운 게이트', () => {
  it('now < nextAttackAt이면 rule_rejected로 거부하고 initiateAttack을 부르지 않는다', () => {
    const { handler } = setup({
      creatures: [makeToughCreature()],
      carry: { hpCurrent: 42, mpCurrent: 15, nextAttackAt: NOW + 5, nextCastAt: 0 },
    })

    const events = run(handler, attackCommand('고블린'))

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
    expect(vi.mocked(initiateAttack)).not.toHaveBeenCalled()
  })

  it('now === nextAttackAt이면 공격이 통과한다 (경계)', () => {
    const { handler } = setup({
      creatures: [makeToughCreature()],
      carry: { hpCurrent: 42, mpCurrent: 15, nextAttackAt: NOW, nextCastAt: 0 },
    })

    const events = run(handler, attackCommand('고블린'))

    expect(events[0]).toMatchObject({ type: 'combat:attacked' })
  })

  it('전투상태 미등록(첫 공격)이면 게이트를 통과하고 상태를 등록한다', () => {
    const { handler, combatRegistry } = setup({ creatures: [makeToughCreature()] })

    const events = run(handler, attackCommand('고블린'))

    expect(events[0]).toMatchObject({ type: 'combat:attacked' })
    expect(combatRegistry.get('char-1')).toBeDefined()
  })
})

// ── 대상 해석 ────────────────────────────────────────────────────────────────

describe('createAttackHandler — 대상 해석', () => {
  it('몬스터가 없고 사람이 잡히면 사람 공격 거부 메시지를 낸다', () => {
    const { handler } = setup({ others: [makeCharacter({ _id: 'char-2', name: '타이' })] })

    const events = run(handler, attackCommand('타이'))

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      type: 'error',
      code: 'rule_rejected',
      message: '아직 사람은 공격할 수 없습니다',
    })
  })

  it('사람 대상 거부는 checkPvpGate·initiateAttack을 부르지 않는다', () => {
    const { handler } = setup({ others: [makeCharacter({ _id: 'char-2', name: '타이' })] })

    const events = run(handler, attackCommand('타이'))

    // 거부가 실제로 일어났음을 먼저 고정한다(핸들러가 아무 일도 안 해도 통과하는 것을 막는다).
    expect(events[0]).toMatchObject({ code: 'rule_rejected' })
    expect(vi.mocked(checkPvpGate)).not.toHaveBeenCalled()
    expect(vi.mocked(initiateAttack)).not.toHaveBeenCalled()
  })

  it('자기 자신을 지목해도 사람 공격 거부로 떨어진다 (별도 자기 제외 게이트 없음)', () => {
    const { handler } = setup({})

    const events = run(handler, attackCommand('테스토스'))

    expect(events[0]).toMatchObject({ message: '아직 사람은 공격할 수 없습니다' })
  })

  it('몬스터·사람 모두 못 찾으면 미해석 거부 메시지를 낸다', () => {
    const { handler } = setup({ creatures: [makeToughCreature()] })

    const events = run(handler, attackCommand('용'))

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      type: 'error',
      code: 'rule_rejected',
      message: '그런 것이 여기에 없습니다',
    })
  })

  it('같은 이름의 몬스터와 사람이 함께 있으면 몬스터를 먼저 고른다', () => {
    const { handler } = setup({
      others: [makeCharacter({ _id: 'char-2', name: '타이' })],
      creatures: [makeToughCreature({ name: '타이' })],
    })

    const events = run(handler, attackCommand('타이'))

    expect(events[0]).toMatchObject({ type: 'combat:attacked', targetInstanceId: '1:c0' })
  })

  it('ordinal을 리졸버에 그대로 넘긴다 (동명 2마리 중 두 번째)', () => {
    const { handler } = setup({
      creatures: [
        makeToughCreature({ instanceId: '1:c0' }),
        makeToughCreature({ instanceId: '1:c1' }),
      ],
    })

    const events = run(handler, attackCommand('고블린', { ordinal: 2 }))

    expect(events[0]).toMatchObject({ targetInstanceId: '1:c1' })
  })
})

// ── id 지목 ──────────────────────────────────────────────────────────────────

/**
 * `instanceId` 지목은 대상 해석 단계만 바꾼다(D3) — 앞의 쿨다운 게이트와 뒤의 판정은 이름 경로와 같다.
 * id는 몬스터만 찾고 플레이어 해석으로 넘어가지 않는다.
 */
describe('createAttackHandler — id 지목', () => {
  /** 숨은 고블린이 먼저, 보이는 고블린이 뒤에 있는 방 — 이름 지목과 id 지목이 갈리는 배치. */
  const hiddenThenVisible = () => [
    makeToughCreature({ instanceId: '1:c0', flags: flagsHex(MHIDDN) }),
    makeToughCreature({ instanceId: '1:c1' }),
  ]

  it('보이는 개체의 instanceId로 공격하면 그 개체를 친다 (숨은 동명 개체가 앞에 있어도)', () => {
    const { handler } = setup({ creatures: hiddenThenVisible() })

    const events = run(handler, attackByIdCommand('1:c1'))

    expect(events[0]).toMatchObject({ type: 'combat:attacked', targetInstanceId: '1:c1' })
  })

  it('대조: 같은 방에서 이름 지목은 숨은 개체를 친다 (오라클 find_crt에 은신 게이트 없음)', () => {
    const { handler } = setup({ creatures: hiddenThenVisible() })

    const events = run(handler, attackCommand('고블린'))

    expect(events[0]).toMatchObject({ type: 'combat:attacked', targetInstanceId: '1:c0' })
  })

  it('미해석 id는 미해석 거부 메시지를 내고 initiateAttack을 부르지 않는다', () => {
    const { handler } = setup({ creatures: [makeToughCreature()] })

    const events = run(handler, attackByIdCommand('1:c9', { id: 'a1' }))

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      type: 'error',
      code: 'rule_rejected',
      message: '그런 것이 여기에 없습니다',
      correlationId: 'a1',
    })
    expect(vi.mocked(initiateAttack)).not.toHaveBeenCalled()
  })

  it('방 점유자 characterId를 instanceId로 보내도 사람 거부가 아니라 미해석 거부다 (플레이어 해석 없음)', () => {
    const { handler } = setup({ others: [makeCharacter({ _id: 'char-2', name: '타이' })] })

    const events = run(handler, attackByIdCommand('char-2'))

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      type: 'error',
      code: 'rule_rejected',
      message: '그런 것이 여기에 없습니다',
    })
  })

  it('쿨다운 게이트가 id 해석보다 먼저다 (쿨다운 중 미해석 id → 쿨다운 문구)', () => {
    const { handler } = setup({
      creatures: [makeToughCreature()],
      carry: { hpCurrent: 42, mpCurrent: 15, nextAttackAt: NOW + 5, nextCastAt: 0 },
    })

    const events = run(handler, attackByIdCommand('1:c9'))

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      type: 'error',
      code: 'rule_rejected',
      message: '아직 공격할 준비가 되지 않았습니다',
    })
  })

  it('MINVIS 몬스터 id는 관찰자 PDINVI 없이 미해석 거부다', () => {
    const { handler } = setup({
      creatures: [makeToughCreature({ instanceId: '1:c0', flags: flagsHex(MINVIS) })],
    })

    const events = run(handler, attackByIdCommand('1:c0'))

    expect(events[0]).toMatchObject({
      type: 'error',
      code: 'rule_rejected',
      message: '그런 것이 여기에 없습니다',
    })
    expect(vi.mocked(initiateAttack)).not.toHaveBeenCalled()
  })

  it('id 지목도 무적 게이트를 그대로 탄다 (뒤 판정은 이름 경로와 같다)', () => {
    const { handler } = setup({
      creatures: [makeToughCreature({ instanceId: '1:c0', flags: flagsHex(MUNKIL) })],
    })

    const events = run(handler, attackByIdCommand('1:c0'))

    expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
    expect(vi.mocked(initiateAttack)).toHaveBeenCalledTimes(1)
  })

  it('지목 필드가 모두 없는 명령은 bad_payload로 끊는다 (스키마가 막는 방어선)', () => {
    const { handler } = setup({ creatures: [makeToughCreature()] })

    const events = run(handler, { type: 'combat:attack', id: 'a2' })

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      type: 'error',
      code: 'bad_payload',
      message: '명령 payload 형식이 올바르지 않다',
      correlationId: 'a2',
    })
    expect(vi.mocked(initiateAttack)).not.toHaveBeenCalled()
  })
})

// ── 게이트 실패 ──────────────────────────────────────────────────────────────

describe('createAttackHandler — 무적 게이트', () => {
  it('MUNKIL 몬스터는 initiateAttack이 돌려준 사유로 거부한다', () => {
    const { handler } = setup({ creatures: [makeToughCreature({ flags: flagsHex(MUNKIL) })] })

    const events = run(handler, attackCommand('고블린'))

    expect(events).toHaveLength(1)
    const result = vi.mocked(initiateAttack).mock.results[0]
    const reason = result?.type === 'return' && !result.value.ok ? result.value.reason : ''
    expect(reason).not.toBe('')
    expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected', message: reason })
  })

  // 오라클은 무적 게이트(`command5.c:147`) **앞에서** 타이머를 세팅한다(`:138`) — 막힌 공격도
  // 쿨다운을 먹는다. 이 단언이 없으면 거부가 공짜가 되어 이 명령의 유일한 유량 제한이 사라진다.
  it('게이트에 막혀도 쿨다운을 소모한다 (오라클 command5.c:138 순서)', () => {
    const { handler, combatRegistry } = setup({
      creatures: [makeToughCreature({ flags: flagsHex(MUNKIL) })],
      carry: { hpCurrent: 42, mpCurrent: 15, nextAttackAt: NOW, nextCastAt: 0 },
    })

    run(handler, attackCommand('고블린'))

    expect(combatRegistry.get('char-1')?.nextAttackAt).toBe(NOW + 1)
  })

  // 거부 경로는 캐릭터 상태를 건드리지 않는다 — 쿨다운만 소모하고 hp·경험치·영속 마킹은 불변이다.
  it.each([
    [
      '쿨다운 미도래',
      { carry: { hpCurrent: 42, mpCurrent: 15, nextAttackAt: NOW + 5, nextCastAt: 0 } },
      '고블린',
    ],
    ['대상 미해소', {}, '없는것'],
    ['무적 게이트', { creatureFlags: flagsHex(MUNKIL) }, '고블린'],
  ])(
    '%s 거부는 markCharacterDirty·liveRegistry.register를 부르지 않는다',
    (_label, opts, target) => {
      const options =
        'creatureFlags' in opts
          ? { creatures: [makeToughCreature({ flags: opts.creatureFlags })] }
          : { creatures: [makeToughCreature()], ...opts }
      const { handler, markCharacterDirty, liveRegistry } = setup(options)
      const register = vi.spyOn(liveRegistry, 'register')

      const events = run(handler, attackCommand(target))

      expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
      expect(markCharacterDirty).not.toHaveBeenCalled()
      expect(register).not.toHaveBeenCalled()
    },
  )
})

// ── 성공 경로 ────────────────────────────────────────────────────────────────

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

// ── 되쓰기 ───────────────────────────────────────────────────────────────────

describe('createAttackHandler — hp·mp 되쓰기', () => {
  it('전투상태의 hp·mp를 캐릭터 문서로 되쓰고 markCharacterDirty를 부른다', () => {
    const { handler, liveRegistry, markCharacterDirty } = setup({
      character: makeCharacter({ _id: 'char-1', hpCurrent: 42, mpCurrent: 15 }),
      creatures: [makeToughCreature()],
      // 몬스터 반격으로 이미 깎인 전투상태(캐릭터 문서와 다른 값).
      carry: { hpCurrent: 20, mpCurrent: 5, nextAttackAt: NOW, nextCastAt: 0 },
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
      carry: { hpCurrent: 20, mpCurrent: 5, nextAttackAt: NOW, nextCastAt: 0 },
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

describe('createAttackHandler — 연결 계약', () => {
  // flags 1회 단언과 대칭이다. now()를 두 번 부르면 쿨다운 비교와 flags 만료 판정이 서로 다른
  // 시점을 보게 되어, 경계 틱에서 "쿨다운은 지났는데 실명은 아직"처럼 판정이 갈린다.
  it('now()를 명령당 정확히 1회 부른다', () => {
    const { handler, nowFn } = setup({ creatures: [makeToughCreature()] })
    nowFn.mockClear() // 시드 조립에서 쓴 호출을 계수에서 제외한다.

    run(handler, attackCommand('고블린'))

    expect(nowFn).toHaveBeenCalledTimes(1)
  })

  // 되쓰기 직전 재조회가 빈손이면 조립 오류다 — 사망 seam이 엔트리를 지우는 경로가 이 토픽에 없다.
  // 이 갈래를 비워 두면 실제로 그런 연결이 생겼을 때 undefined 역참조로 터진다.
  it('되쓰기 직전 재조회가 빈손이면 error{internal}로 격리한다', () => {
    // 독립 이름 리졸버 — 관찰자 통지의 공격자 이름 조회가 두 번째 get을 먹지 않게 한다.
    const { handler, liveRegistry } = setup({
      creatures: [makeToughCreature()],
      resolveCharacterName: staticNames,
    })
    // 첫 조회(핸들러 진입)는 통과시키고 두 번째(되쓰기 직전)만 빈손으로 만든다.
    const real = liveRegistry.get.bind(liveRegistry)
    let calls = 0
    vi.spyOn(liveRegistry, 'get').mockImplementation((id) => {
      calls += 1
      return calls === 1 ? real(id) : undefined
    })

    const events = run(handler, attackCommand('고블린'))

    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'internal' })
  })

  // firePlayerDeath는 이 토픽에서 구조적으로 도달 불가하다(몬스터 미반격·PvP 미연결).
  // 그 사실을 회귀로 잠근다 — 도달하면 조립 오류이고 사망 seam이 로그만 남긴다.
  it('플레이어 사망 seam은 실행되지 않는다 (몬스터가 반격하지 않는다)', () => {
    const { handler, logger } = setup({ creatures: [makeFragileCreature()] })

    run(handler, attackCommand('고블린'))

    expect(logger.error).not.toHaveBeenCalled()
  })
})

// ── 오프너 처치 기여자 통지 (G5·OQ3) ─────────────────────────────────────────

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

// ── 은신 해제(#247) ──────────────────────────────────────────────────────────

/**
 * 공격 은신 해제 지점(스펙 §3.3) — 오라클 `attack_crt`는 쿨다운(command5.c:119)·대상 해석 뒤 `F_CLR(PHIDDN)`
 * (:130)을 하고 그다음 타이머를 세팅(:138)한 뒤 무적 게이트(:147)를 본다. 포트는 대상 해석 통과 뒤·전투상태
 * 조립 앞에서 풀고, 이후 단계는 해제된 엔트리와 재합성한 flags를 쓴다.
 */
describe('createAttackHandler — 은신 해제', () => {
  const hiddenAttacker = (): Character =>
    makeCharacter({ _id: 'char-1', hidden: { until: NOW + 100 } })

  it.each([
    [
      '쿨다운 거부',
      { carry: { hpCurrent: 42, mpCurrent: 15, nextAttackAt: NOW + 5, nextCastAt: 0 } },
      '고블린',
    ],
    ['대상 미해석', {}, '없는것'],
    ['사람 지목 거부', { others: [makeCharacter({ _id: 'char-2', name: '조력자' })] }, '조력자'],
  ])('%s은 은신을 풀지 않는다', (_label, opts, target) => {
    const h = setup({ character: hiddenAttacker(), creatures: [makeToughCreature()], ...opts })

    const events = run(h.handler, attackCommand(target))

    expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.liveRegistry.get('char-1')?.character.hidden).toEqual({ until: NOW + 100 })
  })

  it('대상 해석을 통과하면 쿨다운 세팅·관찰자 통지보다 먼저 1회 푼다', () => {
    const h = setup({
      character: hiddenAttacker(),
      others: [makeCharacter({ _id: 'char-2', name: '조력자' })],
      creatures: [makeToughCreature()],
      carry: { hpCurrent: 42, mpCurrent: 15, nextAttackAt: NOW, nextCastAt: 0 },
    })
    const real = h.releaseStealth.getMockImplementation()
    const cooldownAtRelease: Array<number | undefined> = []
    h.releaseStealth.mockImplementation((id) => {
      cooldownAtRelease.push(h.combatRegistry.get(id)?.nextAttackAt)
      return real?.(id)
    })

    const events = run(h.handler, attackCommand('고블린'))

    expect(events[0]).toMatchObject({ type: 'combat:attacked' })
    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(h.releaseStealth).toHaveBeenCalledWith('char-1')
    // 해제 시점에는 아직 이번 공격의 쿨다운(NOW + 1)이 세팅되지 않았다(command5.c:130 → :138).
    expect(cooldownAtRelease).toEqual([NOW])
    expect(h.combatRegistry.get('char-1')?.nextAttackAt).toBe(NOW + 1)
    // 관찰자 통지(combat:observed)보다 먼저 — 숨은 채로 공격자 이름이 방에 나가지 않는다.
    const observedOrder = h.sendToCharacter.mock.calls
      .map(([, event], index) => ({
        event,
        order: h.sendToCharacter.mock.invocationCallOrder[index],
      }))
      .filter(({ event }) => event.type === 'combat:observed')
      .map(({ order }) => order ?? 0)
    expect(observedOrder.length).toBeGreaterThan(0)
    const releaseOrder = h.releaseStealth.mock.invocationCallOrder[0] ?? Infinity
    for (const order of observedOrder) expect(releaseOrder).toBeLessThan(order)
    expect(h.broadcastVisibility).toHaveBeenCalledWith(
      h.room,
      { characterId: 'char-1' },
      'revealed',
    )
  })

  it('무적(MUNKIL) 게이트에 막혀도 은신은 풀린다(오라클 순서상 타이머 세팅 앞)', () => {
    const h = setup({
      character: hiddenAttacker(),
      creatures: [makeToughCreature({ flags: flagsHex(MUNKIL) })],
    })

    const events = run(h.handler, attackCommand('고블린'))

    expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(h.liveRegistry.get('char-1')?.character.hidden).toBeNull()
  })

  it('되쓰기 문서는 hidden === null이고 전투상태 flags에 PHIDDN이 남지 않는다', () => {
    const h = setup({ character: hiddenAttacker(), creatures: [makeToughCreature()] })

    run(h.handler, attackCommand('고블린'))

    expect(h.liveRegistry.get('char-1')?.character.hidden).toBeNull()
    expect(h.markCharacterDirty).toHaveBeenLastCalledWith(
      'char-1',
      expect.objectContaining({ hidden: null }),
    )
    const state = h.combatRegistry.get('char-1')
    expect(state !== undefined && F_ISSET(state.flags, PHIDDN)).toBe(false)
  })

  it('만료된 은신(until < now)이 남은 공격자는 hidden을 null로 정리하고 revealed를 1회 보낸다(목록 복귀)', () => {
    const h = setup({
      character: makeCharacter({ _id: 'char-1', hidden: { until: NOW - 1 } }),
      creatures: [makeToughCreature()],
    })

    const events = run(h.handler, attackCommand('고블린'))

    expect(events[0]).toMatchObject({ type: 'combat:attacked' })
    expect(h.liveRegistry.get('char-1')?.character.hidden).toBeNull()
    expect(h.broadcastVisibility).toHaveBeenCalledTimes(1)
    expect(h.broadcastVisibility).toHaveBeenCalledWith(
      h.room,
      { characterId: 'char-1' },
      'revealed',
    )
    // 정리 1회 + 되쓰기 1회 — 마지막 문서도 정리된 상태다(옛 엔트리로 되살리지 않는다).
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(2)
    expect(h.markCharacterDirty).toHaveBeenLastCalledWith(
      'char-1',
      expect.objectContaining({ hidden: null }),
    )
  })

  it('숨지 않은 공격자는 해제 헬퍼를 부르되 추가 쓰기·방송이 없다', () => {
    const h = setup({ creatures: [makeToughCreature()] })

    run(h.handler, attackCommand('고블린'))

    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(h.markCharacterDirty).toHaveBeenCalledTimes(1)
    expect(h.broadcastVisibility).not.toHaveBeenCalled()
  })
})
