import { describe, it, expect } from 'vitest'
import { BANK_LANE_MAX_QUEUED } from '../../bank/bankLane.js'
import { assembleFingerDeps } from '../fingerDeps.js'
import { fakeFingerStore, fingerCommand, setupFinger } from './finger.testutil.js'
import { CHAR_ID, ruleError, settle } from './mail.testutil.js'

/**
 * 사용자정보 핸들러의 레인·오류(user-finger-lookup 스펙 §3.5 1·3단계, D16). 판정 표는 `finger.test.ts`가 맡는다.
 */

const internalError = {
  type: 'error',
  code: 'internal',
  message: '사용자 정보를 처리할 수 없습니다',
  correlationId: 'm1',
}

describe('createFingerHandler — 레인', () => {
  it(`진행 1 + 대기 ${BANK_LANE_MAX_QUEUED}이 차면 다음 조회는 포트 문구를 동기로 돌려준다`, async () => {
    const h = setupFinger()
    for (let i = 0; i < 1 + BANK_LANE_MAX_QUEUED; i += 1) {
      expect(h.run(fingerCommand('kim'))).toBeUndefined()
    }

    expect(h.run(fingerCommand('kim', 'full'))).toEqual(
      ruleError('사용자 정보를 찾고 있습니다. 잠시 후 다시 하세요.', 'full'),
    )
    // 빈 이름은 레인에 넣지 않으므로 포화와 무관하게 원문으로 거부된다.
    expect(h.run(fingerCommand('', 'empty'))).toEqual(
      ruleError('누구의 정보를 보고 싶으세요?', 'empty'),
    )
    await settle()

    expect(h.store.findProfileByName).toHaveBeenCalledTimes(1 + BANK_LANE_MAX_QUEUED)
    expect(h.sent()).toHaveLength(1 + BANK_LANE_MAX_QUEUED)
  })

  it('차례가 왔을 때 관찰자 라이브가 빠졌으면 조회하지도 보내지도 않는다', async () => {
    const h = setupFinger()
    let release = (): void => undefined
    h.deps.lane.submit(CHAR_ID, () => new Promise<void>((resolve) => (release = resolve)))

    expect(h.run(fingerCommand('kim'))).toBeUndefined()
    h.registry.remove(CHAR_ID)
    release()
    await settle()

    expect(h.store.findProfileByName).not.toHaveBeenCalled()
    expect(h.sent()).toEqual([])
    expect(h.logger.error).not.toHaveBeenCalled()
  })

  it('묶음마다 레인 인스턴스가 따로다', () => {
    const h = setupFinger()
    const castDeps = { ...h.deps }

    expect(assembleFingerDeps(castDeps, fakeFingerStore())?.lane).not.toBe(h.deps.lane)
    expect(assembleFingerDeps(castDeps, undefined)).toBeUndefined()
  })
})

describe('createFingerHandler — 오류', () => {
  it.each(['kim', ''])(
    '라이브 미등록이면 이름 "%s"에 error{internal}을 동기로 돌려준다',
    async (name) => {
      const h = setupFinger({ live: false })

      expect(h.run(fingerCommand(name))).toEqual(internalError)
      await settle()

      expect(h.store.findProfileByName).not.toHaveBeenCalled()
      expect(h.sent()).toEqual([])
    },
  )

  it.each([
    { method: 'findProfileByName', how: 'reject' },
    { method: 'findProfileByName', how: 'throw' },
    { method: 'latestMailAt', how: 'reject' },
    { method: 'latestMailAt', how: 'throw' },
  ] as const)(
    '저장소 $method $how은 조회 이름 없이 기록하고 error{internal}로 답한다',
    async ({ method, how }) => {
      const h = setupFinger()
      const err = new Error('저장소 끊김')
      h.store[method].mockImplementationOnce((): Promise<never> => {
        if (how === 'throw') throw err
        return Promise.reject(err)
      })

      h.run(fingerCommand('kim'))
      await settle()

      expect(h.sent()).toEqual([internalError])
      // 키 집합까지 고정한다 — 조회 이름(name)이 로그에 실리지 않는다.
      expect(h.logger.error).toHaveBeenCalledExactlyOnceWith(
        { err, characterId: CHAR_ID, type: 'finger:lookup' },
        expect.not.stringMatching(/kim/i),
      )

      h.run(fingerCommand('kim'))
      await settle()
      expect(h.sent().at(-1)).toMatchObject({ type: 'finger:result' })
    },
  )

  it('송신이 던지면 저장소 오류로 답하지 않고 레인이 행위자 id만 기록한다', async () => {
    const h = setupFinger()
    const err = new Error('송신 실패')
    h.sendToCharacter.mockImplementationOnce(() => {
      throw err
    })

    h.run(fingerCommand('kim'))
    await settle()

    expect(h.sent()).toMatchObject([{ type: 'finger:result' }])
    expect(h.logger.error).toHaveBeenCalledExactlyOnceWith(
      { err, characterId: CHAR_ID },
      expect.not.stringMatching(/kim/i),
    )
  })
})
