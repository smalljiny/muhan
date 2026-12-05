import type { RoomNode, ServerEvent } from 'shared'
import type { ChannelPort, ChannelDeliveryContext } from './channelPort.js'
import type { ConnectionContext } from './connection.js'
import { createRoomChannelAdapter } from './roomChannelAdapter.js'
import type { SessionRegistry } from './sessionRegistry.js'

/*
 * 방 채널 포트 조립 — 방 채팅 발화를 멤버 소켓으로 내보내는 transport 결합 지점.
 * liveWorldWiring.ts에서 분리했다(파일 크기 상한). liveWorldWiring이 같은 이름으로 다시 내보낸다.
 */

/** assembleRoomChannelPort 의존 seam — 발화자 방 리졸버 + 세션 색인 + 소켓 리졸버 + 안전 전송. */
export interface RoomChannelPortDeps<Socket> {
  /** 발화자(characterId) 현재 방 리졸버(wiring.resolveRoom). fan-out 대상 방을 얻는다. */
  readonly resolveRoom: (characterId: string) => RoomNode | undefined
  /** characterId → 세션 바인딩 색인(소켓 역참조용 connection 보유). */
  readonly registry: Pick<SessionRegistry, 'get'>
  /** 바인딩 connection → 소켓 역참조자. 소켓이 이미 정리됐으면 undefined. */
  readonly resolveSocket: (connection: ConnectionContext) => Socket | undefined
  /** 소켓으로 서버 이벤트를 안전 전송(OPEN 가드·backpressure). */
  readonly safeSend: (socket: Socket, event: ServerEvent) => void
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
 * 방 채널 포트를 조립한다.
 *
 * 방 fan-out 대상 결정은 `createRoomChannelAdapter`(방 occupants 전 멤버, 발화자 자신 제외 안 함)에 위임하고,
 * 이 함수는 멤버 한 명에게 `chat:said`(ChannelDeliveryContext 평탄화)를 보내는 sendTo만 조립한다. 실제
 * 소켓 역참조·전송은 `createSendToCharacter`가 맡는다(미등록 멤버·정리된 소켓은 조용히 스킵).
 */
export function assembleRoomChannelPort<Socket>(deps: RoomChannelPortDeps<Socket>): ChannelPort {
  const sendToCharacter = createSendToCharacter(deps)
  const sendTo = (characterId: string, ctx: ChannelDeliveryContext): void => {
    sendToCharacter(characterId, {
      type: 'chat:said',
      channel: ctx.channel,
      speakerCharacterId: ctx.speaker.characterId,
      speakerName: ctx.speakerName,
      text: ctx.text,
      ...(ctx.target !== undefined ? { target: ctx.target } : {}),
    })
  }
  return createRoomChannelAdapter({ resolveRoom: deps.resolveRoom, sendTo })
}
