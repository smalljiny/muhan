// 전송 셸 최상위 — WsClient를 유일하게 인스턴스화하고, 스냅샷을 useSyncExternalStore로 구독해
// 경량 컴포넌트에 데이터/콜백을 주입한다. socketFactory는 테스트 주입용 seam(미주입 시 실제 WebSocket).
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type { ItemUseVerb } from 'shared'

import { interpretCommandLine } from './commandLine/interpretCommandLine'
import { useCommandQueue } from './commandLine/useCommandQueue'
import { useComposer } from './commandLine/useComposer'
import { ActionBar } from './components/ActionBar'
import { CastForm } from './components/CastForm'
import { ChannelFilter } from './components/ChannelFilter'
import { CharacterList } from './components/CharacterList'
import { CombatLog } from './components/CombatLog'
import { isCombatLogEvent } from './components/combatLogFilter'
import { CommandInput } from './components/CommandInput'
import { ConnectionStatus } from './components/ConnectionStatus'
import { EventLog } from './components/EventLog'
import { InventoryPanel } from './components/InventoryPanel'
import { OptionsForm } from './components/OptionsForm'
import { RoomPanel } from './components/RoomPanel'
import { SayInput } from './components/SayInput'
import { SessionErrorBanner } from './components/SessionErrorBanner'
import { SessionPrompt } from './components/SessionPrompt'
import { StatsPanel } from './components/StatsPanel'
import { filterEventStream } from './components/streamChannel'
import { useChannelFilter } from './components/useChannelFilter'
import {
  WsClient,
  type CastTarget,
  type LoggedEvent,
  type RoomState,
  type SocketFactory,
} from './transport/wsClient'

// 방이 아직 없을 때(room === null) CastForm에 넘길 빈 목록 — 렌더마다 새 배열을 만들지 않게 모듈 상수로 둔다.
const NO_CREATURES: RoomState['creatures'] = []
const NO_OCCUPANTS: RoomState['occupants'] = []

// 소지품 패널 종류별 사용 버튼 → 송신 명령(#205 T12.2). 물약 item:drink·두루마리 item:read, 막대는 원본 `사용`
// 명령(item:use)으로 보내 서버가 zap에 넘긴다(command9.c:540 위임).
const USE_SENDERS: Readonly<Record<ItemUseVerb, (client: WsClient, objectId: string) => boolean>> =
  {
    drink: (client, objectId) => client.drinkItem(objectId),
    read: (client, objectId) => client.readItem(objectId),
    zap: (client, objectId) => client.useItem(objectId),
  }

