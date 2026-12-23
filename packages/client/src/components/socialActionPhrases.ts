// 감정표현 35갈래 시점별 문구(social-actions-and-world-notices 스펙 D7·§3.4). action.c:106-274의 원문 전사 데이터다.
//
// 원문 문자열을 그대로 옮기고(앞뒤 줄바꿈 포함 — 버리기는 describeSocialEvent가 한다), 서식 지정자만 토큰으로 바꿨다.
// - `{행이}`: 행위자 `%M이`. 조사까지 토큰 하나로 둔다(계획 "스펙과 다르게 정한 점" 8).
// - `{대}`: 대상 `%M`. 뒤에 붙은 `에게`는 원문 그대로 둔다.
// - `{j}`: 대상 조사 `%j`. `josa`가 `object`("3")면 을/를, `with`("2")면 과/와. 원문이 `%M을`·`%M를`로 고정한
//   떨어·해·하품도 대상 이름의 받침으로 고르려고 이 토큰을 쓴다.
// - `{s}`: 부사 `%s`. 사용자 부사가 없으면 `defaultModifier`(원본 OUT 매크로의 마지막 인자)를 넣는다.
// 원문 결함(아니·하이파이브 관찰자 부사 누락, 설레 대상 문구, 띄어쓰기 차이)도 그대로 둔다(OQ5).

import type { SocialActionGroup } from 'shared/protocol'

export type PhraseLines = {
  readonly actor: string
  readonly observer: string
  readonly defaultModifier: string
}

export type TargetedPhraseLines = PhraseLines & {
  readonly target: string
  readonly josa?: 'object' | 'with'
}

export type Phrase = {
  readonly targeted?: TargetedPhraseLines
  readonly untargeted: PhraseLines
}

/** 문구의 `josa`가 가리키는 조사 쌍. */
export const TARGET_JOSA = { object: '을/를', with: '과/와' } as const

