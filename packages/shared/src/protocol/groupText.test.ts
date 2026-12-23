import { describe, it, expect } from 'vitest'
import { GROUP_TEXT } from './groupText.js'

/**
 * 추종·그룹 원문 문구 표(follow-group-commands 스펙 §3.4). 기대값은 원본(iconv -f euc-kr)을 그대로 적는다 —
 * `따라 다니지`/`따라다니지`, `속해 있지`/`속해있지` 같은 띄어쓰기 차이도 원문이다(D8).
 * 이름 뒤 조사만 원문의 고정 조사 대신 받침으로 고른 값이다.
 */

const FIXED: readonly [source: string, key: string, actual: string, expected: string][] = [
  ['command4.c:643', 'followNoArgs', GROUP_TEXT.followNoArgs, '누구를 따라 가시고 싶으세요?'],
  ['command4.c:653', 'followNotHere', GROUP_TEXT.followNotHere, '그런 사람은 여기 없습니다.'],
  ['command4.c:658', 'followSelf', GROUP_TEXT.followSelf, '자기자신을 따라 갈순 없습니다.'],
  [
    'command4.c:741',
    'loseNotFollowing',
    GROUP_TEXT.loseNotFollowing,
    '당신은 누구를 따라다니고 있지 않습니다.',
  ],
  [
    'command4.c:774',
    'loseNotFollower',
    GROUP_TEXT.loseNotFollower,
    '그 사람은 당신을 따라다니고 있지 않습니다.',
  ],
  ['command4.c:841', 'groupNone', GROUP_TEXT.groupNone, '당신은 그룹에 속해 있지 않습니다.'],
  ['command4.c:846', 'groupHeader', GROUP_TEXT.groupHeader, '그룹원:'],
  ['command4.c:847', 'groupLeaderTag', GROUP_TEXT.groupLeaderTag, '(대장)'],
  ['command10.c:267', 'gtalkNone', GROUP_TEXT.gtalkNone, '당신은 그룹에 속해있지 않습니다.'],
  ['command10.c:274', 'gtalkEmpty', GROUP_TEXT.gtalkEmpty, '그룹원들에게 무슨말을 하시려구요?'],
  ['command10.c:278', 'gtalkSilenced', GROUP_TEXT.gtalkSilenced, '입이 막혀 말이 나오질 않습니다.'],
]