// 게임 소켓 URL을 현재 페이지 origin에서 파생한다(하드코딩 host 금지). same-origin이라야 dev 로그인이
// 심은 `__session` 쿠키가 upgrade에 첨부된다 — dev는 Vite(5173)가 `/game`을 API 서버로 프록시하고,
// prod는 서빙 호스트가 직접 처리한다. WS URL의 origin이 쿠키 첨부 기준이므로 별도 host를 두면 401난다.
function gameSocketUrl(): string {
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${window.location.host}/game`
}

interface SplitEvents {
  readonly combatEvents: readonly LoggedEvent[]
  readonly otherEvents: readonly LoggedEvent[]
}

// 수신 순서를 유지한 채 전투 로그 대상과 나머지로 나눈다(원본 배열은 건드리지 않는다).
function splitCombatEvents(events: readonly LoggedEvent[]): SplitEvents {
  return {
    combatEvents: events.filter((logged) => isCombatLogEvent(logged.event)),
    otherEvents: events.filter((logged) => !isCombatLogEvent(logged.event)),
  }
}

export interface AppProps {
  socketFactory?: SocketFactory
}

export function App({ socketFactory }: AppProps = {}) {
  // 단일 WsClient 인스턴스를 마운트 동안 유지한다(렌더마다 재생성 금지).
  const clientRef = useRef<WsClient | null>(null)
  if (clientRef.current === null) {
    clientRef.current = new WsClient({ url: gameSocketUrl(), socketFactory })
  }
  const client = clientRef.current

  const subscribe = useCallback((listener: () => void) => client.subscribe(listener), [client])
  const getSnapshot = useCallback(() => client.getSnapshot(), [client])
  const snapshot = useSyncExternalStore(subscribe, getSnapshot)

  // 마운트 시 1회 연결, 언마운트 시 정리. StrictMode 이중 마운트에도 idempotent하다.
  useEffect(() => {
    client.connect()
    return () => client.disconnect()
  }, [client])

  // 명령 입력란 한 줄 — 아이템 명령이면 구조화 명령, 로컬 거부면 오류 배너, 그 밖은 원문 debug:echo(#264 G4).
  const runCommandLine = useCallback(
    (text: string) => {
      const result = interpretCommandLine(text)
      switch (result.kind) {
        case 'command':
          client.send(result.command)
          break
        case 'reject':
          client.rejectLocally(result.message)
          break
        case 'passthrough':
          client.sendEcho(text)
          break
      }
    },
    [client],
  )
  // 편지 쓰기 composer(post-office-mail OQ6) — 이벤트 로그의 쓰기 허락으로 열리고, 연결·단계·캐릭터가 바뀌면 버린다.
  const composer = useComposer({
    events: snapshot.events,
    resetKey: `${snapshot.status}|${snapshot.session.phase}|${snapshot.session.characterId ?? ''}`,
    send: (command) => client.send(command),
    notice: (message) => client.rejectLocally(message),
  })
  // 입력란 제출만 명령 대기열을 거친다 — 줄임말이면 조각을 첫 조각 즉시·이후 100ms 간격으로 넘기고(D12),
  // 연결 ready·진입 단계를 벗어나거나 composer가 열리면 남은 줄을 버린다. 행동 막대·방 패널·말 입력란은 거치지 않는다.
  const queueActive =
    snapshot.status === 'ready' &&
    (snapshot.session.phase === 'entered' || snapshot.session.phase === 'resumed')
  const submitCommandLine = useCommandQueue({
    aliases: snapshot.aliases,
    active: queueActive && !composer.active,
    run: runCommandLine,
  })
  const reconnect = useCallback(() => client.reconnect(), [client])
  const selectCharacter = useCallback(
    (characterId: string) => client.selectCharacter(characterId),
    [client],
  )
  const move = useCallback((direction: string) => client.move(direction), [client])
  // 행 조작 송신 — 반환 boolean(송신 실패)은 버린다. 실패는 WsClient가 스냅샷 errors에 이미 기록한다.
  const attack = useCallback((instanceId: string) => client.attack(instanceId), [client])
  const getItem = useCallback((instanceId: string) => client.getItem(instanceId), [client])
  const dropItem = useCallback((objectId: string) => client.dropItem(objectId), [client])
  const removeItem = useCallback((objectId: string) => client.removeItem(objectId), [client])
  const activateItem = useCallback(
    (verb: ItemUseVerb, objectId: string) => USE_SENDERS[verb](client, objectId),
    [client],
  )
  // 인자 없는 명령 송신 — 반환 boolean은 위와 같은 이유로 버린다.
  const train = useCallback(() => client.train(), [client])
  const listInventory = useCallback(() => client.listInventory(), [client])
  const flee = useCallback(() => client.flee(), [client])
  const hide = useCallback(() => client.hide(), [client])
  const upDmg = useCallback(() => client.upDmg(), [client])
  // 도망수치 설정·해제 송신 — 반환 boolean은 위와 같은 이유로 버린다. 지금 폼이 다루는 키는 도망수치뿐이다.
  const setWimpy = useCallback((value?: number) => client.setOption('wimpy', value), [client])
  const clearWimpy = useCallback(() => client.clearOption('wimpy'), [client])
  // 방 채팅 송신 — 반환 boolean을 그대로 넘긴다. SayInput이 성공 시에만 초안을 비우고 실패 문구를 보인다(D15).
  const say = useCallback((text: string) => client.say(text), [client])
  // 주문 시전 송신 — 반환 boolean을 그대로 넘긴다. CastForm이 실패 시 `보내지 못했습니다.`를 보인다(D15).
  const cast = useCallback(
    (spell: string, target: CastTarget) => client.cast(spell, target),
    [client],
  )
  const dismissError = useCallback(() => client.dismissError(), [client])
  // 이벤트 로그에서 끈 채팅 채널 — 서버와 무관한 이 브라우저의 표시 설정이다.
  const channelFilter = useChannelFilter()

  // 같은 events 버퍼를 전투 로그 대상(isCombatLogEvent)과 나머지로 나눠 두 패널에 중복 없이 넘긴다.
  // 훅 규칙상 조건 분기·renderPhase 밖 최상위에서 계산하고, 버퍼 참조가 바뀔 때만 다시 나눈다.
  const { combatEvents, otherEvents } = useMemo(
    () => splitCombatEvents(snapshot.events),
    [snapshot.events],
  )
  // 끈 채널은 이벤트 로그에 그릴 때만 거른다 — composer와 전투 로그는 거르지 않은 이벤트를 받는다.
  const visibleOtherEvents = useMemo(
    () => filterEventStream(otherEvents, channelFilter.hidden, snapshot.session.characterId),
    [otherEvents, channelFilter.hidden, snapshot.session.characterId],
  )

  const { phase, characterList, activePrompt, lastError } = snapshot.session
  // 출구·명령 제출은 ready에서만 연다 — 닫힌 소켓·hello 전 새 소켓 구간의 송신을 UI에서 막는다(스펙 §3.5).
  // 선택·생성 단계(CharacterList·SessionPrompt)에는 적용하지 않는다.
  const controlsDisabled = snapshot.status !== 'ready'

  // activePrompt 존재 시에만 렌더되므로 promptId는 non-null이다. 클로저는 렌더 시점 스냅샷의
  // promptId를 캡처한다(값 가공 없이 그대로 전달 — sentinel·confirm 하드코딩 없음).
  function renderPrompt(prompt: NonNullable<typeof activePrompt>) {
    const reply = (value: string) => client.replyPrompt(prompt.promptId, value)
    return <SessionPrompt prompt={prompt} onSelectOption={reply} onSubmitText={reply} />
  }

  function renderPhase() {
    switch (phase) {
      case 'selecting':
        return (
          <>
            <CharacterList characters={characterList} onSelect={selectCharacter} />
            {activePrompt !== null && renderPrompt(activePrompt)}
          </>
        )
      case 'creating':
        return activePrompt !== null ? renderPrompt(activePrompt) : null
      case 'entered':
      case 'resumed':
        return (
          <>
            {phase === 'resumed' && <p>재접속됨</p>}
            {/* 스탯 패널은 진입 분기 맨 위 — 방 유무와 무관하게 렌더한다. 첫 character:stats 전(stats === null)에는
                패널이 대기 문구를 보인다. */}
            <StatsPanel stats={snapshot.stats} />
            {/* 서버가 해석되지 않은 방에서 이벤트 발생을 생략하므로 room === null 구간이 존재한다(스펙 §3.4).
                여기가 스냅샷의 두 서브트리(최상위 room + session.characterId)를 조인하는 첫 지점이다.
                서버는 방 단위 fan-out 캐시를 유지하려고 수신자와 무관한 같은 페이로드를 보내며
                occupants에 **본인을 포함**한다 — 제외는 소비자 책임이다(스펙 §4). 방 점유자를 쓰는
                후속 소비자(#116 델타 통지·#62 소셜)도 같은 규약을 적용해야 한다.
                RoomPanel 위에 렌더한다 — 이동 후 새 방이 이벤트 로그 위에서 바로 보여야 한다. */}
            {snapshot.room !== null && (
              <RoomPanel
                room={snapshot.room}
                selfCharacterId={snapshot.session.characterId}
                onMove={move}
                onAttack={attack}
                onGetItem={getItem}
                disabled={controlsDisabled}
              />
            )}
            {/* 방 패널과 행동 막대 사이 — 방 상태 바로 아래에서 내 소지품을 보고, 이어지는 행동 막대의 `소지품`
                버튼 결과(이벤트 로그 요약)와 위아래로 함께 읽힌다. 진입 스냅샷(inventory:snapshot{entry})은 방과
                별개로 오므로 방이 없어도(room === null) 무조건 렌더하고, 첫 스냅샷 전에는 패널이 대기 문구를 보인다. */}
            <InventoryPanel
              inventory={snapshot.inventory}
              onDropItem={dropItem}
              onRemoveItem={removeItem}
              onUseItem={activateItem}
              disabled={controlsDisabled}
            />
            {/* 소지품 패널 아래, 이벤트 로그 위 — 결과(progress:trained·소지품 요약)는 바로 아래 로그에, 거부는 오류
                배너에 기존 경로로 보인다. 방이 아직 없어도(room === null) 명령은 보낼 수 있어 무조건 렌더한다. */}
            <ActionBar
              onTrain={train}
              onListInventory={listInventory}
              onFlee={flee}
              onHide={hide}
              onUpDmg={upDmg}
              disabled={controlsDisabled}
            />
            {/* 행동 막대 바로 옆(아래) — 결과(character:options·character:optionCleared)는 이벤트 로그에, 거부는 오류
                배너에 기존 경로로 보인다. 방과 무관한 명령이라 room === null이어도 렌더한다. */}
            <OptionsForm onSet={setWimpy} onClear={clearWimpy} disabled={controlsDisabled} />
            {/* 행동 막대와 말 입력란 사이 — 결과(magic:cast)는 전투 로그에, 거부는 오류 배너에 기존 경로로 보인다.
                방이 없으면 대상은 `자신`뿐이다. 본인 제외는 RoomPanel과 같은 규약으로 CastForm이 맡는다. */}
            <CastForm
              creatures={snapshot.room?.creatures ?? NO_CREATURES}
              occupants={snapshot.room?.occupants ?? NO_OCCUPANTS}
              selfCharacterId={snapshot.session.characterId}
              onCast={cast}
              disabled={controlsDisabled}
            />
            {/* 주문 폼과 로그 사이 — 내 발화도 서버의 chat:said로 돌아와 아래 이벤트 로그에 보인다. */}
            <SayInput onSay={say} disabled={controlsDisabled} />
            {/* 전투·주문 이벤트는 전투 로그에, 그 밖의 이벤트는 이벤트 로그에 나눠 그린다(중복 없음). */}
            <CombatLog events={combatEvents} selfCharacterId={snapshot.session.characterId} />
            {/* 이벤트 로그 바로 위 — 로컬 표시 설정이라 미연결이어도 막지 않는다. */}
            <ChannelFilter hidden={channelFilter.hidden} onToggle={channelFilter.toggle} />
            <EventLog events={visibleOtherEvents} selfCharacterId={snapshot.session.characterId} />
            {/* composer 활성 중 줄은 별칭 확장·대기열·명령 해석을 거치지 않고 composer로 간다(빈 줄 포함). */}
            <CommandInput
              onSubmit={composer.active ? composer.submitLine : submitCommandLine}
              disabled={controlsDisabled}
              placeholder={composer.prompt}
              allowEmpty={composer.active}
              hint={composer.hint}
            />
          </>
        )
      default:
        return <p>연결 중…</p>
    }
  }

  return (
    <main>
      <h1>무한</h1>
      <ConnectionStatus status={snapshot.status} onReconnect={reconnect} />
      <SessionErrorBanner error={lastError} onDismiss={dismissError} />
      {renderPhase()}
    </main>
  )
}
