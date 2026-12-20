import { describe, it, expect, vi, type Mock } from 'vitest'
import { chatActedEventSchema, type ClientCommand, type RoomNode, type ServerEvent } from 'shared'
import { makeCreature, makeRoom } from '../../world/roomFixtures.testutil.js'
import {
  createRoomPlayerResolver,
  resolveRoomCreature,
  type RoomCreatureResolver,
  type RoomPlayerResolver,
} from '../../world/roomTargetResolvers.js'
import { F_SET, PINVIS, PSILNC } from '../../world/hexFlags.js'
import { createRoomBroadcast, type SendToRoom } from '../roomBroadcast.js'
import type { ReleaseStealth } from '../stealthRelease.js'
import type { ActorContext } from '../actorContext.js'
import { createSocialActionHandler, type SocialActionDeps } from './socialAction.js'

/**
 * chat:action 핸들러(스펙 §3.3 1~8, D3·D4·D6·D8·D20) — 은신 해제 → 침묵 거부 → 방·이름 해석 → 대상 해석
 * (몬스터 → 플레이어, 서수, 지목 가시성) → 부사 → 방 점유자별 chat:acted 송신.
 *
 * 실 방 플레이어 리졸버·실 몬스터 리졸버·실 방 송신기를 한 방으로 조립하고 수신은 `sendToCharacter`로 관측한다.
 */

const ACTOR_ID = 'actor'
const TARGET_ID = 'target'
const OBSERVER_ID = 'observer'
const FAR_ID = 'far'

const NAMES: Readonly<Record<string, string>> = {
  [ACTOR_ID]: '영희',
  [TARGET_ID]: '철수',
  [OBSERVER_ID]: '구경꾼',
  [FAR_ID]: '먼사람',
}

const actor: ActorContext = { accountId: 'acc-actor', characterId: ACTOR_ID }

type ChatActionCommand = Extract<ClientCommand, { type: 'chat:action' }>

function command(fields: Omit<ChatActionCommand, 'type'>): ChatActionCommand {
  return { type: 'chat:action', ...fields }
}

interface HarnessOptions {
  readonly flagsById?: Readonly<Record<string, string>>
  readonly creatures?: RoomNode['creatures']
  readonly occupants?: readonly string[]
  readonly resolveRoom?: SocialActionDeps['resolveRoom']
  readonly resolveCharacterName?: SocialActionDeps['resolveCharacterName']
}

interface Harness {
  readonly deps: SocialActionDeps
  readonly room: RoomNode
  readonly farRoom: RoomNode
  readonly sendToCharacter: Mock<(characterId: string, event: ServerEvent) => void>
  readonly sendToRoom: Mock<SendToRoom>
  readonly releaseStealth: Mock<ReleaseStealth>
  readonly resolveActorFlags: Mock<(characterId: string) => string>
  readonly resolveRoomCreature: Mock<RoomCreatureResolver>
  readonly resolveRoomPlayer: Mock<RoomPlayerResolver>
  readonly logger: { readonly error: Mock<(...args: unknown[]) => void> }
}

function makeHarness(options: HarnessOptions = {}): Harness {
  const room = makeRoom({
    roomId: 1,
    occupants: new Set(options.occupants ?? [ACTOR_ID, TARGET_ID, OBSERVER_ID]),
    creatures: options.creatures ?? [],
  })
  const farRoom = makeRoom({ roomId: 2, occupants: new Set([FAR_ID]) })
  const resolveCharacterName =
    options.resolveCharacterName ?? ((id: string): string | undefined => NAMES[id])
  const resolveActorFlags = vi.fn((id: string): string => options.flagsById?.[id] ?? '')
  const sendToCharacter = vi.fn<(characterId: string, event: ServerEvent) => void>()
  const logger = { error: vi.fn<(...args: unknown[]) => void>() }
  const sendToRoom = vi.fn<SendToRoom>(createRoomBroadcast({ sendToCharacter, logger }))
  const releaseStealth = vi.fn<ReleaseStealth>(() => undefined)
  const resolveRoomCreatureSpy = vi.fn<RoomCreatureResolver>(resolveRoomCreature)
  const resolveRoomPlayer = vi.fn<RoomPlayerResolver>(
    createRoomPlayerResolver(resolveCharacterName, resolveActorFlags),
  )
  const deps: SocialActionDeps = {
    resolveRoom: options.resolveRoom ?? ((id) => (id === FAR_ID ? farRoom : room)),
    resolveRoomCreature: resolveRoomCreatureSpy,
    resolveRoomPlayer,
    resolveActorFlags,
    resolveCharacterName,
    sendToRoom,
    releaseStealth,
    logger,
  }
  return {
    deps,
    room,
    farRoom,
    sendToCharacter,
    sendToRoom,
    releaseStealth,
    resolveActorFlags,
    resolveRoomCreature: resolveRoomCreatureSpy,
    resolveRoomPlayer,
    logger,
  }
}

