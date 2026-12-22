import { VOTE_TEXT, type Character, type RoomNode, type ServerEvent } from 'shared'
import type { VoteAgenda, VoteStore } from '../repo/voteRepository.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import { judgeAgenda, judgeCast, judgeVoteGate } from './voteRules.js'

/**
 * 투표 열기·확정 흐름(vote-booth-ballot 스펙 §3.5.2·§3.5.3의 레인 차례, 원본 command11.c:184-388).
 *
 * 결과는 돌려주기만 하고 송신은 핸들러가 한다. 저장소 오류는 잡지 않고 그대로 전파한다(로그·`internal`
 * 응답은 핸들러 몫). 서버는 대화 상태를 갖지 않는다(D14).
 */

/** 흐름의 결과 — 본인에게 보낼 이벤트 또는 거부 문구. */
export type VoteOutcome =
  | { readonly kind: 'done'; readonly event: ServerEvent }
  | { readonly kind: 'rejected'; readonly message: string }

/** 흐름이 읽는 라이브 레지스트리·방 리졸버와 저장소. */
export interface VoteServiceDeps {
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get'>
  readonly resolveRoomById: (roomId: number) => RoomNode | undefined
  readonly store: VoteStore
}

function rejected(reason: keyof typeof VOTE_TEXT): VoteOutcome {
  return { kind: 'rejected', message: VOTE_TEXT[reason] }
}

/** 나이·투표소 게이트(:197-205)의 거부 문구. 통과하면 `undefined`다. */
export function voteGateMessage(
  deps: Pick<VoteServiceDeps, 'resolveRoomById'>,
  character: Character,
): string | undefined {
  const reason = judgeVoteGate(character, deps.resolveRoomById(character.currentRoom)?.flags)
  return reason === null ? undefined : VOTE_TEXT[reason]
}

/** 진행 중인 안건이 있으면 `run`을 돌리고, 없거나 마감이면 원문으로 거부한다(:207-218). */
async function withOpenAgenda(
  store: VoteStore,
  run: (agenda: VoteAgenda) => Promise<VoteOutcome>,
): Promise<VoteOutcome> {
  const agenda = await store.readAgenda()
  const refusal = judgeAgenda(agenda)
  // `judgeAgenda(null)`은 늘 거부라 뒤 조건은 타입 좁히기일 뿐이다.
  if (refusal !== null || agenda === null) return rejected(refusal ?? 'noAgenda')
  return run(agenda)
}

/**
 * 현재 안건의 문항과 이미 투표했는지를 돌려준다(:207-218·:266-296). 지난 revision의 투표는 투표하지 않은
 * 것으로 본다(D10). 라이브가 없으면(세션 종료) `undefined`다.
 */
export async function openVote(
  { liveRegistry, store }: VoteServiceDeps,
  characterId: string,
): Promise<VoteOutcome | undefined> {
  if (liveRegistry.get(characterId) === undefined) return undefined

  return withOpenAgenda(store, async ({ revision, questions }) => {
    const ballot = await store.readBallot(characterId)
    const alreadyVoted = ballot?.revision === revision
    return {
      kind: 'done',
      event: { type: 'vote:composing', revision, questions: [...questions], alreadyVoted },
    }
  })
}

/**
 * 선택을 확정한다(:374-387). 나이·투표소는 핸들러가 레인에 넣기 전에 다시 봤고(D16), 여기서는 안건 → 개정
 * 번호·선택 길이를 확인한 뒤에만 쓴다. 기존 투표는 새 투표가 통째로 덮는다(D15).
 *
 * 안건을 읽은 뒤 쓰기 전에 교체되면 옛 revision 투표로 남아 집계에서 빠진다 — 다시 열면 투표하지 않은 것으로 보인다(D10).
 */
export async function castVote(
  { liveRegistry, store }: VoteServiceDeps,
  characterId: string,
  cast: { readonly revision: number; readonly choices: string },
): Promise<VoteOutcome | undefined> {
  if (liveRegistry.get(characterId) === undefined) return undefined

  return withOpenAgenda(store, async (agenda) => {
    const mismatch = judgeCast(agenda, cast.revision, cast.choices)
    if (mismatch !== null) return rejected(mismatch)

    await store.writeBallot(characterId, cast.revision, cast.choices)
    return { kind: 'done', event: { type: 'vote:recorded' } }
  })
}
