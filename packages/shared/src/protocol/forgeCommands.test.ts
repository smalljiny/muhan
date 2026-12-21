import { describe, it, expect } from 'vitest'
import {
  FORGE_TEXT,
  FORGE_NAME_MIN_BYTES,
  FORGE_NAME_MAX_BYTES,
  forgeNameProblem,
} from './forgeCommands.js'

/**
 * 대장간 원문 문구 표와 이름 규칙(smithy-forge-commands 스펙 §3.5·D8·D10). 원문은
 * legacy/muhan/src/command7.c(EUC-KR)이고, 앞뒤 줄바꿈·끝 공백을 버리고 안쪽 줄바꿈만 공백 하나로
 * 잇는다. 원문 안의 겹친 공백은 그대로 둔다.
 */

describe('FORGE_TEXT — 원문 문구 표', () => {
  it('키 개수가 고정이다', () => {
    expect(Object.keys(FORGE_TEXT).length).toBe(17)
  })

  it('종류 질문', () => {
    // command7.c:714 (무기만들기 :929 같은 문구)
    expect(FORGE_TEXT.kindPrompt).toBe(
      '어떤 종류의 무기를 원하십니까? 1. 도 2. 검 3. 봉 4. 창 5. 궁 ?',
    )
  })

  it('재료 질문 — 제련', () => {
    // command7.c:734-735
    expect(FORGE_TEXT.materialPrompt.forge).toBe(
      '타격치에 영향을 주는 재료를 선택하십시요. 1.강 철 오만냥 2.귀금속 이십만냥 3.금강석 삼십만냥',
    )
  })

  it('재료 질문 — 무기만들기(겹친 공백 보존)', () => {
    // command7.c:953-954
    expect(FORGE_TEXT.materialPrompt.newforge).toBe(
      '타격치에 영향을 주는 재료를 선택하십시요. 1.에메랄드 100만냥 2.티타늄 200만냥  3.일루션 300만냥',
    )
  })

  it('담금질 질문 — 제련(겹친 공백 보존)', () => {
    // command7.c:771-772
    expect(FORGE_TEXT.temperPrompt.forge).toBe(
      '훌륭한  무기는  담금질로 내구력이  향상됩니다. 몇번의  담금질을 원합니까? ' +
        '1. 100번 오만냥 2. 200번 이십만냥  3. 300번 오십만냥 4. 400번 백만냥 5. 500번 이백만냥',
    )
  })

  it('담금질 질문 — 무기만들기(메뉴 원문, 겹친 공백 보존)', () => {
    // command7.c:992-993
    expect(FORGE_TEXT.temperPrompt.newforge).toBe(
      '훌륭한  무기는  담금질로 내구력이  향상됩니다. 몇번의  담금질을 원합니까? ' +
        '1. 100번  백만냥 2. 300번  2백만냥 3. 500번  3백만냥 4. 700번 4백만냥 5. 900번 5백만냥',
    )
  })

  it('이름 질문', () => {
    // command7.c:811-812 (무기만들기 :1042-1043 같은 문구)
    expect(FORGE_TEXT.namePrompt).toBe(
      '당신의 무기의 이름을 지으십시요. 나중에 이름을 고칠수 없으니 조심해서 지으셔야 합니다',
    )
  })

  it('확인 질문', () => {
    // command7.c:833 (무기만들기 :1070)
    expect(FORGE_TEXT.confirmPrompt).toBe('모든것에 만족하십니까? (예/아니오)')
  })

  it('재질문', () => {
    // command7.c:728 (:766·:806·:945·:985·:1034 같은 문구)
    expect(FORGE_TEXT.chooseOne).toBe('하나를 선택하시오:')
  })

  it('금강석 직업 거부 — 확정 거부는 첫 문장만', () => {
    // command7.c:752
    expect(FORGE_TEXT.classBarred).toBe('당신은 이런 무기를 사용할 능력이 없습니다.')
  })

  it('금강석 직업 거부 — 재료 단계 재질문은 두 문장', () => {
    // command7.c:752-753
    expect(FORGE_TEXT.classBarredRetry).toBe(
      '당신은 이런 무기를 사용할 능력이 없습니다. 다른재료를 선택하십시요',
    )
  })

  it('이름 재질문 — 괄호', () => {
    // command7.c:820 (무기만들기 :1054)
    expect(FORGE_TEXT.nameParen).toBe('이름에는 괄호가 들어갈수 없습니다. 이름을 다시 넣으십시요:')
  })

  it('이름 재질문 — 긴 이름(겹친 공백 보존)', () => {
    // command7.c:824 (무기만들기 :1058)
    expect(FORGE_TEXT.nameLong).toBe(
      '입력된 이름이 너무  깁니다. 이름을 다시 넣으십시요(3자이상 20자이하):',
    )
  })

  it('이름 재질문 — 짧은 이름(겹친 공백 보존)', () => {
    // command7.c:828 (무기만들기 :1062)
    expect(FORGE_TEXT.nameShort).toBe(
      '입력된 이름이 너무  짧습니다. 이름을 다시 넣으십시요(3자이상 20자이하):',
    )
  })

  it('취소', () => {
    // command7.c:853 (무기만들기 :1096)
    expect(FORGE_TEXT.cancelled).toBe('무기 제련을 취소하였습니다.')
  })

  it('금화 부족(겹친 공백 보존)', () => {
    // command7.c:843 (무기만들기 :1084)
    expect(FORGE_TEXT.noGold).toBe(
      '당신은 그 조건의 무기를  만들 만한 돈이 없습니다. 주인이 당신에게 "외상은 안되요~"라고 말합니다.',
    )
  })

  it('성공 — 본인', () => {
    // command7.c:848 (무기만들기 :1090)
    expect(FORGE_TEXT.made).toBe('주인이 당신에게 새로 제작된 무기를 건네줍니다.')
  })

  it('성공 — 방 관찰은 이름·조사 뒤 꼬리(겹친 공백 보존)', () => {
    // command7.c:849 (무기만들기 :1091) — 원문 "%M이   무기를  제련하였습니다."
    expect(FORGE_TEXT.observedTail).toBe('   무기를  제련하였습니다.')
  })

  it('대장간 아님', () => {
    // command7.c:684 (무기만들기 :888)
    expect(FORGE_TEXT.notForge).toBe('여기는 대장간이 아닙니다.')
  })

  it('무기 못 만듦(무기만들기, 방 611 밖)', () => {
    // command7.c:893
    expect(FORGE_TEXT.cannotMakeHere).toBe('여기서는 무기를 만들 수가 없습니다.')
  })
})

