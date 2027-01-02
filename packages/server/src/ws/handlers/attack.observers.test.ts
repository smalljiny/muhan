import { describe, it, expect, vi, beforeEach } from 'vitest'
import { serverEventSchema, type Character, type ServerEvent } from 'shared'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { flagsHex } from '../../world/roomFixtures.testutil.js'
import { F_SET, MUNKIL, PDINVI, PINVIS } from '../../world/hexFlags.js'
import { minRollRng } from '../../combat/dice.testutil.js'
import {
  NOW,
  attackCommand,
  makeFragileCreature,
  makeToughCreature,
  receivedBy,
  receivedByOthers,
  run,
  sentEventType,
  setup,
  staticNames,
  type SetupOptions,
} from './attack.testutil.js'

/**
 * combat:attack 핸들러의 관찰자 전송(#186) 스펙.
 *
 * attack.test.ts에서 떼어 낸 파일이다 — 관찰자 전송 케이스를 더하자 그 파일이 프로젝트 상한(800줄)을
 * 넘겨 갈랐다. 하네스(`setup`·`run`)와 픽스처는 attack.testutil.ts를 공유한다. 부분 mock 세 개는
 * attack.test.ts와 같다(실 구현에 위임하는 spy).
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

// ── 관찰자 전송 (#186 — 스펙 §3.3·§3.4, D4·D5·D6·D10) ───────────────────────────

type ObservedEvent = Extract<ServerEvent, { type: 'combat:observed' }>
type AttackedEvent = Extract<ServerEvent, { type: 'combat:attacked' }>

describe('createAttackHandler — 관찰자 전송', () => {
  /** 공격자 외 같은 방 점유자(기여자 아님) — 게이트 거부 케이스의 거짓 통과 방지용 관찰자이기도 하다. */
  const observer = (): Character =>
    makeCharacter({ _id: 'char-2', name: '조력자', accountId: 'acc-2', experience: 7 })

  function onlyObserved(events: readonly ServerEvent[]): ObservedEvent {
    const observed = events.filter((e): e is ObservedEvent => e.type === 'combat:observed')
    expect(observed).toHaveLength(1)
    return observed[0] as ObservedEvent
  }

  function creaturesOf(event: ServerEvent | undefined): readonly string[] | undefined {
    return event !== undefined && event.type === 'world:room'
      ? event.creatures.map((c) => c.instanceId)
      : undefined
  }

  it('명중(비사망)이면 공격자 외 점유자에게 반환 combat:attacked와 같은 필드의 combat:observed 1건을 보낸다', () => {
    const { handler, sendToCharacter } = setup({
      creatures: [makeToughCreature()],
      others: [observer()],
      resolveCharacterName: staticNames,
    })

    const events = run(handler, attackCommand('고블린'))

    const attacked = events[0] as AttackedEvent
    expect(attacked).toMatchObject({ type: 'combat:attacked', hit: true, died: false })
    const received = receivedBy(sendToCharacter, 'char-2')
    expect(received.map((e) => e.type)).toEqual(['combat:observed'])
    const observed = onlyObserved(received)
    expect(observed).toEqual({
      type: 'combat:observed',
      attacker: { characterId: 'char-1', name: '공격자' },
      targetInstanceId: attacked.targetInstanceId,
      targetName: attacked.targetName,
      hit: attacked.hit,
      damage: attacked.damage,
      critical: attacked.critical,
      died: false,
      attacks: attacked.attacks,
    })
    expect('fumble' in observed).toBe(false)
    expect('correlationId' in observed).toBe(false)
    // 공격자 본인에게는 전송 0건 — 반환 이벤트로만 받는다.
    expect(receivedBy(sendToCharacter, 'char-1')).toEqual([])
  })

  it('대상의 체력 막대는 공격자만 받고 구경꾼에게는 새지 않는다', () => {
    const { handler, sendToCharacter } = setup({
      creatures: [makeToughCreature()],
      others: [observer()],
      resolveCharacterName: staticNames,
    })

    const events = run(handler, attackCommand('고블린'))

    expect(events[0]).toMatchObject({ targetHealth: { cells: 15, tier: 'cyan' } })
    const others = receivedByOthers(sendToCharacter, 'char-1')
    expect(others.length).toBeGreaterThan(0)
    expect(JSON.stringify(others)).not.toContain('targetHealth')
  })

  it('빗맞음도 hit:false인 combat:observed를 보낸다 (D4)', () => {
    const { handler, sendToCharacter } = setup({
      creatures: [makeToughCreature()],
      others: [observer()],
      resolveCharacterName: staticNames,
      rng: minRollRng,
    })

    const events = run(handler, attackCommand('고블린'))

    expect(events[0]).toMatchObject({ type: 'combat:attacked', hit: false })
    const observed = onlyObserved(receivedBy(sendToCharacter, 'char-2'))
    expect(observed).toMatchObject({ hit: false, damage: 0, died: false })
  })

  it('사망 시 기여자 관찰자는 stats → combat:observed → world:room 순으로 받고, 공격자 반환의 world:room은 1건이다', () => {
    const { handler, ledgers, sendToCharacter } = setup({
      creatures: [makeFragileCreature({ enemies: ['char-2'] })],
      others: [observer()],
      resolveCharacterName: staticNames,
    })
    ledgers.for('1:c0').set('char-2', 1)

    const events = run(handler, attackCommand('고블린'))

    expect(events.map((e) => e.type)).toEqual(['combat:attacked', 'character:stats', 'world:room'])
    const received = receivedBy(sendToCharacter, 'char-2')
    expect(received.map((e) => e.type)).toEqual([
      'character:stats',
      'combat:observed',
      'world:room',
    ])
    expect(onlyObserved(received)).toMatchObject({ died: true, targetInstanceId: '1:c0' })
    expect(creaturesOf(received[2])).toEqual([])
    expect(receivedBy(sendToCharacter, 'char-1')).toEqual([])
  })

  it('사망 시 기여자가 아닌 관찰자는 combat:observed → world:room 순으로 받는다 (D6)', () => {
    const { handler, sendToCharacter } = setup({
      creatures: [makeFragileCreature()],
      others: [observer()],
      resolveCharacterName: staticNames,
    })

    run(handler, attackCommand('고블린'))

    const received = receivedBy(sendToCharacter, 'char-2')
    expect(received.map((e) => e.type)).toEqual(['combat:observed', 'world:room'])
    expect(creaturesOf(received[1])).not.toContain('1:c0')
  })

  it('관찰자에게 보낸 모든 이벤트가 와이어 계약(serverEventSchema)을 통과한다', () => {
    const { handler, ledgers, sendToCharacter } = setup({
      creatures: [makeFragileCreature({ enemies: ['char-2'] })],
      others: [observer()],
      resolveCharacterName: staticNames,
    })
    ledgers.for('1:c0').set('char-2', 1)

    run(handler, attackCommand('고블린'))

    const received = receivedBy(sendToCharacter, 'char-2')
    expect(received).toHaveLength(3) // 공허한 통과 방지.
    for (const event of received) {
      expect(serverEventSchema.safeParse(event).success).toBe(true)
    }
  })

  // 관찰자 점유자가 방에 있어야 "공격자 제외 규칙만으로 0건"인 거짓 통과를 막는다.
  it.each([
    [
      '쿨다운 미도래',
      {
        creatures: [makeToughCreature()],
        carry: {
          hpCurrent: 42,
          mpCurrent: 15,
          nextAttackAt: NOW + 5,
          nextCastAt: 0,
          charmList: [],
          charmedPlayers: [],
          charmedUntil: 0,
        },
      },
      '고블린',
    ],
    ['사람 선악 게이트(피해자에게도 무발신)', { othersInCombat: true }, '조력자'],
    ['대상 미해석', { creatures: [makeToughCreature()] }, '용'],
    [
      '무적 게이트(MUNKIL)',
      { creatures: [makeToughCreature({ flags: flagsHex(MUNKIL) })] },
      '고블린',
    ],
  ] satisfies ReadonlyArray<readonly [string, SetupOptions, string]>)(
    '%s 거부는 같은 방 관찰자에게 아무것도 보내지 않는다',
    (_label, opts, target) => {
      const { handler, room, sendToCharacter } = setup({
        ...opts,
        others: [observer()],
        resolveCharacterName: staticNames,
      })
      expect([...room.occupants]).toContain('char-2')

      const events = run(handler, attackCommand(target))

      expect(events).toHaveLength(1)
      expect(events[0]).toMatchObject({ type: 'error', code: 'rule_rejected' })
      expect(sendToCharacter).not.toHaveBeenCalled()
    },
  )

  it.each([
    ['undefined', undefined],
    ['빈 문자열', ''],
  ])(
    '공격자 이름이 해석되지 않으면(%s) combat:observed를 생략하되 사망 world:room과 공격자 반환은 그대로다',
    (_label, attackerName) => {
      const { handler, sendToCharacter } = setup({
        creatures: [makeFragileCreature()],
        others: [observer()],
        resolveCharacterName: (id) => (id === 'char-1' ? attackerName : staticNames(id)),
      })

      const events = run(handler, attackCommand('고블린'))

      expect(events.map((e) => e.type)).toEqual([
        'combat:attacked',
        'character:stats',
        'world:room',
      ])
      const received = receivedBy(sendToCharacter, 'char-2')
      expect(received.map((e) => e.type)).toEqual(['world:room'])
      expect(creaturesOf(received[0])).toEqual([])
    },
  )

  it('2a(combat:observed) 전송만 던져도 2b world:room은 보내고 공격자 반환은 그대로다', () => {
    const { handler, logger, sendToCharacter } = setup({
      creatures: [makeFragileCreature()],
      others: [observer()],
      resolveCharacterName: staticNames,
      sendToRoom: (real) => (room, event, exclude) => {
        if (sentEventType(event) === 'combat:observed') throw new Error('2a 전송 실패')
        real(room, event, exclude)
      },
    })

    const events = run(handler, attackCommand('고블린'))

    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(receivedBy(sendToCharacter, 'char-2').map((e) => e.type)).toEqual(['world:room'])
    expect(events.map((e) => e.type)).toEqual(['combat:attacked', 'character:stats', 'world:room'])
  })

  it('2b(world:room) 전송만 던지면 combat:observed는 이미 받았고 공격자 반환은 그대로다', () => {
    const { handler, logger, sendToCharacter } = setup({
      creatures: [makeFragileCreature()],
      others: [observer()],
      resolveCharacterName: staticNames,
      sendToRoom: (real) => (room, event, exclude) => {
        if (sentEventType(event) === 'world:room') throw new Error('2b 전송 실패')
        real(room, event, exclude)
      },
    })

    const events = run(handler, attackCommand('고블린'))

    expect(receivedBy(sendToCharacter, 'char-2').map((e) => e.type)).toEqual(['combat:observed'])
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(events.map((e) => e.type)).toEqual(['combat:attacked', 'character:stats', 'world:room'])
    expect(creaturesOf(events[2])).toEqual([])
  })

  // D10 — 관찰자 전송은 공격자 재조회 앞이다. 실패 주입은 2b 전송 완료(armed) 뒤의 첫 공격자 조회에만 건다.
  it('치사 공격의 되쓰기 재조회가 빈손이어도 관찰자는 observed·world:room을 이미 받았다 (D10)', () => {
    let armed = false
    const { handler, ledgers, liveRegistry, liveGet, sendToCharacter } = setup({
      creatures: [makeFragileCreature({ enemies: ['char-2'] })],
      others: [observer()],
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
    let armedMisses = 0
    vi.spyOn(liveRegistry, 'get').mockImplementation((id) => {
      if (id === 'char-1' && armed) {
        armedMisses += 1
        return undefined
      }
      return real(id)
    })

    const events = run(handler, attackCommand('고블린'))

    // (a) 공격자 반환은 internal 하나.
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'error', code: 'internal' })
    // (b) 2b 뒤 공격자 조회는 되쓰기 재조회 한 번뿐이다.
    expect(armed).toBe(true)
    expect(armedMisses).toBe(1)
    // (c) 보상 적립 조회는 통과했다.
    expect(real('char-1')?.character.experience ?? 0).toBeGreaterThan(expBefore)
    // (d) 관찰자는 순서대로 받았다.
    const received = receivedBy(sendToCharacter, 'char-2')
    expect(received.map((e) => e.type)).toEqual([
      'character:stats',
      'combat:observed',
      'world:room',
    ])
    expect(creaturesOf(received[2])).not.toContain('1:c0')
  })
})

