// composer 대장간 갈래 전이 표 테스트(smithy-forge-commands 스펙 §3.4·§3.5·D10, 결정 R2-1).
// 원본은 command7.c select_arm(:700-861, 제련)·select_newarm(:913-1103, 무기만들기). 기대 문자열은
// 리터럴로 적는다 — 구현 상수(FORGE_TEXT)를 import해 기대값을 만들지 않는다.
import type { ServerEvent } from 'shared/protocol'
import { describe, expect, it } from 'vitest'
import { composerHint, composerPrompt, feedLine, startComposer } from './composer.js'
import type { ComposerEffect, ComposerState } from './composerState.js'

type Variant = 'forge' | 'newforge'

// command7.c:728·:766·:806(제련), :945·:985·:1034(무기만들기)
const CHOOSE_ONE = '하나를 선택하시오:'
// command7.c:752-753 — 두 print 문을 한 줄로 잇는다.
const CLASS_BARRED_RETRY = '당신은 이런 무기를 사용할 능력이 없습니다. 다른재료를 선택하십시요'
// command7.c:820·:1054
const NAME_PAREN = '이름에는 괄호가 들어갈수 없습니다. 이름을 다시 넣으십시요:'
// command7.c:824·:1058
const NAME_LONG = '입력된 이름이 너무  깁니다. 이름을 다시 넣으십시요(3자이상 20자이하):'
// command7.c:828·:1062
const NAME_SHORT = '입력된 이름이 너무  짧습니다. 이름을 다시 넣으십시요(3자이상 20자이하):'
// command7.c:853·:1096
const CANCELLED = '무기 제련을 취소하였습니다.'

const MATERIAL_HINT: Record<Variant, string> = {
  // command7.c:734-735
  forge:
    '타격치에 영향을 주는 재료를 선택하십시요. 1.강 철 오만냥 2.귀금속 이십만냥 3.금강석 삼십만냥',
  // command7.c:953-954
  newforge:
    '타격치에 영향을 주는 재료를 선택하십시요. 1.에메랄드 100만냥 2.티타늄 200만냥  3.일루션 300만냥',
}
const TEMPER_HINT: Record<Variant, string> = {
  // command7.c:771-772
  forge:
    '훌륭한  무기는  담금질로 내구력이  향상됩니다. 몇번의  담금질을 원합니까? ' +
    '1. 100번 오만냥 2. 200번 이십만냥  3. 300번 오십만냥 4. 400번 백만냥 5. 500번 이백만냥',
  // command7.c:992-993 — 메뉴 원문(100·300·500·700·900번, D9)
  newforge:
    '훌륭한  무기는  담금질로 내구력이  향상됩니다. 몇번의  담금질을 원합니까? ' +
    '1. 100번  백만냥 2. 300번  2백만냥 3. 500번  3백만냥 4. 700번 4백만냥 5. 900번 5백만냥',
}
// command7.c:811-812·:1042-1043
const NAME_HINT =
  '당신의 무기의 이름을 지으십시요. 나중에 이름을 고칠수 없으니 조심해서 지으셔야 합니다'
// command7.c:833·:1070
const CONFIRM_HINT = '모든것에 만족하십니까? (예/아니오)'

const VARIANTS: readonly Variant[] = ['forge', 'newforge']
const IDLE: ComposerState = { kind: 'idle' }

function composing(variant: Variant, classBarred = false): ServerEvent {
  return { type: 'forge:composing', variant, classBarred }
}
function notice(message: string): ComposerEffect {
  return { kind: 'notice', message }
}
function start(variant: Variant, classBarred = false): ComposerState {
  return startComposer(IDLE, composing(variant, classBarred))
}
/** 줄을 차례로 넣고 마지막 걸음을 돌려준다. */
function feedAll(state: ComposerState, lines: readonly [string, ...string[]]) {
  let step = feedLine(state, lines[0])
  for (const line of lines.slice(1)) step = feedLine(step.state, line)
  return step
}
function at(
  variant: Variant,
  lines: readonly [string, ...string[]],
  classBarred = false,
): ComposerState {
  return feedAll(start(variant, classBarred), lines).state
}

