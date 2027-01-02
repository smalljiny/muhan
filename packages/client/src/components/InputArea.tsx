// 로그 아래의 입력 영역 — 추천 버튼, 명령 입력란, 접어 둔 추가 입력. 추천 줄의 `주문`을 누르면 그 위에 서랍이 열린다.
// 좁은 화면에서는 맨 위에 `메뉴`가 든 출구 줄이 온다. `주문`은 그 메뉴에, 추가 입력의 것은 메뉴에서 여는 `설정` 패널에 있다.
// 싸우는 동안에는 배치와 상관없이 윗선이 붉고, 맨 앞에 스크린 리더만 읽는 `교전 중`이 있다.
// 로그의 품목 표에서 상품을 고르면 그 부름말을 채우고 `사`만 추천한다. 채운 줄에서 벗어나면 고른 것을 푼다.
// 모르는 명령을 보낸 뒤에는 글을 치거나 추천 줄로 다른 명령을 보낼 때까지 고쳐 쓴 글과 `도움말`을 추천한다.
// 터치 화면에서 싸우는 동안에는 빈 입력줄의 추천 줄에 싸움 버튼을 둔다(useFightButtons.ts).
// 그 뒤에는 싸우지 않을 때에도 자주 쓰는 명령을 둔다. 모르는 명령의 추천 중에는 고쳐 쓴 글이 밀려나지 않게 감춘다.
// 싸우지 않는 것이 확실하면 `도망`이 흐리다. 터치 배치에서는 막 옮겨 온 `숨어`를 손가락이나 마우스로 누른 것을 막는다.
// 터치 화면에서는 채우기만 하는 추천 버튼의 끝에 `›`가 있다. 맞는 이름이 더 있으면 버튼 뒤에서 알린다(useSuggestions.ts).
// 입력줄이 비었고 방의 대상이 더 있으면 `더 보기`를 두고, 누르면 부르는 쪽이 방 패널을 연다.
// 설정 표의 도망수치를 누르면 이름 버튼처럼 그 이름을 채운다.
// 편지나 게시글을 쓰는 동안에는 입력란 자리에 글쓰기 칸이 온다. 치던 줄은 여기서 들고 있어 칸을 닫으면 돌아온다.
// 칸이 닫히면 돌아온 입력줄에 초점을 둔다. 쓰는 동안 좁은 화면에서는 칸이 남은 높이에 맞춰 줄어든다.
// 추가 입력에는 채널 표시, 글자 크기, 이야기 소리가 있다.
// 터치 화면에서는 평소에 입력줄이 없고 추천 줄 끝의 `입력`으로 연다. 입력하는 동안에는 출구 줄, 추천 줄, 서랍이 없고
// `<이름>에게 이야기`만 남는다. 입력줄의 글은 추천 줄이 고른 말로 보인다. 한 줄 대화 중에는 `입력` 대신 답할 입력줄이
// 늘 있고, 입력란이 초점을 받으면 입력하는 화면이 된다(docs/specs/transport-shell.md의 "터치 화면의 입력줄 여닫기").
// 결과도 거부도 로그에 보인다. 방이 없어도 명령은 보낼 수 있어 그대로 그린다.
import { useLayoutEffect, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react'
import { canTrainHere, canUseUpDmg } from 'shared/progression'
import type { AliasEntry } from 'shared/protocol'

import { typedLine, type InputLine } from '../commandLine/commandHistory'
import { cannotFlee } from '../commandLine/fightButtons'
import { isRoomSay } from '../commandLine/roomSay'
import { tellSuggestion } from '../commandLine/suggestions'
import type { CombatState } from '../transport/combatState'
import type { InventoryState } from '../transport/inventoryState'
import type { KnownSpells } from '../transport/knownSpellsState'
import type { GameActions } from '../useGameActions'
import type { RoomState } from '../transport/roomState'
import type { CastTarget, LoggedEvent } from '../transport/wsClient'
import { ChannelFilter } from './ChannelFilter'
import { CommandInput, type CommandInputProps } from './CommandInput'
import { ComposeBox, type ComposeBoxProps } from './ComposeBox'
import styles from './InputArea.module.css'
import { OPEN_LINE_ID } from './lineElements'
import type { PickedProduct } from './logTable'
import { isRepeatedClick, preventHeldEnter } from './pressOnce'
import { SpellDrawer } from './SpellDrawer'
import { SuggestionBar, type SpellToggle } from './SuggestionBar'
import { TellButton } from './TellButton'
import { TellSoundCheckbox } from './TellSoundCheckbox'
import { TextSizePicker } from './TextSizePicker'
import type { ChannelFilterState } from './useChannelFilter'
import { useDialogTapGuard } from './useDialogTapGuard'
import { useFightButtons } from './useFightButtons'
import { useLostFocus, type FocusHandlers } from './useFocusKeeper'
import { isLost } from './useMovedButtonFocus'
import { useSuggestions } from './useSuggestions'
import type { TellSoundState } from './useTellSound'
import type { TextSizeState } from './useTextSize'
import { useTapGuard } from './useTapGuard'
import { useTypingMode } from './useTypingMode'
import type { VisibleSize } from './useVisibleViewport'

export interface CommandLineProps extends Pick<
  CommandInputProps,
  'onSubmit' | 'placeholder' | 'allowEmpty' | 'hint' | 'history'
> {
  /** 글쓰기나 대화 중인지. 이때 입력줄의 글은 명령이 아니라 추천하지 않는다. */
  composing?: boolean
  /** 편지나 게시글을 쓰는 중이면 입력란 자리에 여는 글쓰기 칸. */
  compose?: Omit<ComposeBoxProps, 'disabled' | 'onPointerClose'> | null
  /** 방금 보낸 줄이 모르는 명령이면 그 줄. */
  unknownCommand?: UnknownCommand | null
  /** 줄임말 표. 줄임말이 가로채는 줄은 말하기로 나가지 않는다. */
  aliases?: readonly AliasEntry[]
}

/** 표에서 입력줄에 부름말을 채우라는 요청. 누를 때마다 새 객체라 같은 줄을 다시 누른 것도 가린다. */
export interface FillRequest {
  readonly callWord: string
}

/** 방금 보낸 모르는 명령. 보낼 때마다 새 객체라 같은 줄을 다시 보낸 것도 가린다. */
export interface UnknownCommand {
  readonly text: string
}

export interface InputAreaProps {
  room: RoomState | null
  inventory: InventoryState | null
  selfCharacterId: string | null
  /** 배운 주문. 서랍에 보이고, 이름을 치면 걸 수 있는 대상을 추천한다. 모르면 null이다. */
  knownSpells: KnownSpells | null
  /** 지금 도력. 서랍에서 모자란 주문을 막는다. 모르면 null이다. */
  mana: number | null
  /** 본인의 싸움 상태. 윗선의 색과, 터치 배치의 싸움 버튼과 `도망`의 흐림을 정한다. 모르면 null이다. */
  combat: CombatState | null
  /** 받은 이벤트. 마지막으로 때린 상대, 마지막에 쓴 기술, 마지막에 마신 약을 여기서 안다. */
  events: readonly LoggedEvent[]
  /** 지금 직업의 번호. 방과 함께 `수련`과 `잠력격발`을 보일지 정한다. 모르면 null이고 둘 다 보이지 않는다. */
  characterClass: number | null
  actions: GameActions
  commandLine: CommandLineProps
  channelFilter: ChannelFilterState
  textSize: TextSizeState
  tellSound: TellSoundState
  /** 터치 배치의 추천 줄에 둘 자주 쓰는 명령. 넣은 차례다. */
  favoriteCommands?: readonly string[] | undefined
  /** 품목 표에서 고른 상품. 있으면 그 상품을 사는 글만 추천한다. */
  picked: PickedProduct | null
  /** 입력줄이 고른 상품에서 벗어났다. */
  onUnpick: () => void
  /** 표에서 채우라고 한 말. 새 객체가 올 때마다 입력줄을 채운다. 고른 상품은 요청하는 쪽이 맞춘다. */
  fillRequest: FillRequest | null
  /** 미연결 시 송신 차단. 로컬 설정인 채널 표시, 글자 크기, 이야기 소리는 막지 않는다. */
  disabled: boolean
  /** 화면 전체를 덮는 것에 가려져 있는지. */
  inert?: boolean
  /** 영역 안의 무엇이든 초점을 받으면 부른다. */
  onFocus: () => void
  /** 한 단 배치인지. */
  narrow: boolean
  /** 한 단 배치를 손가락으로 쓰는지. 이때만 입력줄을 여닫는다. */
  touch: boolean
  /** 화면 키보드 위의 보이는 크기. 다시 커지면 입력줄을 닫는다. 모르면 null이다. */
  visibleSize: VisibleSize | null
  /** 좁은 화면의 출구 줄. 줄 끝의 `메뉴`에 놓을 `주문`의 여닫음을 받는다. 넓은 화면에는 없다. */
  exitRow: ((spellToggle: SpellToggle | null) => ReactNode) | null
  /** 터치 배치의 `더 보기`. 누른 때(이벤트의 timeStamp)를 받아 방 패널을 연다. */
  onOpenRoom: (at: number) => void
  /** 좁은 화면의 `메뉴`. 서랍을 닫으면 초점을 둔다. */
  menuRef: RefObject<HTMLButtonElement | null>
  /** 좁아지면 사라지는 추가 입력에 건다. */
  settingsFocusHandlers?: FocusHandlers | undefined
}

/**
 * 입력줄의 글과 채우기. 추천 버튼이나 표의 줄이 줄을 채우고, 그 밖에 줄을 바꾸는 길은 모두 changeLine을 지나 고른
 * 상품을 푼다. filled는 채운 뒤 고치지 않은 줄인지다. fill은 초점을 옮기지 않는다.
 */
function useInputLine(
  fillRequest: FillRequest | null,
  onUnpick: () => void,
  focusLine: () => void,
) {
  const [line, setLine] = useState(() => typedLine(''))
  // 추천 버튼이나 표의 줄이 채운 줄. 고치면 line이 새 객체가 되어 달라진다.
  const [filledLine, setFilledLine] = useState<InputLine | null>(null)
  const [lastFillRequest, setLastFillRequest] = useState<FillRequest | null>(null)

  function putFilled(next: string): void {
    const filled = typedLine(next)
    setLine(filled)
    setFilledLine(filled)
  }

  // 고른 표시와 채운 줄이 한 번에 그려지게, 효과가 아니라 렌더 중에 맞춘다.
  if (fillRequest !== lastFillRequest) {
    setLastFillRequest(fillRequest)
    if (fillRequest !== null) {
      putFilled(`${fillRequest.callWord} `)
      focusLine()
    }
  }

  function changeLine(next: InputLine): void {
    setLine(next)
    onUnpick()
  }

  function fill(next: string): void {
    putFilled(next)
    onUnpick()
  }

  return { line, filled: line === filledLine, changeLine, fill }
}

/**
 * 글쓰기 칸이 닫히면 focusLine을 부른다. 입력줄은 만들어질 때 받은 초점 요청을 따르지 않으므로, 다시 만들어진 뒤인
 * layout effect에서 부른다. 돌려받은 함수는 버튼을 손가락으로 눌러 닫기 직전에 부른다. keepOnPointer면 그때는 옮기지
 * 않는다.
 */
function useFocusAfterCompose(
  open: boolean,
  keepOnPointer: boolean,
  focusLine: () => void,
): () => void {
  const wasOpen = useRef(open)
  const byPointer = useRef(false)

  // 커밋마다 비워, 손가락으로 누른 것이 다음에 닫을 때까지 남지 않게 한다.
  useLayoutEffect(() => {
    const closed = wasOpen.current && !open
    const stay = byPointer.current && keepOnPointer
    wasOpen.current = open
    byPointer.current = false
    if (closed && !stay) focusLine()
  })

  return () => {
    byPointer.current = true
  }
}

/**
 * 주문 서랍의 여닫음. shownSpells는 열린 서랍에 보일 주문이고 닫혀 있으면 null이다. 글을 쓰거나 대화하는 동안과 터치 화면에서
 * 입력하는 동안에는 버튼과 서랍을 감추지만(hidden) 여닫은 상태는 들고 있어, 끝나면 그대로 돌아온다. 배운 주문이 없으면
 * 좁은 화면에서는 열지 못한다.
 */
function useSpellDrawer(knownSpells: KnownSpells | null, hidden: boolean, narrow: boolean) {
  const [open, setOpen] = useState(false)
  const shownSpells = open && !hidden ? knownSpells : null
  const spellToggle: SpellToggle | null = hidden
    ? null
    : {
        open: shownSpells !== null,
        disabled: knownSpells === null || (narrow && knownSpells.length === 0),
        onPress: () => setOpen((was) => !was),
      }
  return { shownSpells, spellToggle, closeDrawer: () => setOpen(false) }
}

/**
 * 폭이 바뀌면 사라지는 서랍의 `닫기`와 추천 줄의 `주문`의 초점. 넓어지면 `주문`으로, 좁아지면 `메뉴`로 옮긴다. 대화가
 * 시작되어 `닫기`가 사라진 때도 `메뉴`로 옮긴다.
 */
function useSpellFocus(narrow: boolean, menuRef: InputAreaProps['menuRef']) {
  const toggleRef = useRef<HTMLButtonElement>(null)
  const handlers = useLostFocus(() => {
    // 글쓰기 칸이 열렸으면 칸이 먼저 가져갔다.
    if (isLost(document.activeElement)) (narrow ? menuRef : toggleRef).current?.focus()
  })
  return { toggleRef, handlers }
}

/**
 * 아직 추천에 보일 모르는 명령. 글을 치거나 dismiss를 부르면 물리고, 새 객체가 올 때까지 다시 보이지 않는다. 치는 동안
 * 온 것도 물려, 글을 지운 뒤에 뒤늦게 나오지 않는다.
 */
function useShownUnknown(unknownCommand: UnknownCommand | null, text: string) {
  const [dismissed, setDismissed] = useState<UnknownCommand | null>(null)
  const dismiss = () => setDismissed(unknownCommand)
  if (text !== '' && dismissed !== unknownCommand) dismiss()
  return { shown: dismissed === unknownCommand ? null : unknownCommand, dismiss }
}

interface LinePressOptions {
  narrow: boolean
  focusLine: () => void
  changeLine: (next: InputLine) => void
  fill: (next: string) => void
  onSubmit: (command: string) => void
}

/** 추천 줄과 서랍을 눌렀을 때 입력줄과 초점에 하는 일. */
function linePresses({ narrow, focusLine, changeLine, fill, onSubmit }: LinePressOptions) {
  function focusAfterPress(byPointer: boolean): void {
    // 손가락으로 눌렀을 때 초점을 옮기면 화면 키보드가 올라온다.
    if (!byPointer || !narrow) focusLine()
  }

  return {
    fillFromBar: (next: string): void => {
      fill(next)
      focusLine()
    },
    fillFromDrawer: (next: string, byPointer: boolean): void => {
      fill(next)
      focusAfterPress(byPointer)
    },
    run: (command: string, byPointer: boolean): void => {
      onSubmit(command)
      changeLine(typedLine(''))
      focusAfterPress(byPointer)
    },
  }
}

interface AreaState {
  fighting: boolean
  writing: boolean
  withDrawer: boolean
}

function areaClassName({ fighting, writing, withDrawer }: AreaState): string {
  return [
    styles.area,
    fighting && styles.fighting,
    writing && styles.writing,
    withDrawer && styles.withDrawer,
  ]
    .filter(Boolean)
    .join(' ')
}

/** 이 값들은 CommandInput에서 생략할 수 있으므로 여기서는 빠뜨릴 수 없게 한다. */
type LineEntryProps = Omit<CommandInputProps, 'held' | 'saying' | 'disabled'> & {
  compose: CommandLineProps['compose']
  held: boolean
  saying: boolean
  disabled: boolean
  onClose: (() => void) | undefined
  formRef: Ref<HTMLFormElement>
  focusHandlers: FocusHandlers
  onInputFocus: (() => void) | undefined
  blocksPress: (at: number) => boolean
  onPointerClose: () => void
}

/** 입력란 자리. 편지나 게시글을 쓰는 동안에는 글쓰기 칸이 온다. */
function LineEntry({ compose = null, onPointerClose, ...commandInput }: LineEntryProps) {
  if (compose === null) return <CommandInput {...commandInput} />
  return (
    // 초안이 새로 열릴 때마다 칸을 새로 만들어 쓰던 글을 버린다.
    <ComposeBox
      key={compose.draft.key}
      {...compose}
      onPointerClose={onPointerClose}
      disabled={commandInput.disabled}
    />
  )
}

export function InputArea({
  commandLine: {
    composing = false,
    compose = null,
    unknownCommand = null,
    aliases = [],
    ...commandLine
  },
  room,
  inventory,
  selfCharacterId,
  knownSpells,
  mana,
  combat,
  events,
  characterClass,
  actions,
  channelFilter,
  textSize,
  tellSound,
  favoriteCommands = [],
  picked,
  onUnpick,
  fillRequest,
  disabled,
  inert = false,
  onFocus,
  narrow,
  touch,
  visibleSize,
  exitRow,
  onOpenRoom,
  menuRef,
  settingsFocusHandlers,
}: InputAreaProps) {
  const boxOpen = compose !== null
  // 보이지 않는 상대하고만 싸우면 opponentIds가 비어 있으므로 보지 않는다.
  const fighting = combat?.fighting === true
  const typingMode = useTypingMode({ touch, boxOpen, size: visibleSize, menuRef })
  const { typing, focusRequest, focusLine, focusHandlers } = typingMode
  const blocksDialogTap = useDialogTapGuard({ touch, typing, composing })
  const { line, filled, changeLine, fill } = useInputLine(fillRequest, onUnpick, focusLine)
  // 폭만 좁은 화면에서 손가락으로 눌렀을 때 입력란에 초점을 두면 화면 키보드가 올라온다. 터치 배치는 `입력`에 둔다.
  const markPointerClose = useFocusAfterCompose(boxOpen, narrow && !touch, focusLine)
  const { shownSpells, spellToggle, closeDrawer } = useSpellDrawer(
    knownSpells,
    composing || typing,
    narrow,
  )
  const spellFocus = useSpellFocus(narrow, menuRef)
  const { text } = line
  // 채운 이름은 공백으로 끝나 그대로 보내면 말하기가 된다. 동작을 고르기 전에는 보내지 않는다.
  const held = !composing && filled && text.endsWith(' ')
  const saying = !composing && !held && isRoomSay(text, aliases)
  const { shown: unknown, dismiss } = useShownUnknown(unknownCommand, text)
  const { suggestions, moreInRoom } = useSuggestions({
    composing,
    picked,
    unknown,
    touch,
    text,
    room,
    inventory,
    selfCharacterId,
    knownSpells,
  })
  const { onSubmit } = commandLine
  const presses = linePresses({ narrow, focusLine, changeLine, fill, onSubmit })
  const idle = !composing && text.trim() === ''
  const sendButtonsShown = touch && !typing && picked === null && idle
  const fight = useFightButtons({
    shown: sendButtonsShown,
    combat,
    room,
    knownSpells,
    mana,
    inventory,
    events,
    actions,
    onSubmit,
    onBeforeSend: dismiss,
  })
  // 고쳐 쓴 글을 두드리는 동안 그 자리에 온 동작, 말하기, 주문이 나가는 것을 막는다. 이름 버튼 뒤에는 동작을 이어
  // 누르므로 막지 않는다.
  const tapGuard = useTapGuard()
  const fillFromBar = (next: string, at: number): void => {
    // 이때 줄에 있는 채우는 버튼은 고쳐 쓴 글뿐이다.
    if (unknown !== null) tapGuard.note(at)
    presses.fillFromBar(next)
  }
  // 채운 글을 보냈거나 고쳤으면 두드리던 자리가 아니므로 막지 않는다.
  const isRapidTap = (at: number): boolean => filled && tapGuard.blocks(at)
  const runFromBar = (command: string, byPointer: boolean, at: number): void => {
    if (!isRapidTap(at)) presses.run(command, byPointer)
  }
  const castFromBar = (spell: string, target: CastTarget, at: number): boolean => {
    if (isRapidTap(at)) return false
    actions.cast(spell, target)
    return true
  }
  // `도망`과 줄 끝의 버튼은 명령 대기열을 거치지 않아 여기서 물린다.
  const dismissing = (send: () => void) => () => {
    dismiss()
    send()
  }

  // 터치 화면에서는 입력줄 대신 추천 줄이 고른 말을 보인다. 대화 중인 글은 답이라 고른 말이 아니다.
  const pickedWord = touch && !composing ? text.trim() : ''
  const clearPicked = (): void => {
    changeLine(typedLine(''))
    focusLine()
  }

  // 입력줄이 없는 동안에는 그 대신 `입력`이 있다. 대화 중에는 답할 곳이 보이게 늘 둔다.
  const lineShown = !touch || typing || composing

  // 초점이 있던 `닫기`가 서랍과 함께 사라지므로 먼저 옮긴다.
  const closeToMenu = () => {
    menuRef.current?.focus()
    closeDrawer()
  }

  return (
    <div
      className={areaClassName({ fighting, writing: boxOpen, withDrawer: shownSpells !== null })}
      inert={inert}
      onFocus={onFocus}
    >
      {fighting && <p className="visually-hidden">교전 중</p>}
      {shownSpells !== null && (
        <SpellDrawer
          spells={shownSpells}
          mana={mana}
          text={text}
          onFill={presses.fillFromDrawer}
          onClose={narrow ? closeToMenu : undefined}
          closeFocusHandlers={spellFocus.handlers}
        />
      )}
      <div className={styles.content}>
        {!typing && exitRow?.(spellToggle)}
        {!typing && (
          <SuggestionBar
            suggestions={suggestions}
            text={text}
            idle={idle}
            fight={fight}
            favorites={
              sendButtonsShown && unknown === null
                ? { commands: favoriteCommands, onPress: onSubmit }
                : null
            }
            fleeOff={touch && cannotFlee(combat)}
            picked={
              pickedWord === '' ? null : { text: pickedWord, onClear: clearPicked, focusHandlers }
            }
            marksNext={touch}
            guardsHide={touch}
            onMore={moreInRoom ? onOpenRoom : null}
            canTrain={
              characterClass !== null && canTrainHere(characterClass, room?.trainingClass ?? null)
            }
            canUpDmg={characterClass !== null && canUseUpDmg(characterClass)}
            spellToggle={narrow ? null : spellToggle}
            spellToggleFocus={{ ref: spellFocus.toggleRef, ...spellFocus.handlers }}
            arriving={typingMode.closedByKeyboard}
            blocksPress={blocksDialogTap}
            onFill={fillFromBar}
            onRun={runFromBar}
            onCast={castFromBar}
            onFlee={dismissing(actions.flee)}
            onHide={dismissing(actions.hide)}
            onTrain={dismissing(actions.train)}
            onUpDmg={dismissing(actions.upDmg)}
            disabled={disabled}
          />
        )}
        {!lineShown && (
          <button
            {...focusHandlers}
            ref={typingMode.openButtonRef}
            id={OPEN_LINE_ID}
            type="button"
            className={styles.open}
            onKeyDown={preventHeldEnter}
            onClick={(event) => {
              if (!isRepeatedClick(event)) typingMode.open()
            }}
          >
            입력
          </button>
        )}
        {typing && (
          <TellButton
            suggestion={tellSuggestion(suggestions)}
            text={text}
            onRun={runFromBar}
            disabled={disabled}
            focusHandlers={focusHandlers}
          />
        )}
        {lineShown && (
          <LineEntry
            {...commandLine}
            compose={compose}
            onPointerClose={markPointerClose}
            line={line}
            onLineChange={changeLine}
            held={held}
            saying={saying}
            focusRequest={focusRequest}
            onClose={typing ? typingMode.close : undefined}
            formRef={typingMode.lineRef}
            focusHandlers={focusHandlers}
            onInputFocus={touch ? typingMode.noteInputFocus : undefined}
            blocksPress={blocksDialogTap}
            disabled={disabled}
          />
        )}
        {!narrow && (
          <ExtraInputs
            channelFilter={channelFilter}
            textSize={textSize}
            tellSound={tellSound}
            inert={boxOpen}
            focusHandlers={settingsFocusHandlers}
          />
        )}
      </div>
    </div>
  )
}

function ExtraInputs({
  channelFilter,
  textSize,
  tellSound,
  inert,
  focusHandlers,
}: {
  channelFilter: ChannelFilterState
  textSize: TextSizeState
  tellSound: TellSoundState
  inert: boolean
  focusHandlers: FocusHandlers | undefined
}) {
  return (
    <details className={styles.details} inert={inert} {...focusHandlers}>
      <summary className={styles.summary}>추가 입력</summary>
      <div className={styles.extra}>
        <ChannelFilter hidden={channelFilter.hidden} onToggle={channelFilter.toggle} />
        <TextSizePicker size={textSize.size} onChoose={textSize.choose} />
        <TellSoundCheckbox on={tellSound.on} onChoose={tellSound.choose} />
      </div>
    </details>
  )
}
