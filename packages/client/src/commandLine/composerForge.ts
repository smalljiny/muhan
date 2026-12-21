// composer 대장간 갈래(smithy-forge-commands 스펙 §3.4·§3.5·D2·D5·D10). 원본은 command7.c select_arm
// (:700-861, 제련)·select_newarm(:913-1103, 무기만들기)의 PREADI 줄 대화다.
// - 종류·재료·담금질은 줄의 첫 글자만 본다(`2번`은 2, ` 2`는 재질문). 잘못된 줄은 같은 단계를 다시 묻는다.
// - 제련 재료 3(금강석)은 서버가 알려 준 classBarred면 두 문장으로 거부하고 같은 단계를 다시 묻는다(D5).
// - 이름은 본문 금지 문자를 지운 값을 앞뒤 공백까지 그대로 쓰고 괄호 → 긴 이름 → 짧은 이름 순으로 판정한다.
// - 확인 줄이 `예`로 시작하면 `forge:make` 하나를 보내고, 그 밖(빈 줄 포함)은 취소 안내 뒤 idle이 된다.
// - 단계 질문은 hint로, 재질문·거부·취소는 notice로 낸다. 종류 질문은 이벤트 로그에만 나오므로 첫 hint는 비었다(R2-1).
import {
  FORGE_TEXT,
  forgeNameProblem,
  stripForbiddenChatChars,
  type ForgeVariant,
} from 'shared/protocol'
import type { ComposerBranch, ComposerEffect, ComposerStep } from './composer.js'

interface ForgeComposerBase {
  readonly kind: 'forge'
  readonly variant: ForgeVariant
  readonly classBarred: boolean
}

export type ForgeComposerState =
  | (ForgeComposerBase & { readonly stage: 'kind' })
  | (ForgeComposerBase & { readonly stage: 'material'; readonly weaponKind: number })
  | (ForgeComposerBase & {
      readonly stage: 'temper'
      readonly weaponKind: number
      readonly material: number
    })
  | (ForgeComposerBase & {
      readonly stage: 'name'
      readonly weaponKind: number
      readonly material: number
      readonly temper: number
    })
  | (ForgeComposerBase & {
      readonly stage: 'confirm'
      readonly weaponKind: number
      readonly material: number
      readonly temper: number
      readonly name: string
    })

/** 대장간 갈래 시작 상태 — 종류 단계. */
export function startForgeComposer(
  variant: ForgeVariant,
  classBarred: boolean,
): ForgeComposerState {
  return { kind: 'forge', variant, classBarred, stage: 'kind' }
}

/** 첫 글자가 '1'~max면 그 번호, 아니면 null(원본 `str[0]` 판정). */
function menuChoice(line: string, max: number): number | null {
  const first = line.charCodeAt(0) - 0x30
  return first >= 1 && first <= max ? first : null
}

function stay(state: ForgeComposerState, message: string): ComposerStep {
  return { state, effects: [{ kind: 'notice', message }], consumed: true }
}

function advance(state: ForgeComposerState): ComposerStep {
  return { state, effects: [], consumed: true }
}

/** 확인 단계는 보내든 취소하든 effect 하나를 내고 idle로 끝난다. */
function finish(effect: ComposerEffect): ComposerStep {
  return { state: { kind: 'idle' }, effects: [effect], consumed: true }
}

const NAME_PROBLEM_TEXT: Record<NonNullable<ReturnType<typeof forgeNameProblem>>, string> = {
  paren: FORGE_TEXT.nameParen,
  long: FORGE_TEXT.nameLong,
  short: FORGE_TEXT.nameShort,
}

function onForgeLine(state: ForgeComposerState, line: string): ComposerStep {
  switch (state.stage) {
    case 'kind': {
      const weaponKind = menuChoice(line, 5)
      if (weaponKind === null) return stay(state, FORGE_TEXT.chooseOne)
      return advance({ ...state, stage: 'material', weaponKind })
    }
    case 'material': {
      const material = menuChoice(line, 3)
      if (material === null) return stay(state, FORGE_TEXT.chooseOne)
      if (material === 3 && state.variant === 'forge' && state.classBarred) {
        return stay(state, FORGE_TEXT.classBarredRetry)
      }
      return advance({ ...state, stage: 'temper', material })
    }
    case 'temper': {
      const temper = menuChoice(line, 5)
      if (temper === null) return stay(state, FORGE_TEXT.chooseOne)
      return advance({ ...state, stage: 'name', temper })
    }
    case 'name': {
      const name = stripForbiddenChatChars(line)
      const problem = forgeNameProblem(name)
      if (problem !== null) return stay(state, NAME_PROBLEM_TEXT[problem])
      return advance({ ...state, stage: 'confirm', name })
    }
    case 'confirm': {
      if (!line.startsWith('예')) return finish({ kind: 'notice', message: FORGE_TEXT.cancelled })
      const { variant, weaponKind, material, temper, name } = state
      return finish({
        kind: 'send',
        command: { type: 'forge:make', variant, kind: weaponKind, material, temper, name },
      })
    }
  }
}

function forgeHint(state: ForgeComposerState): string {
  switch (state.stage) {
    // 종류 질문은 forge:composing 이벤트 로그에만 한 번 나온다(D10, R2-1).
    case 'kind':
      return ''
    case 'material':
      return FORGE_TEXT.materialPrompt[state.variant]
    case 'temper':
      return FORGE_TEXT.temperPrompt[state.variant]
    case 'name':
      return FORGE_TEXT.namePrompt
    case 'confirm':
      return FORGE_TEXT.confirmPrompt
  }
}

export const forgeComposerBranch: ComposerBranch<ForgeComposerState> = {
  onLine: onForgeLine,
  // 원본 `:` 프롬프트 — 모든 단계가 같다.
  prompt: () => ': ',
  hint: forgeHint,
}
