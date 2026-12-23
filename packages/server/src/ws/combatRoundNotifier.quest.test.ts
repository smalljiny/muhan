import { describe, it, expect } from 'vitest'
import type { KillQuestResult } from '../quest/killQuest.js'
import { createCombatRoundNotifier } from './combatRoundNotifier.js'
import { fightRoom, makeReport, makeState, setup } from './combatRoundNotifier.testutil.js'
import { createTickAwardCollector } from './tickAwardCollector.js'

/**
 * 라운드 통지기 3단계의 처치 임무 알림(monster-kill-quests 스펙 §3.4) — 실제 tick 수집기를 꽂아, 받은
 * 사람의 스탯 바로 뒤에 처치마다 한 번 보내는지와 실패 격리를 본다.
 */

const completed: KillQuestResult = {
  characterId: 'c1',
  outcome: { kind: 'completed', experience: 500 },
}
const already: KillQuestResult = { characterId: 'c1', outcome: { kind: 'alreadyCompleted' } }

/** t1은 표적(피해 받음), c1은 임무를 받은 사람이다. */
function scene() {
  const room = fightRoom('t1', 'c1')
  const h = setup([room])
  h.place('t1', { hp: 50, mp: 10 })
  h.place('c1', { hp: 40, mp: 5, exp: 900 })
  h.combatRegistry.register(makeState('t1', 30, 10))
  const collector = createTickAwardCollector()
  collector.begin()
  const notify = createCombatRoundNotifier({
    ...h.deps,
    awardedPlayerIds: () => collector.current(),
    takeKillQuests: () => collector.takeQuests(),
  })
  return { h, room, collector, notify }
}

describe('라운드 통지기 — 처치 임무 알림', () => {
  it('받은 사람의 스탯 바로 뒤, 방 뷰 앞에 보내고 다른 사람에게는 보내지 않는다', () => {
    const { h, room, collector, notify } = scene()
    collector.record(['c1'], completed)

    notify(makeReport(room, { monsterDied: true }))

    expect(h.order()).toEqual([
      'combat:round>t1',
      'character:stats>t1',
      'character:stats>c1',
      'quest:completed>c1',
      'world:room>t1',
      'world:room>c1',
    ])
    expect(h.sent[3]?.event).toEqual({ type: 'quest:completed', source: 'kill', experience: 500 })
  })

  it('한 범위에서 라운드 보고서가 둘이어도 임무 이벤트는 한 번이다', () => {
    const { h, room, collector, notify } = scene()
    collector.record(['c1'], completed)

    notify(makeReport(room))
    notify(makeReport(room))

    const order = h.order()
    // 수령자 집합은 범위 안에서 남으므로 스탯은 두 번 간다.
    expect(order.filter((o) => o === 'character:stats>c1')).toHaveLength(2)
    expect(order.filter((o) => o === 'quest:completed>c1')).toHaveLength(1)
  })

  it('한 범위에서 여러 번 처치했으면 처치마다 한 번씩 순서대로 보낸다', () => {
    const { h, room, collector, notify } = scene()
    collector.record(['c1'], completed)
    collector.record(['c1'], already)

    notify(makeReport(room))

    expect(h.order().slice(-3)).toEqual([
      'character:stats>c1',
      'quest:completed>c1',
      'quest:alreadyCompleted>c1',
    ])
  })

  it('스탯 전송이 던져도 임무 이벤트는 보낸다', () => {
    const { h, room, collector, notify } = scene()
    collector.record(['c1'], completed)
    const err = new Error('stats down')
    h.deps.sendToCharacter.mockImplementation((to, event) => {
      if (to === 'c1' && event.type === 'character:stats') throw err
      h.sent.push({ to, event })
    })

    expect(() => notify(makeReport(room))).not.toThrow()

    expect(h.order()).toEqual(['combat:round>t1', 'character:stats>t1', 'quest:completed>c1'])
    expect(h.logger.error).toHaveBeenCalledExactlyOnceWith(
      { err, characterId: 'c1', step: 'stats' },
      expect.any(String),
    )
  })

  it('임무 이벤트 전송이 던져도 로그만 남기고 다음 이벤트와 방 뷰를 보낸다', () => {
    const { h, room, collector, notify } = scene()
    collector.record(['c1'], completed)
    collector.record(['c1'], already)
    const err = new Error('quest down')
    h.deps.sendToCharacter.mockImplementation((to, event) => {
      if (event.type === 'quest:completed') throw err
      h.sent.push({ to, event })
    })

    expect(() => notify(makeReport(room, { monsterDied: true }))).not.toThrow()

    expect(h.order().slice(-3)).toEqual([
      'quest:alreadyCompleted>c1',
      'world:room>t1',
      'world:room>c1',
    ])
    expect(h.logger.error).toHaveBeenCalledExactlyOnceWith(
      { err, characterId: 'c1', step: 'quest' },
      expect.any(String),
    )
  })
})
