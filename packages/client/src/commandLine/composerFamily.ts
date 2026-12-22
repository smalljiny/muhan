// composer 패거리 갈래(family-guild-membership 스펙 §3.7·D12). 원본은 command11.c add_family(:523-583)와
// exit_family(:662-727)의 PREADI 줄 대화다.
// - 가입 이름은 서버가 준 목록에서 완전히 같은 것만 찾는다. 없음·해체·두목 미접속이면 그 자리에서 끝낸다.
// - 확인 줄은 `예`와 완전히 같을 때만 확정 명령을 보낸다(원본 strcmp). 그 밖(빈 줄·앞뒤 공백 포함)은 취소다.
// - 목록은 시작 때의 스냅샷이다. 확정 명령을 받은 서버가 모든 판정을 다시 한다.
import { FAMILY_TEXT, type FamilyJoinEntry, type ServerEvent } from 'shared/protocol'
import type { ComposerBranch, ComposerEffect, ComposerStep } from './composer.js'
import {
  familyNewsStep,
  startFamilyNewsComposer,
  type FamilyNewsComposerState,
} from './composerFamilyNews.js'

type FamilyComposingEvent = Extract<ServerEvent, { type: 'family:composing' }>

export type FamilyComposerState =
  | {
      readonly kind: 'family'
      readonly step: 'joinName'
      readonly families: readonly FamilyJoinEntry[]
    }
  | { readonly kind: 'family'; readonly step: 'joinConfirm'; readonly name: string }
  | { readonly kind: 'family'; readonly step: 'leaveConfirm' }
  | FamilyNewsComposerState

const YES = '예'

/** 패거리 갈래 시작 상태 — 가입은 이름부터, 탈퇴는 확인부터 묻고, 공지는 줄을 모은다. */
export function startFamilyComposer(event: FamilyComposingEvent): FamilyComposerState {
  switch (event.step) {
    case 'join':
      return { kind: 'family', step: 'joinName', families: event.families }
    case 'leave':
      return { kind: 'family', step: 'leaveConfirm' }
    case 'news':
      return startFamilyNewsComposer()
  }
}

/** 보내든 그만두든 effect 하나를 내고 idle로 끝난다. */
function finish(effect: ComposerEffect): ComposerStep {
  return { state: { kind: 'idle' }, effects: [effect], consumed: true }
}

function stop(message: string): ComposerStep {
  return finish({ kind: 'notice', message })
}

/** 가입할 패거리 이름 줄 — 원본 순서대로 없음(J7)·해체(J4)·두목 미접속(J5)을 거른다. */
function onJoinName(families: readonly FamilyJoinEntry[], line: string): ComposerStep {
  const family = families.find(({ name }) => name === line)
  if (family === undefined) return stop(FAMILY_TEXT.joinNoSuchFamily)
  if (family.boss === null) return stop(FAMILY_TEXT.joinDissolved)
  if (!family.bossOnline) return stop(FAMILY_TEXT.joinBossOffline(family.boss))
  return {
    state: { kind: 'family', step: 'joinConfirm', name: family.name },
    effects: [],
    consumed: true,
  }
}

function onFamilyLine(state: FamilyComposerState, line: string): ComposerStep {
  switch (state.step) {
    case 'joinName':
      return onJoinName(state.families, line)
    case 'joinConfirm':
      if (line !== YES) return stop(FAMILY_TEXT.joinDeclined)
      return finish({ kind: 'send', command: { type: 'family:apply', name: state.name } })
    case 'leaveConfirm':
      if (line !== YES) return stop(FAMILY_TEXT.leaveDeclined)
      return finish({ kind: 'send', command: { type: 'family:leave' } })
    case 'news':
      return familyNewsStep.onLine(state, line)
  }
}

function familyPrompt(state: FamilyComposerState): string {
  switch (state.step) {
    case 'joinName':
      return FAMILY_TEXT.joinAskName
    case 'joinConfirm':
      return FAMILY_TEXT.joinConfirm(state.name)
    case 'leaveConfirm':
      return FAMILY_TEXT.leaveConfirm
    case 'news':
      return familyNewsStep.prompt(state)
  }
}

export const familyComposerBranch: ComposerBranch<FamilyComposerState> = {
  onLine: onFamilyLine,
  prompt: familyPrompt,
  // 자리표시는 글자를 치면 사라지므로 확인 질문은 힌트로도 남긴다.
  hint: (state) => {
    if (state.step === 'news') return familyNewsStep.hint(state)
    return state.step === 'joinName' ? FAMILY_TEXT.joinAskWhich : familyPrompt(state)
  },
}
