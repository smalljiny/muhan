import type { RoomNode, ServerEvent } from 'shared'
import { F_ISSET, PINVIS } from '../world/hexFlags.js'
import { isInvisibleTo, type ResolveActorFlags } from '../world/occupantVisibility.js'
import type { ChannelPort, ChannelDeliveryContext } from './channelPort.js'
import type { ConnectionContext } from './connection.js'
import { safeLogError, type IsolateLogger, type SafeLogError } from './isolate.js'
import { createRoomChannelAdapter } from './roomChannelAdapter.js'
import type { SessionRegistry } from './sessionRegistry.js'

/*
 * 방 채널 포트 조립 — 방 채팅 발화를 멤버 소켓으로 내보내는 transport 결합 지점.
 * liveWorldWiring.ts에서 분리했다(파일 크기 상한). liveWorldWiring이 같은 이름으로 다시 내보낸다.
 *
 * 화자 가림(#259 G2·D2): say·yell·emote는 화자가 수신자에게 투명(`isInvisibleTo`)이면 송신은 하되
 * `speakerCharacterId`·`speakerName`을 함께 null로 싣는다. 원본은 말을 "누군가"로 전한다(say command2.c:679,
 * yell command6.c:53, 소셜 action.c:24·27). 잡담(`broadcast`)은 가리지 않는다(D8) — 원본 command4.c:550
 * `broadsend`는 이름을 `%s`로 넘겨 `crt_str`를 거치지 않는다. 은신(PHIDDN)은 보지 않는다(D6).
 */

/** assembleRoomChannelPort 의존 seam — 발화자 방 리졸버 + 세션 색인 + 소켓 리졸버 + 안전 전송 + error 로거. */
export interface RoomChannelPortDeps<Socket> {
  /** 발화자(characterId) 현재 방 리졸버(wiring.resolveRoom). fan-out 대상 방을 얻는다. */
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  /** characterId → 세션 바인딩 색인(소켓 역참조용 connection 보유). */
  readonly registry: Pick<SessionRegistry, 'get'>
  /** 바인딩 connection → 소켓 역참조자. 소켓이 이미 정리됐으면 undefined. */
  readonly resolveSocket: (connection: ConnectionContext) => Socket | undefined
  /** 소켓으로 서버 이벤트를 안전 전송(OPEN 가드·backpressure). */
  readonly safeSend: (socket: Socket, event: ServerEvent) => void
  /** 캐릭터 flags 리졸버(wiring.getDeps.resolveActorFlags). 화자 PINVIS·수신자 PDINVI 판정에 쓴다. */
  readonly resolveActorFlags: ResolveActorFlags
  /** 가림 판정 예외를 fail-closed로 삼킬 때 흔적을 남긴다. */
  readonly logger: IsolateLogger
}

/**
 * characterId → 소켓 전송 함수를 만든다 — 방 채팅(`assembleRoomChannelPort`)과 presence 전송
 * (`LiveWorldTransport.sendToCharacter`)이 공유하는 transport 결합 지점이다.
 *
 * 세션 색인으로 바인딩을 찾고 소켓을 역참조해 받은 이벤트를 그대로 safeSend로 1회 내보낸다. 미등록
 * 캐릭터(색인 없음)·정리된 소켓(역참조 undefined)은 조용히 건너뛴다. Socket 타입을 제네릭으로 열어 소켓
 * 구현(ws.WebSocket)에 결합하지 않아 fake 소켓으로 단위 테스트된다.
 */
export function createSendToCharacter<Socket>(
  deps: Pick<RoomChannelPortDeps<Socket>, 'registry' | 'resolveSocket' | 'safeSend'>,
): (characterId: string, event: ServerEvent) => void {
  return (characterId, event) => {
    const binding = deps.registry.get(characterId)
    if (binding === undefined) return
    const socket = deps.resolveSocket(binding.connection)
    if (socket === undefined) return
    deps.safeSend(socket, event)
  }
}

/**
 * 발화 1건의 수신자별 화자 가림 판정기를 만든다 — 수신자에게 화자를 비워야 하면 true.
 *
 * `broadcast` 채널은 판정하지 않는다(D8). 화자 flags는 첫 판정 때 1회 읽어 memo한다(발화 1건당 1회, 송신 시점
 * 라이브 값). 화자 본인은 판정 없이 보이고, 화자가 투명(PINVIS)이 아니면 수신자 flags를 읽지 않는다.
 */
