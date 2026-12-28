// 들어가기, 만들기, 삭제의 답을 가리는 규칙 — 순수 데이터 모듈.
import type { ServerEvent } from 'shared/protocol'

const REPLY_TYPES: ReadonlySet<ServerEvent['type']> = new Set([
  'session:characterList',
  'session:nameRejected',
  'session:entered',
  'session:resumed',
  'error',
])

/** 들어가기, 만들기, 삭제의 답이 되는 이벤트인지. */
export const isSessionReply = ({ type }: ServerEvent): boolean => REPLY_TYPES.has(type)
