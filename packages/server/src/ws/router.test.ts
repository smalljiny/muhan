import { describe, it, expect, vi } from 'vitest'
import type { ServerEvent } from 'shared'
import { dispatch, createCommandRegistry, type HandlerRegistry } from './router.js'
import { echoHandler } from './handlers/echo.js'
import type { ActorContext } from './actorContext.js'
import type { ChannelPort } from './channelPort.js'
import type { PermissionPort } from './permissionPort.js'
import type { HideHandlerDeps } from './handlers/hide.js'
import type { UpDmgHandlerDeps } from './handlers/upDmg.js'
import type { OptionsHandlerDeps } from './handlers/options.js'
import type { ItemUseDeps } from './itemUseDeps.js'
import type { ItemCommandDeps } from './itemCommandDeps.js'
import { createHideCooldowns } from './hideCooldowns.js'
import { makeRoom } from '../world/roomFixtures.testutil.js'
import { F_SET, PSILNC } from '../world/hexFlags.js'

// dispatch/echoHandler 시그니처에 추가된 actor 인자용 fixture. 이 스펙에서 actor는 inert(무영향)이며,
// 레이어 순서·correlationId 반향·Map 안전성·echo 왕복 단언은 actor 값과 무관하게 성립한다.
const testActor: ActorContext = { accountId: 'acc-1', characterId: 'char-1' }

// createCommandRegistry가 요구하는 ChannelPort fixture. 이 스펙은 debug:echo 디스패치 레이어만
// 검증하므로 채널 포트는 inert(무영향)다 — deliver는 호출되지 않는다.
const testChannelPort: ChannelPort = { deliver: () => {} }

// dispatch 4번째 인자용 PermissionPort fixture. permissive는 항상 allow(inert)라 기존 레이어 순서·
// correlationId·echo 왕복·chat·actor seam 단언을 약화시키지 않는다. deny 케이스는 별도 stub으로 검증한다.
const testPermission: PermissionPort = { check: () => true }

