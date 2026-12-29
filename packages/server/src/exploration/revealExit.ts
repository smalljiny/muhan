import type { ExitEdge } from 'shared'
import { isExitHidden } from '../world/exitVisibility.js'
import type { KnownRoom } from './knownPlaces.js'

/** 출구를 보는 사람. */
export interface ExitViewer {
  /** 지금 투명한 것을 볼 수 있는지. */
  readonly seesInvisible: boolean
  /** 아는 방이면 그 방, 모르거나 없는 방이면 `undefined`. */
  readonly knownRoom: (roomId: number) => KnownRoom | undefined
}

/**
 * 출구를 어디까지 알릴지의 판정.
 * - `hidden`: 출구가 있다는 것도 알리지 않는다.
 * - `unknown`: 출구 이름만 알린다. 도착 방은 결과에도 없다.
 * - `known`: 도착 방을 알려도 된다.
 */
export type ExitReveal =
  | { readonly kind: 'hidden' }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'known'; readonly room: KnownRoom }

const HIDDEN: ExitReveal = { kind: 'hidden' }
const UNKNOWN: ExitReveal = { kind: 'unknown' }

/**
 * 출구 하나를 보는 사람에게 어디까지 알릴지 정한다(region-map-exploration 스펙 §3.3). 출구 너머를 클라이언트로
 * 보내는 곳은 모두 이 함수를 거친다.
 */
export function revealExit(
  exit: Pick<ExitEdge, 'flags' | 'targetRoomId'>,
  viewer: ExitViewer,
): ExitReveal {
  if (isExitHidden(exit.flags, viewer.seesInvisible)) return HIDDEN
  const room = viewer.knownRoom(exit.targetRoomId)
  return room === undefined ? UNKNOWN : { kind: 'known', room }
}
