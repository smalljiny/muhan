// 진입한 뒤의 게임 화면 — 나, 로그와 입력 영역, 방의 세 칸. 페이지는 스크롤하지 않고 로그와 양옆 칸이 각자 스크롤한다.
import type { GameActions } from '../useGameActions'
import type { WsClientSnapshot } from '../transport/wsClient'
import { GameLog } from './GameLog'
import styles from './GameScreen.module.css'
import { InputArea, type CommandLineProps } from './InputArea'
import { RoomPanel } from './RoomPanel'
import { SelfPanel } from './SelfPanel'
import type { ChannelFilterState } from './useChannelFilter'

export interface GameScreenProps {
  snapshot: WsClientSnapshot
  actions: GameActions
  commandLine: CommandLineProps
  channelFilter: ChannelFilterState
}

export function GameScreen({ snapshot, actions, commandLine, channelFilter }: GameScreenProps) {
  const { room, stats, inventory, events, session } = snapshot
  const selfCharacterId = session.characterId
  // 닫힌 소켓과 hello 전 새 소켓 구간의 송신을 막는다.
  const disabled = snapshot.status !== 'ready'
  return (
    <div className={styles.columns}>
      <SelfPanel
        stats={stats}
        inventory={inventory}
        onDropItem={actions.dropItem}
        onRemoveItem={actions.removeItem}
        onUseItem={actions.activateItem}
        disabled={disabled}
      />
      <main className={styles.center}>
        {session.phase === 'resumed' && <p className={styles.resumed}>재접속됨</p>}
        <GameLog events={events} hidden={channelFilter.hidden} selfCharacterId={selfCharacterId} />
        <InputArea
          room={room}
          selfCharacterId={selfCharacterId}
          actions={actions}
          commandLine={commandLine}
          channelFilter={channelFilter}
          disabled={disabled}
        />
      </main>
      {/* 방 정보가 아직 없어도 칸은 남겨 로그의 폭이 흔들리지 않게 한다. */}
      <div className={`${styles.side} ${styles.room}`}>
        {room !== null && (
          <RoomPanel
            room={room}
            selfCharacterId={selfCharacterId}
            onMove={actions.move}
            onAttack={actions.attack}
            onGetItem={actions.getItem}
            disabled={disabled}
          />
        )}
      </div>
    </div>
  )
}
