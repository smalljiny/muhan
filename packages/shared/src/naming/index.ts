/**
 * 이름 비교·조사 배럴 — 브라우저 번들용 하위 경로(`shared/naming`). Node 전용 모듈을 끌어오지 않는다.
 *
 * 루트 `shared`는 Node 전용 loadWorldFile까지 내보내므로 클라이언트는 이 경로로 compareEucKr와
 * withJosa를 쓴다.
 */
export { compareEucKr, eucKrKey } from './eucKrCollation.js'
export { josaFor, withJosa, type JosaPair } from './josa.js'
