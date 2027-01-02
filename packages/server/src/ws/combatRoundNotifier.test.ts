import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveHpMax, serverEventSchema, type ServerEvent } from 'shared'
import { DEFAULT_REVIVE_ROOM } from '../progression/death.js'
import { makeObjectInstance } from '../items/objectFixtures.testutil.js'
import { characterStatsEvent } from './characterStatsEvent.js'
import { createCombatRoundNotifier } from './combatRoundNotifier.js'
import {
  FIGHT_ROOM,
  NAMES,
  NOW,
  fightRoom,
  makeOutcome,
  makeReport,
  makeState,
  reviveRoom,
  setup,
} from './combatRoundNotifier.testutil.js'
import { skipWorldNotices } from './worldNotice.testutil.js'

/**
 * 라운드 통지기 — 보고서 하나를 받아 스펙 §3.4 1~5단계 순서로 되쓰기와 전송을 수행한다.
 * 전송 spy 하나가 `combat:round`·`character:stats`·`world:room`·presence를 모두 받으므로(presence 방송기는
 * 실물이고 같은 spy로 보낸다) 수신자별 이벤트 순서를 배열 하나로 단언한다.
 */

describe('createCombatRoundNotifier', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  describe('0단계 — 특수공격 상태 부여(되쓰기 앞)', () => {
    it('보고서로 상태 부여를 1회 실행하고, 되쓰기는 부여가 등록한 문서 위에 hp·mp를 얹는다', () => {
      const h = setup([fightRoom('t1')])
      h.place('t1', { hp: 50, mp: 10 })
      h.combatRegistry.register(makeState('t1', 30, 8))
      const blinded = { blind: { until: 999 } }
      let hpSeenByGrant: number | undefined
      h.deps.grantStatuses.mockImplementation(() => {
        const live = h.liveRegistry.get('t1')!
        hpSeenByGrant = live.character.hpCurrent
        h.liveRegistry.register({
          ...live,
          character: { ...live.character, statusEffects: blinded },
        })
      })
      const report = makeReport(fightRoom('t1'))

      createCombatRoundNotifier(h.deps)(report)

      expect(h.deps.grantStatuses).toHaveBeenCalledExactlyOnceWith(report)
      // 부여 시점의 라이브 hp는 되쓰기 전 문서 값(50)이다 — 되쓰기(30)보다 앞에서 실행됐다.
      expect(hpSeenByGrant).toBe(50)
      expect(h.liveRegistry.get('t1')!.character).toMatchObject({
        hpCurrent: 30,
        statusEffects: blinded,
      })
    })

    it('상태 부여가 throw하면 표적 id·step으로 로그를 남기고 되쓰기·전송을 계속한다', () => {
      const h = setup([fightRoom('t1')])
      h.place('t1', { hp: 50, mp: 10 })
      h.combatRegistry.register(makeState('t1', 30, 8))
      h.deps.grantStatuses.mockImplementation(() => {
        throw new Error('grant failed')
      })

      createCombatRoundNotifier(h.deps)(makeReport(fightRoom('t1')))

      expect(h.logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ characterId: 't1', step: 'status' }),
        expect.any(String),
      )
      expect(h.liveRegistry.get('t1')!.character.hpCurrent).toBe(30)
      expect(h.order()).toEqual(['combat:round>t1', 'character:stats>t1'])
    })
  })

  describe('1단계 — 생존한 상태 변경자 되쓰기', () => {
    it('최신 라이브 문서에 hp·mp만 얹어 재등록하고 사망 seam이 올린 경험치를 보존한다', () => {
      const h = setup([fightRoom('t1')])
      h.place('t1', { hp: 50, mp: 10, exp: 100 })
      h.combatRegistry.register(makeState('t1', 30, 8))
      // 같은 라운드에 사망 seam이 경험치를 올려 엔트리를 교체한 상황(오래된 참조로 되쓰면 사라진다).
      const raised = h.liveRegistry.get('t1')!
      h.liveRegistry.register({ ...raised, character: { ...raised.character, experience: 900 } })

      createCombatRoundNotifier(h.deps)(makeReport(fightRoom('t1')))

      const after = h.liveRegistry.get('t1')!.character
      expect(after).toMatchObject({ hpCurrent: 30, mpCurrent: 8, experience: 900 })
      expect(h.deps.markCharacterDirty).toHaveBeenCalledTimes(1)
      expect(h.deps.markCharacterDirty).toHaveBeenCalledWith('t1', after)
    })

    it('hp가 0 미만이면 applyVitals가 0으로 맞춰 되쓴다(사망 취소 상태 D8)', () => {
      const h = setup([fightRoom('t1')])
      h.place('t1', { hp: 50, mp: 10 })
      h.combatRegistry.register(makeState('t1', -4, 10))

      createCombatRoundNotifier(h.deps)(makeReport(fightRoom('t1')))

      expect(h.liveRegistry.get('t1')!.character.hpCurrent).toBe(0)
    })

    it('사망자는 되쓰기를 건너뛴다(사망 seam이 이미 되썼다)', () => {
      const h = setup([fightRoom(), reviveRoom('t1')])
      h.place('t1', { hp: 200, mp: 40, room: DEFAULT_REVIVE_ROOM })
      h.combatRegistry.register(makeState('t1', 200, 40))
      const before = h.liveRegistry.get('t1')

      createCombatRoundNotifier(h.deps)(makeReport(fightRoom(), { playerDeaths: ['t1'] }))

      expect(h.deps.markCharacterDirty).not.toHaveBeenCalled()
      expect(h.liveRegistry.get('t1')).toBe(before)
    })

    it('hp·mp가 바뀌지 않은 반격자는 되쓰지 않고 combat:round만 받는다', () => {
      const h = setup([fightRoom('t1', 'c1')])
      h.place('t1', { hp: 50, mp: 10 })
      h.place('c1', { hp: 40, mp: 5 })
      h.combatRegistry.register(makeState('t1', 50, 10))
      h.combatRegistry.register(makeState('c1', 40, 5))
      const report = makeReport(fightRoom('t1', 'c1'), {
        incoming: { kind: 'melee', outcome: makeOutcome({ hit: false, damage: 0 }) },
        counters: [{ characterId: 'c1', outcome: makeOutcome(), creatureHpAfter: 95 }],
        statsBefore: new Map([
          ['t1', { hpCurrent: 50, mpCurrent: 10 }],
          ['c1', { hpCurrent: 40, mpCurrent: 5 }],
        ]),
      })

      createCombatRoundNotifier(h.deps)(report)

      expect(h.deps.markCharacterDirty).not.toHaveBeenCalled()
      expect(h.order()).toEqual(['combat:round>t1', 'combat:round>c1'])
    })
  })

  describe('전송 순서 (§3.4 2~4단계)', () => {
    it('combat:round 전원 → character:stats → world:room 순서로 보낸다(몬스터 사망)', () => {
      const room = fightRoom('t1', 'c1')
      const h = setup([room])
      h.place('t1', { hp: 50, mp: 10 })
      h.place('c1', { hp: 40, mp: 5, exp: 300 })
      h.place('x1', { hp: 60, mp: 0, exp: 70 })
      h.combatRegistry.register(makeState('t1', 30, 10))
      h.combatRegistry.register(makeState('c1', 40, 5))
      h.awarded.ids = new Set(['c1', 'x1'])
      const report = makeReport(room, {
        counters: [{ characterId: 'c1', outcome: makeOutcome({ died: true }), creatureHpAfter: 0 }],
        monsterDied: true,
        statsBefore: new Map([
          ['t1', { hpCurrent: 50, mpCurrent: 10 }],
          ['c1', { hpCurrent: 40, mpCurrent: 5 }],
        ]),
      })

      createCombatRoundNotifier(h.deps)(report)

      expect(h.order()).toEqual([
        'combat:round>t1',
        'combat:round>c1',
        'character:stats>t1',
        'character:stats>c1',
        'character:stats>x1',
        'world:room>t1',
        'world:room>c1',
      ])
    })

    it('character:stats는 되쓰기 뒤 최신 라이브 문서에서 만든다', () => {
      const h = setup([fightRoom('t1')])
      h.place('t1', { hp: 50, mp: 10, exp: 500 })
      h.combatRegistry.register(makeState('t1', 30, 10))

      createCombatRoundNotifier(h.deps)(makeReport(fightRoom('t1')))

      const stats = h.sent.find((s) => s.event.type === 'character:stats')
      expect(stats?.event).toEqual(characterStatsEvent(h.liveRegistry.get('t1')!.character, NOW))
      expect(stats?.event).toMatchObject({ hpCurrent: 30, experience: 500 })
    })

    it('character:stats는 라운드당 1회 읽은 deps.now로 활성 잠력격발 유효 최대치(+100)를 싣는다', () => {
      const h = setup([fightRoom('t1', 'c1')])
      h.place('t1', { hp: 50, mp: 10 })
      h.place('c1', { hp: 40, mp: 5 })
      for (const id of ['t1', 'c1']) {
        const live = h.liveRegistry.get(id)!
        h.liveRegistry.register({
          ...live,
          character: { ...live.character, upDmg: { until: NOW, readyAt: NOW + 1080 } },
        })
      }
      h.combatRegistry.register(makeState('t1', 30, 10))
      h.combatRegistry.register(makeState('c1', 35, 5))

      createCombatRoundNotifier(h.deps)(
        makeReport(fightRoom('t1', 'c1'), {
          counters: [{ characterId: 'c1', outcome: makeOutcome(), creatureHpAfter: 95 }],
          statsBefore: new Map([
            ['t1', { hpCurrent: 50, mpCurrent: 10 }],
            ['c1', { hpCurrent: 40, mpCurrent: 5 }],
          ]),
        }),
      )

      expect(h.deps.now).toHaveBeenCalledTimes(1)
      const stats = h.sent.filter((s) => s.event.type === 'character:stats')
      expect(stats).toHaveLength(2)
      for (const { to, event } of stats) {
        const doc = h.liveRegistry.get(to)!.character
        expect(event).toEqual(characterStatsEvent(doc, NOW))
        expect(event).toMatchObject({ hpMax: resolveHpMax(doc) + 100 })
      }
    })

    it('경험치 수령자 중 라운드 수신자 밖 기여자도 character:stats 1건을 받는다', () => {
      const h = setup([fightRoom('t1')])
      h.place('t1', { hp: 50, mp: 10 })
      h.place('x1', { hp: 60, mp: 0, exp: 999 })
      h.combatRegistry.register(makeState('t1', 50, 10))
      h.awarded.ids = new Set(['x1'])

      createCombatRoundNotifier(h.deps)(makeReport(fightRoom('t1'), { monsterDied: true }))

      const toX1 = h.sent.filter((s) => s.to === 'x1')
      expect(toX1.map((s) => s.event.type)).toEqual(['character:stats'])
      expect(toX1[0]?.event).toMatchObject({ experience: 999 })
    })

    it('한 플레이어는 상태 변경·경험치 수령·사망에 모두 해당해도 character:stats를 1건만 받는다', () => {
      const h = setup([fightRoom(), reviveRoom('t1')])
      h.place('t1', { hp: 200, mp: 40, room: DEFAULT_REVIVE_ROOM })
      h.combatRegistry.register(makeState('t1', 200, 40))
      h.awarded.ids = new Set(['t1'])

      createCombatRoundNotifier(h.deps)(makeReport(fightRoom(), { playerDeaths: ['t1'] }))

      expect(h.sent.filter((s) => s.event.type === 'character:stats')).toHaveLength(1)
    })

    it('몬스터가 죽지 않았으면 world:room을 보내지 않는다', () => {
      const room = fightRoom('t1', 'o1')
      const h = setup([room])
      h.place('t1', { hp: 50, mp: 10 })
      h.place('o1', { hp: 60, mp: 0 })
      h.combatRegistry.register(makeState('t1', 30, 10))

      createCombatRoundNotifier(h.deps)(makeReport(room))

      expect(h.sent.some((s) => s.event.type === 'world:room')).toBe(false)
      // 라운드 수신자도 상태 변경자도 아닌 같은 방 점유자는 아무것도 받지 않는다.
      expect(h.sent.filter((s) => s.to === 'o1')).toEqual([])
    })

    it('몬스터 사망 world:room은 라운드 비참여 점유자를 포함한 방 점유자 전원에게 간다', () => {
      const room = fightRoom('t1', 'o1')
      const h = setup([room])
      h.place('t1', { hp: 50, mp: 10 })
      h.place('o1', { hp: 60, mp: 0 })
      h.combatRegistry.register(makeState('t1', 50, 10))

      createCombatRoundNotifier(h.deps)(makeReport(room, { monsterDied: true }))

      const views = h.sent.filter((s) => s.event.type === 'world:room')
      // 점유자 순서(삽입 순서) 그대로 같은 방 뷰를 받는다.
      expect(views.map((s) => s.to)).toEqual(['t1', 'o1'])
      for (const view of views) {
        expect(view.event).toMatchObject({ roomId: FIGHT_ROOM, creatures: [] })
      }
      // 비참여 점유자는 combat:round를 받지 않는다(라운드 수신자 불변).
      expect(h.sent.filter((s) => s.to === 'o1').map((s) => s.event.type)).toEqual(['world:room'])
    })

    it('몬스터 사망 world:room 전송은 점유자 은신 판정을 점유자당 1회만 한다(관찰자 수 무관)', () => {
      const room = fightRoom('t1', 'o1', 'r1')
      const h = setup([room])
      h.place('t1', { hp: 50, mp: 10 })
      h.place('o1', { hp: 60, mp: 0 })
      h.place('r1', { hp: 60, mp: 0 })
      h.combatRegistry.register(makeState('t1', 50, 10))
      const resolveActorFlags = vi.fn(h.deps.resolveActorFlags)

      createCombatRoundNotifier({ ...h.deps, resolveActorFlags })(
        makeReport(room, { monsterDied: true }),
      )

      expect(h.sent.filter((s) => s.event.type === 'world:room').map((s) => s.to)).toEqual([
        't1',
        'o1',
        'r1',
      ])
      expect(resolveActorFlags).toHaveBeenCalledTimes(3)
    })

    it('몬스터 사망 world:room은 그 방의 스냅샷이며 방을 떠난 수신자는 받지 않는다', () => {
      const room = fightRoom('t1')
      const h = setup([room])
      h.place('t1', { hp: 50, mp: 10 })
      h.place('c1', { hp: 40, mp: 5 })
      h.combatRegistry.register(makeState('t1', 50, 10))
      h.combatRegistry.register(makeState('c1', 40, 5))

      createCombatRoundNotifier(h.deps)(
        makeReport(room, {
          counters: [
            { characterId: 'c1', outcome: makeOutcome({ died: true }), creatureHpAfter: 0 },
          ],
          monsterDied: true,
        }),
      )

      const views = h.sent.filter((s) => s.event.type === 'world:room')
      expect(views.map((s) => s.to)).toEqual(['t1'])
      expect(views[0]?.event).toMatchObject({ roomId: FIGHT_ROOM, creatures: [] })
    })
  })

  describe('4·5단계 — 방 뷰 점유자 은신 필터(#247)', () => {
    it('몬스터 사망 world:room은 수신자마다 숨은 점유자를 빼고 숨은 본인에게는 본인을 남긴다', () => {
      const room = fightRoom('t1', 'o1')
      const h = setup([room])
      h.place('t1', { hp: 50, mp: 10 })
      h.place('o1', { hp: 60, mp: 0 })
      h.combatRegistry.register(makeState('t1', 50, 10))
      h.hidden.add('o1')

      createCombatRoundNotifier(h.deps)(makeReport(room, { monsterDied: true }))

      const occupantsOf = (to: string): string[] => {
        const view = h.sent.find((s) => s.to === to && s.event.type === 'world:room')?.event
        if (view?.type !== 'world:room') throw new Error(`${to}가 world:room을 받지 않았다`)
        return view.occupants.map((o) => o.characterId)
      }
      expect(occupantsOf('t1')).toEqual(['t1'])
      expect(occupantsOf('o1')).toEqual(['o1', 't1'])
    })

    it('부활 방 world:room은 부활자 기준으로 숨은 점유자를 뺀다', () => {
      const from = fightRoom('o1')
      const to = reviveRoom('t1', 'r1')
      const h = setup([from, to])
      h.place('t1', { hp: 200, mp: 40, room: DEFAULT_REVIVE_ROOM })
      h.place('r1', { hp: 10, mp: 0, room: DEFAULT_REVIVE_ROOM })
      h.place('o1', { hp: 10, mp: 0 })
      h.combatRegistry.register(makeState('t1', 200, 40))
      h.hidden.add('r1')

      createCombatRoundNotifier(h.deps)(makeReport(from, { playerDeaths: ['t1'] }))

      const view = h.sent.find((s) => s.to === 't1' && s.event.type === 'world:room')?.event
      if (view?.type !== 'world:room') throw new Error('부활 방 world:room이 없다')
      expect(view.occupants.map((o) => o.characterId)).toEqual(['t1'])
    })
  })

  describe('5단계 — 사망자 이동 알림', () => {
    it('출발 방 ≠ 부활 방: 출발 방 exited → 부활 방 entered → 본인 부활 방 world:room', () => {
      // 사망 seam이 이미 t1을 출발 방에서 빼 부활 방에 넣었다.
      const from = fightRoom('o1')
      const to = reviveRoom('t1', 'r1')
      const h = setup([from, to])
      h.place('t1', { hp: 200, mp: 40, room: DEFAULT_REVIVE_ROOM })
      h.place('o1', { hp: 10, mp: 0 })
      h.combatRegistry.register(makeState('t1', 200, 40))

      createCombatRoundNotifier(h.deps)(makeReport(from, { playerDeaths: ['t1'] }))
      skipWorldNotices(h.sent)

      expect(h.order()).toEqual([
        'combat:round>t1',
        'character:stats>t1',
        'world:presence>o1',
        'world:presence>r1',
        'world:room>t1',
        'inventory:snapshot>t1',
        'world:room>o1',
      ])
      const [exited, entered, view] = h.sent.slice(2).map((s) => s.event)
      expect(exited).toMatchObject({
        roomId: FIGHT_ROOM,
        subject: { characterId: 't1' },
        change: { change: 'exited', announce: false },
      })
      expect(entered).toMatchObject({
        roomId: DEFAULT_REVIVE_ROOM,
        change: { change: 'entered' },
      })
      expect(view).toMatchObject({ type: 'world:room', roomId: DEFAULT_REVIVE_ROOM })
    })

    it('부활 방에서 죽으면(같은 방) presence 없이 본인 world:room을 보낸다', () => {
      const room = reviveRoom('t1', 'r1')
      const h = setup([room])
      h.place('t1', { hp: 200, mp: 40, room: DEFAULT_REVIVE_ROOM })
      h.combatRegistry.register(makeState('t1', 200, 40))

      createCombatRoundNotifier(h.deps)(
        makeReport(room, {
          playerDeaths: ['t1'],
          statsBefore: new Map([['t1', { hpCurrent: 3, mpCurrent: 40 }]]),
        }),
      )

      expect(h.order()).toEqual([
        'combat:round>t1',
        'character:stats>t1',
        'chat:notice>t1',
        'world:room>t1',
        'inventory:snapshot>t1',
        'world:room>r1',
      ])
    })

    // 방어적 케이스 — 현 combatTick에선 생기지 않는다(반격으로 몬스터가 죽으면 표적 사망이 취소된다, D8).
    // 순서 규칙이 단계 단위로 고정돼 있음을 보이려고 두 사망을 한 보고서에 겹쳐 둔다.
    it('(방어적) 몬스터 사망과 플레이어 사망이 겹치면 방 뷰(4단계)가 이동 알림(5단계)보다 먼저다', () => {
      const from = fightRoom('c1')
      const to = reviveRoom('t1')
      const h = setup([from, to])
      h.place('t1', { hp: 200, mp: 40, room: DEFAULT_REVIVE_ROOM })
      h.place('c1', { hp: 40, mp: 5 })
      h.combatRegistry.register(makeState('t1', 200, 40))
      h.combatRegistry.register(makeState('c1', 40, 5))

      createCombatRoundNotifier(h.deps)(
        makeReport(from, {
          counters: [
            { characterId: 'c1', outcome: makeOutcome({ died: true }), creatureHpAfter: 0 },
          ],
          monsterDied: true,
          playerDeaths: ['t1'],
        }),
      )

      expect(h.order()).toEqual([
        'combat:round>t1',
        'combat:round>c1',
        'character:stats>t1',
        'world:room>c1',
        'chat:notice>t1',
        'chat:notice>c1',
        'world:presence>c1',
        'world:room>t1',
        'inventory:snapshot>t1',
        'world:room>c1',
      ])
    })

    it('사망자마다 부활 이동 알림 뒤 death 스냅샷과 사망한 방 world:room을 보낸다', () => {
      const from = fightRoom('o1')
      const to = reviveRoom('t1', 'x1')
      const h = setup([from, to])
      h.place('t1', { hp: 200, mp: 40, room: DEFAULT_REVIVE_ROOM })
      h.place('x1', { hp: 200, mp: 40, room: DEFAULT_REVIVE_ROOM })
      h.combatRegistry.register(makeState('t1', 200, 40))
      h.combatRegistry.register(makeState('x1', 200, 40))
      // 통지 직전 최신 라이브 소지품(사망 seam이 내린 장비) — 스냅샷은 이 문서에서 만든다.
      const armor = makeObjectInstance({ _id: 'o-armor', name: '갑옷', equipped: false, slot: 0 })
      const t1 = h.liveRegistry.get('t1')!
      h.liveRegistry.register({ ...t1, inventory: [armor] })

      createCombatRoundNotifier(h.deps)(makeReport(from, { playerDeaths: ['t1', 'x1'] }))

      expect(h.order().slice(h.order().indexOf('world:presence>o1'))).toEqual([
        'world:presence>o1',
        'world:presence>x1',
        'world:room>t1',
        'inventory:snapshot>t1',
        'world:room>o1',
        'chat:notice>t1',
        'chat:notice>x1',
        'world:presence>o1',
        'world:presence>t1',
        'world:room>x1',
        'inventory:snapshot>x1',
        'world:room>o1',
      ])
      const snapshot = h.sent.find((s) => s.to === 't1' && s.event.type === 'inventory:snapshot')
      expect(snapshot?.event).toEqual({
        type: 'inventory:snapshot',
        reason: 'death',
        items: [{ id: 'o-armor', name: '갑옷', equipped: false, slot: 0 }],
      })
      const deathRoomView = h.sent.filter((s) => s.to === 'o1' && s.event.type === 'world:room')
      expect(deathRoomView[0]?.event).toMatchObject({ type: 'world:room', roomId: FIGHT_ROOM })
    })

    it('출발 방 = 부활 방이면 다른 점유자만 사망한 방 world:room을 받고 사망자는 부활 알림의 방 뷰 하나만 받는다', () => {
      const room = reviveRoom('t1', 'r1')
      const h = setup([room])
      h.place('t1', { hp: 200, mp: 40, room: DEFAULT_REVIVE_ROOM })
      h.combatRegistry.register(makeState('t1', 200, 40))

      createCombatRoundNotifier(h.deps)(makeReport(room, { playerDeaths: ['t1'] }))

      const roomViews = h.sent.filter((s) => s.event.type === 'world:room').map((s) => s.to)
      expect(roomViews).toEqual(['t1', 'r1'])
      expect(h.order().slice(-3)).toEqual([
        'world:room>t1',
        'inventory:snapshot>t1',
        'world:room>r1',
      ])
    })

    it('death 스냅샷 전송이 던져도 사망한 방 world:room과 다음 단계가 계속된다', () => {
      const from = fightRoom('o1')
      const to = reviveRoom('t1', 'x1')
      const h = setup([from, to])
      h.place('t1', { hp: 200, mp: 40, room: DEFAULT_REVIVE_ROOM })
      h.place('x1', { hp: 200, mp: 40, room: DEFAULT_REVIVE_ROOM })
      h.combatRegistry.register(makeState('t1', 200, 40))
      h.combatRegistry.register(makeState('x1', 200, 40))
      h.deps.sendToCharacter.mockImplementation((to: string, event: ServerEvent) => {
        if (to === 't1' && event.type === 'inventory:snapshot') throw new Error('socket closed')
        h.sent.push({ to, event })
      })

      expect(() =>
        createCombatRoundNotifier(h.deps)(makeReport(from, { playerDeaths: ['t1', 'x1'] })),
      ).not.toThrow()

      expect(h.logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ characterId: 't1', step: 'death-inventory' }),
        expect.any(String),
      )
      const afterT1Revival = h.order().slice(h.order().indexOf('world:room>t1') + 1)
      expect(afterT1Revival).toEqual([
        'world:room>o1',
        'chat:notice>t1',
        'chat:notice>x1',
        'world:presence>o1',
        'world:presence>t1',
        'world:room>x1',
        'inventory:snapshot>x1',
        'world:room>o1',
      ])
    })

    it('사망자 라이브 엔트리가 없으면 logger.error 후 그 사망자의 이동 알림·death 스냅샷만 건너뛴다', () => {
      const h = setup([fightRoom('o1'), reviveRoom()])
      h.combatRegistry.register(makeState('t1', 200, 40))

      expect(() =>
        createCombatRoundNotifier(h.deps)(makeReport(fightRoom('o1'), { playerDeaths: ['t1'] })),
      ).not.toThrow()

      // 같은 원인(엔트리 없음)은 stats·revival·death-inventory 단계에 걸쳐도 1회만 남긴다.
      // 사망한 방 world:room은 라이브 엔트리가 필요 없어 그대로 나간다(낙하가 없어도 보낸다, OQ1).
      expect(h.logger.error).toHaveBeenCalledTimes(1)
      expect(h.order()).toEqual(['combat:round>t1', 'world:room>o1'])
    })

    it('부활 방을 해석하지 못하면 logger.error 후 presence·world:room을 보내지 않는다', () => {
      const h = setup([fightRoom('o1')])
      h.place('t1', { hp: 200, mp: 40, room: DEFAULT_REVIVE_ROOM })
      h.combatRegistry.register(makeState('t1', 200, 40))

      createCombatRoundNotifier(h.deps)(makeReport(fightRoom('o1'), { playerDeaths: ['t1'] }))
      skipWorldNotices(h.sent)

      expect(h.logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ characterId: 't1', roomId: DEFAULT_REVIVE_ROOM }),
        expect.any(String),
      )
      expect(h.sent.filter((s) => s.event.type === 'world:presence')).toHaveLength(0)
      // 본인 부활 방 뷰는 없고, 사망 장비 알림(본인 스냅샷·사망한 방 관찰자 뷰)은 그대로 나간다.
      expect(h.order().slice(2)).toEqual(['inventory:snapshot>t1', 'world:room>o1'])
    })
  })

  describe('실패 격리', () => {
    it('수신자 1명 전송이 throw해도 logger.error 후 나머지 수신자에게 계속 보낸다', () => {
      const room = fightRoom('t1', 'c1')
      const h = setup([room])
      h.place('t1', { hp: 50, mp: 10 })
      h.place('c1', { hp: 40, mp: 5 })
      h.combatRegistry.register(makeState('t1', 30, 10))
      h.combatRegistry.register(makeState('c1', 35, 5))
      h.deps.sendToCharacter.mockImplementation((to: string, event: ServerEvent) => {
        if (to === 't1') throw new Error('socket closed')
        h.sent.push({ to, event })
      })
      const report = makeReport(room, {
        counters: [{ characterId: 'c1', outcome: makeOutcome({ died: true }), creatureHpAfter: 0 }],
        monsterDied: true,
        statsBefore: new Map([
          ['t1', { hpCurrent: 50, mpCurrent: 10 }],
          ['c1', { hpCurrent: 40, mpCurrent: 5 }],
        ]),
      })

      expect(() => createCombatRoundNotifier(h.deps)(report)).not.toThrow()

      expect(h.order()).toEqual(['combat:round>c1', 'character:stats>c1', 'world:room>c1'])
      expect(h.logger.error).toHaveBeenCalledTimes(3)
      expect(h.logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ characterId: 't1' }),
        expect.any(String),
      )
    })

    it('4단계 방 뷰 생성이 throw해도 logger.error 후 5단계 사망자 이동 알림은 실행된다', () => {
      const from = fightRoom('c1')
      const to = reviveRoom('t1', 'r1')
      const h = setup([from, to])
      h.place('t1', { hp: 200, mp: 40, room: DEFAULT_REVIVE_ROOM })
      h.place('c1', { hp: 40, mp: 5 })
      h.combatRegistry.register(makeState('t1', 200, 40))
      h.combatRegistry.register(makeState('c1', 40, 5))
      // 출발 방 점유자 c1의 이름 해석만 던진다 — 출발 방 뷰 생성은 실패하고 부활 방 뷰는 성공한다.
      const deps = {
        ...h.deps,
        resolveCharacterName: (id: string) => {
          if (id === 'c1') throw new Error('name lookup failed')
          return NAMES[id]
        },
      }

      expect(() =>
        createCombatRoundNotifier(deps)(
          makeReport(from, {
            counters: [
              { characterId: 'c1', outcome: makeOutcome({ died: true }), creatureHpAfter: 0 },
            ],
            monsterDied: true,
            playerDeaths: ['t1'],
          }),
        ),
      ).not.toThrow()

      // 수신자별 뷰 빌더 예외는 방 송신기가 그 수신자만 건너뛰며 남긴다(빌드 실패 표지 'per-recipient').
      expect(h.logger.error).toHaveBeenCalledWith(
        expect.objectContaining({
          characterId: 'c1',
          roomId: FIGHT_ROOM,
          eventType: 'per-recipient',
        }),
        expect.any(String),
      )
      expect(h.order()).toEqual([
        'combat:round>t1',
        'combat:round>c1',
        'character:stats>t1',
        'chat:notice>t1',
        'chat:notice>c1',
        'world:presence>c1',
        'world:presence>r1',
        'world:room>t1',
        'inventory:snapshot>t1',
      ])
    })

    it('수집분 조회가 throw해도 통지기는 throw하지 않고 logger.error를 남긴다', () => {
      const h = setup([fightRoom('t1')])
      const deps = {
        ...h.deps,
        awardedPlayerIds: () => {
          throw new Error('boom')
        },
      }

      expect(() => createCombatRoundNotifier(deps)(makeReport(fightRoom('t1')))).not.toThrow()
      expect(h.logger.error).toHaveBeenCalled()
    })

    it('logger.error마저 throw해도 통지기는 throw하지 않는다', () => {
      const h = setup([fightRoom('t1')])
      h.logger.error.mockImplementation(() => {
        throw new Error('logger down')
      })
      h.deps.sendToCharacter.mockImplementation(() => {
        throw new Error('socket closed')
      })

      expect(() => createCombatRoundNotifier(h.deps)(makeReport(fightRoom('t1')))).not.toThrow()
    })

    it('생존 상태 변경자의 라이브 엔트리가 없으면 logger.error 후 다른 생존자 되쓰기를 계속한다', () => {
      const h = setup([fightRoom('t1', 'c1')])
      h.place('c1', { hp: 40, mp: 5 })
      h.combatRegistry.register(makeState('t1', 30, 10))
      h.combatRegistry.register(makeState('c1', 35, 5))
      const report = makeReport(fightRoom('t1', 'c1'), {
        counters: [{ characterId: 'c1', outcome: makeOutcome(), creatureHpAfter: 95 }],
        statsBefore: new Map([
          ['t1', { hpCurrent: 50, mpCurrent: 10 }],
          ['c1', { hpCurrent: 40, mpCurrent: 5 }],
        ]),
      })

      createCombatRoundNotifier(h.deps)(report)

      // 같은 원인(엔트리 없음)은 write-back·stats 두 단계에 걸쳐도 1회만 남긴다.
      expect(h.logger.error).toHaveBeenCalledTimes(1)
      expect(h.liveRegistry.get('c1')!.character.hpCurrent).toBe(35)
      expect(h.deps.markCharacterDirty).toHaveBeenCalledTimes(1)
    })
  })

  it('보낸 모든 이벤트가 serverEventSchema를 통과한다', () => {
    const from = fightRoom('c1', 'o1')
    const to = reviveRoom('t1', 'r1')
    const h = setup([from, to])
    h.place('t1', { hp: 200, mp: 40, room: DEFAULT_REVIVE_ROOM })
    h.place('c1', { hp: 40, mp: 5 })
    h.combatRegistry.register(makeState('t1', 200, 40))
    h.combatRegistry.register(makeState('c1', 33, 5))

    createCombatRoundNotifier(h.deps)(
      makeReport(from, {
        counters: [{ characterId: 'c1', outcome: makeOutcome({ died: true }), creatureHpAfter: 0 }],
        monsterDied: true,
        playerDeaths: ['t1'],
        statsBefore: new Map([
          ['t1', { hpCurrent: 50, mpCurrent: 40 }],
          ['c1', { hpCurrent: 40, mpCurrent: 5 }],
        ]),
      }),
    )

    expect(h.sent.length).toBeGreaterThan(0)
    for (const { event } of h.sent) {
      expect(serverEventSchema.safeParse(event).success).toBe(true)
    }
  })
})
