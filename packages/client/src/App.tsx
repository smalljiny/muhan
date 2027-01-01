// 전송 셸 최상위 — WsClient를 유일하게 인스턴스화하고, 스냅샷을 useSyncExternalStore로 구독해
// 경량 컴포넌트에 데이터/콜백을 주입한다. socketFactory는 테스트 주입용 seam(미주입 시 실제 WebSocket).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import styles from './App.module.css'
import { unknownVerbOf } from './commandLine/commandCorrections'
import { COMMAND_QUEUE_FULL_TEXT } from './commandLine/commandQueue'
import { PLAIN_COMMAND_TEXT } from './commandLine/commandText'
import { favoriteCandidates } from './commandLine/favoriteCommands'
import { interpretCommandLine } from './commandLine/interpretCommandLine'
import { useCommandHistory } from './commandLine/useCommandHistory'
import { useCommandQueue } from './commandLine/useCommandQueue'
import { useComposer } from './commandLine/useComposer'
import type { OverlaidErrors } from './components/ErrorOverlay'
import { EntryScreen } from './components/EntryScreen'
import type { GameLogHandle } from './components/GameLog'
import { GameScreen } from './components/GameScreen'
import { Header } from './components/Header'
import type { UnknownCommand } from './components/InputArea'
import { useChannelFilter } from './components/useChannelFilter'
import { useCharacterDraft } from './components/useCharacterDraft'
import { useFavoriteCommands } from './components/useFavoriteCommands'
import { useFirstSteps } from './components/useFirstSteps'
import { useFirstTimeTips } from './components/useFirstTimeTips'
import { useNarrowViewport, useTouchLayout } from './components/useNarrowViewport'
import { useOptionsButton } from './components/useOptionsButton'
import { useRegionMap } from './components/useRegionMap'
import { useSettingsFocus } from './components/useSettingsFocus'
import { useTellSound } from './components/useTellSound'
import { useTextSize } from './components/useTextSize'
import { useVisibleViewport } from './components/useVisibleViewport'
import { useLogout } from './session/useLogout'
import { isInGame, WsClient, type SocketFactory, type TipKind } from './transport/wsClient'
import { useGameActions } from './useGameActions'

