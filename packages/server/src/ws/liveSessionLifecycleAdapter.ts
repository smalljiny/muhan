import type { Character } from 'shared'
import type { SessionLifecyclePort, SessionEndContext } from './sessionLifecyclePort.js'
import type { LiveCharacterRegistry } from '../world/liveCharacterRegistry.js'
import type { MarkCharacterDirty } from '../world/markCharacterDirty.js'
import { applyVitals } from '../combat/applyVitals.js'
import type { CombatRegistry } from '../combat/combatRegistry.js'

/**
 * 라이브 세션 수명 어댑터 — 세션 종결 시 도메인 상태를 정리하는 `SessionLifecyclePort` 구현.
 *
 * 포트(`sessionLifecyclePort.ts`)·no-op 형제(`noopSessionLifecycleAdapter.ts`)와 같은 ws/ 레이어에
 * 둔다 — 이 어댑터는 세션 종결이라는 transport 수명 이벤트에 반응하는 ws 관심사이고, world/ 레지스트리·
 * 엔트리는 정상 방향(ws→world)으로 주입받는다. world/에 두면 도메인 레이어가 ws 포트를 역참조해
 * 레이어링이 뒤집힌다.
 *
 * 세션이 끝나면 네 단계를 순서대로 처리한다:
 *  1. 라이브 전투상태(hp·mp)를 캐릭터 문서로 되쓴다.
 *  2. 그 문서를 dirty로 표시해 다음 저장 주기에 영속화되게 한다(최종 방 currentRoom도 함께 실린다).
 *  3. Story 3의 release 코어로 방 점유(occupants)와 라이브 레지스트리 엔트리를 제거한다.
 *     전투상태 레지스트리 엔트리 제거도 그 release가 함께 담당한다(아래 "제거 담당자" 절). 전 방 몬스터의
 *     적 목록·원장에서 그 캐릭터를 지우는 정리(G2c)도 같은 release 래퍼가 맡는다.
 *
 * no-op 어댑터(createNoopSessionLifecycleAdapter)와 달리 이 어댑터는 실제 도메인 상태를 변이한다.
 * 단, 실 DB write는 하지 않는다 — markDirty로 side registry에만 기록하고 실 flush는 저장 스케줄러/
 * 셧다운 일괄 종료가 담당한다(§4 D5: markDirty만, saveNow 아님).
 *
 * ── 동기 시그니처 근거 ──────────────────────────────────────────────
 * onSessionEnd는 `SessionLifecyclePort`의 계약대로 동기다(sessionLifecyclePort.ts:31). 이 어댑터는
 * 인메모리 변이(occupants Set·레지스트리 Map)와 markDirty(동기 side registry 기록)만 하므로 async가
 * 필요 없다. 실 DB I/O는 포트 뒤가 아니라 저장 스케줄러의 비동기 flush에 있으므로 여기서 await하지 않는다.
 * 호출부(resolveDisconnect)가 try/catch로 감싸 어댑터가 던져도 transport teardown을 막지 않는다 —
 * 이 어댑터는 그 계약에 의존하지 않고 정상 경로에서 던지지 않는다.
 *
 * ── dirty-before-release 순서(D-A1 / T6.3) ─────────────────────────
 * markCharacterDirty를 release보다 **먼저** 호출한다. 방 위치의 단일 출처는 `live.character.currentRoom`이며
 * (D-A1), release가 레지스트리 엔트리를 제거하면 그 값을 더 이상 읽을 수 없다. 따라서 종료 시점의 방을
 * 먼저 스냅샷으로 뽑아 markDirty한 뒤 release로 정리해야, 마지막에 있던 방이 정확히 영속화된다.
 *
 * ── 전투상태 되쓰기는 markCharacterDirty **앞**이다 (Story 7) ────────
 * hp·mp의 라이브 단일 출처는 세션 동안 `combatRegistry`의 전투상태다 — 전투 resolver가 그 객체를
 * in-place로 차감하고, 캐릭터 문서는 공격 핸들러가 성공 경로마다 따라잡는다. 따라서 종료 스냅샷을
 * 만들기 **전에** 전투상태의 hp·mp를 문서에 얹어야 한다. 되쓰기가 markCharacterDirty 뒤로 가면 그
 * 스냅샷은 되쓰기 이전 값을 담고, 전투로 깎인 hp가 저장되지 않은 채 세션이 끝난다(다음 접속에
 * 만신으로 부활하는 형태 — 예외도 로그도 없다).
 *
 * ── 제거 담당자는 주입된 `release`다 (이 어댑터가 아니다) ──────────
 * 전투상태 엔트리 제거는 이 어댑터가 직접 하지 않는다. 조립 팩토리(`liveWorldWiring.ts`)가 `place`(등록)와
 * `release`(제거)를 같은 래퍼에 대칭으로 두었고, 이 어댑터는 그 `release`를 마지막 단계에서 부를 뿐이다.
 * 여기서 따로 지우면 담당자가 둘이 된다. 결과 순서는 여전히 "되쓰기 → markDirty → release(제거)"라,
 * 되쓰기가 전투상태를 읽는 시점에는 엔트리가 살아 있다.
 *
 * 전투상태가 없는 세션(전투를 한 번도 하지 않고 종료)은 되쓰기를 건너뛰고 기존 동작 그대로 간다.
 *
 * hp·mp는 하한 0으로 클램프한다. `combat/combatant.ts`의 피해 차감에 클램프가 없어 음수가 될 수 있는데
 * `characterSchema`의 두 필드가 `min(0)`이라, 음수를 그대로 실으면 스키마를 위반한 문서가 flush 대상이
 * 되고 그 실패는 조용하다(공격 핸들러의 되쓰기와 같은 이유·같은 처리).
 *
 * ── 이 markDirty가 언제 실제로 필요한가(중복 아님) ─────────────────────
 * 이동 핸들러(handlers/move.ts)가 이동 성공마다 currentRoom을 write-through로 markDirty하므로, 이동 뒤
 * 종료하는 경로에서는 이 어댑터의 markDirty가 그 값을 재-mark하는 것처럼 보인다. 그러나 이 markDirty는
 * **종료 경계의 단일 정리 지점**이라 다음 경우에 유일한 영속 경로다: (a) 캐릭터가 로드 후 한 번도 이동하지
 * 않고 종료 — write-through가 없어 이 markDirty만이 위치를 저장한다. 특히 (b) hydrate가 orphan
 * currentRoom을 DEFAULT_START_ROOM으로 교정한 경우(D-H), 그 교정은 이동 없이는 이 종료 markDirty로만
 * 영속된다. 향후 비-이동 currentRoom 변이(recall·teleport·respawn)도 자기-markDirty를 빠뜨리면 여기서
 * 최종 값이 잡힌다. 따라서 삭제하면 안 되는 teardown 정합선이다.
 *
 * ── reason 미분기(T6.4) ────────────────────────────────────────────
 * `SessionEndContext.reason`(evictedByNewLogin·graceExpired·idleTimeout·shutdown·quit·restricted)은 읽지 않는다.
 * 모든 사유가 "세션이 끝났으니 위치를 저장하고 점유를 푼다"는 동일 후처리를 요구하므로 분기가 없다.
 * 미등록 characterId(get이 undefined)는 no-op으로 조용히 반환한다 — 이미 종결됐거나 배치되지 않은
 * 세션의 중복 종료 통지를 안전하게 흡수한다.
 *
 * ── Story 3 release 코어 재사용(T6.2) ──────────────────────────────
 * 점유 해제는 Story 3의 `createLiveCharacterEntry(...).release`를 그대로 주입받아 쓴다(중복 구현 금지).
 * release는 (점유 시) broadcastLeave(exited) → occupants.delete → onRoomLeft(delete-before-hook) →
 * registry.remove 순서를 담당하며 미등록 id에 no-op이다. registry.remove가 방송보다 뒤여야 방송기가
 * 이동자 이름을 레지스트리에서 해석할 수 있다.
 *
 * ── 기본 연결은 그대로(T6.5) ────────────────────────────────────────
 * Story 6은 plugin.ts의 기본 lifecyclePort를 바꾸지 않는다 — 기본은 여전히 no-op 어댑터다. 이 라이브
 * 어댑터의 프로덕션 주입은 Story 7의 몫이다.
 *
 * ── deps 불변식 ────────────────────────────────────────────────────
 * `liveRegistry.get`과 `release`는 **같은 레지스트리 인스턴스**를 배후에 두어야 한다. get이 A 레지스트리를
 * 보고 release가 B 레지스트리를 정리하면 markDirty는 A의 값을 읽고 점유 해제는 B에서 일어나 상태가
 * 분기한다. Story 7 연결 시 두 참조를 반드시 동일 인스턴스에서 파생한다.
 */
