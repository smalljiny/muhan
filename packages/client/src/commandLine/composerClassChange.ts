// composer 직업전환 갈래(class-change-command 스펙 §3.6·D17·D18). 원본은 command7.c change_class_ok
// (:1175-1196)의 확인 줄 하나다.
// - 줄이 `예`로 시작하면(앞 공백 없이) `progress:classChange` 하나를 보낸다. 새 직업은 서버가 정한다.
// - 그 밖의 줄(빈 줄·앞 공백 포함)은 마침표 없는 원문으로 취소를 알린다.
// - 어느 쪽이든 idle로 끝난다. 확인 질문은 이벤트 로그에만 나오므로 hint는 비었다.
import { CLASS_CHANGE_TEXT } from 'shared/protocol'
import type { ComposerBranch, ComposerEffect, ComposerStep } from './composer.js'

export interface ClassChangeComposerState {
  readonly kind: 'classChange'
}

/** 직업전환 갈래 시작 상태 — 확인 줄 하나를 기다린다. */
export function startClassChangeComposer(): ClassChangeComposerState {
  return { kind: 'classChange' }
}

function onClassChangeLine(_state: ClassChangeComposerState, line: string): ComposerStep {
  const effect: ComposerEffect = line.startsWith('예')
    ? { kind: 'send', command: { type: 'progress:classChange' } }
    : { kind: 'notice', message: CLASS_CHANGE_TEXT.cancelled }
  return { state: { kind: 'idle' }, effects: [effect], consumed: true }
}

export const classChangeComposerBranch: ComposerBranch<ClassChangeComposerState> = {
  onLine: onClassChangeLine,
  // 원본 `:` 프롬프트.
  prompt: () => ': ',
  hint: () => '',
}
