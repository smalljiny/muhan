// 추종·그룹 이벤트의 로그 문구를 만드는 순수 함수(follow-group-commands 스펙 §3.9). describeEvent는 위임만 한다.
// 원문은 legacy/muhan/src/command4.c·command10.c·player.c이고 문구는 shared `GROUP_TEXT`가 단일 출처다.
// - 원본이 `%M`으로 찍는 이름은 `이름님`, 가려져 null이면 `누군가`다. 이름 뒤 조사는
//   shared의 GROUP_TEXT가 받침으로 고른다(`누군가가`).
// - group:followed — 옛 대장을 떠난 문장 뒤에 새 대장을 따르는 문장을 줄을 바꿔 잇는다(원문의 `\n`, command4.c:685).
// - group:members — 머리 줄 뒤에 대장 줄, 그룹원 줄이 온다. 원문 `  %14s  체력:%4d 도력:%4d`
//   (command4.c:847·853)의 이름 칸은 바이트 폭 오른쪽 맞춤이고, 넘쳐도 자르지 않는다.
import {
  GROUP_TEXT,
  type GroupMemberView,
  type GroupNotice,
  type ServerEvent,
} from 'shared/protocol'

import { padLegacyStart } from './legacyPad'

type GroupFollowedEvent = Extract<ServerEvent, { type: 'group:followed' }>
type GroupMembersEvent = Extract<ServerEvent, { type: 'group:members' }>

const HIDDEN_NAME = '누군가'
const NAME_WIDTH = 14
const VITAL_WIDTH = 4

/** 원본 `%M` — 이름에 `님`을 붙이고, 가려졌으면 `누군가`다. */
function displayName(name: string | null): string {
  return name === null ? HIDDEN_NAME : `${name}님`
}

function describeFollowed({ previousLeader, leader }: GroupFollowedEvent): string {
  const sentences: string[] = []
  if (previousLeader !== null) sentences.push(GROUP_TEXT.stoppedFollowing(previousLeader))
  if (leader !== null) sentences.push(GROUP_TEXT.nowFollowing(leader))
  return sentences.join('\n')
}

/** 목록 한 줄. 투명 표시 `(*)`는 이름과 `님` 사이에 온다. */
function memberLine({ name, invisible, hp, mp }: GroupMemberView): string {
  const label = displayName(name !== null && invisible ? `${name}(*)` : name)
  const hpText = String(hp).padStart(VITAL_WIDTH)
  const mpText = String(mp).padStart(VITAL_WIDTH)
  return `  ${padLegacyStart(label, NAME_WIDTH)}  체력:${hpText} 도력:${mpText}`
}

function describeMembers({ leader, members }: GroupMembersEvent): string {
  const leaderLine = `${memberLine(leader)} ${GROUP_TEXT.groupLeaderTag}`
  return [GROUP_TEXT.groupHeader, leaderLine, ...members.map(memberLine)].join('\n')
}

function describeNotice(notice: GroupNotice): string {
  switch (notice.kind) {
    case 'followStarted':
    case 'followerSwitched':
    case 'followerQuit':
    case 'expelled':
      return GROUP_TEXT[notice.kind](displayName(notice.name))
    case 'followObserved':
      return GROUP_TEXT.followObserved(displayName(notice.follower), displayName(notice.leader))
    // 원본이 `%s`로 찍는 이름이라 가리지 않는다.
    case 'leaderLeft':
    case 'followerLeft':
      return GROUP_TEXT[notice.kind](notice.name)
    case 'refusing':
      return notice.leader
        ? GROUP_TEXT.refusingLeader(notice.name)
        : GROUP_TEXT.refusingMember(notice.name)
  }
}

/** 추종·그룹 이벤트면 표시 문구를, 아니면 undefined를 돌려준다. */
export function describeGroupEvent(event: ServerEvent): string | undefined {
  switch (event.type) {
    case 'group:followed':
      return describeFollowed(event)
    case 'group:lost':
      return event.role === 'leader'
        ? GROUP_TEXT.quitFollowing(displayName(event.name))
        : GROUP_TEXT.expelledFollower(displayName(event.name))
    case 'group:members':
      return describeMembers(event)
    case 'group:said':
      return GROUP_TEXT.gtalkSaid(displayName(event.speakerName), event.text)
    case 'group:notice':
      return describeNotice(event.notice)
    default:
      return undefined
  }
}
