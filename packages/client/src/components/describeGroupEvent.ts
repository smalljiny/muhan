// 추종·그룹 이벤트의 로그 문구를 만드는 순수 함수(follow-group-commands 스펙 §3.9). describeEvent는 위임만 한다.
// 원문은 legacy/muhan/src/command4.c·command10.c·player.c이고 문구는 shared `GROUP_TEXT`가 단일 출처다.
// - 원본이 `%M`으로 찍는 이름은 `이름님`, 가려져 null이면 `누군가`다. 이름 뒤 조사는
//   shared의 GROUP_TEXT가 받침으로 고른다(`누군가가`).
// - group:followed — 옛 대장을 떠난 문장 뒤에 새 대장을 따르는 문장을 줄을 바꿔 잇는다(원문의 `\n`, command4.c:685).
// - group:members — 표로 그리므로 줄을 남기지 않는다(null). 표의 글은 peopleTable이 만든다.
import { GROUP_TEXT, type GroupNotice, type ServerEvent } from 'shared/protocol'

type GroupFollowedEvent = Extract<ServerEvent, { type: 'group:followed' }>

const HIDDEN_NAME = '누군가'

/** 원본 `%M` — 이름에 `님`을 붙이고, 가려졌으면 `누군가`다. */
export function groupDisplayName(name: string | null): string {
  return name === null ? HIDDEN_NAME : `${name}님`
}

function describeFollowed({ previousLeader, leader }: GroupFollowedEvent): string {
  const sentences: string[] = []
  if (previousLeader !== null) sentences.push(GROUP_TEXT.stoppedFollowing(previousLeader))
  if (leader !== null) sentences.push(GROUP_TEXT.nowFollowing(leader))
  return sentences.join('\n')
}

function describeNotice(notice: GroupNotice): string {
  switch (notice.kind) {
    case 'followStarted':
    case 'followerSwitched':
    case 'followerQuit':
    case 'expelled':
      return GROUP_TEXT[notice.kind](groupDisplayName(notice.name))
    case 'followObserved':
      return GROUP_TEXT.followObserved(
        groupDisplayName(notice.follower),
        groupDisplayName(notice.leader),
      )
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

/** 추종·그룹 이벤트면 표시 문구를, 줄을 남기지 않는 이벤트면 null을, 그 밖이면 undefined를 돌려준다. */
export function describeGroupEvent(event: ServerEvent): string | null | undefined {
  switch (event.type) {
    case 'group:followed':
      return describeFollowed(event)
    case 'group:lost':
      return event.role === 'leader'
        ? GROUP_TEXT.quitFollowing(groupDisplayName(event.name))
        : GROUP_TEXT.expelledFollower(groupDisplayName(event.name))
    case 'group:members':
      return null
    case 'group:said':
      return GROUP_TEXT.gtalkSaid(groupDisplayName(event.speakerName), event.text)
    case 'group:notice':
      return describeNotice(event.notice)
    default:
      return undefined
  }
}
