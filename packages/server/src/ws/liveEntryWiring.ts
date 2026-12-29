import { composeCharacterFlags } from '../character/flags.js'
import { shiftCharacterTimers } from '../character/timerShift.js'
import { assemblePlayerCombatState, toCarry } from '../combat/assemblePlayerCombatState.js'
import type { CombatRegistry } from '../combat/combatRegistry.js'
import type { CombatTimerMemory, CombatTimers } from '../combat/combatTimerMemory.js'
import type { HouseDirectory } from '../house/houseDirectory.js'
import {
  createLiveCharacterEntry,
  type LiveCharacterEntry,
  type LiveCharacterEntryDeps,
} from '../world/liveCharacterEntry.js'
import type { EntryLogger } from '../world/entryLogger.js'
import type { LiveCharacter } from '../world/liveCharacterRegistry.js'
import { CHARACTERS_COLLECTION } from '../world/markCharacterDirty.js'
import { reportInventoryIntegrity } from './inventoryIntegrityLog.js'
import { isolateCall, safeLogError } from './isolate.js'

/**
 * 진입 코어 조립에 필요한 라이브 월드 묶음의 부분집합 — `LiveWorldWiringBundle`이 구조적으로 만족한다.
 * 원시 `(collection, id)` seam(`peekPending`·`whenUnfenced`)은 여기서 'characters'로 좁힌다.
 */
export type LiveEntryBundle = Pick<
  LiveCharacterEntryDeps,
  'characterRepo' | 'liveRegistry' | 'peekPendingObjects' | 'now' | 'logger'
> & {
  readonly peekPending: (collection: string, id: string) => unknown
  readonly whenUnfenced: (collection: string, id: string) => Promise<void>
  /** 집 번호의 표. 없으면 모두 번호 0으로 본다. */
  readonly houseDirectory?: Pick<HouseDirectory, 'houseIdOf'>
}

/**
 * 호출자가 1회 만든 인스턴스를 그대로 넘기는 seam — presence 방송기와 격리한 방 훅은 이동 seam과 같은 참조여야
 * 한다(#3). 묶음의 원래 훅은 던질 수 있어 여기서 읽지 않는다.
 */
export type LiveEntryParts = Pick<
  LiveCharacterEntryDeps,
  | 'resolveRoom'
  | 'broadcastJoin'
  | 'broadcastLeave'
  | 'onRoomEntered'
  | 'onRoomLeft'
  | 'recordExploredRoom'
>

/**
 * 진입 코어를 단일 인스턴스로 조립한다. 호출자(liveWorldWiring)는 반환값을 liveWorldBinding·lifecyclePort에
 * 함께 넘긴다(#3).
 *
 * 원시 seam의 'characters' 좁힘은 **이 한 곳**에서만 한다(markCharacterDirty 관례 미러) — 좁힘이 흩어지면
 * 컬렉션 리터럴 오타가 조용한 "pending 없음"·"fence 없음"이 되어 미영속 진행도(#124)나 커밋된 금화가
 * 되돌아간다.
 */
export function assembleLiveEntry(
  bundle: LiveEntryBundle,
  parts: LiveEntryParts,
): LiveCharacterEntry {
  return createLiveCharacterEntry({
    characterRepo: bundle.characterRepo,
    liveRegistry: bundle.liveRegistry,
    resolveRoom: parts.resolveRoom,
    onRoomEntered: parts.onRoomEntered,
    onRoomLeft: parts.onRoomLeft,
    recordExploredRoom: parts.recordExploredRoom,
    broadcastJoin: parts.broadcastJoin,
    broadcastLeave: parts.broadcastLeave,
    peekPendingCharacter: (id) => bundle.peekPending(CHARACTERS_COLLECTION, id),
    peekPendingObjects: bundle.peekPendingObjects,
    // 은행 금화 fence 해제 대기 — hydrate가 저장소 조회 선형화 지점 전에 기다린다.
    whenUnfenced: (id) => bundle.whenUnfenced(CHARACTERS_COLLECTION, id),
    // 오프라인 타이머 보정(#250) — 단일 시계(bundle.now)와 이동 규칙을 연결 계층에서 주입한다(D11 순환 회피).
    now: bundle.now,
    shiftTimers: shiftCharacterTimers,
    houseIdOf: (id) => bundle.houseDirectory?.houseIdOf(id) ?? 0,
    logger: bundle.logger,
  })
}