export interface LiveSessionLifecycleAdapterDeps {
  /** 라이브 엔트리 조회(read-only). 종료 시점 currentRoom을 읽는 데만 쓴다. */
  readonly liveRegistry: Pick<LiveCharacterRegistry, 'get' | 'register'>
  /** Story 3의 release 코어(broadcastLeave(exited) → occupants.delete → onRoomLeft → registry.remove). 미등록 id에 no-op. */
  readonly release: (characterId: string) => void
  /**
   * characters 변경 기록 seam(타입 좁힘 — 전체 Character 문서만 수용). 실 flush는 저장 스케줄러가
   * 담당한다. 부분 스냅샷은 타입 에러다(markCharacterDirty.ts 스냅샷 계약).
   */
  readonly markCharacterDirty: MarkCharacterDirty
  /**
   * 라이브 전투상태 레지스트리 — 종료 시점 hp·mp를 읽는 용도다. `get` 하나만 요구한다(최소 인터페이스).
   *
   * **제거(`remove`)는 이 어댑터의 인터페이스가 아니다.** 전투상태 엔트리를 지우는 주체는 주입된
   * `release`(조립 팩토리의 래퍼)이며, deps 타입에 `remove`를 남겨 두면 "이 어댑터가 제거를
   * 보장한다"고 읽혀 담당자가 둘로 보인다 — 타입 수준에서 하나로 좁힌다.
   *
   * **필수 필드다**(optional 아님). 미주입이면 전투로 깎인 hp가 저장되지 않은 채 세션이 끝나는데
   * 그 실패는 예외도 로그도 남기지 않는다 — 연결 누락을 타입으로 차단한다(`peekPendingCharacter` 선례).
   *
   * 공격 핸들러(`combatRegistry`)·진입 등록과 **같은 인스턴스**여야 한다. 갈리면 되쓰기가 빈
   * 레지스트리를 읽어 항상 건너뛰고, 종료된 세션의 hp가 저장되지 않는다.
   */
  readonly combatRegistry: Pick<CombatRegistry, 'get'>
  /** 누적 접속 시간 정산(선택) — 기준점이 있으면 남은 초를 더한 문서. 없으면 정산하지 않는다(테스트 조립). */
  readonly settlePlayTime?: (characterId: string, character: Character) => Character
}

