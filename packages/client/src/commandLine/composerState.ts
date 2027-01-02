// composer와 갈래 파일이 함께 쓰는 타입만 둔다(갈래가 composer.ts를 import해 생기는 순환을 막는다).
// 이 파일을 import하는 갈래의 상태는 여기에, 그렇지 않은 갈래(mail·board·vote)의 상태는 제 파일에 둔다.
import type { ClientCommand, FamilyJoinEntry, ForgeVariant } from 'shared/protocol'
import type { BoardComposerState } from './composerBoard.js'
import type { MailComposerState } from './composerMail.js'
import type { VoteComposerState } from './composerVote.js'

export type ComposerState =
  | { readonly kind: 'idle' }
  | MailComposerState
  | BoardComposerState
  | ForgeComposerState
  | ClassChangeComposerState
  | VoteComposerState
  | FamilyComposerState

/** 글쓰기 칸을 여는 상태. */
export type DraftComposerState = MailComposerState | BoardComposerState

/** notice는 거절로 모든 탭에 보일 말이고, log는 로그의 `전체` 탭에만 남길 말이다. */
export type ComposerEffect =
  | { readonly kind: 'send'; readonly command: ClientCommand }
  | { readonly kind: 'notice'; readonly message: string }
  | { readonly kind: 'log'; readonly message: string }

/** 줄이나 초안을 넣은 결과. `consumed`가 false면 composer가 받지 않았고 상태도 그대로다. */
export interface ComposerStep {
  readonly state: ComposerState
  readonly effects: readonly ComposerEffect[]
  readonly consumed: boolean
}

/** 갈래 처리기 — 줄 처리, 입력란 자리표시, 상태 힌트. */
export interface ComposerBranch<S> {
  onLine(state: S, line: string): ComposerStep
  prompt(state: S): string
  hint(state: S): string
}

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

export interface ClassChangeComposerState {
  readonly kind: 'classChange'
}

export type FamilyComposerState =
  | {
      readonly kind: 'family'
      readonly step: 'joinName'
      readonly families: readonly FamilyJoinEntry[]
    }
  | { readonly kind: 'family'; readonly step: 'joinConfirm'; readonly name: string }
  | { readonly kind: 'family'; readonly step: 'leaveConfirm' }
  | FamilyNewsComposerState

export interface FamilyNewsComposerState {
  readonly kind: 'family'
  readonly step: 'news'
  readonly lines: readonly string[]
}
