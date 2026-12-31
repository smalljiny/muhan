import type { WorldTickSlot } from './worldClock.js'

/** 부팅이 월드 시계에 싣는 슬롯 묶음. 인스턴스 생성은 부팅(`index.ts`)이 하고 여기서는 순서만 정한다. */
export interface WorldSlotSources {
  /** 게임시각 진행(150초마다 Time++). */
  readonly gameTime: WorldTickSlot
  /** 잠력격발 만료(#249) — 지연 바인딩 슬롯. */
  readonly upDmgExpiry: WorldTickSlot
  /** worldRuntime 슬롯(creatureTick·스폰) — 받은 순서 그대로 싣는다. */
  readonly runtime: readonly WorldTickSlot[]
  /** 플레이어 health-pulse(재생·DoT) — 지연 바인딩 슬롯. */
  readonly healthPulse: WorldTickSlot
  /** 누적 접속 시간(playedSeconds) — 지연 바인딩 슬롯. */
  readonly playTime: WorldTickSlot
  /** 싸움 상태 검사(`combat:state`) — 지연 바인딩 슬롯. */
  readonly combatState: WorldTickSlot
}

/** 슬롯 등록 seam — `WorldClock.register`의 반환값(해제 함수)은 쓰지 않는다. */
export interface WorldSlotRegistrar {
  register(slot: WorldTickSlot): void
}

/**
 * 월드 시계에 부팅 슬롯을 등록한다 — gameTime → upDmgExpiry → runtime 슬롯 → healthPulse → playTime →
 * combatState.
 *
 * 출구 자동 재잠금·재닫힘(check_exits)은 슬롯이 아니다. 오라클처럼 방에 들어올 때 그 방만 평가하며
 * `worldRuntime.onRoomEntered` 훅이 맡는다(room.c:20-50).
 *
 * WorldClock은 등록 순으로 슬롯을 동기 호출하고 한 틱 안의 `now`가 같으므로, 등록 순서가 곧 실행 순서다.
 * 잠력격발 만료는 worldRuntime 슬롯(creatureTick) **앞**이어야 한다(#249 D19): `now = until + 1` 틱에 만료
 * 처리기가 전투상태를 먼저 재조립해야 같은 틱 몬스터 자동 반격(등록 전투상태를 그대로 읽는다)이 PUPDMG 없이
 * 판정된다. health-pulse 뒤에 두면 반격이 낡은 PUPDMG(다중공격 굴림·맨손 +5)를 읽는다. 재생·DoT(health-pulse)도
 * 만료 뒤에 돈다. 순서는 `registerWorldSlots.test.ts`가 고정한다.
 * 누적 접속 시간은 다른 슬롯이 읽지 않아 health-pulse 뒤 어디여도 된다.
 * 싸움 상태 검사는 맨 뒤여야 한다. 앞 슬롯(몬스터의 선공·배회·사망, 재생·DoT)이 바꾼 결과를 같은 틱에 알린다.
 */
export function registerWorldSlots(clock: WorldSlotRegistrar, sources: WorldSlotSources): void {
  clock.register(sources.gameTime)
  clock.register(sources.upDmgExpiry)
  for (const slot of sources.runtime) clock.register(slot)
  clock.register(sources.healthPulse)
  clock.register(sources.playTime)
  clock.register(sources.combatState)
}