describe('forgeNameProblem — 이름 규칙(괄호 → 긴 → 짧은 순)', () => {
  it('바이트 폭 상수는 3·20이다', () => {
    expect(FORGE_NAME_MIN_BYTES).toBe(3)
    expect(FORGE_NAME_MAX_BYTES).toBe(20)
  })

  it('괄호가 길이보다 먼저다', () => {
    // command7.c:819-821 — 22바이트 괄호 이름도 paren
    expect(forgeNameProblem('((((((((((((((((((((((')).toBe('paren')
    expect(forgeNameProblem('a)')).toBe('paren')
    expect(forgeNameProblem('용(검')).toBe('paren')
  })

  it.each([
    ['ab', 'short'],
    ['abc', null],
    ['a'.repeat(20), null],
    ['a'.repeat(21), 'long'],
  ] as const)('ASCII %s → %s', (name, problem) => {
    expect(forgeNameProblem(name)).toBe(problem)
  })

  it.each([
    ['가', 'short'],
    ['가나', null],
    ['가'.repeat(10), null],
    ['가'.repeat(11), 'long'],
  ] as const)('한글 %s → %s', (name, problem) => {
    expect(forgeNameProblem(name)).toBe(problem)
  })

  it('빈 이름은 짧다', () => {
    expect(forgeNameProblem('')).toBe('short')
  })

  it('공백만 3칸은 통과한다(원본 strlen)', () => {
    expect(forgeNameProblem('   ')).toBeNull()
  })
})
