import { MongoError, MongoErrorLabel, MongoNetworkError, MongoServerSelectionError } from 'mongodb'

/**
 * 드라이버 오류가 "DB에 닿지 못했다"는 뜻인지 가려낸다. 참이면 DB가 돌아온 뒤 같은 쓰기를 다시 시도할 수 있다.
 *
 * - 서버 선택 실패와 네트워크 오류(시간 초과와 비워진 연결 풀의 오류는 `MongoNetworkError`의 하위 클래스다)
 * - `RetryableWriteError` 라벨이 있는 오류: mongod가 내려가는 중이거나 primary가 바뀌는 중이라 드라이버가
 *   한 번 다시 시도하고도 실패한 경우다
 *
 * `MongoNotConnectedError`·`MongoTopologyClosedError`는 우리가 클라이언트를 닫은 뒤의 오류다. 기다려도 다시
 * 붙지 않으므로 거짓이다.
 */
export function isDbUnreachable(error: unknown): boolean {
  if (error instanceof MongoServerSelectionError || error instanceof MongoNetworkError) return true
  return error instanceof MongoError && error.hasErrorLabel(MongoErrorLabel.RetryableWriteError)
}