/**
 * 투명 공격자의 관찰자 통지(스펙 §3.9 행 5, D13) — `combat:observed`는 공격자를 감지하지 못하는(PDINVI 없는)
 * 관찰자에게 가지 않는다. 처치 뒤 2b `world:room`은 필터 없이 보내고, 각자의 방 뷰에서 투명 공격자가 빠진다.
 */
describe('createAttackHandler — 투명 공격자의 관찰자 통지', () => {
  const plain = (): Character =>
    makeCharacter({ _id: 'char-2', name: '구경꾼', accountId: 'acc-2' })
  const seer = (): Character => makeCharacter({ _id: 'char-3', name: '감지자', accountId: 'acc-3' })
  const flagsById: Readonly<Record<string, string>> = {
    'char-1': F_SET('', PINVIS),
    'char-3': F_SET('', PDINVI),
  }
  const options = (creatures: SetupOptions['creatures']): SetupOptions => ({
    creatures,
    others: [plain(), seer()],
    resolveCharacterName: staticNames,
    resolveActorFlags: (id) => flagsById[id] ?? '',
  })

  it('투명 공격자의 combat:observed는 PDINVI 없는 관찰자에게 0건, PDINVI 관찰자에게 1건이다', () => {
    const { handler, sendToCharacter } = setup(options([makeToughCreature()]))

    const events = run(handler, attackCommand('고블린'))

    expect(events[0]).toMatchObject({ type: 'combat:attacked', hit: true })
    expect(receivedBy(sendToCharacter, 'char-2')).toEqual([])
    expect(receivedBy(sendToCharacter, 'char-3').map((e) => e.type)).toEqual(['combat:observed'])
  })

  it('투명 공격자가 처치하면 PDINVI 없는 관찰자도 world:room은 받고, 그 방 뷰에서 공격자가 빠진다', () => {
    const { handler, sendToCharacter } = setup(options([makeFragileCreature()]))

    run(handler, attackCommand('고블린'))

    const plainReceived = receivedBy(sendToCharacter, 'char-2')
    expect(plainReceived.map((e) => e.type)).toEqual(['world:room'])
    const view = plainReceived[0]
    if (view?.type !== 'world:room') throw new Error('world:room이 아니다')
    expect(view.occupants.map((o) => o.characterId)).not.toContain('char-1')
    expect(receivedBy(sendToCharacter, 'char-3').map((e) => e.type)).toEqual([
      'combat:observed',
      'world:room',
    ])
  })
})
