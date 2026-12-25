// 입력란 핵심 동사 해석(command-line-core-verbs G2) — 공격(command5.c:36-87 attack)·주문(magic1.c:23-115 cast)·
// 배워/연마(magic1.c:259-342 study)를 버튼 경로와 같은 와이어 명령(combat:attack·progress:cast·progress:study)으로
// 보낸다. 토크나이저가 마지막 단어를 동사로 보므로 실제 입력은 `<대상>[ 서수] <동사>`(SOV)다. 동사 값
// (verbValue, 원본 val[0])은 어느 동사도 읽지 않는다.
// - 공격·연마: 첫 인자(str[1]·val[1])만 이름 지목으로 싣고 둘째 이후 인자는 버린다(D4·D6).
// - 주문: 첫 인자 = 주문 이름(32자로 자르고 서수 val[1]은 버린다), 둘째 인자 = 대상(str[2]·val[2]), 셋째 이후
//   버림. 대상이 없으면 대상 필드 없이 보낸다 — `나에게 주문` 추천과 같은 프레임이다(D5, magic1.c:894).
// - 숨어·숨겨: 인자가 없으면(원본 num == 1, command5.c:765) 자기 은신 world:hide이고, 있으면 첫 인자(str[1]·
//   val[1])만 이름 지목으로 싣는 방 바닥 물건 숨기기 world:hideItem이다(:799-832, hide-room-object 스펙 §3.5).
//
// 로컬 거부는 둘뿐이다(D9) — 와이어가 받지 못하는 형태만 원문으로 끝낸다.
// - 필수 인자 없음(원본 `cmnd->num < 2`) — 공격 대상·주문 이름·연마 대상.
// - 서수가 와이어 범위 1~99 밖 — 원본 find_crt·find_obj가 대상을 찾지 못해 내는 지목 실패 문구로 대신한다.
//   주문 대상 문구는 클라이언트가 주문 종류를 모르므로 공격 주문 문구를 쓴다(interpretItemUseCommand 선례).
// 대상·주문 이름 해석, 실명·벙어리·대기·클래스·전투 여부는 전부 서버가 판정한다. 알려진 차이: 원본은 공격에서
// class 0(command5.c:50)·대기(:54)를, 물건 숨기기에서 대기(:756)를, 주문에서 실명·벙어리(magic1.c:37-48)·주문 이름
// 판정(:49-70)을 인자·대상 판정보다 먼저 보므로, 그 상태의 사용자에게 원본은 다른 문구를 낸다.
// 물건 숨기기의 서수 거부는 보내지 않으므로 원본과 달리 숨기 대기(:761-763)를 쓰지 않는다.
// 서수 0도 원본은 거부하지 않고 첫 대상으로 찾기도 하지만(연마 magic1.c:282-293) 와이어 범위 밖이라 거부한다.
//
// 지목 방식(D10): 입력란은 이름+서수(target·ordinal)로, 버튼은 개체 id(instanceId·characterId)로 지목한다. 같은
// 와이어 타입·서버 핸들러를 타고, 이름 지목은 원본처럼 같은 방 사람도 대상으로 잡는다(PvP 게이트는 서버).
//
// 인자 없는 동사(G3, D7): 수련(command7.c:529)·도망(command7.c:19)·잠력격발(command9.c:202)·소지품
// (command2.c:1193)은 원본 함수가 cmnd 인자를 읽지 않으므로 인자를 버리고 버튼과 같은 명령을 보낸다.
// 로컬 거부는 없다.
// 직업전환(command7.c:1111)도 cmnd 인자를 읽지 않아 progress:classChangeOpen을 보낸다(확인은 composer).

import { toArgNameForm, truncateTarget } from './argForms.js'
import type { ParsedCommandLine } from './tokenizeCommandLine.js'
import { command, reject, type CommandLineInterpretation } from './types.js'

/** 이 모듈이 맡는 오라클 함수 이름(oracleVerbTable handler 값). */
export type CoreVerbHandler =
  'attack' | 'cast' | 'study' | 'train' | 'flee' | 'hide' | 'up_dmg' | 'inventory' | 'change_class'

/** 클라이언트에서 끝나는 거부의 원문(앞뒤 `\n`만 뺀다). */
export const CORE_VERB_LOCAL_REJECT = {
  // command5.c:60
  attackMissingTarget: '누구를 공격하시려구요?',
  // command5.c:80
  attackNotFound: '그런건 여기 없습니다.',
  // magic1.c:34
  castMissingSpell: '어떤 주술을 펼치실겁니까?',
  // magic1.c:1036
  castTargetNotFound: '그런 것은 여기에 존재하지 않습니다.',
  // magic1.c:269
  studyMissingTarget: '무엇을 연마하실려고요?',
  // magic1.c:296
  studyNotCarried: '그런 것을 소지하고 있지 않습니다.',
  // command5.c:803
  hideItemNotFound: '그런것은 여기 없어요.',
} as const

/** 공격: `<대상>[ 서수] 공격` → combat:attack. */
function interpretAttack(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [first] = parsed.args
  if (first === undefined) return reject(CORE_VERB_LOCAL_REJECT.attackMissingTarget)
  const target = toArgNameForm(first)
  if (target === null) return reject(CORE_VERB_LOCAL_REJECT.attackNotFound)
  return command({ type: 'combat:attack', ...target })
}

/** 주문: `<주문>[ <대상>[ 서수]] 주문` → progress:cast. */
function interpretCast(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [first, second] = parsed.args
  if (first === undefined) return reject(CORE_VERB_LOCAL_REJECT.castMissingSpell)
  const spell = truncateTarget(first.word)
  if (second === undefined) return command({ type: 'progress:cast', spell })
  const target = toArgNameForm(second)
  if (target === null) return reject(CORE_VERB_LOCAL_REJECT.castTargetNotFound)
  return command({ type: 'progress:cast', spell, ...target })
}

/** 배워·연마: `<비법서>[ 서수] 연마` → progress:study. */
function interpretStudy(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [first] = parsed.args
  if (first === undefined) return reject(CORE_VERB_LOCAL_REJECT.studyMissingTarget)
  const target = toArgNameForm(first)
  if (target === null) return reject(CORE_VERB_LOCAL_REJECT.studyNotCarried)
  return command({ type: 'progress:study', ...target })
}

/** 숨어·숨겨: 인자가 없으면 world:hide, `<물건>[ 서수] 숨겨`면 world:hideItem. */
function interpretHide(parsed: ParsedCommandLine): CommandLineInterpretation {
  const [first] = parsed.args
  if (first === undefined) return command({ type: 'world:hide' })
  const target = toArgNameForm(first)
  if (target === null) return reject(CORE_VERB_LOCAL_REJECT.hideItemNotFound)
  return command({ type: 'world:hideItem', ...target })
}

/** 핵심 동사 인자를 와이어 명령 또는 원문 거부 문구로 푼다. 던지지 않는다. */
export function interpretCoreVerbCommand(
  handler: CoreVerbHandler,
  parsed: ParsedCommandLine,
): CommandLineInterpretation {
  switch (handler) {
    case 'attack':
      return interpretAttack(parsed)
    case 'cast':
      return interpretCast(parsed)
    case 'study':
      return interpretStudy(parsed)
    case 'train':
      return command({ type: 'progress:train' })
    case 'change_class':
      return command({ type: 'progress:classChangeOpen' })
    case 'flee':
      return command({ type: 'combat:flee' })
    case 'hide':
      return interpretHide(parsed)
    case 'up_dmg':
      return command({ type: 'combat:upDmg' })
    case 'inventory':
      return command({ type: 'inventory:list' })
  }
}
