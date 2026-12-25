// 입력란 경유 인자 있는 핵심 동사 해석(command-line-core-verbs G2·D4·D5·D6·D9). 마지막 단어가 동사(SOV)이고,
// 공격·주문·배워/연마는 passthrough가 아니라 와이어 명령 또는 원문 로컬 거부로 풀린다. 로컬 거부는 필수 인자
// 없음·서수 1~99 밖뿐이고, 대상·주문 이름 해석은 서버가 한다. 표 행마다 원본 판정 위치를 적는다.
// 인자 없는 동사(수련·도망·잠력격발·소지품)도 다룬다. 인자를 버리고 로컬 거부가 없다. 숨어/숨겨는 인자가 없으면
// 자기 은신, 있으면 방 바닥 물건 숨기기(hide-room-object 스펙 §3.5)다.
import type { ClientCommand } from 'shared/protocol'
import { describe, expect, it } from 'vitest'

import { interpretCommandLine } from './interpretCommandLine.js'
import { resolveVerb } from './resolveVerb.js'

function commandOf(cmd: ClientCommand): { kind: 'command'; command: ClientCommand } {
  return { kind: 'command', command: cmd }
}

function rejectOf(message: string): { kind: 'reject'; message: string } {
  return { kind: 'reject', message }
}

type Row = ReturnType<typeof commandOf> | ReturnType<typeof rejectOf>

const NAME_32 = '가'.repeat(32)
const NAME_33 = '가'.repeat(33)
const EMOJI_16 = '😀'.repeat(16)
const HUGE = '100000000000000000000'

describe('공격(attack) 입력란 해석', () => {
  it.each<[string]>([['공격'], ['공'], ['쳐'], ['때려'], ['때']])(
    '동사 %j는 attack으로 풀린다',
    (verb) => {
      // global.c:285-288 — `때`는 첫 접두 일치로 `때려`
      expect(resolveVerb(verb)).toBe('attack')
    },
  )

  it.each<[string, Row]>([
    ['공격', rejectOf('누구를 공격하시려구요?')], // command5.c:60
    ['3 공격', rejectOf('누구를 공격하시려구요?')], // command5.c:60 (동사 값만 있음 — 인자 0개)
    ['쥐 공격', commandOf({ type: 'combat:attack', target: '쥐' })], // command5.c:71
    ['쥐 공', commandOf({ type: 'combat:attack', target: '쥐' })], // command5.c:71
    ['쥐 쳐', commandOf({ type: 'combat:attack', target: '쥐' })], // command5.c:71
    ['쥐 때려', commandOf({ type: 'combat:attack', target: '쥐' })], // command5.c:71
    ['쥐 때', commandOf({ type: 'combat:attack', target: '쥐' })], // command5.c:71
    ['쥐 1 공격', commandOf({ type: 'combat:attack', target: '쥐' })], // command5.c:72
    ['쥐 2 공격', commandOf({ type: 'combat:attack', target: '쥐', ordinal: 2 })], // command5.c:72
    ['쥐 99 공격', commandOf({ type: 'combat:attack', target: '쥐', ordinal: 99 })], // command5.c:72
    ['쥐 0 공격', rejectOf('그런건 여기 없습니다.')], // command5.c:80
    ['쥐 100 공격', rejectOf('그런건 여기 없습니다.')], // command5.c:80
    ['쥐 -1 공격', rejectOf('그런건 여기 없습니다.')], // command5.c:80
    [`쥐 ${HUGE} 공격`, rejectOf('그런건 여기 없습니다.')], // command5.c:80
    ['쥐 고양이 공격', commandOf({ type: 'combat:attack', target: '쥐' })], // command5.c:72 (str[1]만)
    [`${NAME_33} 공격`, commandOf({ type: 'combat:attack', target: NAME_32 })], // command5.c:72 (32자 절단)
    ['없는놈 공격', commandOf({ type: 'combat:attack', target: '없는놈' })], // command5.c:74-80 (서버 판정)
  ])('%j', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual(expected)
  })
})

