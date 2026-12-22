/**
 * 추종·그룹 원문 문구(follow-group-commands 스펙 §3.4, iconv -f euc-kr). 앞뒤 줄바꿈만 버리고,
 * 원문의 띄어쓰기 차이(`따라 다니지`/`따라다니지`, `속해 있지`/`속해있지`)는 그대로 둔다(D8).
 *
 * 거부 문구는 서버가, 결과·통지 문구는 클라이언트가 이 표에서 가져온다(단일 출처).
 * 인자 이름: `n`은 원본 `%s`(이름), `m`은 `%M`(호출자가 `이름님` 또는 `누군가`로 만든 표시 이름),
 * `p`는 대명사(`그`/`그녀`)다.
 */
export const GROUP_TEXT = {
  // command4.c:643
  followNoArgs: '누구를 따라 가시고 싶으세요?',
  // command4.c:653
  followNotHere: '그런 사람은 여기 없습니다.',
  // command4.c:658
  followSelf: '자기자신을 따라 갈순 없습니다.',
  // command4.c:663-664
  alreadyFollowingYou: (p: string) => `이미 ${p}는 당신을 따라다니고 있습니다.`,
  // command4.c:685
  stoppedFollowing: (n: string) => `당신은 ${n}님을 그만 따라 다니기로 하였습니다.`,
  // command4.c:709
  nowFollowing: (n: string) => `당신은 이제부터 ${n}님을 따라다닙니다.`,
  // command4.c:687
  followerSwitched: (m: string) => `${m}은 이제 당신을 따라다니지 않습니다.`,
  // command4.c:711
  followStarted: (m: string) => `${m}이 이제부터 당신을 따라다닙니다.`,
  // command4.c:713 — a가 b를 따른다
  followObserved: (a: string, b: string) => `${a}이 이제부터 ${b}을 따라다닙니다.`,
  // command4.c:741
  loseNotFollowing: '당신은 누구를 따라다니고 있지 않습니다.',
  // command4.c:761
  quitFollowing: (m: string) => `당신은 ${m}을 그만 따라다니기로 하였습니다.`,
  // command4.c:763
  followerQuit: (m: string) => `${m}은 이제 당신을 따라 다니지 않습니다.`,
  // command4.c:774 (:779 같은 문구)
  loseNotFollower: '그 사람은 당신을 따라다니고 있지 않습니다.',
  // command4.c:799
  expelledFollower: (m: string) => `당신은 ${m}이 당신을 못따라 오도록 하였습니다.`,
  // command4.c:801
  expelled: (m: string) => `${m}이 당신이 못따라 오도록 하였습니다.`,
  // command4.c:841 (:862 같은 문구)
  groupNone: '당신은 그룹에 속해 있지 않습니다.',
  // command4.c:846
  groupHeader: '그룹원:',
  // command4.c:847
  groupLeaderTag: '(대장)',
  // command10.c:267 (:299 같은 문구)
  gtalkNone: '당신은 그룹에 속해있지 않습니다.',
  // command10.c:274
  gtalkEmpty: '그룹원들에게 무슨말을 하시려구요?',
  // command10.c:278
  gtalkSilenced: '입이 막혀 말이 나오질 않습니다.',
  // command10.c:290 (:308 같은 문구)
  gtalkSaid: (m: string, t: string) => `${m}이 그룹원들에게 "${t}"라고 말합니다.`,
  // command10.c:287
  refusingMember: (n: string) => `${n}는 이야기 듣기 거부 상태입니다.`,
  // command10.c:305
  refusingLeader: (n: string) => `${n}님은 이야기 듣기 거부 상태입니다.`,
  // player.c:286
  leaderLeft: (n: string) => `당신은 ${n}님을 그만 따라다닙니다.`,
  // player.c:312
  followerLeft: (n: string) => `${n}님이 당신을 그만 따라다닙니다.`,
} as const
