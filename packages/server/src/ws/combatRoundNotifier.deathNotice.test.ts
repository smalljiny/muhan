import { afterEach, describe, expect, it, vi } from 'vitest'
import { chatNoticeEventSchema, type ServerEvent } from 'shared'
import { DEFAULT_REVIVE_ROOM } from '../progression/death.js'
import { RSUVIV } from '../world/moveGates.js'
import { makeRoom, roomFlags } from '../world/roomFixtures.testutil.js'
import { createCombatRoundNotifier } from './combatRoundNotifier.js'
import {
  FIGHT_ROOM,
  NAMES,
  fightRoom,
  makeReport,
  makeState,
  reviveRoom,
  setup,
} from './combatRoundNotifier.testutil.js'

/**
 * 라운드 통지기 5단계 사망 공지(스펙 §3.5, D14) — 사망자마다 부활 알림(`revival`) 앞에 `chat:notice{died}`를
 * 라이브 접속자 전원에게 보낸다. 처치자는 보고서의 몬스터다. 대련장(RSUVIV) 사망은 공지하지 않는다.
 */

const OTHER_ROOM = 77

/** t1이 고블린에게 죽어 부활 방에 있고, o1은 다른 방, r1은 잡담듣기 거부(noBroadcast) 접속자다. */
function deathSetup(fightFlags?: number[]) {
  const from =
    fightFlags === undefined
      ? fightRoom()
      : makeRoom({ roomId: FIGHT_ROOM, flags: fightFlags, occupants: new Set<string>() })
  const h = setup([from, reviveRoom('t1'), makeRoom({ roomId: OTHER_ROOM })])
  h.place('t1', { hp: 200, mp: 40, room: DEFAULT_REVIVE_ROOM })
  h.place('o1', { hp: 10, mp: 0, room: OTHER_ROOM })
  h.place('r1', { hp: 10, mp: 0, room: OTHER_ROOM })
  const r1 = h.liveRegistry.get('r1')!
  h.liveRegistry.register({ ...r1, character: { ...r1.character, noBroadcast: true } })
  h.combatRegistry.register(makeState('t1', 200, 40))
  const report = makeReport(from, { playerDeaths: ['t1'] })
  return { h, report }
}

const notices = (sent: ReadonlyArray<{ to: string; event: ServerEvent }>) =>
  sent.filter((s) => s.event.type === 'chat:notice')

describe('createCombatRoundNotifier — 사망 공지(5단계 death-notice)', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('사망자마다 처치 몬스터 이름의 died 공지를 revival보다 먼저 라이브 접속자 전원에게 보낸다', () => {
    const { h, report } = deathSetup()

    createCombatRoundNotifier(h.deps)(report)

    const sent = notices(h.sent)
    expect(sent.map((s) => s.to).sort()).toEqual(['o1', 'r1', 't1'])
    for (const { event } of sent) {
      expect(event).toEqual({
        type: 'chat:notice',
        notice: {
          kind: 'died',
          name: NAMES.t1,
          killer: { kind: 'creature', name: report.creature.name },
        },
      })
      expect(() => chatNoticeEventSchema.parse(event)).not.toThrow()
    }
    const order = h.order()
    const lastNotice = Math.max(...sent.map((s) => h.sent.indexOf(s)))
    const firstRevival = order.indexOf('world:room>t1')
    expect(firstRevival).toBeGreaterThan(lastNotice)
  })

  it('다른 방 접속자와 잡담듣기 거부(noBroadcast) 접속자도 받는다', () => {
    const { h, report } = deathSetup()

    createCombatRoundNotifier(h.deps)(report)

    expect(h.order()).toContain('chat:notice>o1')
    expect(h.order()).toContain('chat:notice>r1')
  })

  it('대련장(RSUVIV) 사망은 공지하지 않고 부활 알림은 그대로 보낸다', () => {
    const { h, report } = deathSetup(roomFlags(RSUVIV))

    createCombatRoundNotifier(h.deps)(report)

    expect(notices(h.sent)).toEqual([])
    expect(h.order()).toContain('world:room>t1')
  })

  it('공지 송신이 던져도 부활 알림·death 스냅샷은 나간다', () => {
    const { h, report } = deathSetup()
    const original = h.deps.sendToCharacter.getMockImplementation()!
    h.deps.sendToCharacter.mockImplementation((to, event) => {
      if (event.type === 'chat:notice') throw new Error('notice boom')
      original(to, event)
    })

    createCombatRoundNotifier(h.deps)(report)

    expect(notices(h.sent)).toEqual([])
    expect(h.order()).toContain('world:room>t1')
    expect(h.order()).toContain('inventory:snapshot>t1')
  })

  it('라이브 목록 조회가 던져도 death-notice 단계만 로그를 남기고 부활 알림은 나간다', () => {
    const { h, report } = deathSetup()
    vi.spyOn(h.liveRegistry, 'list').mockImplementation(() => {
      throw new Error('list boom')
    })

    createCombatRoundNotifier(h.deps)(report)

    expect(h.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ characterId: 't1', step: 'death-notice' }),
      expect.any(String),
    )
    expect(h.order()).toContain('world:room>t1')
  })

  it('liveRegistry.list가 없는 deps는 공지 없이 나머지 단계를 그대로 실행한다', () => {
    const { h, report } = deathSetup()
    const withList = createCombatRoundNotifier(h.deps)
    withList(report)
    const expected = h.order().filter((entry) => !entry.startsWith('chat:notice>'))
    h.sent.length = 0

    const liveRegistry = {
      get: h.liveRegistry.get.bind(h.liveRegistry),
      register: h.liveRegistry.register.bind(h.liveRegistry),
    }
    createCombatRoundNotifier({ ...h.deps, liveRegistry })(report)

    expect(notices(h.sent)).toEqual([])
    expect(h.order()).toEqual(expected)
  })
})
