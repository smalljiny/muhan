// 전투 줄 판별 — 수신 이벤트가 로그의 전투 탭 대상인지 가리는 순수 함수(스펙 G5).
// - 대상은 전투·주문 타입(combat:attacked·combat:round·combat:observed·combat:aggro·combat:drainObserved·combat:flee·
//   combat:weaponDropped·combat:upDmgResult·combat:upDmgObserved·combat:upDmgExpired·skill:selfBuffResult·
//   skill:selfBuffObserved·skill:selfBuffExpired·skill:meleeResult·skill:meleeReceived·
//   skill:meleeObserved·combat:pvpAttacked·combat:pvpReceived·
//   combat:pvpObserved·magic:cast·magic:received·magic:observed·magic:debuffObserved·magic:buffReceived·
//   magic:buffObserved·magic:pvpReceived·magic:pvpObserved·magic:debuffReceived·world:unveiled)이다.
//   대기 공유 기술 skill:turnCooldownResult·skill:turnCooldownObserved도 대상이다(turn-cooldown-skills).
//   몬스터 대화 talk:replied·talk:observed는 타입이 아니라 action으로 정한다 — 공격이나 걸린 주문이면 대상이다.
//   나머지는 전투 탭에 보이지 않는다.
// - 분류표를 이벤트 타입과 대화 행동 종류의 Record로 선언해, shared 프로토콜에 타입이나 행동이 추가되면
//   분류하지 않은 키가 컴파일 오류로 드러나게 한다(errorLifetime.ts 선례).
// - shared/protocol의 타입만 import한다 — wsClient.ts를 import하지 않아 클라 모듈 사이에 새 순환을 만들지
//   않는다.
import type { ServerEvent, TalkActorAction, TalkSeenAction } from 'shared/protocol'

/** 타입만으로 정할 수 없어 분류표에서 빼고 action을 보는 이벤트. */
type TalkEventType = 'talk:replied' | 'talk:observed'

