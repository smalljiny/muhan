import { describe, it, expect } from 'vitest'
import { SPELL_NO, type ClientCommand } from 'shared'
import {
  ASSASSIN,
  CARETAKER,
  DM,
  FIGHTER,
  INVINCIBLE,
  RANGER,
  THIEF,
} from '../../combat/constants.js'
import { F_ISSET, OHIDDN, OINVIS, ONOTAK, OSCENE } from '../../world/hexFlags.js'
import { flagsHex, makeCreature, makeItem } from '../../world/roomFixtures.testutil.js'
import { pleaseWaitMessage } from '../castGates.js'
import {
  ACTOR,
  NOW,
  THIEF_CHANCE,
  hideItem,
  makeHideItemHarness,
  thief,
} from './hideItem.testutil.js'

/**
 * world:hideItem 핸들러의 순서와 지목 — 오라클 hide() 물건 갈래(`command5.c:753-763`·`:798-832`):
 * 대기 → 대기 소모 → 못 찾음 → 숨길 수 없음 → 굴림. 표시·전송은 `hideItem.effects.test.ts`가 맡는다.
 */

const NOT_FOUND = '그런것은 여기 없어요.'
const CANNOT_HIDE = '당신은 그것을 숨길 수 없습니다.'
/** 투명 감지(PDINVI)를 켜는 진행 중 버프. */
const SEE_INVISIBLE = { [String(SPELL_NO.SDINVI)]: { until: NOW + 60 } }

const apple = (id = 'i-1', ...bits: number[]) => makeItem(id, '사과', flagsHex(...bits))

function rejected(message: string, correlationId?: string) {
  return [
    {
      type: 'error',
      code: 'rule_rejected',
      message,
      ...(correlationId === undefined ? {} : { correlationId }),
    },
  ]
}

describe('world:hideItem — 라이브·방·지목 방어', () => {
  it.each([
    ['라이브 미등록', { registered: false }],
    ['방 미해석', { room: null }],
  ])('%s이면 error{internal}이고 대기를 쓰지 않는다', (_label, options) => {
    const h = makeHideItemHarness({ ...options, rolls: [1] })

    expect(h.run(hideItem('사과', undefined, 'r1'))).toEqual([
      expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'r1' }),
    ])
    expect(h.cooldowns.remaining(ACTOR, NOW)).toBe(0)
    expect(h.stealthRng).not.toHaveBeenCalled()
  })

  it.each<ClientCommand>([
    { type: 'world:hideItem', id: 'r1' },
    { type: 'world:hideItem', target: '사과', instanceId: 'i-1', id: 'r1' },
  ])('지목이 정확히 하나가 아니면 bad_payload이고 대기를 쓰지 않는다', (command) => {
    const h = makeHideItemHarness({ items: [apple()], rolls: [1] })

    expect(h.run(command)).toEqual([
      expect.objectContaining({ type: 'error', code: 'bad_payload', correlationId: 'r1' }),
    ])
    expect(h.cooldowns.remaining(ACTOR, NOW)).toBe(0)
  })

  it('다른 명령이면 응답하지 않는다', () => {
    const h = makeHideItemHarness()

    expect(h.run({ type: 'world:hide' })).toEqual([])
    expect(h.cooldowns.remaining(ACTOR, NOW)).toBe(0)
  })
})

describe('world:hideItem — 대기', () => {
  it('대기 중이면 없는 물건이어도 기다리라는 문구가 먼저고, 굴림·전송·대기 갱신이 없다', () => {
    const h = makeHideItemHarness({ items: [apple()] })
    h.cooldowns.consume(ACTOR, NOW - 2, 5)

    expect(h.run(hideItem('없는것', undefined, 'r1'))).toEqual(rejected(pleaseWaitMessage(3), 'r1'))
    expect(h.stealthRng).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.cooldowns.remaining(ACTOR, NOW)).toBe(3)
  })

  it('대기가 끝나는 순간 다시 숨길 수 있다', () => {
    const h = makeHideItemHarness({ items: [apple()], rolls: [100, 100] })
    h.run(hideItem('사과'))

    h.setNow(NOW + 4)
    expect(h.run(hideItem('사과'))).toEqual(rejected('1초만 기다리세요.'))
    h.setNow(NOW + 5)
    expect(h.run(hideItem('사과'))).toEqual([{ type: 'world:itemHid', succeeded: false }])
  })

  it.each([
    [THIEF, 5],
    [ASSASSIN, 5],
    [RANGER, 5],
    [FIGHTER, 15],
    [INVINCIBLE, 15],
    [CARETAKER, 15],
    [DM, 15],
  ])('class %i의 대기는 %i초다', (cls, seconds) => {
    const h = makeHideItemHarness({
      character: thief({ class: cls }),
      items: [apple()],
      rolls: [100],
    })
    h.run(hideItem('사과'))

    expect(h.cooldowns.remaining(ACTOR, NOW)).toBe(seconds)
  })
})

