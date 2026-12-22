import { describe, expect, it } from 'vitest'
import { FAMILY_ROOM, OUTSIDE, useFamilyLiveWorld } from './familyLiveWorld.testutil.js'
import { send } from './followLiveWorld.testutil.js'
import { nextOfType } from './mongoSocketHarness.testutil.js'
import { waitFor } from './wsTestClient.testutil.js'

/**
 * 오프라인 추방과 접속 정리의 실소켓·실 Mongo 통합(family-guild-membership 스펙 §3.4·§3.5, D10) — 추방은 소속
 * 행만 지우고, 대상이 다음에 접속할 때 거울이 꺼져 패거리 방(RFAMIL)에 들어가지 못한다.
 */

const BOSS = { id: 'boss', name: '가람', member: true }
const TARGET = { id: 'target', name: '다솜', member: true }

describe('패거리추방 — 접속하지 않은 대상 (실 소켓 · 실 Mongo)', () => {
  const start = useFamilyLiveWorld('muhan_family_expel_live_world_test', [BOSS, TARGET])

  it('소속 행만 지우고, 대상이 접속하면 거울이 꺼져 패거리 방에 들어가지 못한다', async () => {
    const { h, repos, families, enter, characterOf } = await start()
    const boss = await enter(BOSS)
    send(boss, { type: 'family:expel', target: TARGET.name })

    expect(await nextOfType(boss.reader, 'family:result')).toEqual({
      type: 'family:result',
      result: { kind: 'expelled', name: TARGET.name },
    })
    expect(await families.findMembership(TARGET.id)).toBeNull()
    // 캐릭터 문서는 쓰지도, 저장 대기에 올리지도 않는다.
    expect((await repos.characters.findById(TARGET.id))?.family).toEqual({ id: 1 })
    expect(h.saveEngine.peekPending('characters', TARGET.id)).toBeUndefined()

    const target = await enter(TARGET)
    await waitFor(() => characterOf(TARGET)?.family === null)
    send(target, { type: 'world:move', direction: '북', id: 'mv' })
    expect(await nextOfType(target.reader, 'error')).toMatchObject({
      message: '그곳에는 패거리 가입자만 갈 수 있습니다',
      correlationId: 'mv',
    })
    expect(characterOf(TARGET)?.currentRoom).toBe(OUTSIDE)

    // 소속이 남은 두목은 같은 출구로 들어간다.
    send(boss, { type: 'world:move', direction: '북' })
    expect(await nextOfType(boss.reader, 'world:room')).toMatchObject({ roomId: FAMILY_ROOM })
  })
})