/** 이름 문구 — `가람`(받침 있음)과 `누군가`(받침 없음)로 채운 문장. */
const BY_NAME: readonly [
  source: string,
  key: string,
  format: (name: string) => string,
  withFinal: string,
  withoutFinal: string,
][] = [
  [
    'command4.c:685',
    'stoppedFollowing',
    GROUP_TEXT.stoppedFollowing,
    '당신은 가람님을 그만 따라 다니기로 하였습니다.',
    '당신은 누군가님을 그만 따라 다니기로 하였습니다.',
  ],
  [
    'command4.c:709',
    'nowFollowing',
    GROUP_TEXT.nowFollowing,
    '당신은 이제부터 가람님을 따라다닙니다.',
    '당신은 이제부터 누군가님을 따라다닙니다.',
  ],
  [
    'command4.c:687',
    'followerSwitched',
    GROUP_TEXT.followerSwitched,
    '가람은 이제 당신을 따라다니지 않습니다.',
    '누군가는 이제 당신을 따라다니지 않습니다.',
  ],
  [
    'command4.c:711',
    'followStarted',
    GROUP_TEXT.followStarted,
    '가람이 이제부터 당신을 따라다닙니다.',
    '누군가가 이제부터 당신을 따라다닙니다.',
  ],
  [
    'command4.c:761',
    'quitFollowing',
    GROUP_TEXT.quitFollowing,
    '당신은 가람을 그만 따라다니기로 하였습니다.',
    '당신은 누군가를 그만 따라다니기로 하였습니다.',
  ],
  [
    'command4.c:763',
    'followerQuit',
    GROUP_TEXT.followerQuit,
    '가람은 이제 당신을 따라 다니지 않습니다.',
    '누군가는 이제 당신을 따라 다니지 않습니다.',
  ],
  [
    'command4.c:799',
    'expelledFollower',
    GROUP_TEXT.expelledFollower,
    '당신은 가람이 당신을 못따라 오도록 하였습니다.',
    '당신은 누군가가 당신을 못따라 오도록 하였습니다.',
  ],
  [
    'command4.c:801',
    'expelled',
    GROUP_TEXT.expelled,
    '가람이 당신이 못따라 오도록 하였습니다.',
    '누군가가 당신이 못따라 오도록 하였습니다.',
  ],
  [
    'command10.c:287',
    'refusingMember',
    GROUP_TEXT.refusingMember,
    '가람은 이야기 듣기 거부 상태입니다.',
    '누군가는 이야기 듣기 거부 상태입니다.',
  ],
  [
    'command10.c:305',
    'refusingLeader',
    GROUP_TEXT.refusingLeader,
    '가람님은 이야기 듣기 거부 상태입니다.',
    '누군가님은 이야기 듣기 거부 상태입니다.',
  ],
  [
    'player.c:286',
    'leaderLeft',
    GROUP_TEXT.leaderLeft,
    '당신은 가람님을 그만 따라다닙니다.',
    '당신은 누군가님을 그만 따라다닙니다.',
  ],
  [
    'player.c:312',
    'followerLeft',
    GROUP_TEXT.followerLeft,
    '가람님이 당신을 그만 따라다닙니다.',
    '누군가님이 당신을 그만 따라다닙니다.',
  ],
]

describe('GROUP_TEXT', () => {
  it('스펙 표의 키만 정확히 갖는다', () => {
    const covered = [...FIXED, ...BY_NAME].map(([, key]) => key)
    expect(Object.keys(GROUP_TEXT).sort()).toEqual(
      [...covered, 'alreadyFollowingYou', 'followObserved', 'gtalkSaid'].sort(),
    )
  })

  it.each(FIXED)('// %s %s 고정 문구가 원문과 같다', (_source, _key, actual, expected) => {
    expect(actual).toBe(expected)
  })

  it.each(BY_NAME)(
    '// %s %s 이름 문구의 조사가 이름에 맞는다',
    (_source, _key, format, withFinal, withoutFinal) => {
      expect(format('가람')).toBe(withFinal)
      expect(format('누군가')).toBe(withoutFinal)
    },
  )

  it.each([
    ['그', '이미 그는 당신을 따라다니고 있습니다.'],
    ['그녀', '이미 그녀는 당신을 따라다니고 있습니다.'],
  ])('// command4.c:663 alreadyFollowingYou는 대명사를 넣는다: %s', (pronoun, expected) => {
    expect(GROUP_TEXT.alreadyFollowingYou(pronoun)).toBe(expected)
  })

  it('// command4.c:713 followObserved는 따르는 사람과 대장을 순서대로 넣는다', () => {
    expect(GROUP_TEXT.followObserved('가람', '누군가')).toBe(
      '가람이 이제부터 누군가를 따라다닙니다.',
    )
    expect(GROUP_TEXT.followObserved('누군가', '가람')).toBe(
      '누군가가 이제부터 가람을 따라다닙니다.',
    )
  })

  it('// command10.c:290 gtalkSaid는 화자와 본문을 넣고 본문을 해석하지 않는다', () => {
    expect(GROUP_TEXT.gtalkSaid('가람님', '모여')).toBe(
      '가람님이 그룹원들에게 "모여"라고 말합니다.',
    )
    expect(GROUP_TEXT.gtalkSaid('누군가', '$& %s')).toBe(
      '누군가가 그룹원들에게 "$& %s"라고 말합니다.',
    )
  })
})