// T6.5 — 라우터 디스패치의 순수 단위 스펙. 소켓 I/O 없이 결정적으로 검증한다.
// 레이어링(allowlist → payload → permission → 예외 격리), correlationId 반향, Map 안전성, echo 왕복을 커버한다.
// T2.4 — dispatch 반환이 DispatchResult 타입으로 올려져 outcome('handled'|'rejected')·events 배열 구조로 검증한다.
// T3.x — permission 레이어(safeParse 성공 후·handler 전)가 forbidden으로 거부하는 seam을 검증한다.
describe('dispatch', () => {
  describe('allowlist 가드 (Map 기반)', () => {
    it('미등록 type은 rejected{unknown_type}로 차단하고 디스패치하지 않는다', () => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { type: 'system:teleport', text: '핑' },
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('rejected')
      // 거부는 error 이벤트 정확히 하나다 — DispatchResult의 rejected 튜플 계약을 런타임에서도 고정한다.
      expect(result.events).toHaveLength(1)
      expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
    })

    it('type 필드가 없는 프레임은 rejected{unknown_type}로 차단한다', () => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { foo: 1 },
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('rejected')
      expect(result.events).toHaveLength(1)
      expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
    })

    it.each([['__proto__'], ['constructor'], ['prototype']])(
      'prototype-chain type(%s)은 실제 Map lookup이라 rejected{unknown_type}로 차단한다',
      (type) => {
        const result = dispatch(
          createCommandRegistry(testChannelPort),
          { type, text: '핑' },
          testActor,
          testPermission,
        )
        expect(result.outcome).toBe('rejected')
        expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
      },
    )

    it('type이 문자열이 아니면(숫자) rejected{unknown_type}로 차단한다', () => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { type: 123, text: '핑' },
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('rejected')
      expect(result.events[0]).toMatchObject({ type: 'error', code: 'unknown_type' })
    })

    it('unknown_type 응답은 correlationId를 싣지 않는다 (type 판별 이전이라 id 미추출)', () => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { type: 'nope', id: 'c1' },
        testActor,
        testPermission,
      )
      expect(result.events[0]).not.toHaveProperty('correlationId')
    })
  })

  describe('payload 검증 (등록된 type + 잘못된 payload)', () => {
    it('등록된 type이지만 payload 위반(text 누락)은 rejected{bad_payload}로 응답한다', () => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { type: 'debug:echo' },
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('rejected')
      expect(result.events).toHaveLength(1)
      expect(result.events[0]).toMatchObject({ type: 'error', code: 'bad_payload' })
    })

    it('bad_payload 응답은 id가 있으면 correlationId로 반향한다 (payload 검증 이전 추출)', () => {
      // text=''는 min(1) 위반이지만 id는 유효 문자열 → 실패를 상관지을 수 있게 반향한다.
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { type: 'debug:echo', text: '', id: 'c7' },
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('rejected')
      expect(result.events[0]).toMatchObject({
        type: 'error',
        code: 'bad_payload',
        correlationId: 'c7',
      })
    })

    it('bad_payload 응답은 id가 없으면 correlationId 키를 생략한다', () => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { type: 'debug:echo', text: '' },
        testActor,
        testPermission,
      )
      expect(result.events[0]).toMatchObject({ type: 'error', code: 'bad_payload' })
      expect(result.events[0]).not.toHaveProperty('correlationId')
    })

    it('id가 문자열이 아니면(숫자) correlationId 키를 생략한다', () => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { type: 'debug:echo', text: '', id: 42 },
        testActor,
        testPermission,
      )
      expect(result.events[0]).toMatchObject({ type: 'error', code: 'bad_payload' })
      expect(result.events[0]).not.toHaveProperty('correlationId')
    })
  })

  describe('permission 레이어 (safeParse 성공 후·handler 전)', () => {
    // deny stub: 검증된 명령이라도 permission.check가 false면 forbidden으로 거부한다. 유효 payload + id로
    // 호출해 safeParse가 통과함을 보장한다(그래야 forbidden 레이어에 도달하고 correlationId 반향을 검증한다).
    const denyPermission: PermissionPort = { check: () => false }

    it('permission.check가 false면 rejected{forbidden}로 거부하고 correlationId를 반향한다', () => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { type: 'debug:echo', text: '핑', id: 'c1' },
        testActor,
        denyPermission,
      )
      expect(result.outcome).toBe('rejected')
      expect(result.events).toHaveLength(1)
      expect(result.events[0]).toMatchObject({
        type: 'error',
        code: 'forbidden',
        correlationId: 'c1',
      })
    })

    it('permissive(allow)면 debug:echo가 회귀 없이 handled로 통과한다 (no-op permissive 검증)', () => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { type: 'debug:echo', text: '핑' },
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('handled')
      expect(result.events[0]).toEqual({ type: 'debug:echo:result', text: '핑' })
    })

    it('레이어 순서: 잘못된 payload는 deny permission보다 우선해 bad_payload로 떨어진다 (permission.check 이전 safeParse)', () => {
      // deny permission + text 누락(payload 위반)을 함께 준다. 레이어 순서가 safeParse → permission이므로
      // forbidden이 아니라 bad_payload가 나와야 한다 — permission.check는 도달하지 않는다.
      const check = vi.fn(() => false)
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { type: 'debug:echo' },
        testActor,
        { check },
      )
      expect(result.outcome).toBe('rejected')
      expect(result.events[0]).toMatchObject({ type: 'error', code: 'bad_payload' })
      expect(check).not.toHaveBeenCalled()
    })

    it('permission.check에는 검증된 명령(parseResult.data)을 넘긴다', () => {
      const check = vi.fn(() => true)
      dispatch(
        createCommandRegistry(testChannelPort),
        { type: 'debug:echo', text: '핑' },
        testActor,
        { check },
      )
      expect(check).toHaveBeenCalledWith({ type: 'debug:echo', text: '핑' }, testActor)
    })

    it('permission.check가 throw하면 rejected{internal}로 격리하고 correlationId를 반향한다', () => {
      // E5의 실 RBAC 어댑터는 저장소 타임아웃·stale actor 등으로 throw할 수 있다. 그 예외가 dispatch를
      // 탈출해 correlationId를 잃지 않도록, permission.check는 handler와 같은 격리 경계 안에서 internal로
      // 잡힌다(forbidden=check가 false 반환, internal=check가 throw로 구분).
      const throwingPermission: PermissionPort = {
        check: () => {
          throw new Error('permission adapter boom')
        },
      }
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { type: 'debug:echo', text: '핑', id: 'c9' },
        testActor,
        throwingPermission,
      )
      expect(result.outcome).toBe('rejected')
      expect(result.events).toHaveLength(1)
      expect(result.events[0]).toMatchObject({
        type: 'error',
        code: 'internal',
        correlationId: 'c9',
      })
    })
  })

  describe('핸들러 예외 격리', () => {
    const throwingRegistry = (): HandlerRegistry =>
      new Map([
        [
          'debug:echo',
          () => {
            throw new Error('handler boom')
          },
        ],
      ])

    it('핸들러 throw는 rejected{internal}로 격리한다', () => {
      const result = dispatch(
        throwingRegistry(),
        { type: 'debug:echo', text: '핑' },
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('rejected')
      expect(result.events[0]).toMatchObject({ type: 'error', code: 'internal' })
    })

    it('internal 응답은 id가 있으면 correlationId로 반향한다', () => {
      const result = dispatch(
        throwingRegistry(),
        { type: 'debug:echo', text: '핑', id: 'c9' },
        testActor,
        testPermission,
      )
      expect(result.events[0]).toMatchObject({
        type: 'error',
        code: 'internal',
        correlationId: 'c9',
      })
    })
  })

  describe('echo 왕복', () => {
    it('debug:echo{text}는 handled{debug:echo:result{text}}로 되돌린다', () => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { type: 'debug:echo', text: '핑' },
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('handled')
      expect(result.events[0]).toEqual({ type: 'debug:echo:result', text: '핑' })
    })

    it('id가 있으면 correlationId로 반향한다', () => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { type: 'debug:echo', text: '핑', id: 'c1' },
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('handled')
      expect(result.events[0]).toEqual({
        type: 'debug:echo:result',
        text: '핑',
        correlationId: 'c1',
      })
    })

    it('id가 없으면 correlationId 키를 생략한다', () => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { type: 'debug:echo', text: '핑' },
        testActor,
        testPermission,
      )
      expect(result.events[0]).not.toHaveProperty('correlationId')
    })
  })

  describe('fire-and-forget 핸들러', () => {
    it('핸들러가 undefined를 반환해도 outcome은 handled이고 events는 빈 배열이다', () => {
      const fireAndForgetRegistry: HandlerRegistry = new Map([['debug:echo', () => undefined]])
      const result = dispatch(
        fireAndForgetRegistry,
        { type: 'debug:echo', text: '핑' },
        testActor,
        testPermission,
      )
      expect(result).toEqual({ outcome: 'handled', events: [] })
    })
  })

  // T2.1·T2.2가 넓힌 계약의 핵심 갈래다. 이 스펙이 없으면 배열 반환 경로가 한 번도 실행되지 않은 채
  // 머지되어, Story 6·8이 다중 이벤트를 내기 시작할 때 처음 실행된다. 길이와 **순서**를 함께 고정한다 —
  // plugin이 이 배열을 순서대로 safeSend하므로 순서가 곧 클라이언트 수신 순서다.
  describe('다중 이벤트 반환', () => {
    const first: ServerEvent = { type: 'debug:echo:result', text: '첫째' }
    const second: ServerEvent = { type: 'error', code: 'internal', message: '둘째' }

    it('핸들러가 배열을 반환하면 그 순서 그대로 events에 싣는다', () => {
      const multiRegistry: HandlerRegistry = new Map([['debug:echo', () => [first, second]]])
      const result = dispatch(
        multiRegistry,
        { type: 'debug:echo', text: '핑' },
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('handled')
      expect(result.events).toEqual([first, second])
    })

    it('핸들러가 빈 배열을 반환하면 fire-and-forget과 같이 취급한다', () => {
      const emptyRegistry: HandlerRegistry = new Map([['debug:echo', () => []]])
      const result = dispatch(
        emptyRegistry,
        { type: 'debug:echo', text: '핑' },
        testActor,
        testPermission,
      )
      expect(result).toEqual({ outcome: 'handled', events: [] })
    })

    it('핸들러가 단일 이벤트를 반환하면 길이 1 배열로 정규화한다', () => {
      const singleRegistry: HandlerRegistry = new Map([['debug:echo', () => first]])
      const result = dispatch(
        singleRegistry,
        { type: 'debug:echo', text: '핑' },
        testActor,
        testPermission,
      )
      expect(result).toEqual({ outcome: 'handled', events: [first] })
    })
  })

  describe('chat variant 통합 (레지스트리 엔트리 ↔ 스키마 variant 일치)', () => {
    // 등록 type에 스키마 variant가 없으면 safeParse가 매칭 실패해 영구 bad_payload로 떨어진다.
    // 이 스펙은 chat:message·chat:emote가 스키마·레지스트리 양쪽에 함께 반영됐음을 dispatch 경로로 고정한다.
    // 화자 이름 리졸버를 주입해야 발화가 전달된다(미주입 조립은 이름 출처가 없어 전달하지 않는다).
    const chatDeps = { chat: { resolveSpeakerName: () => '가람' } }

    it('chat:message가 handled로 디스패치되고 채널 포트로 핸드오프된다', () => {
      const deliver = vi.fn()
      const registry = createCommandRegistry({ deliver }, chatDeps)
      const result = dispatch(
        registry,
        { type: 'chat:message', channel: 'say', text: 'x' },
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('handled')
      // 실 chat 핸들러 경로의 fire-and-forget 계약 — 스텁 레지스트리가 아니라 여기서도 빈 배열이어야 한다.
      expect(result.events).toEqual([])
      expect(deliver).toHaveBeenCalledTimes(1)
      expect(deliver).toHaveBeenCalledWith({
        speaker: testActor,
        speakerName: '가람',
        channel: 'say',
        text: 'x',
      })
    })

    it('chat:emote가 handled로 디스패치되고 channel=emote로 핸드오프된다', () => {
      const deliver = vi.fn()
      const registry = createCommandRegistry({ deliver }, chatDeps)
      const result = dispatch(
        registry,
        { type: 'chat:emote', emote: '웃음' },
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('handled')
      expect(result.events).toEqual([])
      expect(deliver).toHaveBeenCalledWith({
        speaker: testActor,
        speakerName: '가람',
        channel: 'emote',
        text: '웃음',
      })
    })

    it('chat deps가 없으면 chat:message는 handled지만 이름 출처가 없어 전달하지 않는다', () => {
      const deliver = vi.fn()
      const registry = createCommandRegistry({ deliver })
      const result = dispatch(
        registry,
        { type: 'chat:message', channel: 'say', text: 'x' },
        testActor,
        testPermission,
      )
      expect(result).toEqual({ outcome: 'handled', events: [] })
      expect(deliver).not.toHaveBeenCalled()
    })

    it('chat deps의 releaseStealth를 채팅 핸들러에 연결해 say 전달 전에 발화자 은신을 푼다(#247)', () => {
      const deliver = vi.fn()
      const releaseStealth = vi.fn(() => undefined)
      const registry = createCommandRegistry(
        { deliver },
        { chat: { resolveSpeakerName: () => '가람', releaseStealth } },
      )
      dispatch(
        registry,
        { type: 'chat:message', channel: 'say', text: 'x' },
        testActor,
        testPermission,
      )
      expect(releaseStealth).toHaveBeenCalledTimes(1)
      expect(releaseStealth).toHaveBeenCalledWith('char-1')
      expect(deliver).toHaveBeenCalledTimes(1)
    })
    it('chat deps 없이 만든 레지스트리는 PSILNC 판정 없이 chat:message{say}를 handled로 끝낸다(이벤트 0개)', () => {
      const deliver = vi.fn()
      const registry = createCommandRegistry({ deliver })
      const result = dispatch(
        registry,
        { type: 'chat:message', channel: 'say', text: '안녕', id: 'c1' },
        testActor,
        testPermission,
      )
      expect(result).toEqual({ outcome: 'handled', events: [] })
      expect(deliver).not.toHaveBeenCalled()
    })

    it('chat deps의 resolveActorFlags를 채팅 핸들러에 연결해 PSILNC면 침묵 원문으로 거부한다', () => {
      const deliver = vi.fn()
      const resolveActorFlags = vi.fn(() => F_SET('0000000000000000', PSILNC))
      const registry = createCommandRegistry(
        { deliver },
        { chat: { resolveSpeakerName: () => '가람', resolveActorFlags } },
      )
      const result = dispatch(
        registry,
        { type: 'chat:message', channel: 'say', text: '안녕', id: 'c1' },
        testActor,
        testPermission,
      )
      expect(resolveActorFlags).toHaveBeenCalledWith('char-1')
      expect(result).toEqual({
        outcome: 'handled',
        events: [
          {
            type: 'error',
            code: 'rule_rejected',
            message: '말을 해 보았지만 이 방 밖의 사람들은 들리지 않는듯 하군요.',
            correlationId: 'c1',
          },
        ],
      })
      expect(deliver).not.toHaveBeenCalled()
    })
  })

  describe('world:hide 조건부 등록 (#247)', () => {
    it('hide deps가 없으면 world:hide는 미등록이라 rejected{unknown_type}이다', () => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { type: 'world:hide' },
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('rejected')
      expect(result.events).toEqual([expect.objectContaining({ code: 'unknown_type' })])
    })

    it('hide deps가 있으면 world:hide를 숨어 핸들러로 디스패치한다', () => {
      const live = {
        character: { _id: 'char-1', class: 8, level: 5, stats: [10, 17, 10, 10, 10] },
        inventory: [],
      }
      const register = vi.fn()
      const hide = {
        liveRegistry: { get: () => live, register },
        resolveRoom: () => makeRoom({ roomId: 5, occupants: new Set(['char-1']) }),
        now: () => 1000,
        markCharacterDirty: vi.fn(),
        stealthRng: () => 1,
        cooldowns: createHideCooldowns(),
        resolveCharacterName: () => '가람',
        sendToRoom: vi.fn(),
        presence: { broadcastVisibility: vi.fn() },
        logger: { error: vi.fn() },
      } as unknown as HideHandlerDeps
      const result = dispatch(
        createCommandRegistry(testChannelPort, { hide }),
        { type: 'world:hide' },
        testActor,
        testPermission,
      )
      expect(result).toEqual({
        outcome: 'handled',
        events: [{ type: 'world:hid', succeeded: true }],
      })
      expect(register).toHaveBeenCalledTimes(1)
    })
  })

  describe('아이템 사용 명령 미등록 (#205 v28)', () => {
    // 스키마(shared)만 먼저 들어오고 핸들러는 명령 Story가 연결한다 — 그 전까지 유효한 명령도 allowlist에서
    // rejected{unknown_type}로 막혀야 한다(서버가 깨지지 않고 기존 응답을 돌려준다).
    it.each([
      { type: 'item:drink', objectId: 'obj-1', id: 'c1' },
      { type: 'item:read', target: '두루마리', castTarget: '고블린', id: 'c1' },
      { type: 'item:zap', objectId: 'obj-1', instanceId: '1:c0', id: 'c1' },
      { type: 'item:use', all: true, id: 'c1' },
    ])('$type는 미등록이라 rejected{unknown_type}이다', (command) => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        command,
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('rejected')
      expect(result.events).toEqual([expect.objectContaining({ code: 'unknown_type' })])
    })
  })

  describe('전역·개인 채팅 명령 미등록 (chat-channels-and-tell)', () => {
    // 와이어만 먼저 들어오고 핸들러는 전역 채널·이야기 Story가 등록한다 — 그 전까지는 allowlist에서 막힌다.
    it.each([
      { type: 'chat:global', channel: 'broadcast', text: '안녕', id: 'c1' },
      { type: 'chat:tell', target: '철수', text: '안녕', id: 'c1' },
      { type: 'chat:reply', text: '고마워', id: 'c1' },
      { type: 'chat:ignore', id: 'c1' },
    ])('$type는 미등록이라 rejected{unknown_type}이다', (command) => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        command,
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('rejected')
      expect(result.events).toEqual([expect.objectContaining({ code: 'unknown_type' })])
    })
  })

  describe('아이템 사용 명령 조건부 등록 (#205)', () => {
    it.each([
      { type: 'item:drink', objectId: 'obj-1', id: 'c1' },
      { type: 'item:read', objectId: 'obj-1', id: 'c1' },
      { type: 'item:zap', objectId: 'obj-1', id: 'c1' },
    ])('itemUse deps가 있으면 $type를 해당 핸들러로 디스패치한다', (command) => {
      // 라이브 엔트리가 없으면 핸들러가 error{internal}로 끝낸다 — 등록 여부만 본다.
      const itemUse = { liveRegistry: { get: () => undefined } } as unknown as ItemUseDeps
      const result = dispatch(
        createCommandRegistry(testChannelPort, { itemUse }),
        command,
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('handled')
      expect(result.events).toEqual([
        expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'c1' }),
      ])
    })
  })

  describe('사용 명령 조건부 등록 (#205)', () => {
    // 사용은 착용 계열(deps.item)과 마셔·읽어·zap(deps.itemUse)에 위임하므로 두 묶음이 모두 있어야 등록한다.
    const itemUse = { liveRegistry: { get: () => undefined } } as unknown as ItemUseDeps
    const item = { liveRegistry: { get: () => undefined } } as unknown as ItemCommandDeps
    const command = { type: 'item:use', objectId: 'obj-1', id: 'c1' }

    it('item·itemUse deps가 모두 있으면 item:use를 사용 핸들러로 디스패치한다', () => {
      // 라이브 엔트리가 없으면 핸들러가 error{internal}로 끝낸다 — 등록 여부만 본다.
      const result = dispatch(
        createCommandRegistry(testChannelPort, { item, itemUse }),
        command,
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('handled')
      expect(result.events).toEqual([
        expect.objectContaining({ type: 'error', code: 'internal', correlationId: 'c1' }),
      ])
    })

    it.each([
      ['itemUse만', { itemUse }],
      ['item만', { item }],
    ])('%s 있으면 item:use는 미등록이라 rejected{unknown_type}이다', (_label, deps) => {
      const result = dispatch(
        createCommandRegistry(testChannelPort, deps),
        command,
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('rejected')
      expect(result.events).toEqual([expect.objectContaining({ code: 'unknown_type' })])
    })
  })

  describe('combat:upDmg 조건부 등록 (#249)', () => {
    it('upDmg deps가 없으면 combat:upDmg는 미등록이라 rejected{unknown_type}이다', () => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        { type: 'combat:upDmg' },
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('rejected')
      expect(result.events).toEqual([expect.objectContaining({ code: 'unknown_type' })])
    })

    it('upDmg deps가 있으면 combat:upDmg를 잠력격발 핸들러로 디스패치한다', () => {
      const live = {
        character: { _id: 'char-1', class: 4, level: 5, stats: [10, 17, 10, 10, 10] },
        inventory: [],
      }
      const upDmg = {
        liveRegistry: { get: () => live, register: vi.fn() },
        combatRegistry: { get: () => undefined, register: vi.fn() },
        resolveRoom: () => makeRoom({ roomId: 5, occupants: new Set(['char-1']) }),
        now: () => 1000,
        markCharacterDirty: vi.fn(),
        upDmgRng: () => 1,
        upDmgExpiry: () => 'none',
        resolveCharacterName: () => '가람',
        resolveActorFlags: () => '',
        sendToRoom: vi.fn(),
        logger: { error: vi.fn() },
      } as unknown as UpDmgHandlerDeps
      const result = dispatch(
        createCommandRegistry(testChannelPort, { upDmg }),
        { type: 'combat:upDmg', id: 'req-1' },
        testActor,
        testPermission,
      )
      // class 4는 무적 미만 — 핸들러의 클래스 거부가 나오면 등록·디스패치가 된 것이다.
      expect(result).toEqual({
        outcome: 'handled',
        events: [
          {
            type: 'error',
            code: 'rule_rejected',
            message: '무적만 사용할 수 있는 기술입니다.',
            correlationId: 'req-1',
          },
        ],
      })
    })
  })

  describe('character:setOption·character:clearOption 조건부 등록 (#198)', () => {
    it.each([
      [{ type: 'character:setOption', option: 'wimpy' }],
      [{ type: 'character:clearOption', option: 'wimpy' }],
    ])('options deps가 없으면 %o는 미등록이라 rejected{unknown_type}이다', (command) => {
      const result = dispatch(
        createCommandRegistry(testChannelPort),
        command,
        testActor,
        testPermission,
      )
      expect(result.outcome).toBe('rejected')
      expect(result.events).toEqual([expect.objectContaining({ code: 'unknown_type' })])
    })

    it.each([
      [
        { type: 'character:setOption', option: 'wimpy', value: 30 },
        {
          type: 'character:options',
          wimpy: 30,
          familyRecall: false,
          tells: true,
          broadcast: true,
          cheer: true,
        },
      ],
      [
        { type: 'character:clearOption', option: 'wimpy' },
        { type: 'character:optionCleared', option: 'wimpy' },
      ],
    ])('options deps가 있으면 %o를 설정·해제 핸들러로 디스패치한다', (command, expected) => {
      const live = { character: { _id: 'char-1', wimpy: null }, inventory: [] }
      const options = {
        liveRegistry: { get: () => live, register: vi.fn() },
        markCharacterDirty: vi.fn(),
      } as unknown as OptionsHandlerDeps
      const result = dispatch(
        createCommandRegistry(testChannelPort, { options }),
        command,
        testActor,
        testPermission,
      )
      expect(result).toEqual({ outcome: 'handled', events: [expected] })
      expect(options.markCharacterDirty).toHaveBeenCalledTimes(1)
    })
  })

  describe('actor seam', () => {
    // Story 1의 유일한 산출물은 dispatch→handler로 actor를 전달하는 seam이다. echo는 actor를 무시하므로
    // 행위로 드러나지 않고 tsc는 인자 존재만 강제한다 — capturing 핸들러로 built actor가 그대로 전달되는
    // 계약을 값 단위로 고정한다(Story 2~3가 소비할 foundation seam lock).
    it('dispatch가 built actor를 핸들러 2번째 인자로 그대로 전달한다', () => {
      let received: ActorContext | undefined
      const capturingRegistry: HandlerRegistry = new Map([
        [
          'debug:echo',
          (_command, actor) => {
            received = actor
            return undefined
          },
        ],
      ])
      dispatch(capturingRegistry, { type: 'debug:echo', text: '핑' }, testActor, testPermission)
      expect(received).toBe(testActor)
    })
  })
})

// echoHandler 직접 단위 — 디스패처가 판별한 뒤에만 도달하지만, narrow의 양 갈래를 결정적으로 고정한다.
describe('echoHandler', () => {
  it('debug:echo를 debug:echo:result로 되돌린다', () => {
    expect(echoHandler({ type: 'debug:echo', text: '퐁' }, testActor)).toEqual({
      type: 'debug:echo:result',
      text: '퐁',
    })
  })

  it('id를 correlationId로 반향한다', () => {
    expect(echoHandler({ type: 'debug:echo', text: '퐁', id: 'x1' }, testActor)).toEqual({
      type: 'debug:echo:result',
      text: '퐁',
      correlationId: 'x1',
    })
  })

  it('debug:echo가 아닌 명령은 undefined (구조적으로 도달 불가한 방어 갈래)', () => {
    expect(echoHandler({ type: 'system:ready', protocolVersion: 1 }, testActor)).toBeUndefined()
  })
})