/**
 * 진입 코어에 전투상태 등록을 덧씌운 entry — 배치 직후 전투상태를 조립해 레지스트리에 넣는다.
 *
 * **왜 `liveCharacterEntry`를 직접 고치지 않는가**: `world/`는 `combat/`을 import하지 않는다
 * (스펙 §3.2 — `liveCharacterRegistry`·`assemblePlayerCombatState`의 JSDoc이 같은 규약을 명시한다).
 * 진입 코어에 조립기를 넣으면 그 규약이 깨지고 world 계층이 전투 계층을 역참조하게 된다. 그래서
 * 연결 계층인 이 함수가 감싼다 — 방향은 ws→world·ws→combat로 유지되고, 두 도메인은 서로를 모른다.
 *
 * flags는 `composeCharacterFlags(character, now)`로 여기서 합성한다(조립기는 hex를 인자로만 받는
 * 순수 함수다 — `playerState.ts`의 주입 규약).
 *
 * ★ **등록된 상태가 있으면 `CombatStateCarry` 필드를 carry로 이어받는다**(공격 핸들러의 D4와 같은 규칙).
 * `entryCore.place`는 **멱등**이라 이미 점유자면 조기 반환하는데(`liveCharacterEntry.ts:218`),
 * 래퍼가 그 멱등성을 따라가지 않고 무조건 새 상태를 덮으면 **재접속이 진행 중 전투를 초기화한다** —
 * `nextAttackAt`이 0으로 돌아가 공격 쿨다운이 지워지고(재접속으로 연타 가능), 몬스터 반격이
 * 연결되는 시점(#99)에는 hp가 문서 값으로 복귀해 "재접속하면 회복"이 된다. grace 창 재접속은
 * 실재 경로다(#124 회귀 스위트가 그 창을 위해 존재한다).
 *
 * 등록 상태가 없으면(첫 로그인, 종결 뒤 재로그인) carry 없이 조립한다 — 캐릭터 문서의 hp·mp가 초기값이다.
 * 여기에 앞 세션의 `release`가 기억해 둔 만료 시각(`combatTimers`, #426)을 얹는다. 기록이 없으면 대기는 0이다.
 */
export function wrapLiveEntryWithCombat(
  entryCore: LiveCharacterEntry,
  parts: {
    readonly combatRegistry: CombatRegistry
    readonly now: () => number
    readonly logger: EntryLogger
    /** 세션 종결 적대 정리(G2c) — release의 첫 단계. */
    readonly clearEnmity: (characterId: string) => void
    /** 끝난 세션의 남은 대기·매혹 기록(#426). 던져도 격리한다 — 대기를 잃을 뿐 입장과 종결은 끝난다. */
    readonly combatTimers: CombatTimerMemory
  },
): LiveCharacterEntry {
  const logError = safeLogError(parts.logger)
  const takeTimers = (characterId: string, now: number): CombatTimers | undefined => {
    let timers: CombatTimers | undefined
    isolateCall(logError, { characterId }, '남은 대기 꺼내기 실패 — 대기 없이 들어간다', () => {
      timers = parts.combatTimers.take(characterId, now)
    })
    return timers
  }
  return {
    ...entryCore,
    place: (live: LiveCharacter) => {
      // 조립 출처는 **라이브 레지스트리의 기준 엔트리**(`entryCore.place`의 반환값)다. place는 멱등이라
      // 이미 점유자면 `register(live)`를 하지 않는데, 그때 인자로 받은 `live`는 hydrate했다가 버려진 문서다.
      // 그 버려진 문서로 조립하면 재접속~첫 공격 구간이 스테일 파생값(armor·thaco·level)으로 계산된다 —
      // carry가 지켜 주는 hp·mp·쿨다운 밖의 필드다. 지금은 다음 공격의 재조립이 덮어 주지만 몬스터 반격
      // tick(#99)이 붙으면 그 구간이 관측된다.
      const authoritative = entryCore.place(live)
      const characterId = authoritative.character._id
      const now = parts.now()
      const registered = parts.combatRegistry.get(characterId)
      // G3: 최초 입장일 때만 착용 slot 무효를 경고로 남긴다(던지지 않는다). 판정은 아래 carry와 같은
      // 기준(등록된 전투상태 없음)이다 — 재접속(멱등 조기 반환)은 전투상태가 남아 있어 반복하지 않고,
      // 축출·종결 뒤 새 로그인은 `release`가 전투상태를 지웠으므로 다시 남긴다. 진단 대상은 실제로
      // 등록된 기준 엔트리의 인벤토리다.
      if (registered === undefined) {
        reportInventoryIntegrity(parts.logger, characterId, authoritative.inventory)
      }
      const carry = registered === undefined ? undefined : toCarry(registered)
      const flags = composeCharacterFlags(authoritative.character, now)
      const assembled = assemblePlayerCombatState(authoritative, flags, carry)
      const timers = registered === undefined ? takeTimers(characterId, now) : undefined
      parts.combatRegistry.register({ ...assembled, ...timers })
      return authoritative
    },
    // 등록·제거를 같은 래퍼가 대칭으로 담당한다 — 제거를 lifecyclePort에만 두면 `entry.release`를
    // 포트 밖에서 부르는 호출자가 생겼을 때 전투상태가 남는다. `remove`는 미등록에 no-op이라
    // 어댑터의 제거와 중복돼도 무해하다.
    //
    // 세션 완전 종결(#197 G2c·D6)의 적대 정리도 여기서 한다 — 순서는 정리(격리) → 점유 해제 → 남은 대기
    // 기억(격리, #426) → 전투상태 제거.
    // `release`는 grace 만료·정상 종료·새 로그인 축출(`evictedByNewLogin`)·유휴 타임아웃·shutdown 모두에서
    // 실행되고, grace 안 재접속은 `rebind`라 여기 닿지 않는다 — link-dead 캐릭터의 적대는 유지된다.
    release: (characterId: string) => {
      parts.clearEnmity(characterId)
      entryCore.release(characterId)
      const state = parts.combatRegistry.get(characterId)
      if (state !== undefined) {
        isolateCall(logError, { characterId }, '남은 대기 기억 실패 — 종결은 계속한다', () =>
          parts.combatTimers.remember(state, parts.now()),
        )
      }
      parts.combatRegistry.remove(characterId)
    },
  }
}