describe.each(VARIANTS)('composer 대장간 갈래 — %s', (variant) => {
  it('forge:composing은 종류 단계를 열고 hint는 비고 자리표시는 ": "다 (command7.c:714·:929, R2-1)', () => {
    const state = start(variant)
    expect(state).toEqual({ kind: 'forge', variant, classBarred: false, stage: 'kind' })
    expect(composerHint(state)).toBe('')
    expect(composerPrompt(state)).toBe(': ')
  })

  describe('종류 단계 (command7.c:721·:938)', () => {
    it.each(['1', '2', '3', '4', '5'])('첫 글자 %s → 재료 단계, hint는 재료 질문', (line) => {
      const step = feedLine(start(variant), line)
      expect(step.consumed).toBe(true)
      expect(step.effects).toEqual([])
      expect(step.state).toEqual({
        kind: 'forge',
        variant,
        classBarred: false,
        stage: 'material',
        weaponKind: Number(line),
      })
      expect(composerHint(step.state)).toBe(MATERIAL_HINT[variant])
      expect(composerPrompt(step.state)).toBe(': ')
    })

    it('첫 글자만 본다 — `2번`은 2다', () => {
      expect(feedLine(start(variant), '2번').state).toMatchObject({
        stage: 'material',
        weaponKind: 2,
      })
    })

    // command7.c:728·:945
    it.each(['', '0', '6', ' 2', '도', 'a'])('그 밖의 줄 %j → 재질문, 같은 단계', (line) => {
      const from = start(variant)
      const step = feedLine(from, line)
      expect(step).toEqual({ state: from, effects: [notice(CHOOSE_ONE)], consumed: true })
      expect(composerHint(step.state)).toBe('')
    })
  })

  describe('재료 단계 (command7.c:741-769·:963-989)', () => {
    it.each(['1', '2', '3'])('첫 글자 %s → 담금질 단계, hint는 담금질 질문', (line) => {
      const step = feedLine(at(variant, ['4']), line)
      expect(step.effects).toEqual([])
      expect(step.state).toEqual({
        kind: 'forge',
        variant,
        classBarred: false,
        stage: 'temper',
        weaponKind: 4,
        material: Number(line),
      })
      expect(composerHint(step.state)).toBe(TEMPER_HINT[variant])
    })

    // command7.c:766·:985
    it.each(['', '0', '4', ' 1', '강'])('그 밖의 줄 %j → 재질문, 같은 단계', (line) => {
      const from = at(variant, ['1'])
      expect(feedLine(from, line)).toEqual({
        state: from,
        effects: [notice(CHOOSE_ONE)],
        consumed: true,
      })
    })
  })

  describe('담금질 단계 (command7.c:780-808·:1004-1036)', () => {
    it.each(['1', '2', '3', '4', '5'])('첫 글자 %s → 이름 단계, hint는 이름 질문', (line) => {
      const step = feedLine(at(variant, ['1', '2']), `${line}번`)
      expect(step.effects).toEqual([])
      expect(step.state).toEqual({
        kind: 'forge',
        variant,
        classBarred: false,
        stage: 'name',
        weaponKind: 1,
        material: 2,
        temper: Number(line),
      })
      expect(composerHint(step.state)).toBe(NAME_HINT)
    })

    // command7.c:806·:1034
    it.each(['', '0', '6', ' 3'])('그 밖의 줄 %j → 재질문, 같은 단계', (line) => {
      const from = at(variant, ['1', '2'])
      expect(feedLine(from, line)).toEqual({
        state: from,
        effects: [notice(CHOOSE_ONE)],
        consumed: true,
      })
    })
  })

  describe('이름 단계 (command7.c:819-832·:1053-1066)', () => {
    const NAME = at(variant, ['5', '3', '5'])

    it.each([
      // 괄호가 길이보다 먼저(command7.c:819 → :823 → :827)
      ['괄호', '(용검)', NAME_PAREN],
      ['괄호가 긴 이름보다 먼저', '('.repeat(30), NAME_PAREN],
      ['괄호가 짧은 이름보다 먼저', ')', NAME_PAREN],
      ['21바이트', 'a'.repeat(21), NAME_LONG],
      ['한글 11자(22바이트)', '가'.repeat(11), NAME_LONG],
      ['2바이트', 'ab', NAME_SHORT],
      ['한글 1자(2바이트)', '가', NAME_SHORT],
      ['빈 줄', '', NAME_SHORT],
      ['금지 문자를 지우면 2바이트', 'ab\u200B', NAME_SHORT],
    ])('%s → 재질문, 같은 단계', (_label, line, message) => {
      expect(feedLine(NAME, line)).toEqual({
        state: NAME,
        effects: [notice(message)],
        consumed: true,
      })
    })

    it.each([
      ['3바이트', 'abc', 'abc'],
      ['20바이트', 'a'.repeat(20), 'a'.repeat(20)],
      ['한글 10자(20바이트)', '가'.repeat(10), '가'.repeat(10)],
      ['공백만 3칸', '   ', '   '],
      ['앞뒤 공백 유지', ' 용검 ', ' 용검 '],
      ['금지 문자 제거 뒤 판정', '\u200B용\u200E검\u0007', '용검'],
    ])('%s → 확인 단계, hint는 확인 질문', (_label, line, name) => {
      const step = feedLine(NAME, line)
      expect(step.effects).toEqual([])
      expect(step.state).toEqual({
        kind: 'forge',
        variant,
        classBarred: false,
        stage: 'confirm',
        weaponKind: 5,
        material: 3,
        temper: 5,
        name,
      })
      expect(composerHint(step.state)).toBe(CONFIRM_HINT)
    })
  })

  describe('확인 단계 (command7.c:841-855·:1082-1098)', () => {
    const CONFIRM = at(variant, ['2', '1', '3', '용검'])

    it.each(['예', '예스', '예 좋아요'])(
      '`예`로 시작하는 줄 %j → forge:make 하나, idle',
      (line) => {
        expect(feedLine(CONFIRM, line)).toEqual({
          state: IDLE,
          effects: [
            {
              kind: 'send',
              command: {
                type: 'forge:make',
                variant,
                kind: 2,
                material: 1,
                temper: 3,
                name: '용검',
              },
            },
          ],
          consumed: true,
        })
      },
    )

    // command7.c:853·:1096
    it.each(['아니오', '', ' 예', '네', 'y'])('그 밖의 줄 %j → 취소 notice, idle', (line) => {
      expect(feedLine(CONFIRM, line)).toEqual({
        state: IDLE,
        effects: [notice(CANCELLED)],
        consumed: true,
      })
    })
  })
})