// prettier-ignore
export const SOCIAL_ACTION_PHRASES: Readonly<Record<SocialActionGroup, Phrase>> = Object.freeze({
  // action.c:106-108
  감정표현: {
    untargeted: { actor: "당신은 '감정표현 도움'이라 치는게 좋을겁니다.", observer: '\n{행이} 감정표현을 연구합니다.', defaultModifier: '' },
  },
  // action.c:109-113
  보아: {
    targeted: { actor: '당신은 {대}{j} {s}봅니다.', target: '\n{행이} 당신을 {s}봅니다.', observer: '\n{행이} {대}{j} {s}봅니다.', defaultModifier: '', josa: 'object' },
    untargeted: { actor: '당신은 {s}봅니다.', observer: '\n{행이} {s}봅니다.', defaultModifier: '' },
  },
  // action.c:114-118
  노려봐: {
    targeted: { actor: '당신은 {대}{j} {s}노려 봅니다.', target: '\n{행이} 당신을 {s}노려 봅니다.', observer: '\n{행이} {대}{j} {s}노려 봅니다.', defaultModifier: '뱁새눈을 하고 ', josa: 'object' },
    untargeted: { actor: '당신은 {s}노려 봅니다.', observer: '\n{행이} {s}노려 봅니다.', defaultModifier: '허공을 뚫어져라 ' },
  },
  // action.c:119-123
  끄덕: {
    targeted: { actor: '당신은 {대}에게 {s}고개를 끄덕거립니다.', target: '\n{행이} 당신에게 {s}고개를 끄덕거립니다.', observer: '\n{행이} {대}에게 {s}고개를 끄덕거립니다.', defaultModifier: '' },
    untargeted: { actor: '당신은 {s}고개를 끄덕거립니다.', observer: '\n{행이} {s}고개를 끄덕거립니다.', defaultModifier: '' },
  },
  // action.c:124-128
  아니: {
    targeted: { actor: '당신은 {대}에게 {s}고개를 가로 젓습니다.', target: '\n{행이} 당신에게 {s}고개를 가로젓습니다.', observer: '\n{행이} {대}에게 고개를 가로젓습니다.', defaultModifier: '' },
    untargeted: { actor: '당신은 {s}고개를 가로젓습니다.', observer: '\n{행이} {s}고개를 가로젓습니다.', defaultModifier: '' },
  },
  // action.c:129-133
  감: {
    targeted: { actor: '당신은 {대}에게 {s}감사해 합니다.', target: '\n{행이} 당신에게 {s}감사해 합니다.', observer: '\n{행이} {대}에게 {s}감사해 합니다.', defaultModifier: '진심으로 ' },
    untargeted: { actor: '당신은 {s}감사해 합니다.', observer: '\n{행이} {s}감사해 합니다.', defaultModifier: '진심으로 ' },
  },
  // action.c:134-138
  미소: {
    targeted: { actor: '당신은 {대}에게 {s}미소를 보냅니다.', target: '\n{행이} 당신에게 {s}미소를 짓습니다.', observer: '\n{행이} {대}에게 {s}미소를 짓습니다.', defaultModifier: '' },
    untargeted: { actor: '당신은 {s}미소를 짓습니다.', observer: '\n{행이} {s}미소를 짓습니다.', defaultModifier: '밝은 ' },
  },
  // action.c:139-143
  떨어: {
    targeted: { actor: '당신은 {대}{j} 보고 {s}벌벌 떱니다.', target: '\n{행이} 당신을 보고 {s}벌벌 떱니다.', observer: '\n{행이} {대}{j} 보고 {s}벌벌 떱니다.', defaultModifier: '무서워서 ', josa: 'object' },
    untargeted: { actor: '당신은 {s}벌벌 떱니다.', observer: '\n{행이} {s}벌벌 떱니다.', defaultModifier: '무서워서 ' },
  },
  // action.c:144-148
  해: {
    targeted: { actor: '당신은 {대}{j} {s}합니다.', target: '\n{행이} 당신을 {s}합니다.', observer: '\n{행이} {대}{j} {s}합니다.', defaultModifier: '보며 심심해 ', josa: 'object' },
    untargeted: { actor: '당신은 {s}합니다.', observer: '\n{행이} {s}합니다.', defaultModifier: '심심해 ' },
  },
  // action.c:149-153
  하품: {
    targeted: { actor: '당신은 {대}{j} 보고 {s}하품을 합니다. 아함~', target: '\n{행이} 당신을 보고 {s}하품을 합니다. 아함~', observer: '\n{행이} {대}{j} 보고 {s}하품을 합니다. 아함~', defaultModifier: '', josa: 'object' },
    untargeted: { actor: '당신은 {s}하품을 합니다.', observer: '\n{행이} {s}하품을 합니다.', defaultModifier: '자지러지게 ' },
  },
  // action.c:154-158
  청혼: {
    targeted: { actor: '당신은 {대}에게 {s}청혼을 합니다.', target: '\n{행이} 당신에게 {s}청혼을 합니다.', observer: '\n{행이} {대}에게 {s}청혼을 합니다.', defaultModifier: '' },
    untargeted: { actor: '당신은 {s}청혼을 합니다.', observer: '\n{행이} {s}청혼을 합니다.', defaultModifier: '혼자서 ' },
  },
  // action.c:159-163
  웃어: {
    targeted: { actor: '당신은 {대}{j} 보며 {s}웃습니다.', target: '\n{행이} 당신을 보며 {s}웃습니다.', observer: '{행이} {대}{j} 보며 {s}웃습니다.', defaultModifier: '생긋 ', josa: 'object' },
    untargeted: { actor: '당신은 {s}웃습니다.', observer: '\n{행이} {s}웃습니다.', defaultModifier: '생긋 ' },
  },
  // action.c:164-168
  미안: {
    targeted: { actor: '당신은 {대}에게 {s}미안해 합니다.', target: '\n{행이} 당신에게 {s}미안해 합니다.', observer: '\n{행이} {대}에게 {s}미안해 합니다.', defaultModifier: '' },
    untargeted: { actor: '당신은 {s}미안해 합니다.', observer: '\n{행이} {s}미안해 합니다.', defaultModifier: '' },
  },
  // action.c:169-173
  악수: {
    targeted: { actor: '당신은 {대}{j} {s}악수를 합니다.', target: '\n{행이} 당신과 {s}악수를 합니다.', observer: '\n{행이} {대}{j} {s}악수를 합니다.', defaultModifier: '', josa: 'with' },
    untargeted: { actor: '당신은 손을 내밀어 {s}악수를 청합니다.', observer: '\n{행이} 손을 내밀어 {s}악수를 청합니다.', defaultModifier: '' },
  },
  // action.c:174-178
  하이파이브: {
    targeted: { actor: '당신은 {대}{j} {s}하이파이브를 합니다.', target: '\n{행이} 당신과 {s}하이파이브를 합니다.', observer: '\n{행이} {대}{j} 하이파이브를 합니다.', defaultModifier: '손을 높이들어 ', josa: 'with' },
    untargeted: { actor: '당신은 손을 들어 허공에다 {s}휘젓습니다.', observer: '\n{행이} 손을 들어 허공에다 {s}휘젓습니다.', defaultModifier: '' },
  },
  // action.c:179-183
  박수: {
    targeted: { actor: '당신은 {대}에게 {s}박수를 칩니다. 짝짝~', target: '\n{행이} 당신에게 {s}박수를 칩니다. 짝짝~', observer: '\n{행이} {대}에게 {s}박수를 칩니다. 짝짝~', defaultModifier: '' },
    untargeted: { actor: '당신은 {s}박수를 칩니다. 짝짝~', observer: '\n{행이} {s}박수를 칩니다. 짝짝~', defaultModifier: '' },
  },
  // action.c:184-188
  흡연: {
    targeted: { actor: '당신은 {대}에게 {s}담배를 권합니다.', target: '\n{행이} 당신에게 {s}담배를 권합니다.', observer: '\n{행이} {대}에게 {s}담배를 권합니다.', defaultModifier: '' },
    untargeted: { actor: '당신은 담배를 {s}피웁니다. 푸우~~~~', observer: '\n{행이} 담배를 {s}피웁니다. 푸우~~', defaultModifier: '뻐금뻐금 ' },
  },
  // action.c:189-193
  절: {
    targeted: { actor: '당신은 {대}에게 {s}절을 합니다.', target: '\n{행이} 당신에게 {s}절을 합니다.', observer: '\n{행이} {대}에게 {s}절을 합니다.', defaultModifier: '공손히 ' },
    untargeted: { actor: '당신은 {s}절을 합니다.', observer: '\n{행이} {s}절을 합니다.', defaultModifier: '공손히 ' },
  },
  // action.c:194-198
  찔러: {
    targeted: { actor: '당신은 {대}{j} {s}찌릅니다.', target: '\n{행이} 당신을 {s}찌릅니다.', observer: '\n{행이} {대}{j} {s}찌릅니다.', defaultModifier: '쿡쿡 ', josa: 'object' },
    untargeted: { actor: '당신은 손을 올려 허공을 {s}찌릅니다.', observer: '\n{행이} 손을 올려 허공을 {s}찌릅니다.', defaultModifier: '쿡쿡 ' },
  },
  // action.c:199-203
  춤: {
    targeted: { actor: "당신은 {대}{j} {s}춤을 춥니다. '대구.부산.찍고~광주.턴!'", target: "\n{행이} 당신과 {s}춤을 춥니다. '대구.부산.찍고~광주.턴!'", observer: "\n{행이} {대}{j} {s}춤을 춥니다. '대구.부산.찍고~광주.턴!'", defaultModifier: '신나게 ', josa: 'with' },
    untargeted: { actor: "당신은 {s}춤을 춥니다. '대구.부산.찍고~광주.턴!'", observer: "\n{행이} {s}춤을 춥니다. '대구.부산.찍고~광주.턴!'", defaultModifier: '혼자서 ' },
  },
  // action.c:204-208
  노래: {
    targeted: { actor: '당신은 {대}{j} 위해 {s}노래를 부릅니다.', target: '\n{행이} 당신을 위해 {s}노래를 부릅니다.\n', observer: '\n{행이} {대}{j} 위해 {s}노래를 부릅니다.\n', defaultModifier: '즐겁게 ', josa: 'object' },
    untargeted: { actor: '당신은 {s}노래를 부릅니다.', observer: '\n{행이} {s}노래를 부릅니다.\n', defaultModifier: '즐겁게 ' },
  },
  // action.c:209-213
  울어: {
    targeted: { actor: '당신은 {대}에게 {s}눈물을 보입니다.', target: '\n{행이} 당신에게 {s}눈물을 보입니다.', observer: '\n{행이} {대}에게 {s}눈물을 보입니다.', defaultModifier: '' },
    untargeted: { actor: '당신은 {s}웁니다. 아앙~', observer: '\n{행이} {s}웁니다. 아앙~', defaultModifier: '슬프게 ' },
  },
  // action.c:214-218
  달래: {
    targeted: { actor: '당신은 {대}{j} {s}달래 줍니다.', target: '\n{행이} 당신을 {s}달래 줍니다.', observer: '\n{행이} {대}{j} {s}달래 줍니다.', defaultModifier: '', josa: 'object' },
    untargeted: { actor: '당신은 {s}달래 줍니다.', observer: '\n{행이} {s}달래 줍니다.', defaultModifier: '자신을 ' },
  },
  // action.c:219-223
  당황: {
    targeted: { actor: '당신은 {대}{j} 보고 {s}당황해 합니다.', target: '\n{행이} 당신을 보고 {s}당황해합니다.', observer: '\n{행이} {대}{j} 보고 {s}당황해 합니다.', defaultModifier: '', josa: 'object' },
    untargeted: { actor: '당신은 {s}당황해 합니다.', observer: '\n{행이} {s}당황해 합니다.', defaultModifier: '' },
  },
  // action.c:224-228
  윙크: {
    targeted: { actor: '당신은 {대}에게 {s}윙크를 합니다.', target: '\n{행이} 당신에게 {s}윙크를 합니다.', observer: '\n{행이} {대}에게 {s}윙크를 합니다.', defaultModifier: '' },
    untargeted: { actor: '당신은 {s}윙크를 합니다.', observer: '\n{행이} {s}윙크를 합니다.', defaultModifier: '' },
  },
  // action.c:229-233
  뽀뽀: {
    targeted: { actor: '당신은 {대}에게 {s}뽀뽀를 합니다.', target: '\n{행이} 당신에게 {s}뽀뽀를 합니다.', observer: '\n{행이} {대}에게 {s}뽀뽀를 합니다.', defaultModifier: '' },
    untargeted: { actor: '당신은 {s}뽀뽀를 합니다.', observer: '\n{행이} {s}뽀뽀를 합니다.', defaultModifier: '자기 손바닥에다 ' },
  },
  // action.c:234-238
  바이: {
    targeted: { actor: '당신은 {대}에게 {s}작별인사를 합니다.', target: '\n{행이} 당신에게 {s}작별인사를 합니다.', observer: '\n{행이} {대}에게 {s}작별인사를 합니다.', defaultModifier: '' },
    untargeted: { actor: '당신은 {s}작별인사를 합니다.', observer: '\n{행이} {s}작별인사를 합니다.', defaultModifier: '' },
  },
  // action.c:239-243
  안녕: {
    targeted: { actor: '당신은 {대}에게 {s}인사를 합니다. "안녕하세요~"', target: '\n{행이} 당신에게 {s}인사를 합니다. "안녕하세요~"', observer: '\n{행이} {대}에게 {s}인사를 합니다. "안녕하세요~"', defaultModifier: '' },
    untargeted: { actor: '당신은 {s}인사를 합니다. "안녕하세요~"', observer: '\n{행이} {s}인사를 합니다. "안녕하세요~"', defaultModifier: '' },
  },
  // action.c:244-248
  설레: {
    targeted: { actor: '당신은 {대}{j} 보고 {s}마음이 설레입니다.', target: '\n{행이} 당신을 보고 {s}당황해합니다.', observer: '\n{행이} {대}{j} 보고 {s}마음이 설레입니다.', defaultModifier: '', josa: 'object' },
    untargeted: { actor: '당신은 {s}마음이 설레입니다.', observer: '\n{행이} {s}마음이 설레입니다.', defaultModifier: '' },
  },
  // action.c:249-253
  놀려: {
    targeted: { actor: '당신은 {대}{j} {s}놀립니다. 메롱메롱~~', target: '\n{행이} 당신을 {s}놀립니다. 메롱메롱~~', observer: '\n{행이} {대}{j} 보고 {s}놀립니다. 메롱메롱~~', defaultModifier: '약오르게 ', josa: 'object' },
    untargeted: { actor: '당신은 {s}놀립니다. 메롱메롱~~', observer: '\n{행이} {s}놀립니다. 메롱메롱~~', defaultModifier: '약오르게 ' },
  },
  // action.c:254-256
  생각: {
    untargeted: { actor: '당신은 {s}생각합니다.', observer: '\n{행이} {s}생각합니다.', defaultModifier: '조심스럽게 ' },
  },
  // action.c:257-259
  부끄러: {
    untargeted: { actor: '당신은 {s}부끄러워 합니다.', observer: '\n{행이} {s}부끄러워 합니다.', defaultModifier: '얼굴이 빨개져 ' },
  },
  // action.c:260-264
  구걸: {
    targeted: { actor: '당신은 {대}에게 {s}구걸합니다. "한푼줍쇼~~"', target: '\n{행이} 당신에게 {s}구걸합니다. "한푼줍쇼~~"', observer: '\n{행이} {대}에게 {s}구걸합니다. "한푼줍쇼~~"', defaultModifier: '' },
    untargeted: { actor: '당신은 바닥에 엎드려 {s}구걸합니다. "한푼줍쇼~~"', observer: '\n{행이} 바닥에 엎드려 {s}구걸합니다. "한푼줍쇼~~"', defaultModifier: '' },
  },
  // action.c:265-269
  구박: {
    targeted: { actor: '당신은 {대}{j} {s}구박합니다.', target: '\n{행이} 당신을 {s}구박합니다.', observer: '\n{행이} {대}{j} {s}구박합니다.', defaultModifier: '마구 ', josa: 'object' },
    untargeted: { actor: '당신은 스스로를 {s}구박합니다.', observer: '\n{행이} 스스로를 {s}구박합니다.', defaultModifier: '마구 ' },
  },
  // action.c:270-274
  안아: {
    targeted: { actor: '당신은 {대}{j} {s}껴안습니다.', target: '\n{행이} 당신을 {s}껴안습니다.', observer: '\n{행이} {대}{j} {s}껴안습니다.', defaultModifier: '꼭 ', josa: 'object' },
    untargeted: { actor: '당신은 {s}껴안으려 애를 씁니다.', observer: '\n{행이} {s}껴안으려 애를 쓰고 있습니다.', defaultModifier: '허공을 ' },
  },
})