describe('주문(cast) 입력란 해석', () => {
  it('동사 `주문`은 cast로 풀린다', () => {
    expect(resolveVerb('주문')).toBe('cast') // global.c:307
  })

  it.each<[string, Row]>([
    ['주문', rejectOf('어떤 주술을 펼치실겁니까?')], // magic1.c:34
    ['3 주문', rejectOf('어떤 주술을 펼치실겁니까?')], // magic1.c:34 (동사 값만 있음 — 인자 0개)
    ['화염 주문', commandOf({ type: 'progress:cast', spell: '화염' })], // magic1.c:894 (자기 대상)
    ['화염 0 주문', commandOf({ type: 'progress:cast', spell: '화염' })], // magic1.c:50 (val[1] 안 읽음)
    ['화염 100 주문', commandOf({ type: 'progress:cast', spell: '화염' })], // magic1.c:50 (val[1] 안 읽음)
    ['화염 쥐 주문', commandOf({ type: 'progress:cast', spell: '화염', target: '쥐' })], // magic1.c:1026
    ['화염 쥐 1 주문', commandOf({ type: 'progress:cast', spell: '화염', target: '쥐' })], // magic1.c:1027
    [
      '화염 쥐 2 주문',
      commandOf({ type: 'progress:cast', spell: '화염', target: '쥐', ordinal: 2 }),
    ], // magic1.c:1027
    [
      '화염 쥐 99 주문',
      commandOf({ type: 'progress:cast', spell: '화염', target: '쥐', ordinal: 99 }),
    ], // magic1.c:1027
    ['화염 쥐 0 주문', rejectOf('그런 것은 여기에 존재하지 않습니다.')], // magic1.c:1036
    ['화염 쥐 100 주문', rejectOf('그런 것은 여기에 존재하지 않습니다.')], // magic1.c:1036
    ['화염 쥐 -1 주문', rejectOf('그런 것은 여기에 존재하지 않습니다.')], // magic1.c:1036
    [`화염 쥐 ${HUGE} 주문`, rejectOf('그런 것은 여기에 존재하지 않습니다.')], // magic1.c:1036
    ['화염 쥐 고양이 주문', commandOf({ type: 'progress:cast', spell: '화염', target: '쥐' })], // magic1.c:1026 (str[3] 이후 버림)
    [`${NAME_33} 주문`, commandOf({ type: 'progress:cast', spell: NAME_32 })], // magic1.c:50 (32자 절단)
    ['모르는주문 주문', commandOf({ type: 'progress:cast', spell: '모르는주문' })], // magic1.c:63-64 (서버 판정)
  ])('%j', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual(expected)
  })
})

