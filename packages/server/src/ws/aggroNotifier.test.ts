import { afterEach, describe, expect, it, vi } from 'vitest'
import { serverEventSchema, type RoomNode, type ServerEvent } from 'shared'
import type { AggroReport } from '../combat/index.js'
import { makeCreature, makeRoom } from '../world/roomFixtures.testutil.js'
import { createAggroNotifier, type AggroNotifierDeps } from './aggroNotifier.js'
import type { SendToRoom } from './roomBroadcast.js'

/**
 * 선공 통지기 — combatTick의 `onAggro` 보고서 하나를 `combat:aggro` 이벤트로 바꿔 방 점유자 전원에게 보낸다.
 * 방 송신기는 spy로 두고 호출 인자(방·이벤트, 제외 집합 없음)를 단언한다. 이름 해석 실패 시 생략, 어떤
 * 예외도 밖으로 던지지 않음(로그 1건)을 고정한다.
 */

const ROOM_ID = 3001
const TARGET = 'char-1'
const NAMES: Record<string, string> = { [TARGET]: '갑돌' }

function makeReport(overrides: { creatureName?: string; targetId?: string } = {}): AggroReport {
  const room: RoomNode = makeRoom({ roomId: ROOM_ID, name: '전투장' })
  const creature = makeCreature(`${ROOM_ID}:c7`, overrides.creatureName ?? '고블린')
  return { creature, room, targetId: overrides.targetId ?? TARGET }
}

function setup(overrides: Partial<AggroNotifierDeps> = {}) {
  const sendToRoom = vi.fn<SendToRoom>()
  const logger = { error: vi.fn() }
  const deps: AggroNotifierDeps = {
    resolveCharacterName: (id) => NAMES[id],
    sendToRoom,
    logger,
    ...overrides,
  }
  return { notify: createAggroNotifier(deps), sendToRoom, logger }
}

describe('createAggroNotifier', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('방 점유자 전원에게 combat:aggro를 제외 집합 없이 1회 보낸다', () => {
    const { notify, sendToRoom, logger } = setup()
    const report = makeReport()

    notify(report)

    expect(sendToRoom).toHaveBeenCalledTimes(1)
    const call = sendToRoom.mock.calls[0]
    if (call === undefined) throw new Error('sendToRoom 호출 없음')
    // 제외 집합 인자 없음 — 표적 포함 방 점유자 전원이 받는다.
    expect(call).toHaveLength(2)
    const [room, event] = call
    expect(room).toBe(report.room)
    expect(event).toEqual<ServerEvent>({
      type: 'combat:aggro',
      creature: { instanceId: `${ROOM_ID}:c7`, name: '고블린' },
      target: { characterId: TARGET, name: '갑돌' },
    })
    expect(serverEventSchema.safeParse(event).success).toBe(true)
    expect(logger.error).not.toHaveBeenCalled()
  })

  it.each([
    ['표적 이름 undefined', { targetId: 'char-unknown' }, {}],
    ['표적 이름 빈 문자열', {}, { resolveCharacterName: () => '' }],
    ['몬스터 이름 빈 문자열', { creatureName: '' }, {}],
  ] as const)('%s이면 보내지 않는다', (_label, reportOverrides, depsOverrides) => {
    const { notify, sendToRoom, logger } = setup(depsOverrides)

    notify(makeReport(reportOverrides))

    expect(sendToRoom).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('sendToRoom이 던져도 던지지 않고 error 로그를 1건 남긴다', () => {
    const boom = new Error('send boom')
    const { notify, logger } = setup({
      sendToRoom: () => {
        throw boom
      },
    })
    const report = makeReport()

    expect(() => notify(report)).not.toThrow()

    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error.mock.calls[0]?.[0]).toEqual({
      err: boom,
      creatureInstanceId: report.creature.instanceId,
      roomId: ROOM_ID,
      targetId: TARGET,
    })
  })

  it('resolveCharacterName이 던져도 던지지 않고 error 로그를 1건 남긴다', () => {
    const boom = new Error('resolve boom')
    const { notify, sendToRoom, logger } = setup({
      resolveCharacterName: () => {
        throw boom
      },
    })

    expect(() => notify(makeReport())).not.toThrow()

    expect(sendToRoom).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error.mock.calls[0]?.[0]).toMatchObject({ err: boom })
  })

  it('logger.error까지 던져도 던지지 않는다', () => {
    const { notify } = setup({
      sendToRoom: () => {
        throw new Error('send boom')
      },
      logger: {
        error: () => {
          throw new Error('log boom')
        },
      },
    })

    expect(() => notify(makeReport())).not.toThrow()
  })
})