/** 수신자 id → 받은 chat:acted 이벤트. */
function actedByRecipient(h: Harness): Map<string, ServerEvent> {
  const out = new Map<string, ServerEvent>()
  for (const [id, event] of h.sendToCharacter.mock.calls) {
    if (event.type === 'chat:acted') out.set(id, event)
  }
  return out
}

describe('createSocialActionHandler — 판정 순서(D8)', () => {
  it('침묵(PSILNC)이어도 은신을 먼저 1회 풀고 원문으로 거부한다', () => {
    const h = makeHarness({ flagsById: { [ACTOR_ID]: F_SET('', PSILNC) } })
    const handler = createSocialActionHandler(h.deps)

    const result = handler(command({ action: '웃어', id: 'c-1' }), actor)

    expect(result).toEqual({
      type: 'error',
      code: 'rule_rejected',
      message: '한마디도 할수 없습니다!',
      correlationId: 'c-1',
    })
    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(h.releaseStealth).toHaveBeenCalledWith(ACTOR_ID)
    const firstFlagRead = h.resolveActorFlags.mock.invocationCallOrder[0] ?? 0
    expect(h.releaseStealth.mock.invocationCallOrder[0]).toBeLessThan(firstFlagRead)
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })

  it('정상 발화는 응답 없이(fire-and-forget) 은신을 1회 푼다', () => {
    const h = makeHarness()
    const result = createSocialActionHandler(h.deps)(command({ action: '웃어' }), actor)

    expect(result).toBeUndefined()
    expect(h.releaseStealth).toHaveBeenCalledTimes(1)
    expect(h.sendToRoom).toHaveBeenCalledTimes(1)
  })

  it('chat:action이 아닌 명령은 무시한다', () => {
    const h = makeHarness()
    const result = createSocialActionHandler(h.deps)(
      { type: 'chat:message', channel: 'say', text: '안녕' },
      actor,
    )
    expect(result).toBeUndefined()
    expect(h.releaseStealth).not.toHaveBeenCalled()
    expect(h.sendToRoom).not.toHaveBeenCalled()
  })
})

