// 진입한 뒤의 게임 화면. 페이지는 스크롤하지 않고 로그와 양옆 패널이 각자 스크롤한다.
// - 넓은 화면: 나, 로그와 입력 영역, 방의 세 칸.
// - 좁은 화면: 한 단이고 세 패널은 `메뉴`에서 골라 아래에서 연다. 터치 화면에서는 추천 줄의 `더 보기`도 방 패널을 연다.
//   `설정` 패널과 `메뉴`가 든 출구 줄은 이때만 그린다. 터치 배치에서는 출구 줄, 방 패널, 소지품 패널이
//   누르던 자리로 온 다른 버튼을 막게 하고, 처음 들어온 사람의 안내가 버튼으로 하는 법을 적게 하며, `설정` 패널에
//   자주 쓰는 명령을 고르는 구역을 둔다. 고른 명령은 입력 영역에도 넘겨 추천 줄의 버튼이 된다. 전당포와 수리점에서는
//   소지품 패널이 배치와 상관없이 막는다.
// 품목 표에서 고른 상품과 설정 표가 입력줄에 채울 말은 로그와 입력 영역이 함께 쓰므로 여기서 든다.
// 싸움 상태와 이벤트는 입력 영역에 넘겨, 윗선의 색과 터치 화면의 싸움 버튼, `도망`의 흐림을 정하게 한다. 싸우는 상대는 방
// 패널에도 넘겨, 그 몬스터의 행에 `교전 중`을 적게 한다.
// 폭이 바뀌어도 로그와 입력 영역은 같은 자리에 남아, 쓰던 글과 고른 탭이 사라지지 않는다.
import { useCallback, useRef, useState, type Ref } from 'react'

import type { GameActions } from '../useGameActions'
import type { WsClientSnapshot } from '../transport/wsClient'
import type { RoomState } from '../transport/roomState'
import { ErrorOverlay, type OverlaidErrors } from './ErrorOverlay'
import { ExitRow } from './ExitRow'
import type { FavoriteCommandPickerProps } from './FavoriteCommandPicker'
import { GameLog, type GameLogHandle } from './GameLog'
import { GameMenu } from './GameMenu'
import styles from './GameScreen.module.css'
import type { PickedProduct } from './logTable'
import { InputArea, type CommandLineProps, type FillRequest } from './InputArea'
import { RegionMap } from './RegionMap'
import { RoomPanel, type RoomPanelProps } from './RoomPanel'
import { SelfPanel } from './SelfPanel'
import { SettingsPanel, type SettingsPanelProps } from './SettingsPanel'
import { SidePanel } from './SidePanel'
import type { ChannelFilterState } from './useChannelFilter'
import type { FirstStepsState } from './useFirstSteps'
import { tradeFacilityOf } from './useItemTrade'
import { useMovedButtonFocus } from './useMovedButtonFocus'
import { usePanelSheet, type PanelSheet } from './usePanelSheet'
import type { RegionMapView } from './useRegionMap'
import type { FocusHandlers } from './useFocusKeeper'
import type { TellSoundState } from './useTellSound'
import type { TextSizeState } from './useTextSize'
import type { VisibleSize } from './useVisibleViewport'

/** `설정` 패널의 두 버튼과, 폭이 바뀔 때 옮길 초점. */
interface SettingsControls extends Pick<SettingsPanelProps, 'optionsButton' | 'logoutButton'> {
  focusHandlers: FocusHandlers
}

export interface GameScreenProps {
  snapshot: WsClientSnapshot
  actions: GameActions
  commandLine: CommandLineProps
  channelFilter: ChannelFilterState
  firstSteps?: FirstStepsState
  textSize: TextSizeState
  tellSound: TellSoundState
  /** 자주 쓰는 명령. 터치 배치의 `설정` 패널에서 고르고 추천 줄에 버튼으로 둔다. */
  favorites?: FavoriteCommandPickerProps
  regionMap: RegionMapView
  errors: OverlaidErrors
  logRef?: Ref<GameLogHandle>
  /** 한 단 배치인지. 사라지는 버튼과 새 버튼이 한 커밋에서 바뀌도록 App이 정한다. */
  narrow: boolean
  /** 한 단 배치를 손가락으로 쓰는지. */
  touch: boolean
  /** 화면 키보드 위의 보이는 크기. 모르면 null이다. */
  visibleSize: VisibleSize | null
  /** 주지 않으면 `설정` 패널이 없다. */
  settings?: SettingsControls
  /** 메뉴의 `도움말`. 미연결이거나 글쓰기나 한 줄 대화 중이라 못 쓰면 null이다. */
  onHelp: (() => void) | null
}

