import { describe, it, expect } from 'vitest'
import { BANK_LANE_MAX_QUEUED } from '../../bank/bankLane.js'
import { assembleVoteDeps } from '../voteDeps.js'
import { CHAR_ID, actor, ruleError, settle } from './mail.testutil.js'
import { createVoteCastHandler, createVoteOpenHandler } from './vote.js'
import { fakeVoteStore, setupVote, voteCast, voteOpen, type VoteHarness } from './vote.testutil.js'

/** 투표 핸들러의 레인·오류(vote-booth-ballot 스펙 §3.5·§3.11 T20~T22, D17). 판정 표는 `vote.test.ts`가 맡는다. */

const BUSY = '투표를 처리하고 있습니다. 잠시 후 다시 하세요.'
const internalError = {
  type: 'error',
  code: 'internal',
  message: '투표를 처리할 수 없습니다',
  correlationId: 'm1',
}

const COMMANDS = [
  { type: 'vote:open', run: (h: VoteHarness) => h.open() },
  { type: 'vote:cast', run: (h: VoteHarness) => h.cast('ABG') },
] as const

/** 행위자 레인을 막아 두고 놓아주는 함수를 돌려준다. */
function blockLane(h: VoteHarness): () => void {
  let release = (): void => undefined
  h.deps.lane.submit(CHAR_ID, () => new Promise<void>((resolve) => (release = resolve)))
  return () => release()
}

describe('투표 핸들러 — 레인', () => {
  it('T20 열기·확정이 한 레인을 나눠 쓰고 6번째 명령은 포트 문구로 거부한다', async () => {
    const h = setupVote()
    for (let i = 0; i < 1 + BANK_LANE_MAX_QUEUED; i += 1) {
      expect(i % 2 === 0 ? h.open() : h.cast('ABG')).toBeUndefined()
    }

    expect(h.open('full')).toEqual(ruleError(BUSY, 'full'))
    expect(h.cast('ABG', 2, 'full')).toEqual(ruleError(BUSY, 'full'))
    await settle()

    expect(h.sent().map((event) => event.type)).toEqual([
      'vote:composing',
      'vote:recorded',
      'vote:composing',
      'vote:recorded',
      'vote:composing',
    ])
  })

  it.each(COMMANDS)(
    'T22 $type 차례에 라이브가 없으면 저장소도 읽지 않고 보내지 않는다',
    async ({ run }) => {
      const h = setupVote()
      const release = blockLane(h)

      expect(run(h)).toBeUndefined()
      h.registry.remove(CHAR_ID)
      release()
      await settle()

      expect(h.store.readAgenda).not.toHaveBeenCalled()
      expect(h.store.writeBallot).not.toHaveBeenCalled()
      expect(h.sent()).toEqual([])
      expect(h.logger.error).not.toHaveBeenCalled()
    },
  )

  it('묶음마다 레인 인스턴스가 따로고 저장소가 없으면 묶음도 없다', () => {
    const { deps } = setupVote()

    const other = assembleVoteDeps(deps, fakeVoteStore(), deps.resolveRoomById)

    expect(other?.lane).not.toBe(deps.lane)
    expect(assembleVoteDeps(deps, undefined, deps.resolveRoomById)).toBeUndefined()
  })
})

describe('투표 핸들러 — 오류', () => {
  it.each(COMMANDS)(
    '$type 라이브 미등록이면 error{internal}을 동기로 돌려준다',
    async ({ run }) => {
      const h = setupVote({ live: false })

      expect(run(h)).toEqual(internalError)
      await settle()

      expect(h.store.readAgenda).not.toHaveBeenCalled()
      expect(h.sent()).toEqual([])
    },
  )

  it.each([
    { type: 'vote:open', method: 'readAgenda' },
    { type: 'vote:open', method: 'readBallot' },
    { type: 'vote:cast', method: 'readAgenda' },
    { type: 'vote:cast', method: 'writeBallot' },
  ] as const)(
    'T21 $type $method 실패는 투표 내용 없이 기록하고 error{internal}로 답한다',
    async ({ type, method }) => {
      const h = setupVote()
      const run = (): unknown => (type === 'vote:open' ? h.open() : h.cast('ABG'))
      const err = new Error('저장소 끊김')
      h.store[method].mockRejectedValueOnce(err)

      run()
      await settle()

      expect(h.sent()).toEqual([internalError])
      // 키 집합까지 고정한다 — 선택(choices)이 로그에 실리지 않는다.
      expect(h.logger.error).toHaveBeenCalledExactlyOnceWith(
        { err, characterId: CHAR_ID, type },
        expect.not.stringContaining('ABG'),
      )

      run()
      await settle()
      expect(h.sent().at(-1)?.type).toBe(type === 'vote:open' ? 'vote:composing' : 'vote:recorded')
    },
  )

  it('송신이 던지면 저장소 오류로 답하지 않고 레인이 행위자 id만 기록한다', async () => {
    const h = setupVote()
    const err = new Error('송신 실패')
    h.sendToCharacter.mockImplementationOnce(() => {
      throw err
    })

    h.cast('ABG')
    await settle()

    expect(h.sent()).toEqual([{ type: 'vote:recorded' }])
    expect(h.logger.error).toHaveBeenCalledExactlyOnceWith(
      { err, characterId: CHAR_ID },
      expect.not.stringContaining('ABG'),
    )
  })

  it('다른 타입의 명령은 처리하지 않는다', () => {
    const { deps } = setupVote()

    expect(createVoteOpenHandler(deps)(voteCast('ABG'), actor)).toBeUndefined()
    expect(createVoteCastHandler(deps)(voteOpen(), actor)).toBeUndefined()
    expect(deps.lane.isIdle(CHAR_ID)).toBe(true)
  })
})
