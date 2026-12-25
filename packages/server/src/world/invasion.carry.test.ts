import { describe, it, expect } from 'vitest'
import { createInvasion, type InvasionEvent } from './invasion.js'
import { NO_FLAGS, makeRoom } from './roomFixtures.testutil.js'
import { buildSpawnTemplateIndex, createInstanceIdAllocator, type SpawnTemplate } from './spawn.js'

/**
 * 침공은 소지품을 굴리지 않는다 — 오라클 update_monster/_two(update.c:755·784)는 load_crt 뒤 바로
 * add_crt_rom이다. 템플릿에 `carry`가 있어도 침공 몬스터는 빈손이다.
 */

const template: SpawnTemplate & { id: number } = {
  id: 732,
  name: '침공몹',
  level: 5,
  hpmax: 30,
  mpmax: 0,
  dexterity: 14,
  gold: 20,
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
  flags: NO_FLAGS,
  numwander: 1,
  carry: [500, 0, 0, 0, 0, 0, 0, 0, 0, 0],
}

const EVENT: InvasionEvent = {
  id: 'chaos-invasion',
  periodSec: 4000,
  roomRange: { min: 8000, max: 8000 },
  mobRange: { min: 732, max: 732 },
  count: 1,
  broadcast: '카오스 침공',
}

describe('createInvasion — 소지품', () => {
  it('carry를 가진 템플릿이어도 침공 몬스터는 빈손이다', () => {
    const room = makeRoom({ roomId: 8000 })
    const [slot] = createInvasion({
      events: [EVENT],
      resolveRoom: (roomId) => (roomId === 8000 ? room : undefined),
      templates: buildSpawnTemplateIndex([template]),
      alloc: createInstanceIdAllocator([room]),
    })

    slot?.run(4000)

    expect(room.creatures).toHaveLength(1)
    expect(room.creatures[0]?.inventory).toEqual([])
  })
})
