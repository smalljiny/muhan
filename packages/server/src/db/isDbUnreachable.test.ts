import { describe, it, expect } from 'vitest'
import {
  MongoNetworkError,
  MongoNetworkTimeoutError,
  MongoNotConnectedError,
  MongoServerError,
  MongoServerSelectionError,
  MongoTopologyClosedError,
  type TopologyDescription,
} from 'mongodb'
import { z } from 'zod'
import { DocumentNotFoundError } from '../repo/types.js'
import { isDbUnreachable } from './isDbUnreachable.js'

/** 실제 스키마 검증이 내는 ZodError를 얻는다. */
function makeZodError(): unknown {
  return z.string().safeParse(1).error
}

describe('isDbUnreachable', () => {
  it.each<[string, unknown]>([
    // 생성자가 둘째 인자의 error를 읽으므로 빈 객체라도 넘겨야 한다.
    ['MongoServerSelectionError', new MongoServerSelectionError('선택 실패', {} as unknown as TopologyDescription)],
    ['MongoNetworkError', new MongoNetworkError('연결 끊김')],
    ['MongoNetworkTimeoutError', new MongoNetworkTimeoutError('연결 시간 초과')],
    [
      'RetryableWriteError 라벨이 있는 MongoServerError',
      new MongoServerError({ message: '종료 중', code: 91, errorLabels: ['RetryableWriteError'] }),
    ],
  ])('%s는 DB에 닿지 못한 실패다', (_name, error) => {
    expect(isDbUnreachable(error)).toBe(true)
  })

  it.each<[string, unknown]>([
    ['라벨 없는 MongoServerError', new MongoServerError({ message: '중복 키', code: 11000 })],
    ['MongoNotConnectedError', new MongoNotConnectedError('닫힌 클라이언트')],
    ['MongoTopologyClosedError', new MongoTopologyClosedError('닫힌 토폴로지')],
    ['DocumentNotFoundError', new DocumentNotFoundError('characters', 'c1')],
    ['ZodError', makeZodError()],
    ['일반 Error', new Error('boom')],
    ['undefined', undefined],
    ['null', null],
    ['문자열', 'MongoNetworkError'],
    [
      'errorLabels를 흉내 낸 일반 객체',
      { errorLabels: ['RetryableWriteError'], hasErrorLabel: () => true },
    ],
  ])('%s는 DB에 닿지 못한 실패가 아니다', (_name, error) => {
    expect(isDbUnreachable(error)).toBe(false)
  })
})
