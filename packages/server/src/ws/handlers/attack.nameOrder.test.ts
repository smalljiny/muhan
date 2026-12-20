import { describe, it, expect, vi } from 'vitest'
import type { PermMonSlot } from 'shared'
import {
  buildSpawnTemplateIndex,
  createInstanceIdAllocator,
  respawnPermCreatures,
  type SpawnTemplate,
} from '../../world/spawn.js'
import { attackCommand, run, setup } from './attack.testutil.js'

/**
 * 공격 서수가 스폰 순서가 아니라 오라클 이름 순서를 따르는지 본다(스펙 목표 2, D6).
 *
 * 원본 `add_crt_rom`은 몬스터를 `strcmp` 이름 순서 자리에 넣으므로, `고블린 대장`이 먼저 스폰되고
 * `고블린`이 나중에 스폰돼도 방 목록은 `고블린`·`고블린 대장` 순서다. 그래서 `고 2`는 `고블린 대장`이다.
 * 병행 토픽과 겹치지 않게 `attack.test.ts`를 고치지 않고 이 파일에 둔다.
 */

// 하니스가 `vi.mocked(composeCharacterFlags).mockClear()`를 부르므로 spy로 감싸 둔다(실 구현 위임).
vi.mock('../../character/flags.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../character/flags.js')>()
  return { ...actual, composeCharacterFlags: vi.fn(actual.composeCharacterFlags) }
})

function template(id: number, name: string): SpawnTemplate & { id: number } {
  return {
    id,
    name,
    level: 3,
    hpmax: 500,
    mpmax: 0,
    dexterity: 10,
    gold: 0,
    special: 0,
    armor: 0,
    thaco: 0,
    ndice: 0,
    sdice: 0,
    pdice: 0,
    spells: '0'.repeat(32),
    class: 0,
    intelligence: 0,
    piety: 0,
    experience: 100,
    alignment: 0,
    flags: '0000000000000000',
    numwander: 1,
  }
}

function permSlot(misc: number): PermMonSlot {
  return { interval: 100, ltime: 0, misc }
}

describe('createAttackHandler — 서수는 이름 순서를 따른다', () => {
  it('고블린 대장이 먼저, 고블린이 나중에 스폰돼도 `고 2`는 고블린 대장을 고른다', () => {
    const harness = setup()
    const { room } = harness
    const templates = buildSpawnTemplateIndex([template(1, '고블린 대장'), template(2, '고블린')])
    const alloc = createInstanceIdAllocator([room])

    // 스폰 순서: 대장 먼저, 고블린 나중.
    room.permMon = [permSlot(1)]
    const [boss] = respawnPermCreatures(room, 200, { templates, alloc })
    room.permMon = [permSlot(2)]
    const [goblin] = respawnPermCreatures(room, 200, { templates, alloc })
    expect(boss?.name).toBe('고블린 대장')
    expect(goblin?.name).toBe('고블린')

    const second = run(harness.handler, attackCommand('고', { ordinal: 2 }))
    expect(second[0]).toMatchObject({ type: 'combat:attacked', targetInstanceId: boss?.instanceId })
  })

  it('같은 방에서 `고 1`은 나중에 스폰된 고블린을 고른다', () => {
    const harness = setup()
    const { room } = harness
    const templates = buildSpawnTemplateIndex([template(1, '고블린 대장'), template(2, '고블린')])
    const alloc = createInstanceIdAllocator([room])

    room.permMon = [permSlot(1)]
    respawnPermCreatures(room, 200, { templates, alloc })
    room.permMon = [permSlot(2)]
    const [goblin] = respawnPermCreatures(room, 200, { templates, alloc })

    const first = run(harness.handler, attackCommand('고', { ordinal: 1 }))
    expect(first[0]).toMatchObject({
      type: 'combat:attacked',
      targetInstanceId: goblin?.instanceId,
    })
  })
})
