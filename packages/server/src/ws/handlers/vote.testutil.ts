import { expect, vi, type Mock } from 'vitest'
import { serverEventSchema, type Character, type ClientCommand, type ServerEvent } from 'shared'
import type { VoteAgenda, VoteBallot, VoteStore } from '../../repo/voteRepository.js'
import { makeCharacter } from '../../world/characterFixtures.testutil.js'
import {
  createLiveCharacterRegistry,
  type LiveCharacterRegistry,
} from '../../world/liveCharacterRegistry.js'
import { makeRoom, roomFlags } from '../../world/roomFixtures.testutil.js'
import { RELECT } from '../../world/roomFlags.js'
import { assembleVoteDeps, type VoteHandlerDeps } from '../voteDeps.js'
import { CHAR_ID, actor } from './mail.testutil.js'
import { createVoteCastHandler, createVoteOpenHandler } from './vote.js'

/**
 * 투표 핸들러 테스트 공용 하네스(test-only) — 실 라이브 레지스트리·실 직렬 레인·가짜 송신기·logger.
 * 묶음은 프로덕션 `assembleVoteDeps`로 만든다.
 */

const BOOTH_ROOM = 1999
export const PLAIN_ROOM = 1
/** 21세가 되는 누적 초. */
export const ADULT_SECONDS = 3 * 86_400

/** 안건 교체(`replaceAgenda`)와 삭제까지 스파이로 두어, 투표 흐름이 부르지 않음을 관찰한다. */
export interface FakeVoteStore extends VoteStore {
  readonly readAgenda: Mock<VoteStore['readAgenda']>
  readonly readBallot: Mock<VoteStore['readBallot']>
  readonly writeBallot: Mock<VoteStore['writeBallot']>
  readonly replaceAgenda: Mock<(questions: readonly string[]) => void>
  readonly removeAgenda: Mock<() => void>
  readonly ballots: Map<string, VoteBallot>
}

export function fakeVoteStore(initial: VoteAgenda | null = null): FakeVoteStore {
  let agenda = initial
  const ballots = new Map<string, VoteBallot>()
  return {
    ballots,
    readAgenda: vi.fn<VoteStore['readAgenda']>(() => Promise.resolve(agenda)),
    readBallot: vi.fn<VoteStore['readBallot']>((id) => Promise.resolve(ballots.get(id) ?? null)),
    writeBallot: vi.fn<VoteStore['writeBallot']>((id, revision, choices) => {
      ballots.set(id, { revision, choices, castAt: new Date(0) })
      return Promise.resolve()
    }),
    replaceAgenda: vi.fn((questions: readonly string[]) => {
      agenda = { revision: (agenda?.revision ?? 0) + 1, open: true, questions }
    }),
    removeAgenda: vi.fn(() => {
      agenda = null
    }),
  }
}

export interface VoteSetupOptions {
  /** 행위자의 덮어쓸 필드. 기본은 투표소에 있는 class 0, 21세다. */
  readonly character?: Partial<Character>
  /** 라이브 등록 여부. 기본 true. */
  readonly live?: boolean
  /** 현재 안건. 기본은 revision 2, 3문항, 진행 중이다. */
  readonly agenda?: VoteAgenda | null
  /** 행위자의 기존 투표. */
  readonly ballot?: Pick<VoteBallot, 'revision' | 'choices'>
}

export const AGENDA: VoteAgenda = {
  revision: 2,
  open: true,
  questions: ['첫째 a) 예  b) 아니오', '둘째', '셋째'],
}

export interface VoteHarness {
  readonly deps: VoteHandlerDeps
  readonly registry: LiveCharacterRegistry
  readonly store: FakeVoteStore
  readonly sendToCharacter: Mock<VoteHandlerDeps['sendToCharacter']>
  readonly logger: { readonly error: Mock }
  /** 라이브 캐릭터를 덮어쓴 필드로 다시 등록한다(방 이동·나이 변경). */
  readonly updateLive: (overrides: Partial<Character>) => void
  readonly open: (id?: string) => unknown
  readonly cast: (choices: string, revision?: number, id?: string) => unknown
  /** 본인에게 보낸 이벤트(스키마 검증 포함). 다른 캐릭터에게 간 송신이 있으면 실패한다. */
  readonly sent: () => ServerEvent[]
}

export function voteOpen(id = 'm1'): ClientCommand {
  return { type: 'vote:open', id }
}

export function voteCast(choices: string, revision = 2, id = 'm1'): ClientCommand {
  return { type: 'vote:cast', revision, choices, id }
}

export function setupVote(options: VoteSetupOptions = {}): VoteHarness {
  const registry = createLiveCharacterRegistry()
  let character = makeCharacter({
    _id: CHAR_ID,
    class: 0,
    playedSeconds: ADULT_SECONDS,
    currentRoom: BOOTH_ROOM,
    ...options.character,
  })
  const register = (): void => registry.register({ character, inventory: [] })
  if (options.live !== false) register()

  const rooms = new Map([
    [BOOTH_ROOM, makeRoom({ roomId: BOOTH_ROOM, flags: roomFlags(RELECT) })],
    [PLAIN_ROOM, makeRoom({ roomId: PLAIN_ROOM })],
  ])
  const store = fakeVoteStore(options.agenda === undefined ? AGENDA : options.agenda)
  if (options.ballot !== undefined) {
    store.ballots.set(CHAR_ID, { ...options.ballot, castAt: new Date(0) })
  }
  const logger = { error: vi.fn() }
  const sendToCharacter = vi.fn<VoteHandlerDeps['sendToCharacter']>()
  const deps = assembleVoteDeps({ liveRegistry: registry, sendToCharacter, logger }, store, (id) =>
    rooms.get(id),
  )
  if (deps === undefined) throw new Error('저장소를 줬는데 묶음이 없다')
  const openHandler = createVoteOpenHandler(deps)
  const castHandler = createVoteCastHandler(deps)
  return {
    deps,
    registry,
    store,
    sendToCharacter,
    logger,
    updateLive: (overrides) => {
      character = { ...character, ...overrides }
      register()
    },
    open: (id) => openHandler(voteOpen(id), actor),
    cast: (choices, revision, id) => castHandler(voteCast(choices, revision, id), actor),
    sent: () =>
      sendToCharacter.mock.calls.map(([id, event]) => {
        expect(id).toBe(CHAR_ID)
        expect(serverEventSchema.safeParse(event).success).toBe(true)
        return event
      }),
  }
}