/**
 * 라이브 세션 수명 어댑터를 만든다. onSessionEnd는 전투상태 hp·mp를 문서에 되쓰고 markCharacterDirty로
 * 표시한 뒤 release로 점유·라이브 엔트리·전투상태를 함께 정리한다. 미등록 characterId는 no-op이다.
 * 되쓰기와 등록 사이에 `settlePlayTime`으로 남은 접속 시간을 정산한다(원본 `uninit_ply`, player.c:325).
 */
export function createLiveSessionLifecycleAdapter(
  deps: LiveSessionLifecycleAdapterDeps,
): SessionLifecyclePort {
  return {
    onSessionEnd(ctx: SessionEndContext) {
      const live = deps.liveRegistry.get(ctx.characterId)
      if (live === undefined) return // 미등록 id → no-op(T6.4)

      // (1) 전투상태 되쓰기 — markCharacterDirty **앞**이다(파일 상단 "전투상태 되쓰기는 ... 앞이다").
      //     전투를 한 번도 하지 않은 세션은 등록 상태가 없어 문서를 그대로 쓴다.
      const combat = deps.combatRegistry.get(ctx.characterId)
      const vitals: Character =
        combat === undefined ? live.character : applyVitals(live.character, combat)

      // (1.5) 누적 접속 시간 정산 — 등록 앞이라 라이브와 종료 스냅샷이 같은 값을 갖는다.
      const character = deps.settlePlayTime?.(ctx.characterId, vitals) ?? vitals

      // (2) 라이브 엔트리도 갱신한다 — release보다 앞서야 한다. 새 로그인의 등록이 이 종결을 일으켰으면 진입
      //     코어의 `captureRelease`가 release 직전에 등록돼 있던 엔트리를 잡아 새 세션에 배치한다(#421).
      //     markDirty에만 실으면 정산 전 엔트리가 배치되어, 저장 표시한 hp·접속 시간이 다음 flush에서
      //     낡은 값으로 덮인다(#124와 같은 계열의 되돌림).
      deps.liveRegistry.register({ ...live, character })

      // (3) dirty-before-release(D-A1/T6.3): release가 엔트리를 제거하기 전에 종료 시점 문서를 스냅샷한다.
      deps.markCharacterDirty(ctx.characterId, character)

      // (4) Story 3 release 코어 재사용(T6.2): broadcastLeave(exited) → occupants.delete → onRoomLeft → registry.remove.
      //     **전투상태 제거도 여기서 일어난다** — 조립 팩토리가 `place`(등록)와 `release`(제거)를
      //     같은 래퍼에 대칭으로 뒀기 때문이다. 이 어댑터가 따로 제거하면 담당자가 둘이 된다.
      //     전 방 몬스터의 적 목록·원장 정리(G2c)도 `release` 래퍼가 맡는다 — 이 어댑터는 원장을 모른다.
      deps.release(ctx.characterId)
    },
  }
}
