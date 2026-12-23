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

/**
 * 두 명령이 나눠 쓰는 레인 차례의 앞단(vote-revision-continuity 스펙 §3.2). 안건을 읽은 뒤 라이브를 다시
 * 찾아 나이·투표소(:197-205) → 안건 없음·마감(:207-218) 순서로 보고, 통과하면 `run`을 부른다. 핸들러가
 * 레인에 넣기 전에 본 자격은 줄을 서거나 안건을 읽는 동안 바뀔 수 있다. 라이브가 없으면(세션 종료)
 * `undefined`다.
 *
 * 판정부터 `run` 호출까지 `await`를 두지 않는다 — 그 사이에 방이 바뀌지 않는다.
 */
async function withOpenAgenda(
  deps: VoteServiceDeps,
  characterId: string,
  run: (agenda: VoteAgenda) => Promise<VoteOutcome>,
): Promise<VoteOutcome | undefined> {
  if (deps.liveRegistry.get(characterId) === undefined) return undefined
  const agenda = await deps.store.readAgenda()

  const live = deps.liveRegistry.get(characterId)
  if (live === undefined) return undefined
  const gateMessage = voteGateMessage(deps, live.character)
  if (gateMessage !== undefined) return { kind: 'rejected', message: gateMessage }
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
  deps: VoteServiceDeps,
  characterId: string,
): Promise<VoteOutcome | undefined> {
  return withOpenAgenda(deps, characterId, async ({ revision, questions }) => {
    const ballot = await deps.store.readBallot(characterId)
    const alreadyVoted = ballot?.revision === revision
    return {
      kind: 'done',
      event: { type: 'vote:composing', revision, questions: [...questions], alreadyVoted },
    }
  })
}

/**
 * 선택을 확정한다(:374-387). 나이·투표소 → 안건 → 개정 번호·선택 길이를 확인한 뒤에만 쓰고, 그 판정과
 * `writeBallot` 호출 사이에 `await`를 두지 않는다. 기존 투표는 새 투표가 통째로 덮는다(D15).
 *
 * 안건을 읽은 뒤 쓰기 전에 교체되면 옛 revision 투표로 남아 집계에서 빠진다 — 다시 열면 투표하지 않은 것으로 보인다(D10).
 */
export async function castVote(
  deps: VoteServiceDeps,
  characterId: string,
  cast: { readonly revision: number; readonly choices: string },
): Promise<VoteOutcome | undefined> {
  return withOpenAgenda(deps, characterId, async (agenda) => {
    const mismatch = judgeCast(agenda, cast.revision, cast.choices)
    if (mismatch !== null) return rejected(mismatch)

    await deps.store.writeBallot(characterId, cast.revision, cast.choices)
    return { kind: 'done', event: { type: 'vote:recorded' } }
  })
}