describe('배워·연마(study) 입력란 해석', () => {
  it.each<[string]>([['배워'], ['연마'], ['배'], ['연']])('동사 %j는 study로 풀린다', (verb) => {
    // global.c:308-309 — `배`·`연`은 첫 접두 일치
    expect(resolveVerb(verb)).toBe('study')
  })

  it.each<[string, Row]>([
    ['연마', rejectOf('무엇을 연마하실려고요?')], // magic1.c:269
    ['배워', rejectOf('무엇을 연마하실려고요?')], // magic1.c:269
    ['3 연마', rejectOf('무엇을 연마하실려고요?')], // magic1.c:269 (동사 값만 있음 — 인자 0개)
    ['비법서 연마', commandOf({ type: 'progress:study', target: '비법서' })], // magic1.c:279
    ['비법서 배워', commandOf({ type: 'progress:study', target: '비법서' })], // magic1.c:279
    ['비법서 배', commandOf({ type: 'progress:study', target: '비법서' })], // magic1.c:279
    ['비법서 연', commandOf({ type: 'progress:study', target: '비법서' })], // magic1.c:279
    ['비법서 1 연마', commandOf({ type: 'progress:study', target: '비법서' })], // magic1.c:280
    ['비법서 2 연마', commandOf({ type: 'progress:study', target: '비법서', ordinal: 2 })], // magic1.c:280
    ['비법서 99 연마', commandOf({ type: 'progress:study', target: '비법서', ordinal: 99 })], // magic1.c:280
    ['비법서 0 연마', rejectOf('그런 것을 소지하고 있지 않습니다.')], // magic1.c:296
    ['비법서 100 연마', rejectOf('그런 것을 소지하고 있지 않습니다.')], // magic1.c:296
    ['비법서 -1 연마', rejectOf('그런 것을 소지하고 있지 않습니다.')], // magic1.c:296
    [`비법서 ${HUGE} 연마`, rejectOf('그런 것을 소지하고 있지 않습니다.')], // magic1.c:296
    ['비법서 사과 연마', commandOf({ type: 'progress:study', target: '비법서' })], // magic1.c:280 (str[1]만)
    [`${NAME_33} 연마`, commandOf({ type: 'progress:study', target: NAME_32 })], // magic1.c:280 (32자 절단)
    ['없는책 연마', commandOf({ type: 'progress:study', target: '없는책' })], // magic1.c:295-296 (서버 판정)
  ])('%j', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual(expected)
  })
})

describe('인자 없는 동사(train·flee·up_dmg·inventory) 입력란 해석', () => {
  it.each<[string, string]>([
    ['수련', 'train'], // global.c:317
    ['직업전환', 'change_class'], // global.c:375
    ['도망', 'flee'], // global.c:305
    ['도', 'flee'], // global.c:306
    ['잠력격발', 'up_dmg'], // global.c:389
    ['소지품', 'inventory'], // global.c:261
    ['소', 'inventory'], // global.c:261 — 첫 접두 일치
  ])('동사 %j는 %s로 풀린다', (verb, handler) => {
    expect(resolveVerb(verb)).toBe(handler)
  })

  // 원본 네 함수는 cmnd 인자를 읽지 않는다 — 인자 0개·여러 개 모두 같은 명령이고 로컬 거부가 없다(D7).
  // 초인 수련 금지·비전투 도망·클래스 자격·실명은 서버가 판정한다.
  it.each<[string, Row]>([
    ['수련', commandOf({ type: 'progress:train' })], // command7.c:529
    ['3 수련', commandOf({ type: 'progress:train' })], // command7.c:529 (동사 값만 있음)
    ['철수 2 사과 수련', commandOf({ type: 'progress:train' })], // command7.c:529 (인자 버림)
    ['직업전환', commandOf({ type: 'progress:classChangeOpen' })], // command7.c:1111
    ['아무거나 직업전환', commandOf({ type: 'progress:classChangeOpen' })], // command7.c:1111 (cmnd 인자를 읽지 않음)
    ['도망', commandOf({ type: 'combat:flee' })], // command7.c:19 (비전투 판정은 서버)
    ['도', commandOf({ type: 'combat:flee' })], // command7.c:19
    ['빨리 북 도망', commandOf({ type: 'combat:flee' })], // command7.c:19 (인자 버림)
    ['잠력격발', commandOf({ type: 'combat:upDmg' })], // command9.c:202 (자격 판정은 서버)
    ['철수 2 잠력격발', commandOf({ type: 'combat:upDmg' })], // command9.c:202 (인자 버림)
    ['소지품', commandOf({ type: 'inventory:list' })], // command2.c:1193
    ['소', commandOf({ type: 'inventory:list' })], // command2.c:1193
    ['사과 2 소지품', commandOf({ type: 'inventory:list' })], // command2.c:1193 (인자 버림)
  ])('%j', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual(expected)
  })

  it('정확 일치가 접두보다 앞선다 — `수련`은 수련장(move)이 표에서 앞서도 train이다', () => {
    // command1.c:597 정확 일치(strcmp)면 바로 고른다(process_cmd command1.c:589-634)
    expect(resolveVerb('수련')).toBe('train')
    expect(interpretCommandLine('수련')).toStrictEqual(commandOf({ type: 'progress:train' }))
    // 대조: 접두 `수`는 표에서 먼저 나오는 수련장(move)으로 풀리고 입력 그대로 방향이 된다
    expect(resolveVerb('수')).toBe('move')
    expect(interpretCommandLine('수')).toStrictEqual(
      commandOf({ type: 'world:move', direction: '수' }),
    )
  })
})

