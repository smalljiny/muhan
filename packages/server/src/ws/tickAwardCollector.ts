import type { KillQuestResult } from '../quest/killQuest.js'

/**
 * 범위 경험치 수령자·처치 임무 결과 수집기 — tick 인스턴스와 오프너 인스턴스 (스펙 §3.4 "경험치 수령자 수집"·§3.5,
 * D11, monster-kill-quests 스펙 §3.4).
 *
 * 오프너(`ws/handlers/attack.ts`)와 combatTick은 **같은** 사망 seam 인스턴스를 쓰므로 관찰자
 * (`onCreatureDeathAwards`)는 두 경로 모두에서 실행된다. wiring은 이 팩토리로 수집기를 **두 개** 만들고
 * 관찰자가 둘 다에 `record`한다(fan-out). 각 인스턴스는 자기 범위에서만 켜진다:
 * - **tick 인스턴스** — 전투 tick 래퍼가 combatTick 호출 시작에 `begin()`, `finally`에서 `end()`. 라운드
 *   통지기가 `current()`로 수령자를 읽고 `takeQuests()`로 임무 결과를 꺼낸다.
 * - **오프너 인스턴스** — 공격 핸들러가 `initiateAttack` 직전에 `begin()`, `finally`에서 `end()`. 핸들러가
 *   `end()` 전에 `current()`를 복사하고 `end()`가 돌려준 임무 결과와 함께, 공격자를 뺀 수령자에게
 *   `character:stats`와 임무 이벤트를 보낸다.
 * 범위 밖 기록은 무시되므로 오프너 처치는 tick 인스턴스에, tick 처치는 오프너 인스턴스에 남지 않는다. 한
 * 인스턴스를 공유하지 않는다 — `begin()`이 집합을 비우므로 두 범위가 같은 가변 집합에 결합한다.
 *
 * - `begin()`: 잔여를 비우고 켠다. `end()`가 빠진 이전 호출이 있어도 이전 수령자가 새지 않는다.
 * - `end()`: 끄고 비운다 — 이후 `current()`는 빈 집합. 아직 꺼내지 않은 임무 결과를 돌려준다.
 * - `record(ids, quest?)`: 켜져 있을 때만 누적한다(범위 밖이면 무시). 인자 배열은 읽기만 한다. 한 범위에서 여러
 *   몬스터가 죽을 수 있어 임무 결과는 처치 순서의 목록이다.
 * - `current()`: 이번 범위의 수령자 집합을 **복사 없이** 읽기 전용 뷰로 돌려준다. 범위 안에서만 읽고
 *   참조를 보관하지 말 것 — `begin()`·`end()`가 같은 집합을 비운다(범위 밖에서 쓰려면 `end()` 전에 복사).
 * - `takeQuests()`: 모인 임무 결과를 꺼내고 비운다. 한 범위에서 라운드 보고서가 여럿이어도 처치마다 한 번만
 *   알리기 위해서다. 돌려준 목록은 범위가 끝나도 그대로다.
 */
export interface TickAwardCollector {
  begin(): void
  end(): readonly KillQuestResult[]
  record(ids: readonly string[], quest?: KillQuestResult): void
  current(): ReadonlySet<string>
  takeQuests(): readonly KillQuestResult[]
}

export function createTickAwardCollector(): TickAwardCollector {
  let active = false
  const awarded = new Set<string>()
  let quests: readonly KillQuestResult[] = []
  const takeQuests = (): readonly KillQuestResult[] => {
    const taken = quests
    quests = []
    return taken
  }
  return {
    begin() {
      awarded.clear()
      quests = []
      active = true
    },
    end() {
      active = false
      awarded.clear()
      return takeQuests()
    },
    record(ids, quest) {
      if (!active) return
      for (const id of ids) awarded.add(id)
      if (quest !== undefined) quests = [...quests, quest]
    },
    current() {
      return awarded
    },
    takeQuests,
  }
}