describe('createSocialActionHandler — 대상 해석(D3·D4)', () => {
  it('같은 이름의 몬스터와 플레이어가 함께 있으면 몬스터가 대상이다', () => {
    const h = makeHarness({ creatures: [makeCreature('m-1', '철수')] })
    createSocialActionHandler(h.deps)(
      command({ action: '웃어', target: '철수', text: '철수' }),
      actor,
    )

    const acted = actedByRecipient(h)
    expect(acted.get(ACTOR_ID)).toMatchObject({
      perspective: 'actor',
      target: { kind: 'creature', name: '철수' },
    })
    // 몬스터 대상이면 플레이어 철수도 관찰자다.
    expect(acted.get(TARGET_ID)).toMatchObject({ perspective: 'observer' })
    expect(h.resolveRoomPlayer).not.toHaveBeenCalled()
  })

  it('서수 2는 두 번째 몬스터를 고르고 서수 숫자는 부사에 남는다', () => {
    const h = makeHarness({
      creatures: [makeCreature('m-1', '고블린'), makeCreature('m-2', '고블린대장')],
    })
    createSocialActionHandler(h.deps)(
      command({ action: '찔러', target: '고블린', ordinal: 2, text: '고블린 2' }),
      actor,
    )

    expect(h.resolveRoomCreature).toHaveBeenCalledWith(h.room, '고블린', '', 2)
    expect(actedByRecipient(h).get(ACTOR_ID)).toMatchObject({
      target: { kind: 'creature', name: '고블린대장' },
      modifier: '2',
    })
  })

  it('몬스터가 없으면 플레이어를 행위자 시야로 해석한다', () => {
    const h = makeHarness()
    createSocialActionHandler(h.deps)(
      command({ action: '웃어', target: '철수', text: '철수 크게' }),
      actor,
    )

    expect(h.resolveRoomPlayer).toHaveBeenCalledWith(
      h.room,
      '철수',
      { characterId: ACTOR_ID, flags: '' },
      undefined,
    )
    const acted = actedByRecipient(h)
    expect(acted.get(ACTOR_ID)).toMatchObject({
      perspective: 'actor',
      target: { kind: 'player', name: '철수' },
      modifier: '크게',
    })
    expect(acted.get(TARGET_ID)).toMatchObject({ perspective: 'target' })
    expect(acted.get(OBSERVER_ID)).toMatchObject({ perspective: 'observer' })
  })

  it('대상 질의는 정규화하고 비면 대상 없음이다', () => {
    const h = makeHarness()
    createSocialActionHandler(h.deps)(
      command({ action: '웃어', target: ' \n ', text: '크게' }),
      actor,
    )

    expect(h.resolveRoomCreature).not.toHaveBeenCalled()
    expect(h.resolveRoomPlayer).not.toHaveBeenCalled()
    const event = actedByRecipient(h).get(ACTOR_ID)
    expect(event).toMatchObject({ modifier: '크게' })
    expect(event).not.toHaveProperty('target')
  })

  it('자기 자신을 지목하면 무대상 갈래이고 부사에 자기 이름이 남는다', () => {
    const h = makeHarness()
    createSocialActionHandler(h.deps)(
      command({ action: '웃어', target: '영희', text: '영희 크게' }),
      actor,
    )

    const event = actedByRecipient(h).get(ACTOR_ID)
    expect(event).toMatchObject({ perspective: 'actor', modifier: '영희 크게' })
    expect(event).not.toHaveProperty('target')
  })

  it('부끄러는 대상을 찾아도 target이 없고 부사에서 첫 단어를 뺀다', () => {
    const h = makeHarness()
    createSocialActionHandler(h.deps)(
      command({ action: '부끄러', target: '철수', text: '철수 살짝' }),
      actor,
    )

    const acted = actedByRecipient(h)
    for (const event of acted.values()) {
      expect(event).not.toHaveProperty('target')
      expect(event).toMatchObject({ modifier: '살짝' })
    }
    // 무대상 갈래라 대상 본인도 관찰자다.
    expect(acted.get(TARGET_ID)).toMatchObject({ perspective: 'observer' })
  })

  it('대상을 찾지 못하면 거부가 아니고 무대상 갈래(부사 = 원문 전체)다', () => {
    const h = makeHarness()
    const result = createSocialActionHandler(h.deps)(
      command({ action: '웃어', target: '없는이', text: '없는이 크게' }),
      actor,
    )

    expect(result).toBeUndefined()
    const event = actedByRecipient(h).get(ACTOR_ID)
    expect(event).toMatchObject({ modifier: '없는이 크게' })
    expect(event).not.toHaveProperty('target')
  })

  it('행위자에게 투명한 플레이어는 지목하지 못해 무대상 갈래다', () => {
    const h = makeHarness({ flagsById: { [TARGET_ID]: F_SET('', PINVIS) } })
    createSocialActionHandler(h.deps)(
      command({ action: '웃어', target: '철수', text: '철수 크게' }),
      actor,
    )

    const event = actedByRecipient(h).get(ACTOR_ID)
    expect(event).toMatchObject({ modifier: '철수 크게' })
    expect(event).not.toHaveProperty('target')
  })
})

