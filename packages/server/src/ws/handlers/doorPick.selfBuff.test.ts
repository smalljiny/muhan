import { describe, it, expect, vi } from 'vitest'
import type { Character, ExitEdge, ServerEvent } from 'shared'
import { THIEF } from '../../combat/constants.js'
import { XCLOSD, XCLOSS, XLOCKD, XLOCKS } from '../../world/door.js'
import { exitFlags, makeExit } from '../../world/roomFixtures.testutil.js'
import type { DoorHandlerDeps } from '../doorDeps.js'
import { createPickCooldowns } from '../pickCooldowns.js'
import { NOW } from './attack.testutil.js'
import { actor, eventsOf, setupItemUse } from './itemUse.testutil.js'
import { createDoorHandler } from './doorCommand.js'

/**
 * world:door{action:'pick'} — 따기 확률이 유효 민첩(`effectiveStatsAt`)을 읽는다(class-self-buff-skills
 * §3.4 now 행). 활성 기술이 없을 때의 값은 `doorPick.test.ts`가 그대로 고정한다.
 *
 * 행위자는 도둑 레벨 7·민첩 18(bonus 2) — chance = 10 × 2 + 2 × 2 = 24. 활보법 유효 민첩 33(bonus 5)이면
 * chance = 20 + 10 = 30이다.
 */

// 하네스가 시드 조립 뒤 `composeCharacterFlags` 계수를 비우므로(mockClear) 부분 mock이 필요하다(doorPick.test.ts와 같다).
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

const EXIT_NAME = '문'
const HASTE_CHANCE = 30

function lockedDoor(): ExitEdge {
  return {
    ...makeExit(EXIT_NAME, exitFlags(XCLOSS, XLOCKS, XCLOSD, XLOCKD)),
    key: 7,
    ltime: 5,
  }
}

function runPick(character: Partial<Character>, roll: number): ServerEvent[] {
  const h = setupItemUse({
    character: { class: THIEF, level: 7, stats: [10, 18, 10, 10, 10], ...character },
    rng: () => roll,
  })
  h.room.exits.push(lockedDoor())
  const deps: DoorHandlerDeps = {
    ...h.itemDeps,
    pickCooldowns: createPickCooldowns(),
    resolveActorFlags: () => '',
  }
  const result = createDoorHandler(deps)(
    { type: 'world:door', action: 'pick', exit: EXIT_NAME, id: 'c1' },
    actor,
  )
  if (result === undefined) throw new Error('world:door 핸들러가 undefined를 돌려줬다')
  return [...eventsOf(result)]
}

const pickResult = (succeeded: boolean): ServerEvent => ({
  type: 'world:doorResult',
  action: 'pick',
  exit: EXIT_NAME,
  succeeded,
})

describe('doorPick — 유효 민첩(활보법)', () => {
  it('활성 기술이 없으면 굴림 30은 base 확률 24를 넘어 실패한다', () => {
    expect(runPick({}, HASTE_CHANCE)).toEqual([pickResult(false)])
  })

  it('활보법 활성이면 유효 민첩 보너스로 굴림 30이 성공한다', () => {
    const events = runPick(
      { selfBuffs: { haste: { until: NOW + 60, readyAt: NOW + 600 } } },
      HASTE_CHANCE,
    )

    expect(events).toEqual([pickResult(true)])
  })

  it('정리 전 만료값(until < now)이면 base 민첩 결과와 같다', () => {
    const events = runPick(
      { selfBuffs: { haste: { until: NOW - 1, readyAt: NOW + 600 } } },
      HASTE_CHANCE,
    )

    expect(events).toEqual([pickResult(false)])
  })
})