describe('world:hideItem — 거부도 대기를 쓰고 굴리지 않는다', () => {
  it('못 찾으면 원문으로 거부한다', () => {
    const h = makeHideItemHarness({ items: [apple()] })

    expect(h.run(hideItem('배', undefined, 'r1'))).toEqual(rejected(NOT_FOUND, 'r1'))
    expect(h.cooldowns.remaining(ACTOR, NOW)).toBe(5)
    expect(h.stealthRng).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it('가져갈 수 없는 물건(ONOTAK)이면 원문으로 거부하고 표시를 바꾸지 않는다', () => {
    const item = apple('i-1', ONOTAK, OHIDDN)
    const h = makeHideItemHarness({ items: [item] })

    expect(h.run(hideItem('사과', undefined, 'r1'))).toEqual(rejected(CANNOT_HIDE, 'r1'))
    expect(h.cooldowns.remaining(ACTOR, NOW)).toBe(5)
    expect(h.stealthRng).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.room?.items[0]?.flags).toBe(flagsHex(ONOTAK, OHIDDN))
  })

  it('id가 없으면 correlationId를 싣지 않는다', () => {
    const h = makeHideItemHarness()

    expect(h.run(hideItem('사과'))).toEqual(rejected(NOT_FOUND))
  })

  it('굴림 실패도 대기를 쓰고, 대기 소모는 굴림보다 앞이며 표시·전송은 굴림 뒤다', () => {
    const h = makeHideItemHarness({ items: [apple()], rolls: [100] })

    expect(h.run(hideItem('사과'))).toEqual([{ type: 'world:itemHid', succeeded: false }])
    expect(h.cooldowns.remaining(ACTOR, NOW)).toBe(5)
    expect(h.rollSnapshots).toEqual([{ wait: 5, flags: [flagsHex()], sent: 0 }])
  })
})

describe('world:hideItem — 지목', () => {
  /** 성공 굴림으로 실행하고 숨겨진 물건의 id를 돌려준다. */
  function hiddenIds(command: ClientCommand, h: ReturnType<typeof makeHideItemHarness>): string[] {
    h.run(command)
    return (h.room?.items ?? [])
      .filter((item) => F_ISSET(item.flags, OHIDDN))
      .map((item) => item.instanceId)
  }
  const twoApples = () => [apple('i-1'), makeItem('i-2', '배'), apple('i-3')]

  it('이름은 첫 번째 일치를, 서수는 그 번째 일치를 고른다', () => {
    const run = (ordinal?: number) =>
      hiddenIds(hideItem('사과', ordinal), makeHideItemHarness({ items: twoApples(), rolls: [1] }))

    expect(run()).toEqual(['i-1'])
    expect(run(1)).toEqual(['i-1'])
    expect(run(2)).toEqual(['i-3'])
  })

  it('서수가 일치 개수를 넘으면 못 찾는다', () => {
    const h = makeHideItemHarness({ items: twoApples() })

    expect(h.run(hideItem('사과', 3))).toEqual(rejected(NOT_FOUND))
  })

  it('id 지목은 그 개체를 고르고, 없는 id면 못 찾는다', () => {
    const h = makeHideItemHarness({ items: twoApples(), rolls: [1] })
    expect(hiddenIds({ type: 'world:hideItem', instanceId: 'i-3' }, h)).toEqual(['i-3'])

    const missing = makeHideItemHarness({ items: twoApples() })
    expect(missing.run({ type: 'world:hideItem', instanceId: 'i-9' })).toEqual(rejected(NOT_FOUND))
  })

  it.each<ClientCommand>([hideItem('사과'), { type: 'world:hideItem', instanceId: 'i-1' }])(
    '투명한 물건은 투명 감지가 없으면 못 찾고 있으면 찾는다',
    (command) => {
      const plain = makeHideItemHarness({ items: [apple('i-1', OINVIS)] })
      expect(plain.run(command)).toEqual(rejected(NOT_FOUND))

      const seer = makeHideItemHarness({
        character: thief({ buffs: SEE_INVISIBLE }),
        items: [apple('i-1', OINVIS)],
        rolls: [1],
      })
      expect(seer.run(command)[0]).toEqual({ type: 'world:itemHid', succeeded: true })
      expect(seer.room?.items[0]?.flags).toBe(flagsHex(OINVIS, OHIDDN))
    },
  )

  it('감지하지 못하는 투명한 물건은 서수를 차지하지 않는다', () => {
    const h = makeHideItemHarness({ items: [apple('i-1', OINVIS), apple('i-2')], rolls: [1] })

    expect(hiddenIds(hideItem('사과', 1), h)).toEqual(['i-2'])
  })

  it('이미 숨긴 물건도 이름으로는 찾는다', () => {
    const h = makeHideItemHarness({ items: [apple('i-1', OHIDDN)], rolls: [1] })

    expect(h.run(hideItem('사과'))).toEqual([{ type: 'world:itemHid', succeeded: true }])
  })

  it.each([
    { observer: '투명 감지 없음', buffs: {} },
    { observer: '투명 감지 있음', buffs: SEE_INVISIBLE },
  ])(
    '숨긴 물건의 id는 없는 id와 결과와 대기 소모가 같고 표시가 그대로다 ($observer)',
    ({ buffs }) => {
      const attempt = (instanceId: string) => {
        const h = makeHideItemHarness({
          character: thief({ buffs }),
          items: [apple('i-1', OHIDDN)],
          rolls: [100],
        })
        return { h, events: h.run({ type: 'world:hideItem', instanceId, id: 'r1' }) }
      }
      const hidden = attempt('i-1')
      const missing = attempt('i-9')

      expect(hidden.events).toEqual(rejected(NOT_FOUND, 'r1'))
      expect(hidden.events).toEqual(missing.events)
      for (const { h } of [hidden, missing]) {
        expect(h.cooldowns.remaining(ACTOR, NOW)).toBe(5)
        expect(h.stealthRng).not.toHaveBeenCalled()
        expect(h.sendToRoom).not.toHaveBeenCalled()
        expect(h.room?.items[0]?.flags).toBe(flagsHex(OHIDDN))
      }
    },
  )

  it('장면물(OSCENE)은 막지 않는다', () => {
    const h = makeHideItemHarness({ items: [apple('i-1', OSCENE)], rolls: [1] })

    expect(h.run(hideItem('사과'))[0]).toEqual({ type: 'world:itemHid', succeeded: true })
    expect(h.room?.items[0]?.flags).toBe(flagsHex(OSCENE, OHIDDN))
  })
})

describe('world:hideItem — 성공률과 무관한 자신의 상태', () => {
  const outcome = (options: Parameters<typeof makeHideItemHarness>[0], roll: number) =>
    makeHideItemHarness({ items: [apple()], ...options, rolls: [roll] }).run(hideItem('사과'))[0]
  const until = NOW + 60

  it('도둑 L5 민첩 17은 30에 성공하고 31에 실패한다', () => {
    expect(outcome({}, THIEF_CHANCE)).toEqual({ type: 'world:itemHid', succeeded: true })
    expect(outcome({}, THIEF_CHANCE + 1)).toEqual({ type: 'world:itemHid', succeeded: false })
  })

  it.each([
    ['은신', { character: thief({ hidden: { until } }) }],
    ['실명', { character: thief({ statusEffects: { blind: { until } } }) }],
    ['침묵', { character: thief({ statusEffects: { silence: { until } } }) }],
    ['전투', { room: { creatures: [makeCreature('m-1', '오크', { enemies: [ACTOR] })] } }],
  ])('%s 중에도 같은 확률로 굴린다', (_label, options) => {
    expect(outcome(options, THIEF_CHANCE)).toEqual({ type: 'world:itemHid', succeeded: true })
    expect(outcome(options, THIEF_CHANCE + 1)).toEqual({ type: 'world:itemHid', succeeded: false })
  })

  it('자신의 은신 문서가 그대로다', () => {
    const character = thief({ hidden: { until } })
    const h = makeHideItemHarness({ character, items: [apple()], rolls: [1] })
    const before = structuredClone(character)

    h.run(hideItem('사과'))

    expect(h.live.character).toBe(character)
    expect(character).toEqual(before)
  })

  it('민첩은 유효 민첩이다 — 활보법 중(민첩 32, bonus 5)이면 확률이 45다', () => {
    const character = thief({ selfBuffs: { haste: { until, readyAt: NOW + 600 } } })

    expect(outcome({ character }, 45)).toEqual({ type: 'world:itemHid', succeeded: true })
    expect(outcome({ character }, 46)).toEqual({ type: 'world:itemHid', succeeded: false })
  })
})
