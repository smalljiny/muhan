/**
 * 경험치 표와 자격 규칙 배럴 — 브라우저 번들용 하위 경로(`shared/progression`). Node 전용 모듈을 끌어오지 않는다.
 *
 * 루트 `shared`는 Node 전용 loadWorldFile까지 내보내므로 클라이언트는 이 경로로 가져온다.
 */
export { canTrainHere, canUseUpDmg } from './eligibility.js'
export { neededExp } from './expCurve.js'
