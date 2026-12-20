// 계정 명령 결과·설정 목록 이벤트의 로그 한 행 문구를 만드는 순수 함수(account-environment-commands 스펙 D13).
// describeEvent.ts가 800줄 상한에 가까워 describeBankEvent 선례대로 이 모듈로 뺐다. describeEvent는 위임만 한다.
//
// character:options(설정 목록)는 오라클(command5.c flag_list()) 머리·수신 거부 세 줄·도망수치 줄·패거리귀환 줄을
// 원본 순서대로 개행으로 이은 문자열 하나로 쓴다 — 머리 `현재 설정 상태:` 다음 `  이야기듣기: `·`  잡담듣기  : `·
// `  환호듣기  : `(c5:852-854)·`  도망수치  : `·`  패거리귀환: ` 줄이다. 수신 거부 세 줄은 듣는 중(true)이면
// `" 설정 "`, 거부 중이면 `"미설정"`이다. 도망수치 값은 원문 `%-6d`대로 `padEnd(6)`, 꺼짐(null)은 `미설정`이다.
// 패거리귀환은 원문 `" 설정 "`/`"미설정"`(앞뒤 공백 포함)이다. 미이식 11줄과 꼬리 도움말 줄은 내지 않는다(D10).
// 이벤트 하나를 여러 행으로 쪼개지 않고, 개행·정렬 공백은 EventLog가 이 행에만 pre-wrap으로 보존한다(D13).
// character:optionCleared(해제 결과)는 오라클(command5.c clear()) 문구를 쓴다 — 도망수치 `도망수치 설정이
// 해제되었습니다.`, 패거리귀환 `광장으로 귀환합니다.`(c5:1057-1060), 수동공격 `이제부터 자동으로 공격합니다.`(c5:1049-1052),
// 이야기듣기거부 `이제부터 개인적인 이야기를 듣습니다.`(c5:1045-1048), 잡담듣기거부 `이제부터 잡담을 듣습니다.`(c5:993-996).
// character:optionSet(설정 결과)는 오라클(command5.c set()) 문구다 — 패거리귀환 c5:943-949, 수동공격 c5:962-965.
// session:farewell은 command1.c:473-476 `안녕히 가십시요!`(꼬리 빈 줄은 뺀다), character:saved는 command8.c:748
// `저장하였습니다.`다. 문구는 키별 Record 맵에서 고른다 — 설정 키 enum이 늘면 맵 누락이 컴파일 오류가 된다.
import type { ServerEvent } from 'shared/protocol'

type CharacterOptionsEvent = Extract<ServerEvent, { type: 'character:options' }>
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

// 켜짐/꺼짐 줄 값 — 원문 서식 " 설정 "/"미설정". 수신 거부 줄은 듣는 중(거부 플래그 꺼짐)이 " 설정 "이다.
function onOffMark(on: boolean): string {
  return on ? ' 설정 ' : '미설정'
}

// 원문 `%-6d` — 6칸 왼쪽 정렬. 줄 사이 개행과 정렬 공백은 EventLog의 pre-wrap이 보존한다(D13).
function describeCharacterOptions(event: CharacterOptionsEvent): string {
  const wimpy = event.wimpy === null ? '미설정' : String(event.wimpy).padEnd(6)
  return [
    '현재 설정 상태:',
    `  이야기듣기: ${onOffMark(event.tells)}`,
    `  잡담듣기  : ${onOffMark(event.broadcast)}`,
    `  환호듣기  : ${onOffMark(event.cheer)}`,
    `  도망수치  : ${wimpy}`,
    `  패거리귀환: ${onOffMark(event.familyRecall)}`,
  ].join('\n')
}

/** 계정 명령 결과·설정 목록 이벤트의 표시 문자열. 이 모듈이 맡지 않는 이벤트는 undefined다. */
export function describeAccountEvent(event: ServerEvent): string | undefined {
  if (event.type === 'character:options') return describeCharacterOptions(event)
  if (event.type === 'character:optionCleared') return OPTION_CLEARED_TEXT[event.option]
  if (event.type === 'character:optionSet') return OPTION_SET_TEXT[event.option][event.outcome]
  if (event.type === 'session:farewell') return '안녕히 가십시요!'
  if (event.type === 'character:saved') return '저장하였습니다.'
  return undefined
}
