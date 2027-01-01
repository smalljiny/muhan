// 로그에 남기는 항목의 타입 — 받은 이벤트와, 내 명령이나 클라이언트의 알림. 적는 것은 wsClient.ts가 하고, 쓰는 쪽은
// 그 파일이 다시 내보낸 것을 가져온다. 순환하지 않게 전송 계층 클래스를 import하지 않는다.

import type { ServerEvent } from 'shared/protocol'

import type { OptionsDisplay } from './optionsState.js'
import type { RoomState } from './roomState.js'

/**
 * 기록된 수신 이벤트 — seq는 WsClient 인스턴스 단위로 0부터 단조 증가하며 재연결에도 이어진다.
 * 명령 기록과 번호를 함께 써서 이웃한 이벤트의 번호가 건너뛸 수 있다.
 * 상한으로 앞 항목이 빠져도 남은 항목의 seq·참조는 바뀌지 않아 렌더 키로 쓸 수 있다.
 */
export interface LoggedEvent {
  readonly seq: number
  readonly event: ServerEvent
  /**
   * world:room을 받기 직전의 방. 앞의 world:room이 상한으로 빠진 뒤에도 방을 옮긴 것인지 알 수 있다.
   * 받은 방이 처음이거나 다른 이벤트면 없다.
   */
  readonly previousRoom?: Pick<RoomState, 'roomId' | 'obscured'>
  /** character:options를 그리는 방법. 앞의 이벤트가 상한으로 빠져도 이미 그린 것이 바뀌지 않게 받을 때 정한다. */
  readonly optionsDisplay?: OptionsDisplay
  /**
   * 게임에 들어가기 전에 받은 거절이면 참이다. 게임 중의 거절과 다른 이벤트에는 없다.
   * 들어간 이벤트가 상한으로 빠지거나 재연결해도 판정이 바뀌지 않게 받을 때 정한다.
   */
  readonly beforeEntry?: true
}

/** 처음 생긴 일의 안내의 종류. 글과 함께 보일 탭은 components/firstTimeTips.ts가 정한다. */
export type TipKind = 'fight' | 'tell' | 'mail' | 'item' | 'train'

/**
 * 로그에 남긴 내 명령, 클라이언트의 알림이나 안내. seq는 LoggedEvent와 같은 번호를 이어 써서 번호 순서가 곧 로그의 순서다.
 */
export interface LoggedCommand {
  readonly seq: number
  readonly text: string
  /** 친 명령이 아니라 클라이언트가 더한 알림이면 참이다. */
  readonly notice?: true
  /** 알림 가운데 클라이언트가 만든 거절이면 참이다. 로그의 모든 탭에 보인다. */
  readonly rejection?: true
  /** 처음 생긴 일의 안내면 그 종류다. */
  readonly tip?: TipKind
}