/** 품목 표에서 고른 상품. 다른 방의 상점에서는 같은 부름말이 다른 물건을 부를 수 있어, 방이 바뀌면 푼다. */
function usePickedProduct(roomId: number | null) {
  const [picked, setPicked] = useState<PickedProduct | null>(null)
  const [lastRoomId, setLastRoomId] = useState(roomId)
  if (roomId !== lastRoomId) {
    setLastRoomId(roomId)
    setPicked(null)
  }
  return [picked, setPicked] as const
}

export function GameScreen({
  snapshot,
  actions,
  commandLine,
  channelFilter,
  firstSteps,
  textSize,
  tellSound,
  favorites,
  regionMap,
  errors,
  logRef,
  narrow,
  touch,
  visibleSize,
  settings,
  onHelp,
}: GameScreenProps) {
  const {
    room,
    stats,
    inventory,
    appraisal,
    options,
    knownSpells,
    combat,
    events,
    olderChat,
    commands,
    session,
  } = snapshot
  const selfCharacterId = session.characterId
  const [picked, setPicked] = usePickedProduct(room?.roomId ?? null)
  const [fillRequest, setFillRequest] = useState<FillRequest | null>(null)
  // 표를 메모하므로 두 콜백의 참조를 유지한다.
  const pickProduct = useCallback(
    (product: PickedProduct) => {
      setPicked(product)
      setFillRequest(product)
    },
    [setPicked],
  )
  const fillFromTable = useCallback(
    (callWord: string) => {
      setPicked(null)
      setFillRequest({ callWord })
    },
    [setPicked],
  )
  // 글쓰기 칸이 열린 동안에는 칸, 로그, `도망`만 쓴다. 한 줄로 받는 대화는 막지 않는다.
  const boxOpen = commandLine.compose != null
  const { shown: shownMap } = regionMap
  const mapOpen = shownMap !== null
  // 화면 전체로 연 지도는 뒤의 것을 모두 막는다.
  const covered = regionMap.fullScreen
  // 로그가 지도에 가려지면 지도의 내용에 겹친다. 화면 전체로 연 지도의 뒤에서는 로그와 함께 막혀, 닫으면 보인다.
  const errorsOnMap = mapOpen && !covered
  const errorOverlay = <ErrorOverlay {...errors} place={errorsOnMap ? 'map' : 'log'} />
  // 닫힌 소켓과 hello 전 새 소켓 구간의 송신을 막는다.
  const disabled = snapshot.status !== 'ready'
  const menuRef = useRef<HTMLButtonElement>(null)
  // usePanelSheet도 사라진 초점을 옮기므로 그보다 먼저 부른다.
  const mapButtonFocus = useMovedButtonFocus({ ref: regionMap.buttonRef, narrow, disabled })
  const { openPanel, open, openRoomAt, dismiss, sheet, exitRowFocus } = usePanelSheet({
    narrow,
    blocked: boxOpen,
    covered,
    menuRef,
  })
  // 방 패널이 보이면 `지도`와 출구는 그 안의 것을 쓴다. 출구 줄은 좁은 화면에만 있다.
  const roomPanelShown = !narrow || openPanel === 'room'
  const openMap = () => regionMap.open(actions.viewMap, 'button')
  const roomProps = { room, onMove: actions.move, disabled, guardsTaps: touch }
  return (
    <div className={styles.columns}>
      <SelfPanel
        sheet={sheet('self')}
        stats={stats}
        inventory={inventory}
        onDropItem={actions.dropItem}
        onRemoveItem={actions.removeItem}
        onEquipItem={actions.equipItem}
        onUseItem={actions.activateItem}
        facility={tradeFacilityOf(room?.services ?? [])}
        appraisal={appraisal}
        onTradeItem={actions.tradeItem}
        disabled={disabled}
        guardsTaps={touch}
      />
      <main className={styles.center}>
        {session.phase === 'resumed' && (
          <p className={styles.resumed} inert={covered}>
            재접속됨
          </p>
        )}
        <div className={styles.log}>
          <GameLog
            ref={logRef}
            events={events}
            olderChat={olderChat}
            commands={commands}
            hidden={channelFilter.hidden}
            selfCharacterId={selfCharacterId}
            gold={stats?.gold ?? null}
            onRun={commandLine.onSubmit}
            picked={picked}
            onPick={pickProduct}
            options={options}
            onFill={fillFromTable}
            onDeleteLetters={actions.deleteLetters}
            disabled={disabled}
            composing={commandLine.composing}
            firstSteps={firstSteps}
            touch={touch}
            onUnseenTell={tellSound.notify}
            tabbable={!mapOpen}
            inert={covered}
            overlay={!errorsOnMap && errorOverlay}
          />
          {shownMap !== null && (
            <RegionMap
              {...shownMap}
              fullScreen={covered}
              frameRef={regionMap.frameRef}
              onClose={regionMap.close}
              onViewRegion={regionMap.viewRegion}
              onPickRegion={regionMap.pickRegion}
              onToggleList={regionMap.toggleList}
              overlay={errorsOnMap && errorOverlay}
            />
          )}
        </div>
        <InputArea
          room={room}
          inventory={inventory}
          selfCharacterId={selfCharacterId}
          knownSpells={knownSpells}
          mana={stats?.mpCurrent ?? null}
          combat={combat}
          events={events}
          characterClass={stats?.class ?? null}
          actions={actions}
          commandLine={commandLine}
          channelFilter={channelFilter}
          textSize={textSize}
          tellSound={tellSound}
          favoriteCommands={favorites?.commands}
          picked={picked}
          onUnpick={() => setPicked(null)}
          fillRequest={fillRequest}
          disabled={disabled}
          inert={covered}
          // 연 패널이 이 영역을 덮으므로, 초점이 들어오면 패널을 닫아 가려진 채로 두지 않는다.
          onFocus={dismiss}
          narrow={narrow}
          touch={touch}
          visibleSize={visibleSize}
          menuRef={menuRef}
          onOpenRoom={openRoomAt}
          exitRow={
            narrow
              ? (spellToggle) => (
                  <ExitRow
                    {...roomProps}
                    {...exitRowFocus}
                    menu={
                      <GameMenu
                        {...mapButtonFocus}
                        buttonRef={menuRef}
                        mapButtonRef={roomPanelShown ? undefined : regionMap.buttonRef}
                        blocked={boxOpen || covered}
                        disabled={disabled}
                        onOpenMap={openMap}
                        onOpenPanel={open}
                        spellToggle={spellToggle}
                        onHelp={onHelp}
                      />
                    }
                    covered={roomPanelShown}
                    inert={boxOpen}
                  />
                )
              : null
          }
          settingsFocusHandlers={settings?.focusHandlers}
        />
      </main>
      <RoomSide
        sheet={sheet('room')}
        {...roomProps}
        selfCharacterId={selfCharacterId}
        onAttack={actions.attack}
        onTalk={actions.talk}
        onGetItem={actions.getItem}
        opponentIds={combat?.opponentIds}
        mapButton={{
          ...mapButtonFocus,
          ref: roomPanelShown ? regionMap.buttonRef : undefined,
          onOpen: openMap,
        }}
      />
      {narrow && settings !== undefined && (
        <SettingsPanel
          sheet={sheet('settings')}
          optionsButton={settings.optionsButton}
          logoutButton={settings.logoutButton}
          channelFilter={channelFilter}
          textSize={textSize}
          tellSound={tellSound}
          // 자주 쓰는 명령의 버튼은 터치 배치에서만 나온다.
          favorites={touch ? favorites : undefined}
          focusHandlers={settings.focusHandlers}
        />
      )}
    </div>
  )
}

interface RoomSideProps extends Omit<RoomPanelProps, 'room'> {
  sheet: PanelSheet
  room: RoomState | null
}

// 넓은 화면에서는 안의 방 구역에 이름이 있어 칸에는 붙이지 않는다. 아래에서 여는 패널은 초점을 받으므로 이름이 있어야 한다.
const ROOM_SHEET_NAME = { role: 'group', label: '방' } as const

/** 방 정보가 아직 없어도 칸은 남겨 로그의 폭이 흔들리지 않게 한다. */
function RoomSide({ sheet, room, ...props }: RoomSideProps) {
  return (
    <SidePanel sheet={sheet} {...(sheet.narrow ? ROOM_SHEET_NAME : {})} side="right">
      {room !== null && <RoomPanel room={room} {...props} />}
      {room === null && sheet.narrow && <p className={styles.waiting}>방 정보를 기다리는 중…</p>}
    </SidePanel>
  )
}
