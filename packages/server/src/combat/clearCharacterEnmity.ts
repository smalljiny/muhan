import type { RoomNode } from 'shared'
import { forgetEnemy, type CreatureLedgers } from './creatureLedgers.js'

/**
 * clearCharacterEnmity.ts — 세션 종결 시 모든 방의 몬스터에서 캐릭터의 적 항목·원장 항목을 지운다(#197 스펙 G2c·D6).
 *
 * 오라클 `clear_enm_crt`(`update.c:204-219`)에 대응한다. 오라클은 접속 종료(`io.c:864-868` → `uninit_ply`)에서
 * 활성 몬스터(`first_active`)만 돌며 `del_enm_crt`로 적 항목을 지우고, 비활성 방의 몬스터는 다음에 활성화될 때
 * 지연 삭제(`update.c:337-341` — 첫 적이 접속 중이 아니면 `del_enm_crt`)로 정리한다.
 *
 * 포트는 지연 삭제를 이식하지 않고 종결 시점에 **전 방을 한 번** 돌아 같은 결과를 만든다(#197 D6b). 지연 삭제를
 * 옮기려면 combatTick 표적 선정에 접속 여부 조회와 `end_enm_crt`(표적 재배치)가 따라오는데, 표적 순서 변경은
 * 이 토픽의 범위 밖이다. 비용은 세션 종결마다 전 방 `creatures`를 1회 훑는 것이다.
 *
 * 알려진 차이: 오라클에서 비활성 방 몬스터는 지연 삭제 전에 플레이어가 다시 접속하면 적 항목을 유지한다. 포트는
 * 종결 시점에 전 방에서 지우므로 이 경우에만 결과가 다르다. grace 안 재접속은 세션 종결이 아니라(`release`에
 * 닿지 않는다) 이 함수가 불리지 않고 적대가 유지된다.
 *
 * 몬스터마다 `forgetEnemy`로 적 목록과 원장 항목을 짝으로 지운다. 적이 아니던 몬스터에 불러도 안전하다
 * (`removeEnemy`는 no-op이고 `forget`은 원장을 만들지 않는다). 예외는 잡지 않는다 — 로거를 모르는 순수
 * 함수로 두고, 격리와 로그는 호출자(`ws/enmityLifecycleWiring.ts`의 `createReleaseEnmityCleanup`)가 맡는다.
 */
export function clearCharacterEnmity(
  rooms: Iterable<RoomNode>,
  ledgers: Pick<CreatureLedgers, 'forget'>,
  characterId: string,
): void {
  for (const room of rooms) {
    for (const creature of room.creatures) {
      forgetEnemy(ledgers, creature, characterId)
    }
  }
}