describe('숨어·숨겨(hide) 입력란 해석', () => {
  it.each<[string]>([['숨어'], ['숨겨'], ['숨']])('동사 %j는 hide로 풀린다', (verb) => {
    // global.c:292-293 — `숨`은 첫 접두 일치
    expect(resolveVerb(verb)).toBe('hide')
  })

  // 원본은 num == 1일 때만 자기 은신이고, 인자가 있으면 방 바닥 물건 숨기기다.
  it.each<[string, Row]>([
    ['숨어', commandOf({ type: 'world:hide' })], // command5.c:765
    ['숨겨', commandOf({ type: 'world:hide' })], // command5.c:765
    ['숨', commandOf({ type: 'world:hide' })], // command5.c:765
    ['3 숨어', commandOf({ type: 'world:hide' })], // command5.c:765 (동사 값만 있음 — 인자 0개)
    ['사과 숨겨', commandOf({ type: 'world:hideItem', target: '사과' })], // command5.c:799-800
    ['사과 숨어', commandOf({ type: 'world:hideItem', target: '사과' })], // command5.c:799-800
    ['사과 숨', commandOf({ type: 'world:hideItem', target: '사과' })], // command5.c:799-800
    ['사과 1 숨겨', commandOf({ type: 'world:hideItem', target: '사과' })], // command5.c:800
    ['사과 2 숨겨', commandOf({ type: 'world:hideItem', target: '사과', ordinal: 2 })], // command5.c:800
    ['사과 99 숨어', commandOf({ type: 'world:hideItem', target: '사과', ordinal: 99 })], // command5.c:800
    ['3 사과 숨겨', commandOf({ type: 'world:hideItem', target: '사과' })], // command5.c:800 (동사 값 버림)
    ['3 사과 2 숨겨', commandOf({ type: 'world:hideItem', target: '사과', ordinal: 2 })], // command5.c:800 (동사 값 버림)
    ['사과 배 숨겨', commandOf({ type: 'world:hideItem', target: '사과' })], // command5.c:800 (str[1]만)
    ['사과 2 배 0 숨겨', commandOf({ type: 'world:hideItem', target: '사과', ordinal: 2 })], // command5.c:800 (둘째 서수도 버림)
    ['모두 숨겨', commandOf({ type: 'world:hideItem', target: '모두' })], // command5.c:799-800 (전체 지목 없음)
    [`${NAME_32} 숨겨`, commandOf({ type: 'world:hideItem', target: NAME_32 })], // command5.c:800
    [`${NAME_33} 숨겨`, commandOf({ type: 'world:hideItem', target: NAME_32 })], // command5.c:800 (32자 절단)
    [`가${EMOJI_16} 숨겨`, commandOf({ type: 'world:hideItem', target: `가${'😀'.repeat(15)}` })], // command5.c:800 (서로게이트 쌍은 쪼개지 않음)
    ['사과 0 숨겨', rejectOf('그런것은 여기 없어요.')], // command5.c:803
    ['사과 100 숨겨', rejectOf('그런것은 여기 없어요.')], // command5.c:803
    ['사과 -1 숨겨', rejectOf('그런것은 여기 없어요.')], // command5.c:803
    [`사과 ${HUGE} 숨겨`, rejectOf('그런것은 여기 없어요.')], // command5.c:803
  ])('%j', (line, expected) => {
    expect(interpretCommandLine(line)).toStrictEqual(expected)
  })
})
