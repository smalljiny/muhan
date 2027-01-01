/** 관리 명령의 서버 문구(essential-admin-commands 스펙 §3.3). */
export const ADMIN_MESSAGES = {
  /** 방송할 내용이 없을 때. 역할을 통과한 사람에게만 나간다. */
  broadcastEmpty: '무얼 방송합니까?',
  /** 포트 문구 — 계정을 읽지 못했을 때. 역할을 모르는 채 나가므로 관리 명령이라고 적지 않는다. */
  internal: '명령을 처리할 수 없습니다',
} as const

/** `*제한`의 거부 문구(스펙 §3.5의 표). */
export const RESTRICT_MESSAGES = {
  syntax: '문법: <사용자> [해제] *제한',
  notFound: '그런 사용자는 없습니다.',
  self: '자신은 제한할 수 없습니다.',
  outranked: '그 사용자는 제한할 수 없습니다.',
  already: '이미 제한된 사용자입니다.',
  notRestricted: '제한된 사용자가 아닙니다.',
} as const