describe('재료 3 직업 거부 (command7.c:750-756)', () => {
  it('제련 + classBarred면 재료 3은 두 문장 notice로 다시 묻는다', () => {
    const from = at('forge', ['2'], true)
    expect(from).toMatchObject({ stage: 'material', classBarred: true })
    const step = feedLine(from, '3')
    expect(step).toEqual({ state: from, effects: [notice(CLASS_BARRED_RETRY)], consumed: true })
    expect(composerHint(step.state)).toBe(MATERIAL_HINT.forge)
  })

  it('제련 + classBarred여도 재료 1·2는 통과한다', () => {
    expect(feedLine(at('forge', ['2'], true), '1').state).toMatchObject({
      stage: 'temper',
      material: 1,
    })
    expect(feedLine(at('forge', ['2'], true), '2').state).toMatchObject({
      stage: 'temper',
      material: 2,
    })
  })

  it('제련 + classBarred false면 재료 3이 통과한다', () => {
    expect(feedLine(at('forge', ['2'], false), '3').state).toMatchObject({
      stage: 'temper',
      material: 3,
    })
  })

  it('무기만들기는 classBarred와 무관하게 재료 3이 통과한다 (command7.c:963-983)', () => {
    expect(feedLine(at('newforge', ['2'], true), '3').state).toMatchObject({
      stage: 'temper',
      material: 3,
    })
  })

  it('거부 뒤 확정 명령까지 classBarred는 싣지 않는다', () => {
    const step = feedAll(start('forge', true), ['1', '3', '2', '1', '도검', '예'])
    expect(step.effects).toEqual([
      {
        kind: 'send',
        command: {
          type: 'forge:make',
          variant: 'forge',
          kind: 1,
          material: 2,
          temper: 1,
          name: '도검',
        },
      },
    ])
  })
})

describe('새 시작 이벤트', () => {
  it('진행 중 대장간 갈래를 새 forge:composing이 덮는다', () => {
    const state = startComposer(at('forge', ['1', '1']), composing('newforge'))
    expect(state).toEqual({ kind: 'forge', variant: 'newforge', classBarred: false, stage: 'kind' })
  })
})
