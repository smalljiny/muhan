/**
 * 이동 actor의 최소 shape. 실 `ActorContext`를 import하지 않는다 — currentRoomId는 후속
 * 방 배치 에픽에서 얻으므로(지금은 seam) 로컬 최소 타입으로 둔다. ActorContext가 구조적으로
 * 이 타입에 할당 가능해지면(characterId+currentRoomId 보유) world/를 ws/에 결합하지 않고 붙는다.
 */
export type MoveActor = {
  readonly characterId: string
  readonly currentRoomId: number
}

/**
 * 이동 mode — 출구 **선택 방식**만 결정한다(게이트 검사 본체는 공유). spec §3.4:
 *   - directional/named/sneak: 이름/방향 문자열(selector)로 출구를 선형 탐색.
 *   - flee: 출구 선택·도착 판정은 `world/flee.ts`가 맡는다. `tryMove`는 받지 않고,
 *     presence 문맥과 `relocateOccupant` ctx만 이 값을 쓴다.
 */
export type MoveMode = 'directional' | 'named' | 'flee' | 'sneak'
