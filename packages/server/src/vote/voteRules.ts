import { VOTING_AGE, ageFromPlayedSeconds, type Character, type RoomNode } from 'shared'
import { INVINCIBLE } from '../combat/constants.js'
import type { VoteAgenda } from '../repo/voteRepository.js'
import { hasFlag } from '../world/door.js'
import { RELECT } from '../world/roomFlags.js'

/**
 * 투표 순수 판정(vote-booth-ballot 스펙 §3.5.1, 원본 `command11.c:184-249`).
 *
 * 돌려주는 거부 값은 `VOTE_TEXT`의 키다. 직업 제한 주석 블록(:224-241)은 원본에서 도달하지 않아 옮기지 않는다(D22).
 */

type VoteGateRejection = 'tooYoung' | 'notBooth'
type AgendaRejection = 'noAgenda' | 'closed'

/**
 * 나이(:197-201) → 투표소(:202-205) 순서로 본다. 무적 이상은 나이를 보지 않지만 투표소는 본다(D7).
 * 방을 찾지 못하면(`undefined`) 투표소가 아니다(D24).
 */
export function judgeVoteGate(
  character: Pick<Character, 'class' | 'playedSeconds'>,
  roomFlags: RoomNode['flags'] | undefined,
): VoteGateRejection | null {
  if (ageFromPlayedSeconds(character.playedSeconds) < VOTING_AGE && character.class < INVINCIBLE) {
    return 'tooYoung'
  }
  return roomFlags === undefined || !hasFlag(roomFlags, RELECT) ? 'notBooth' : null
}

/** 안건 없음(:207-212) → 마감(:214-218, D11). */
export function judgeAgenda(agenda: VoteAgenda | null): AgendaRejection | null {
  if (agenda === null) return 'noAgenda'
  return agenda.open ? null : 'closed'
}

/** 열기 때 본 안건과 지금 안건이 같은지 — 개정 번호나 문항 수가 다르면 거부한다(D10). */
export function judgeCast(
  agenda: VoteAgenda,
  revision: number,
  choices: string,
): 'agendaChanged' | null {
  return agenda.revision !== revision || choices.length !== agenda.questions.length
    ? 'agendaChanged'
    : null
}
