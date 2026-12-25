import { describe, it, expect, vi } from 'vitest'
import type { Character, RoomNode } from 'shared'
import { SPELL_NO } from 'shared'
import { createLiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { createCombatRegistry } from '../combat/combatRegistry.js'
import { assemblePlayerCombatState } from '../combat/assemblePlayerCombatState.js'
import { composeCharacterFlags } from '../character/flags.js'
import { F_ISSET, PINVIS } from '../world/hexFlags.js'
import { makeCharacter } from '../world/characterFixtures.testutil.js'
import { makeRoom, makeRoomViewSources } from '../world/roomFixtures.testutil.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import type { BroadcastVisibility } from './presenceBroadcaster.js'
import type { SendToRoom } from './roomBroadcast.js'
import { createHideWiring, type HideWiringParts } from './hideWiring.js'

/**
 * 숨어 조립(#247, 불변식 #3) — 대기 저장소·굴림 seam·해제 헬퍼를 1회씩 만들고, 숨어 의존(`hideDeps`)은 그
 * 인스턴스와 부품으로 받은 기존 인스턴스를 그대로 싣는다. 새로 만들면 숨어와 이동 은신 유지·세션 종결이
 * 서로 다른 대기·굴림 스트림을 보게 된다.
 */

const NOW = 500
const ACTOR = 'char-1'

function makeParts(character: Character) {
  const liveRegistry = createLiveCharacterRegistry()
  liveRegistry.register({ character, inventory: [] })
  const room = makeRoom({ roomId: 5, occupants: new Set([ACTOR, 'char-2']) })
  const broadcastVisibility = vi.fn<BroadcastVisibility>()
  const combatRegistry = createCombatRegistry()
  combatRegistry.register(
    assemblePlayerCombatState(
      { character, inventory: [] },
      composeCharacterFlags(character, NOW),
      undefined,
    ),
  )
  const parts: HideWiringParts = {
    ...makeRoomViewSources(),
    liveRegistry,
    combatRegistry,
    markCharacterDirty: vi.fn<MarkCharacterDirty>(),
    now: () => NOW,
    resolveRoom: (_id: string): RoomNode | undefined => room,
    resolveCharacterName: (id: string) => liveRegistry.get(id)?.character.name,
    sendToRoom: vi.fn<SendToRoom>(),
    resolveActorFlags: (_id: string) => '',
    presence: { broadcastVisibility },
    mrand: vi.fn((_a: number, _b: number) => 42),
    logger: { error: vi.fn() },
  }
  return { parts, liveRegistry, combatRegistry, room, broadcastVisibility }
}

describe('createHideWiring', () => {
  it('hideDeps는 같은 대기 저장소·굴림 seam과 부품의 기존 인스턴스를 싣는다', () => {
    const { parts } = makeParts(makeCharacter({ _id: ACTOR, currentRoom: 5 }))

    const hide = createHideWiring(parts)

    expect(hide.hideDeps.cooldowns).toBe(hide.hideCooldowns)
    expect(hide.hideDeps.stealthRng).toBe(hide.stealthRng)
    expect(hide.hideDeps.liveRegistry).toBe(parts.liveRegistry)
    expect(hide.hideDeps.markCharacterDirty).toBe(parts.markCharacterDirty)
    expect(hide.hideDeps.now).toBe(parts.now)
    expect(hide.hideDeps.resolveRoom).toBe(parts.resolveRoom)
    expect(hide.hideDeps.resolveCharacterName).toBe(parts.resolveCharacterName)
    expect(hide.hideDeps.sendToRoom).toBe(parts.sendToRoom)
    expect(hide.hideDeps.resolveActorFlags).toBe(parts.resolveActorFlags)
    expect(hide.hideDeps.presence).toBe(parts.presence)
    expect(hide.hideDeps.logger).toBe(parts.logger)
  })

  it('hideItemDeps는 hideDeps와 같은 대기 저장소·굴림 seam과 부품의 기존 인스턴스를 싣는다', () => {
    const { parts } = makeParts(makeCharacter({ _id: ACTOR, currentRoom: 5 }))

    const hide = createHideWiring(parts)

    expect(hide.hideItemDeps.cooldowns).toBe(hide.hideDeps.cooldowns)
    expect(hide.hideItemDeps.stealthRng).toBe(hide.hideDeps.stealthRng)
    expect(hide.hideItemDeps.liveRegistry).toBe(parts.liveRegistry)
    expect(hide.hideItemDeps.now).toBe(parts.now)
    expect(hide.hideItemDeps.resolveRoom).toBe(parts.resolveRoom)
    expect(hide.hideItemDeps.resolveCharacterName).toBe(parts.resolveCharacterName)
    expect(hide.hideItemDeps.resolveActorFlags).toBe(parts.resolveActorFlags)
    expect(hide.hideItemDeps.resolveSightTraits).toBe(parts.resolveSightTraits)
    expect(hide.hideItemDeps.currentHour).toBe(parts.currentHour)
    expect(hide.hideItemDeps.sendToRoom).toBe(parts.sendToRoom)
    expect(hide.hideItemDeps.logger).toBe(parts.logger)
  })

  it('stealthRng는 부품의 mrand(1, 100)를 호출마다 1회 부른다', () => {
    const { parts } = makeParts(makeCharacter({ _id: ACTOR, currentRoom: 5 }))

    const hide = createHideWiring(parts)

    expect(hide.stealthRng()).toBe(42)
    expect(parts.mrand).toHaveBeenCalledTimes(1)
    expect(parts.mrand).toHaveBeenCalledWith(1, 100)
  })

  it('releaseStealth는 부품의 레지스트리·마킹·방 리졸버·presence 방송기로 은신을 푼다', () => {
    const { parts, liveRegistry, room, broadcastVisibility } = makeParts(
      makeCharacter({ _id: ACTOR, currentRoom: 5, hidden: { until: NOW + 10 } }),
    )

    const released = createHideWiring(parts).releaseStealth(ACTOR)

    expect(released?.character.hidden).toBeNull()
    expect(liveRegistry.get(ACTOR)).toBe(released)
    expect(parts.markCharacterDirty).toHaveBeenCalledWith(ACTOR, released?.character)
    expect(broadcastVisibility).toHaveBeenCalledWith(room, { characterId: ACTOR }, 'revealed')
  })

  it('releaseInvisibility는 부품의 레지스트리·전투 레지스트리·시계·방 송신기·presence 방송기로 투명을 푼다', () => {
    const { parts, liveRegistry, combatRegistry, room, broadcastVisibility } = makeParts(
      makeCharacter({
        _id: ACTOR,
        name: '은둔자',
        currentRoom: 5,
        buffs: { [String(SPELL_NO.SINVIS)]: { until: NOW + 10 } },
      }),
    )
    expect(F_ISSET(combatRegistry.get(ACTOR)?.flags ?? '', PINVIS)).toBe(true)

    const result = createHideWiring(parts).releaseInvisibility(ACTOR, 'attack')

    expect(result.unveiled).toBe(true)
    expect(liveRegistry.get(ACTOR)).toBe(result.live)
    expect(parts.markCharacterDirty).toHaveBeenCalledWith(ACTOR, result.live?.character)
    expect(F_ISSET(combatRegistry.get(ACTOR)?.flags ?? '', PINVIS)).toBe(false)
    expect(parts.sendToRoom).toHaveBeenCalledWith(
      room,
      { type: 'world:unveiled', actor: { characterId: ACTOR, name: '은둔자' }, cause: 'attack' },
      new Set([ACTOR]),
    )
    expect(broadcastVisibility).toHaveBeenCalledWith(
      room,
      { characterId: ACTOR },
      'revealed',
      'invisibleTo',
    )
  })
})