describe('createSocialActionHandler — 미해석·송신 범위(D6·D20)', () => {
  it('방을 해석하지 못하면 아무것도 보내지 않는다', () => {
    const h = makeHarness({ resolveRoom: () => undefined })
    const result = createSocialActionHandler(h.deps)(command({ action: '웃어' }), actor)

    expect(result).toBeUndefined()
    expect(h.sendToRoom).not.toHaveBeenCalled()
    expect(h.sendToCharacter).not.toHaveBeenCalled()
  })

  it('행위자 이름을 해석하지 못하면(없음·빈 문자열) 아무것도 보내지 않는다', () => {
    for (const name of [undefined, '']) {
      const h = makeHarness({
        resolveCharacterName: (id) => (id === ACTOR_ID ? name : NAMES[id]),
      })
      const result = createSocialActionHandler(h.deps)(command({ action: '웃어' }), actor)

      expect(result).toBeUndefined()
      expect(h.sendToRoom).not.toHaveBeenCalled()
    }
  })

  it('같은 방 점유자 전원(행위자·투명 점유자 포함)이 받고 다른 방 점유자는 받지 않는다', () => {
    const h = makeHarness({ flagsById: { [OBSERVER_ID]: F_SET('', PINVIS) } })
    createSocialActionHandler(h.deps)(command({ action: '웃어' }), actor)

    const acted = actedByRecipient(h)
    expect([...acted.keys()].sort()).toEqual([ACTOR_ID, OBSERVER_ID, TARGET_ID].sort())
    expect(acted.has(FAR_ID)).toBe(false)
    expect(h.sendToRoom).toHaveBeenCalledWith(h.room, expect.any(Function))
  })

  it('몬스터 대상은 수신자가 아니다', () => {
    const h = makeHarness({ creatures: [makeCreature('m-1', '고블린')] })
    createSocialActionHandler(h.deps)(command({ action: '찔러', target: '고블린' }), actor)

    expect([...actedByRecipient(h).keys()]).not.toContain('m-1')
    expect(h.sendToCharacter).toHaveBeenCalledTimes(3)
  })

  it('세 시점 이벤트가 모두 chat:acted 스키마를 통과하고 action이 같다', () => {
    const h = makeHarness()
    createSocialActionHandler(h.deps)(command({ action: '응', target: '철수' }), actor)

    const acted = actedByRecipient(h)
    expect(acted.size).toBe(3)
    for (const event of acted.values()) {
      expect(chatActedEventSchema.parse(event)).toMatchObject({ action: '응' })
    }
  })

  it('투명 행위자 이름은 투명 감지가 없는 관찰자에게 가린다', () => {
    const h = makeHarness({ flagsById: { [ACTOR_ID]: F_SET('', PINVIS) } })
    createSocialActionHandler(h.deps)(command({ action: '웃어' }), actor)

    const acted = actedByRecipient(h)
    expect(acted.get(OBSERVER_ID)).toMatchObject({ actorCharacterId: null, actorName: null })
    expect(acted.get(ACTOR_ID)).toMatchObject({ actorCharacterId: ACTOR_ID, actorName: '영희' })
  })

  it('수신자 flags 조회가 던지면 그 수신자에게만 이름을 가리고 로그를 남긴다', () => {
    const invis = F_SET('', PINVIS)
    const h = makeHarness()
    h.resolveActorFlags.mockImplementation((id) => {
      if (id === ACTOR_ID) return invis
      if (id === OBSERVER_ID) throw new Error('boom')
      return ''
    })
    createSocialActionHandler(h.deps)(command({ action: '웃어' }), actor)

    const acted = actedByRecipient(h)
    expect(acted.get(OBSERVER_ID)).toMatchObject({ actorName: null })
    expect(h.logger.error).toHaveBeenCalledTimes(1)
  })

  it('chat:said를 내지 않는다 — 방 송신기로 chat:acted만 보낸다(ChannelPort 의존이 없다)', () => {
    const h = makeHarness()
    createSocialActionHandler(h.deps)(command({ action: '웃어' }), actor)

    const types = h.sendToCharacter.mock.calls.map(([, event]) => event.type)
    expect(types).toEqual(['chat:acted', 'chat:acted', 'chat:acted'])
  })
})