function createSpeakerMask(
  resolveActorFlags: ResolveActorFlags,
  ctx: ChannelDeliveryContext,
): (memberId: string) => boolean {
  if (ctx.channel === 'broadcast') return () => false
  const speakerId = ctx.speaker.characterId
  let speakerFlags: string | undefined
  return (memberId) => {
    // 화자 본인은 항상 보인다 — 본인 flags를 수신자 몫으로 다시 합성하지 않는다.
    if (memberId === speakerId) return false
    speakerFlags ??= resolveActorFlags(speakerId)
    if (!F_ISSET(speakerFlags, PINVIS)) return false
    return isInvisibleTo(speakerFlags, resolveActorFlags(memberId), speakerId, memberId)
  }
}

/**
 * 가림 판정이 던지면(flags 합성 실패) 그 수신자에게는 화자를 가린다 — 이름이 새지 않는 쪽으로 실패하고, 말 자체는
 * 전한다. 판정 예외가 어댑터 fan-out을 끊어 남은 수신자가 발화를 못 받는 일도 막는다(리졸버만 새로 던질 수 있는
 * 지점이고, 소켓 전송은 safeSend가 이미 격리한다). 예외는 `{ err, characterId, speakerId, channel }`로 로그를 남긴다.
 */
function maskOrFailClosed(
  isMasked: (memberId: string) => boolean,
  memberId: string,
  ctx: ChannelDeliveryContext,
  logError: SafeLogError,
): boolean {
  try {
    return isMasked(memberId)
  } catch (err) {
    logError(
      { err, characterId: memberId, speakerId: ctx.speaker.characterId, channel: ctx.channel },
      '방 채팅 화자 가림 판정 실패 — 그 수신자에게 화자를 가린다',
    )
    return true
  }
}

/** 전달 컨텍스트를 `chat:said`로 평탄화한다. `masked`면 화자 신원을 null 쌍으로 비운다(본문·target은 그대로). */
function toChatSaid(ctx: ChannelDeliveryContext, masked: boolean): ServerEvent {
  return {
    type: 'chat:said',
    channel: ctx.channel,
    speakerCharacterId: masked ? null : ctx.speaker.characterId,
    speakerName: masked ? null : ctx.speakerName,
    text: ctx.text,
    ...(ctx.target !== undefined ? { target: ctx.target } : {}),
  }
}

/**
 * 방 채널 포트를 조립한다.
 *
 * 방 fan-out 대상 결정은 `createRoomChannelAdapter`(방 occupants 전 멤버, 발화자 자신 제외 안 함)에 위임하고,
 * 이 함수는 멤버 한 명에게 `chat:said`(ChannelDeliveryContext 평탄화)를 보내는 sendTo만 조립한다. 실제
 * 소켓 역참조·전송은 `createSendToCharacter`가 맡는다(미등록 멤버·정리된 소켓은 조용히 스킵).
 *
 * 화자 가림: say·yell·emote에서 화자가 멤버에게 `isInvisibleTo`면 그 멤버에게만 화자 null 쌍을 보낸다. 화자 본인·
 * 감지(PDINVI) 멤버·`broadcast` 채널은 이름 그대로다(오라클 근거는 파일 머리 주석). 화자 flags는 발화 1건당 1회 합성한다.
 * 판정이 던지면 error 로그를 남기고 그 멤버에게는 화자를 가려 보낸 뒤 다음 멤버로 잇는다(fail-closed).
 */
export function assembleRoomChannelPort<Socket>(deps: RoomChannelPortDeps<Socket>): ChannelPort {
  const sendToCharacter = createSendToCharacter(deps)
  const logError = safeLogError(deps.logger)
  return {
    deliver(ctx) {
      // 발화마다 가림 판정기(화자 flags lazy memo)를 새로 만들어 fan-out 어댑터에 묶는다 — fan-out 대상은 그대로다.
      const isMasked = createSpeakerMask(deps.resolveActorFlags, ctx)
      const sendTo = (characterId: string, delivered: ChannelDeliveryContext): void => {
        const masked = maskOrFailClosed(isMasked, characterId, delivered, logError)
        sendToCharacter(characterId, toChatSaid(delivered, masked))
      }
      createRoomChannelAdapter({ resolveRoom: deps.resolveRoom, sendTo }).deliver(ctx)
    },
  }
}