const COMBAT_LOG_TYPES: Readonly<Record<Exclude<ServerEvent['type'], TalkEventType>, boolean>> = {
  // 본인 공격 결과.
  'combat:attacked': true,
  // 몬스터 tick 라운드 결과.
  'combat:round': true,
  // 같은 방 다른 플레이어의 공격 관찰.
  'combat:observed': true,
  // 몬스터 선공 시작.
  'combat:aggro': true,
  // 같은 방 다른 플레이어가 당한 경험치 흡수.
  'combat:drainObserved': true,
  // 본인 도망 결과.
  'combat:flee': true,
  // 본인 무기 떨굼.
  'combat:weaponDropped': true,
  // 본인 잠력격발 결과.
  'combat:upDmgResult': true,
  // 같은 방 다른 플레이어의 잠력격발 관찰.
  'combat:upDmgObserved': true,
  // 본인 잠력격발 효과 만료.
  'combat:upDmgExpired': true,
  // 본인 자기 강화 기술 결과·같은 방 다른 플레이어의 관찰·본인 효과 만료.
  'skill:selfBuffResult': true,
  'skill:selfBuffObserved': true,
  'skill:selfBuffExpired': true,
  'skill:meleeResult': true,
  'skill:meleeReceived': true,
  'skill:meleeObserved': true,
  'skill:turnCooldownResult': true,
  'skill:turnCooldownObserved': true,
  // 본인 사람 대상 공격 결과.
  'combat:pvpAttacked': true,
  // 다른 플레이어가 나를 친 피격.
  'combat:pvpReceived': true,
  // 같은 방 다른 플레이어끼리의 공격 관찰.
  'combat:pvpObserved': true,
  // 본인 주문 시전 결과.
  'magic:cast': true,
  // 타인이 나에게 건 지원 주문.
  'magic:received': true,
  // 같은 방 다른 플레이어의 시전 관찰.
  'magic:observed': true,
  // 같은 방 다른 플레이어의 디버프 시전 관찰(magic:observed 선례).
  'magic:debuffObserved': true,
  // 타인이 나에게 건 버프(magic:received 선례, #229).
  'magic:buffReceived': true,
  // 같은 방 다른 플레이어의 버프 시전 관찰(magic:debuffObserved 선례, #229).
  'magic:buffObserved': true,
  // 다른 플레이어가 나에게 건 공격 주문 피격(combat:pvpReceived 선례).
  'magic:pvpReceived': true,
  // 같은 방 다른 플레이어끼리의 공격 주문 관찰(combat:pvpObserved 선례).
  'magic:pvpObserved': true,
  // 다른 플레이어가 나에게 건 디버프(magic:buffReceived 선례).
  'magic:debuffReceived': true,
  // 공격 주문·디버프·근접 공격으로 풀린 투명 — 전투 행동의 결과 통지다(#229).
  'world:unveiled': true,
  'system:hello': false,
  'system:reload': false,
  'debug:echo:result': false,
  error: false,
  'session:characterList': false,
  'session:nameRejected': false,
  'session:entered': false,
  'session:resumed': false,
  'world:room': false,
  'world:presence': false,
  'world:wandered': false,
  'world:hid': false,
  'world:hideObserved': false,
  // 물건 숨기기 본인 결과·관찰자 통지 — 자기 은신과 같은 비전투 줄이다(world:hid 선례, #206).
  'world:itemHid': false,
  'world:itemHideObserved': false,
  // 검색·추적 본인 결과·관찰자 통지 — 비전투 탐색이라 전투 탭에 넣지 않는다(world:hid 선례, #344).
  'world:searched': false,
  'world:searchObserved': false,
  'world:tracked': false,
  'world:trackObserved': false,
  // 엿봐·훔쳐 본인 결과·대상 통지·관찰자 통지 — 비전투 도둑 기술이라 전투 탭에 넣지 않는다(world:hid 선례, #344).
  'world:peeked': false,
  'world:peekNoticed': false,
  'world:peekObserved': false,
  'world:stole': false,
  'world:stealNoticed': false,
  'world:stealObserved': false,
  'world:doorResult': false,
  'world:doorObserved': false,
  'world:fell': false,
  'world:fellObserved': false,
  'world:recalled': false,
  'world:recallObserved': false,
  'world:prepared': false,
  'world:prepareObserved': false,
  'shop:list': false,
  'shop:result': false,
  'shop:observed': false,
  'bank:list': false,
  'bank:result': false,
  'bank:observed': false,
  'merchant:list': false,
  'merchant:result': false,
  'merchant:observed': false,
  'info:result': false,
  // 다른 플레이어의 봐 통지 — 전투가 아닌 관찰 문장이라 전투 탭에 넣지 않는다.
  'info:observed': false,
  'world:stealthFailed': false,
  'chat:said': false,
  // 외침 전파·이야기·듣기거부 — 전투가 아닌 채팅 통지라 전투 탭에 넣지 않는다.
  'chat:yellEchoed': false,
  'chat:tellSent': false,
  'chat:told': false,
  'chat:ignoreList': false,
  'chat:ignoreChanged': false,
  'chat:acted': false,
  'chat:notice': false,
  'progress:trained': false,
  'progress:studied': false,
  // 전수 결과 세 종 — 전투가 아닌 학습 통지라 전투 탭에 넣지 않는다.
  'progress:taught': false,
  'progress:learned': false,
  'progress:teachObserved': false,
  // 직업전환 확인 질문·결과 — 비전투 성장 문구다(progress:trained 선례).
  'progress:classChangeComposing': false,
  'progress:classChanged': false,
  // 칭호·묘사 결과 — 비전투 개인 설정 문구다(character:options 선례).
  'character:title': false,
  'character:described': false,
  'item:gotGold': false,
  'item:observed': false,
  'item:got': false,
  'inventory:snapshot': false,
  'inventory:added': false,
  // 버리기·넣기·꺼내기·모두 줍기 결과와 제거 델타 — 비전투 본인 조작 결과다.
  'inventory:removed': false,
  'item:dropped': false,
  'item:droppedGold': false,
  'item:put': false,
  'item:taken': false,
  'item:gotAll': false,
  'inventory:updated': false,
  'item:equipped': false,
  'item:unequipped': false,
  'item:burned': false,
  // 태워·소각(item-burn-appraise) — 본인 결과·관찰자 통지 모두 비전투 물건 조작이다.
  'item:incinerated': false,
  'item:incinerateObserved': false,
  // 교환(item-trade-command) — 본인 결과·관찰자 통지 모두 비전투 아이템 조작이다.
  'item:traded': false,
  'item:tradeObserved': false,
  // 대장간(smithy-forge-commands) — 허락·결과·관찰 모두 비전투 물건 제작 문구다.
  'forge:composing': false,
  'forge:made': false,
  'forge:observed': false,
  // 명명·기억(item-rename-stone-memory) — 결과·관찰 모두 비전투 물건 새김 문구다.
  'item:renamed': false,
  'item:renameObserved': false,
  'item:remembered': false,
  'item:rememberObserved': false,
  // 메모(offline-memo-notes) — 본인 결과·접속 때 전달 모두 비전투 개인 통지다.
  'memo:written': false,
  'memo:delivered': false,
  // 향상(stat-upgrade-purchase) — 본인 성장 결과라 비전투다.
  'progress:statUpgraded': false,
  // 사용자정보(user-finger-lookup) — 본인 조회 결과라 비전투다.
  'finger:result': false,
  // 관리 명령의 결과(essential-admin-commands) — 본인 조회 결과라 비전투다.
  'admin:result': false,
  // 투표(vote-booth-ballot) — 본인 투표 문항·기록이라 비전투다.
  'vote:composing': false,
  'vote:recorded': false,
  'item:bounced': false,
  // 아이템 사용 소비 결과(v28, #205) — 주문 효과는 magic:cast로 따로 오고, 소비 문구는 비전투 본인 조작 결과다.
  'item:consumed': false,
  // 줘 결과·받음·관찰(v57, item-give-command) — 비전투 물건·금화 주고받기 문구다.
  'item:given': false,
  'item:received': false,
  'item:giveObserved': false,
  // 스탯 스냅샷은 스탯 패널이 그린다(로그 줄 없음).
  'character:stats': false,
  // 배운 주문 목록은 상태 동기화다(로그 줄 없음).
  'character:spells': false,
  // 싸움 상태도 상태 동기화다(로그 줄 없음).
  'combat:state': false,
  // 본인 설정 목록·해제 결과 — 비전투 본인 조작 결과라 전투 탭에 넣지 않는다(world:hid 선례, #198).
  'character:options': false,
  'alias:table': false,
  'character:optionCleared': false,
  // 본인 설정 결과·작별·저장 완료 — 비전투 본인 조작 결과라 전투 탭에 넣지 않는다(account-environment-commands).
  'character:optionSet': false,
  'session:farewell': false,
  'character:saved': false,
  'mail:composing': false,
  'mail:sent': false,
  'mail:letters': false,
  'mail:deleted': false,
  'mail:waiting': false,
  // 추종·그룹 결과·그룹말·통지는 전투가 아니라 전투 탭에 넣지 않는다.
  'group:followed': false,
  'group:lost': false,
  'group:members': false,
  'group:said': false,
  'group:notice': false,
  // 패거리 대화 단계·결과·통지·목록은 전투가 아니라 전투 탭에 넣지 않는다.
  'family:composing': false,
  'family:result': false,
  'family:notice': false,
  'family:listing': false,
  'family:said': false,
  'family:newsShown': false,
  // 결혼 결과·통지·사랑말은 전투가 아니라 전투 탭에 넣지 않는다.
  'marriage:result': false,
  'marriage:notice': false,
  'marriage:said': false,
  // 초대 명단과 그 변경은 전투가 아니라 전투 탭에 넣지 않는다.
  'house:inviteList': false,
  'house:inviteChanged': false,
  // 지역 지도는 지도 화면이 그린다(로그 줄 없음).
  'map:result': false,
  // 임무 완료와 이미 완료한 임무 안내는 처치에서 와도 전투가 아니라 전투 탭에 넣지 않는다.
  'quest:completed': false,
  'quest:alreadyCompleted': false,
  // 게시판 목록·쓰기 허락·등록·글·삭제·관찰 통지는 전투가 아니라 전투 탭에 넣지 않는다.
  'board:listing': false,
  'board:composing': false,
  'board:posted': false,
  'board:article': false,
  'board:deleted': false,
  'board:observed': false,
}

// 대화 끝에 한 행동. 거절과 사과는 걸린 주문이 없어 전투가 아니다.
const COMBAT_TALK_ACTIONS: Readonly<Record<(TalkActorAction | TalkSeenAction)['kind'], boolean>> = {
  attack: true,
  cast: true,
  castRefused: false,
  castApology: false,
  social: false,
  given: false,
  giveRefused: false,
}

/** 이 이벤트가 로그의 전투 탭에 그릴 대상인지 판정한다. */
export function isCombatLogEvent(event: ServerEvent): boolean {
  if (event.type === 'talk:replied' || event.type === 'talk:observed') {
    return event.action !== undefined && COMBAT_TALK_ACTIONS[event.action.kind]
  }
  return COMBAT_LOG_TYPES[event.type]
}
