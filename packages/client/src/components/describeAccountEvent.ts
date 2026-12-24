// 계정 명령 결과 이벤트의 로그 한 행 문구를 만드는 순수 함수(account-environment-commands 스펙 D13).
// describeEvent.ts가 800줄 상한에 가까워 describeBankEvent 선례대로 이 모듈로 뺐다. describeEvent는 위임만 한다.
// character:options(설정 목록)는 로그가 표나 바뀐 것만 적은 줄로 그려 여기서 맡지 않는다(gameLogRows.ts).
// character:optionCleared(해제 결과)는 오라클(command5.c clear()) 문구를 쓴다 — 도망수치 `도망수치 설정이
// 해제되었습니다.`, 패거리귀환 `광장으로 귀환합니다.`(c5:1057-1060), 수동공격 `이제부터 자동으로 공격합니다.`(c5:1049-1052),
// 이야기듣기거부 `이제부터 개인적인 이야기를 듣습니다.`(c5:1045-1048), 잡담듣기거부 `이제부터 잡담을 듣습니다.`(c5:993-996).
// character:optionSet(설정 결과)는 오라클(command5.c set()) 문구다 — 패거리귀환 c5:943-949, 수동공격 c5:962-965.
// session:farewell은 command1.c:473-476 `안녕히 가십시요!`(꼬리 빈 줄은 뺀다), character:saved는 command8.c:748
// `저장하였습니다.`다. 문구는 키별 Record 맵에서 고른다 — 설정 키 enum이 늘면 맵 누락이 컴파일 오류가 된다.
import type { ServerEvent } from 'shared/protocol'

type ClearedOptionKey = Extract<ServerEvent, { type: 'character:optionCleared' }>['option']
type OptionSetEvent = Extract<ServerEvent, { type: 'character:optionSet' }>

type OptionSetOutcome = OptionSetEvent['outcome']
// option × outcome 표. 모든 키는 set 문구가 필수이고, notInFamily는 패거리귀환에만 있다 — manualAttack/notInFamily는
// 와이어 refine이 막는다. outcome enum이 늘면 familyRecall 행 누락이 컴파일 오류가 된다.
const OPTION_SET_TEXT: Readonly<
  Record<
    OptionSetEvent['option'],
    { readonly set: string } & Partial<Record<OptionSetOutcome, string>>
  > & {
    readonly familyRecall: Readonly<Record<OptionSetOutcome, string>>
  }
> = {
  familyRecall: {
    set: '패거리 존으로 귀환을 합니다.',
    notInFamily: '당신은 패거리에 가입되어 있지 않습니다.',
  },
  manualAttack: { set: '수동으로 공격합니다.' },
}

const OPTION_CLEARED_TEXT: Readonly<Record<ClearedOptionKey, string>> = {
  wimpy: '도망수치 설정이 해제되었습니다.',
  familyRecall: '광장으로 귀환합니다.',
  manualAttack: '이제부터 자동으로 공격합니다.',
  tells: '이제부터 개인적인 이야기를 듣습니다.',
  broadcast: '이제부터 잡담을 듣습니다.',
}

/** 계정 명령 결과 이벤트의 표시 문자열. 이 모듈이 맡지 않는 이벤트는 undefined다. */
export function describeAccountEvent(event: ServerEvent): string | undefined {
  if (event.type === 'character:optionCleared') return OPTION_CLEARED_TEXT[event.option]
  if (event.type === 'character:optionSet') return OPTION_SET_TEXT[event.option][event.outcome]
  if (event.type === 'session:farewell') return '안녕히 가십시요!'
  if (event.type === 'character:saved') return '저장하였습니다.'
  return undefined
}
