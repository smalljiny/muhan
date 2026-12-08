import { describe, it, expect } from 'vitest'
import { characterSchema } from 'shared'
import { ARENA, player, useTrackedHarness } from './creatureTickLiveWorld.testutil.js'

/**
 * #234 G3 저장 문서 `hpCurrent: 0` 로드: 이 경로는 실효 HP ≤ 0 라이브 엔트리를 남긴다.
 *
 * 실제 세션 진입 경계 `wiring.liveWorldBinding.entry.hydrate → place`(하네스 `enter`)를 거친다. place 래퍼가
 * 최초 입장 때 문서 hp로 전투상태를 등록하므로 실효 HP(스펙 D10)는 등록 전투상태 `hpCurrent`다. 현재 진입
 * 경로에는 hp 클램프가 없어 저장된 hp 0이 그대로 라이브 등록·방 점유·전투상태로 이어진다. 이 파일은 현재
 * 동작을 고정하며 프로덕션 코드를 바꾸지 않는다.
 *
 * 저장 문서가 hp 0이 되는 정상 경로는 사망 취소(D8) 뒤 applyVitals 하한 클램프로 저장된 스냅샷이다
 * (`creatureTickLiveWorld.hpZero.integration.test.ts`의 정상 사망 취소 케이스가 저장 hp 0을 단언한다).
 */

const P = 'char-p'

const harness = useTrackedHarness()

describe('#234 G3 저장 문서 hp 0 → 세션 진입(hydrate → place): 이 경로는 실효 HP ≤ 0 라이브 엔트리를 남긴다', () => {
  it('hp 0 저장 문서가 진입 경계를 거치면 라이브 문서 hp 0·등록 전투상태 hp 0(실효 HP)·방 점유로 남는다', async () => {
    const stored = player(P, '갑돌', ARENA, { hpCurrent: 0 })
    // 전제: hp 0은 저장 스키마가 받아들이는 유효 문서다(저장소 조회 strict 검증을 통과한다).
    expect(characterSchema.safeParse(stored).success).toBe(true)
    const h = harness({ seeds: [stored] })

    // 최초 진입 전에는 등록 전투상태가 없다(carry 없이 문서 hp로 조립되는 분기).
    expect(h.wiring.combatRegistry.get(P)).toBeUndefined()

    await h.enter(P)

    // (a) 라이브 문서 hp 0
    expect(h.liveRegistry.get(P)?.character.hpCurrent).toBe(0)
    // (b) 등록 전투상태가 존재하고 그 hp(실효 HP)가 0
    const registered = h.wiring.combatRegistry.get(P)
    expect(registered).toBeDefined()
    expect(registered?.hpCurrent).toBe(0)
    // (c) 방 점유
    expect(h.arena.occupants.has(P)).toBe(true)
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('대조: hp 1 저장 문서는 같은 경계를 거쳐 실효 HP 1로 등록된다', async () => {
    const h = harness({ seeds: [player(P, '갑돌', ARENA, { hpCurrent: 1 })] })

    await h.enter(P)

    expect(h.wiring.combatRegistry.get(P)?.hpCurrent).toBe(1)
    expect(h.arena.occupants.has(P)).toBe(true)
  })
})
