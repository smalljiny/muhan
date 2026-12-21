import { describe, it, expect, vi } from 'vitest'
import { neededExp, serverEventSchema, type ServerEvent } from 'shared'
import { goldToTrain } from '../../progression/train.js'
import { trainingFlagsForClass } from '../../progression/train.testutil.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import { createWorldAnnouncer, type ChatNoticeEvent } from '../worldNotice.js'
import {
  NOW,
  PRESTIGE_LEVEL,
  SUCCESS_LEVEL,
  makeChar,
  makeDeps,
  makeRoom,
  makeSuccessChar,
  roomFlags,
  run,
} from './trainHandler.testutil.js'

/**
 * 수련 레벨 상승·초인 승급 공지(스펙 §3.5, D15, OQ1, 계획 "스펙과 다르게 정한 점" 3).
 *
 * - 성공 결과가 `prestige === 'caretaker'`면 `prestige` 공지, 아니면 `levelsGained >= 1`이면 `levelUp` 공지, 그 밖은 없다.
 * - 공지는 `announce(notice, 수련자 id)`로 다른 접속자에게 보내고, 본인에게는 응답 배열 끝에 같은 공지를 싣는다.
 * - 무적 전환(`levelsGained: 0`)은 레벨이 1에서 끝나 공지하지 않는다(OQ1).
 */

type Announce = (event: ChatNoticeEvent, excludeCharacterId: string) => void

function setup(character = makeSuccessChar(), flags = trainingFlagsForClass(character.class)) {
  const h = makeDeps({ live: { character }, room: makeRoom(1, flags) })
  const announce = vi.fn<Announce>()
  return { h, announce, deps: { ...h.deps, announce } }
}

const types = (events: readonly ServerEvent[]) => events.map((e) => e.type)

describe('createTrainHandler — 레벨·초인 공지 (D15)', () => {
  it('1단계 상승 → levelUp{level, levelsGained: 1} 공지를 다른 접속자에게 보내고 응답 끝에 같은 공지를 싣는다', () => {
    const { deps, announce } = setup()

    const events = run(deps, { type: 'progress:train' })

    const expected: ChatNoticeEvent = {
      type: 'chat:notice',
      notice: { kind: 'levelUp', name: '타이', level: SUCCESS_LEVEL + 1, levelsGained: 1 },
    }
    expect(types(events)).toEqual(['progress:trained', 'character:stats', 'chat:notice'])
    expect(events[2]).toEqual(expected)
    expect(announce).toHaveBeenCalledTimes(1)
    expect(announce).toHaveBeenCalledWith(expected, 'char-1')
    // 본인 응답과 다른 접속자 공지가 같은 이벤트다.
    expect(announce.mock.calls[0]?.[0]).toBe(events[2])
    for (const event of events) expect(() => serverEventSchema.parse(event)).not.toThrow()
  })

  it('여러 단계 상승 → levelsGained: n', () => {
    const { deps, announce } = setup(
      makeChar({
        class: 1,
        level: 2,
        experience: neededExp(4),
        gold: goldToTrain(2) + goldToTrain(3),
      }),
    )

    const events = run(deps, { type: 'progress:train' })

    expect(events[0]).toMatchObject({ type: 'progress:trained', level: 4, levelsGained: 2 })
    expect(announce).toHaveBeenCalledWith(
      { type: 'chat:notice', notice: { kind: 'levelUp', name: '타이', level: 4, levelsGained: 2 } },
      'char-1',
    )
    expect(events.at(-1)).toEqual(announce.mock.calls[0]?.[0])
  })

  it("초인 승급(prestige: 'caretaker') → prestige 공지", () => {
    const level = 127
    const { deps, announce } = setup(
      makeChar({ class: 9, level, experience: neededExp(level), gold: goldToTrain(level) + 100 }),
    )

    const events = run(deps, { type: 'progress:train' })

    expect(events[0]).toMatchObject({ type: 'progress:trained', prestige: 'caretaker' })
    const expected = { type: 'chat:notice', notice: { kind: 'prestige', name: '타이' } }
    expect(announce).toHaveBeenCalledWith(expected, 'char-1')
    expect(types(events)).toEqual(['progress:trained', 'character:stats', 'chat:notice'])
    expect(events[2]).toEqual(expected)
  })

  it("무적 전환(prestige: 'invincible', levelsGained: 0) → 공지 0 (OQ1)", () => {
    const { deps, announce } = setup(
      makeChar({
        class: 1,
        level: PRESTIGE_LEVEL,
        experience: neededExp(PRESTIGE_LEVEL),
        gold: goldToTrain(PRESTIGE_LEVEL),
      }),
    )

    const events = run(deps, { type: 'progress:train' })

    expect(events[0]).toMatchObject({ levelsGained: 0, prestige: 'invincible' })
    expect(types(events)).toEqual(['progress:trained', 'character:stats'])
    expect(announce).not.toHaveBeenCalled()
  })

  it('게임 규칙 거부 → 공지 0', () => {
    const { deps, announce } = setup(makeSuccessChar(), roomFlags())

    const events = run(deps, { type: 'progress:train' })

    expect(types(events)).toEqual(['error'])
    expect(announce).not.toHaveBeenCalled()
  })

  it('해제 동반 거부 → 공지 0', () => {
    const { deps, announce } = setup(
      makeChar({ class: 1, level: 5, upDmg: { until: NOW + 60, readyAt: NOW + 1080 } }),
      roomFlags(),
    )

    const events = run(deps, { type: 'progress:train' })

    expect(types(events)).toEqual(['character:stats', 'error'])
    expect(announce).not.toHaveBeenCalled()
  })

  it('announce 미주입이면 성공 응답이 지금과 같은 두 이벤트다', () => {
    const { h } = setup()

    const events = run(h.deps, { type: 'progress:train' })

    expect(types(events)).toEqual(['progress:trained', 'character:stats'])
  })

  it('createWorldAnnouncer를 주입하면 다른 접속자는 공지를 받고 수련자 본인 소켓으로는 보내지 않는다', () => {
    const h = makeDeps({
      live: { character: makeSuccessChar() },
      room: makeRoom(1, trainingFlagsForClass(1)),
    })
    h.registry.register({
      character: makeCharacter({ _id: 'char-other', noBroadcast: true }),
      inventory: [],
    })
    const sendToCharacter = vi.fn<(characterId: string, event: ServerEvent) => void>()
    const announce = createWorldAnnouncer({
      liveRegistry: h.registry,
      sendToCharacter,
      logger: { error: vi.fn() },
    })

    const events = run({ ...h.deps, announce }, { type: 'progress:train' })

    expect(sendToCharacter.mock.calls.map((c) => c[0])).toEqual(['char-other'])
    expect(sendToCharacter.mock.calls[0]?.[1]).toEqual(events.at(-1))
  })
})