// 게임 소켓 URL을 현재 페이지 origin에서 파생한다(하드코딩 host 금지). same-origin이라야 로그인이
// 심은 세션 쿠키가 upgrade에 첨부된다 — dev는 Vite(5173)가 `/game`을 API 서버로 프록시하고,
// prod는 서빙 호스트가 직접 처리한다. WS URL의 origin이 쿠키 첨부 기준이므로 별도 host를 두면 401난다.
function gameSocketUrl(): string {
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${window.location.host}/game`
}

export interface AppProps {
  socketFactory?: SocketFactory
  /** 로그아웃한다. 했으면 참으로 끝나고 부르는 쪽이 App을 떼어 낸다. 주지 않으면 `로그아웃` 버튼이 없다. */
  onLogout?: () => Promise<boolean>
  /** 소켓이 열린 적 없이 닫혔다. 로그인이 끝나 거부된 것일 수 있다. */
  onSocketUnopened?: () => void
}

export function App({ socketFactory, onLogout, onSocketUnopened }: AppProps = {}) {
  // 단일 WsClient 인스턴스를 마운트 동안 유지한다(렌더마다 재생성 금지).
  const clientRef = useRef<WsClient | null>(null)
  if (clientRef.current === null) {
    clientRef.current = new WsClient({ url: gameSocketUrl(), socketFactory })
  }
  const client = clientRef.current

  const subscribe = useCallback((listener: () => void) => client.subscribe(listener), [client])
  const getSnapshot = useCallback(() => client.getSnapshot(), [client])
  const snapshot = useSyncExternalStore(subscribe, getSnapshot)

  useEffect(() => {
    if (onSocketUnopened === undefined) return
    return client.subscribeUnopened(onSocketUnopened)
  }, [client, onSocketUnopened])

  // 마운트 시 1회 연결, 언마운트 시 정리. StrictMode 이중 마운트에도 idempotent하다.
  useEffect(() => {
    client.connect()
    return () => client.disconnect()
  }, [client])

  // 마지막으로 보낸 줄(줄임말이면 조각)이 모르는 명령이면 그 줄. 추천 버튼이 이것으로 고쳐 쓴 글을 보인다.
  const [unknownCommand, setUnknownCommand] = useState<UnknownCommand | null>(null)
  // 재접속하면 입력줄이 다시 만들어지므로 이전 명령은 여기에 둔다.
  const { entries: history, remember } = useCommandHistory()
  // 입력줄에서 받은 명령을 친 그대로 로그에 남기고 기억한다. 해석하지 못하거나 거부할 줄도 남기고 빈 줄은 남기지 않는다.
  const acceptCommandLine = useCallback(
    (text: string) => {
      // 조각이 없는 줄임말은 보내는 줄이 없으므로 여기서도 지운다.
      setUnknownCommand(null)
      if (text.trim() === '') return
      client.logCommand(text)
      remember(text)
    },
    [client, remember],
  )
  // 글쓰기와 대화의 composer(post-office-mail OQ6) — 쓰기 허락 이벤트로 열리고, 연결·단계·캐릭터가 바뀌면 버린다.
  const composer = useComposer({
    events: snapshot.events,
    resetKey: `${snapshot.status}|${snapshot.session.phase}|${snapshot.session.characterId ?? ''}`,
    send: (command) => client.send(command),
    notice: (message) => client.rejectLocally(message),
    log: (message) => client.logNotice(message),
  })
  const { phase, lastError } = snapshot.session
  const entered = isInGame(phase)
  const queueActive = snapshot.status === 'ready' && entered && !composer.active
  // 연결이 끊기거나 대화, 글쓰기가 열리면 지운다. 끝난 뒤에도 되살아나지 않는다.
  if (!queueActive && unknownCommand !== null) setUnknownCommand(null)
  const viewMap = (regionId?: number) => client.viewMap(regionId)
  // 한 줄로 받는 대화는 막지 않는다. 글쓰기 칸이 열리면 닫는다.
  const regionMap = useRegionMap({
    mapState: snapshot.mapState,
    viewMap,
    refreshMap: (regionId) => client.viewMap(regionId, { automatic: true }),
    usable: snapshot.status === 'ready' && entered && composer.draft == null,
  })
  const { open: openMap } = regionMap
  // 명령 입력란 한 줄 — 아이템 명령이면 구조화 명령, 로컬 거부면 로그의 거절 줄, 그 밖은 원문 debug:echo(#264 G4).
  const runCommandLine = (text: string) => {
    const result = interpretCommandLine(text)
    setUnknownCommand(unknownVerbOf(text) === null ? null : { text })
    switch (result.kind) {
      case 'command':
        // 지도는 답이 와야 열리므로 청한 것을 기억한다. 명령은 친 때에 이미 로그에 남겼다.
        if (result.command.type === 'map:view') openMap(viewMap, 'command')
        else client.send(result.command)
        break
      case 'reject':
        client.rejectLocally(result.message)
        break
      case 'passthrough':
        client.sendEcho(text)
        break
    }
  }
  // 입력란 제출과, 글을 그대로 보내는 추천, 표, `설정`, `도움말`의 버튼과 싸움 버튼의 기술, 자주 쓰는 명령만 명령 대기열을 거친다 — 줄임말이면 조각을 첫 조각 즉시·이후 100ms 간격으로 넘기고(D12),
  // 연결 ready·진입 단계를 벗어나거나 composer가 열리면 남은 줄을 버린다. 그 밖의 버튼은 거치지 않는다.
  const submitCommandLine = useCommandQueue({
    aliases: snapshot.aliases,
    active: queueActive,
    onAccept: acceptCommandLine,
    onFull: () => client.rejectLocally(COMMAND_QUEUE_FULL_TEXT),
    run: runCommandLine,
  })
  // 설정 표와 도움말은 로그의 전체 탭에만 있으므로 그 탭의 바닥을 보이고, 친 것처럼 보낸다.
  const logRef = useRef<GameLogHandle>(null)
  const submitShown = (text: string) => {
    logRef.current?.showLatest()
    submitCommandLine(text)
  }
  const cannotSubmit = snapshot.status !== 'ready' || composer.active
  const optionsButton = useOptionsButton({
    disabled: cannotSubmit,
    onClick: () => submitShown(PLAIN_COMMAND_TEXT.options),
  })
  const logout = useLogout(onLogout)
  // 연결이 끊겨 있어도 나갈 수 있어야 하므로 늘 눌린다.
  const logoutButton = useOptionsButton({ disabled: false, onClick: () => void logout.logOut() })
  // 게임 화면이 따로 구독하면 머리글보다 먼저 바뀌어 초점을 옮길 버튼이 아직 없을 수 있으므로 여기서 정해 넘긴다.
  const narrow = useNarrowViewport()
  const touch = useTouchLayout()
  const settingsFocusHandlers = useSettingsFocus({
    narrow,
    entered,
    // 좁아질 때 방 패널은 닫혀 있어 `메뉴`를 가리킨다.
    menuRef: regionMap.buttonRef,
    headerButtons: [optionsButton.ref, logoutButton.ref],
  })
  const actions = useGameActions(client)
  // 만들던 캐릭터. 게임 소켓이 다시 붙어도 남고, 게임에 들어가거나 로그아웃하면 버린다.
  const creation = useCharacterDraft(snapshot, (request) => client.createCharacter(request))
  const reconnect = useCallback(() => client.reconnect(), [client])
  const disconnect = useCallback(() => client.disconnect(), [client])
  const errors: OverlaidErrors = {
    error: lastError,
    onDismissError: () => client.dismissError(),
    logoutFailed: logout.failed,
    onDismissLogoutFailed: logout.dismiss,
  }
  // 로그에서 끈 채팅 채널 — 서버와 무관한 이 브라우저의 표시 설정이다. 저장소를 못 쓰는 브라우저에서도 재접속 뒤까지
  // 남도록, 재접속 때 사라지는 게임 화면이 아니라 여기에 둔다. composer는 거르지 않은 이벤트를 받는다.
  const channelFilter = useChannelFilter()
  // 처음 들어온 사람의 안내를 닫았는지도 같은 까닭으로 여기에 둔다.
  const firstSteps = useFirstSteps()
  // 처음 생긴 일의 안내도 같은 까닭으로 여기에 둔다. 재접속해도 이미 판정한 이벤트를 다시 보지 않는다.
  const logTip = useCallback((kind: TipKind, text: string) => client.logTip(kind, text), [client])
  useFirstTimeTips({ events: snapshot.events, hidden: channelFilter.hidden, touch, log: logTip })
  // 글자 크기도 같은 까닭으로 여기에 둔다. 접속 화면의 글자도 같은 크기다.
  const textSize = useTextSize()
  // 이야기 소리를 켰는지도 같은 까닭으로 여기에 둔다.
  const tellSound = useTellSound()
  // 자주 쓰는 명령도 같은 까닭으로 여기에 둔다.
  const favorites = useFavoriteCommands(snapshot.session.characterId)
  // 이전 명령을 모두 해석할 수 있어, 로그가 바뀔 때마다 다시 세지 않는다.
  const { aliases } = snapshot
  const { commands: favoriteTexts } = favorites
  const candidates = useMemo(
    () => favoriteCandidates({ history, aliases, favorites: favoriteTexts }),
    [history, aliases, favoriteTexts],
  )
  // 화면 키보드가 열려도 레이아웃이 줄지 않는 브라우저에서, 머리글과 입력줄을 키보드 위의 보이는 자리에 둔다. 입력줄은
  // 보이는 크기로 키보드가 내려간 것을 안다.
  const { fit, size: visibleSize } = useVisibleViewport(touch)

  return (
    <div
      className={fit === null ? styles.app : `${styles.app} ${styles.fitted}`}
      style={fit ?? undefined}
    >
      <Header
        room={entered ? snapshot.room : null}
        status={snapshot.status}
        stats={entered ? snapshot.stats : null}
        statsStale={snapshot.statsStale}
        onReconnect={reconnect}
        onDisconnect={disconnect}
        onBack={creation.creating ? creation.close : null}
        optionsButton={
          entered && !narrow
            ? { ...optionsButton.press, ref: optionsButton.ref, ...settingsFocusHandlers }
            : null
        }
        // 진입하기 전에는 `설정` 패널이 없어 좁은 화면에서도 머리글에 둔다.
        logoutButton={
          onLogout !== undefined && (!entered || !narrow)
            ? { ...logoutButton.press, ref: logoutButton.ref, ...settingsFocusHandlers }
            : null
        }
        inert={regionMap.fullScreen}
      />
      {entered ? (
        <GameScreen
          snapshot={snapshot}
          actions={actions}
          // composer 활성 중 줄은 별칭 확장·대기열·명령 해석을 거치지 않고 composer로 간다(빈 줄 포함).
          commandLine={{
            onSubmit: composer.active ? composer.submitLine : submitCommandLine,
            placeholder: composer.prompt,
            allowEmpty: composer.active,
            composing: composer.active,
            hint: composer.hint,
            compose: composer.draft && {
              draft: composer.draft,
              onSend: composer.sendDraft,
              onCancel: composer.cancelDraft,
            },
            history: composer.active ? undefined : history,
            unknownCommand,
            aliases: snapshot.aliases,
          }}
          channelFilter={channelFilter}
          firstSteps={firstSteps}
          textSize={textSize}
          tellSound={tellSound}
          favorites={{ ...favorites, candidates }}
          regionMap={regionMap}
          errors={errors}
          logRef={logRef}
          narrow={narrow}
          touch={touch}
          visibleSize={visibleSize}
          settings={{
            optionsButton: optionsButton.press,
            logoutButton: onLogout === undefined ? null : logoutButton.press,
            focusHandlers: settingsFocusHandlers,
          }}
          onHelp={cannotSubmit ? null : () => submitShown(PLAIN_COMMAND_TEXT.help)}
        />
      ) : (
        <EntryScreen
          status={snapshot.status}
          session={snapshot.session}
          creation={creation}
          errors={errors}
          onSelectCharacter={(characterId) => client.selectCharacter(characterId)}
          onDeleteCharacter={(characterId, confirm) => client.deleteCharacter(characterId, confirm)}
        />
      )}
    </div>
  )
}
