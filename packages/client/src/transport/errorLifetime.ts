// 서버 오류 수명 분류표와 일시 오류 해제 이벤트 집합 — 순수 데이터 모듈.
// transient 오류는 본인 조작 성공을 알리는 이벤트가 오거나 협상 뒤 선택 화면이 열리면 지우고,
// sticky 오류(권한 계열)는 사용자가 직접 닫을 때까지 남긴다.
// 예외로 heldOnSuccess 표시가 붙은 로컬 알림은 세션에 새로 들어간 이벤트로만 지운다(clearsLastErrorOn).
//
// - 두 표는 Record<ErrorCode, …>·Record<ServerEvent['type'], …>로 선언해, shared 프로토콜에 오류
//   코드나 이벤트 타입이 추가되면 분류하지 않은 키가 컴파일 오류로 드러나게 한다(스펙 OQ3).
// - 본인 공격은 combat:attacked, 관찰은 combat:observed로 타입이 갈려 분류를 유지한다 — combat:attacked는
//   요청 소켓에만 돌아가는 본인 공격 결과라 해제 이벤트이고, 같은 방 다른 플레이어의 공격 통지는
//   combat:observed로 따로 와서 해제하지 않는다(#186 D2·D9). 주문 시전도 같은 결로 본인 결과 magic:cast는
//   해제하고 관찰 통지 magic:observed는 해제하지 않는다(#122 §3.1). 지원 주문 대상 통지 magic:received도
//   타인 시전의 결과라 해제하지 않는다(#228 §3.1).

import type { ErrorCode, ServerEvent } from 'shared/protocol'

export type ErrorLifetime = 'transient' | 'sticky'

/** 배너에 보이는 마지막 오류. */
export interface LastError {
  readonly code: ErrorCode
  readonly message: string
  /** 성공 이벤트로 지우지 않는다는 표시. 클라이언트가 만든 알림에만 붙고, 보통의 오류에는 키가 없다. */
  readonly heldOnSuccess?: true
}

export const ERROR_LIFETIME: Readonly<Record<ErrorCode, ErrorLifetime>> = {
  handshake_required: 'transient',
  unknown_type: 'transient',
  bad_payload: 'transient',
  internal: 'transient',
  unauthorized: 'sticky',
  session_state: 'transient',
  forbidden: 'sticky',
  rate_limited: 'transient',
  rule_rejected: 'transient',
}

export const CLEARS_TRANSIENT_ERROR: Readonly<Record<ServerEvent['type'], boolean>> = {
  // 이동 성공·방 진입. 같은 방 몬스터 사망 스냅샷(다른 플레이어의 처치·전투 tick 사망)도 같은 타입이라
  // 출처를 가리지 않고 해제한다 — 방 상태가 새로 확정됐다는 신호로 본다(D9, docs/specs/session-entry.md).
  // 단 `refresh` 표지가 붙은 틱 경로 갱신은 예외다(clearsTransientErrorOn).
  'world:room': true,
  // 만들기에 대한 새 답이다. 까닭은 배너가 아니라 이름 칸 옆에 보인다.
  'session:nameRejected': true,
  // 진입 성공.
  'session:entered': true,
  // 재개 성공.
  'session:resumed': true,
  // 수련 성공.
  'progress:trained': true,
  // 학습 성공.
  'progress:studied': true,
  // 전수 성공 — 요청 소켓(시전자)에만 돌아가는 본인 조작 결과다(progress:studied 선례).
  'progress:taught': true,
  // 직업전환 확인 허락·결과 — 요청 소켓에만 돌아가는 본인 조작 결과다(progress:trained 선례).
  'progress:classChangeComposing': true,
  'progress:classChanged': true,
  // 칭호·묘사 결과 — 요청 소켓에만 돌아가는 본인 조작 결과다(character:options 선례).
  'character:title': true,
  'character:described': true,
  // 본인 공격 성공 — 요청 소켓에만 돌아가는 본인 공격 결과(헤더 참조).
  'combat:attacked': true,
  // 본인 사람 대상 공격 성공 — 요청 소켓에만 돌아가는 본인 공격 결과다(combat:attacked 선례, pvp-gate-opening).
  'combat:pvpAttacked': true,
  // 본인 금화 줍기 성공 — 요청 소켓에만 돌아가는 본인 조작 결과다(progress:trained 선례, #196 §3.4).
  'item:gotGold': true,
  // 본인 일반 아이템 줍기 성공 — 요청 소켓에만 돌아가는 본인 조작 결과다(item:gotGold 선례, #222 §3.5).
  'item:got': true,
  // 본인 인벤에 아이템이 들어온 델타 — 줍기 등 본인 조작의 결과다(#222 §3.5).
  'inventory:added': true,
  // 소지품 스냅샷 — 조회 응답(list)·장비 조회 응답(equipment, #201)·진입 동기화(entry)·사망 장비 처리(death, #226) 모두
  // 본인 조작·진입·사망의 결과다(#222 §3.5).
  'inventory:snapshot': true,
  // 본인 소지품 제거 델타 — 버리기·넣기 등 본인 조작의 결과다(inventory:added 선례, #224 §3.2).
  'inventory:removed': true,
  // 본인 버리기·금화 버리기·넣기·꺼내기·모두 줍기 결과 — 요청 소켓에만 돌아가는 본인 조작 결과다(item:got 선례, #224 §3.2).
  'item:dropped': true,
  'item:droppedGold': true,
  'item:put': true,
  'item:taken': true,
  'item:gotAll': true,
  // 착용·벗기·무장·쥐기 결과(v27) — 본인 조작의 결과라 일시 오류를 해제한다(item:dropped 선례).
  // 단 `refresh` 표지가 붙은 inventory:updated는 예외다(clearsTransientErrorOn).
  'inventory:updated': true,
  'item:equipped': true,
  'item:unequipped': true,
  'item:burned': true,
  // 태워·소각(item-burn-appraise) — 본인 결과는 요청 소켓의 조작 결과, 관찰자 통지는 남의 행동이다.
  'item:incinerated': true,
  'item:incinerateObserved': false,
  // 교환(item-trade-command) — 본인 결과는 요청 소켓의 조작 결과, 관찰자 통지는 남의 행동이다.
  'item:traded': true,
  'item:tradeObserved': false,
  // 대화(monster-keyword-talk) — 본인 결과는 요청 소켓의 조작 결과, 관찰자 통지는 남의 행동이다.
  'talk:replied': true,
  'talk:observed': false,
  // 대장간(smithy-forge-commands) — 허락·결과는 요청 소켓의 조작 결과, 관찰자 통지는 남의 행동이다.
  'forge:composing': true,
  'forge:made': true,
  'forge:observed': false,
  // 명명·기억(item-rename-stone-memory) — 결과는 요청 소켓의 조작 결과, 관찰자 통지는 남의 행동이다.
  'item:renamed': true,
  'item:renameObserved': false,
  'item:remembered': true,
  'item:rememberObserved': false,
  // 메모(offline-memo-notes) — 남김은 본인 조작 결과, 접속 때 전달은 통지라 해제하지 않는다(mail:waiting 선례).
  'memo:written': true,
  'memo:delivered': false,
  // 향상(stat-upgrade-purchase) — 본인 명령의 성공 결과라 해제한다(progress:classChanged 선례).
  'progress:statUpgraded': true,
  // 사용자정보(user-finger-lookup) — 본인 명령의 성공 결과라 해제한다(progress:statUpgraded 선례).
  'finger:result': true,
  // 투표(vote-booth-ballot) — 둘 다 본인 명령의 성공 결과라 해제한다(forge:composing·finger:result 선례).
  'vote:composing': true,
  'vote:recorded': true,
  'item:bounced': true,
  // 아이템 사용 소비 결과(v28, #205) — 요청 소켓에만 돌아가는 본인 조작 결과다(item:bounced 선례).
  'item:consumed': true,
  // 줘(v57, item-give-command) — item:given은 본인 조작 결과, 받음·관찰은 타인 행동 통지라 해제하지 않는다.
  'item:given': true,
  'item:received': false,
  'item:giveObserved': false,
  // 본인 주문 시전 결과 — 요청 소켓에만 돌아가는 본인 조작 결과다. failed·mage-only도 명령이 시전 판정까지
  // 간 결과라 해제한다(combat:attacked 선례, #122 §3.1).
  'magic:cast': true,
  // 본인 도망 결과 — 요청 소켓에만 돌아가는 본인 조작 결과다(magic:cast 선례). failed·bounced도 명령이
  // 출구 판정까지 간 결과라 해제한다.
  'combat:flee': true,
  // 본인 잠력격발 결과 — 요청 소켓에만 돌아가는 본인 조작 결과다. 실패도 명령이 성공 굴림까지 간 결과라
  // 해제한다(combat:flee 선례, #249).
  'combat:upDmgResult': true,
  // 본인 자기 강화 기술 결과 — 실패도 명령이 굴림까지 간 결과라 해제한다(combat:upDmgResult 선례).
  'skill:selfBuffResult': true,
  // 본인 직업 전투 기술 결과 — 빗맞음·교란 실패도 명령이 굴림까지 간 결과라 해제한다(skill:selfBuffResult 선례).
  'skill:meleeResult': true,
  'skill:turnCooldownResult': true,
  // 본인 숨어 결과 — 요청 소켓에만 돌아가는 본인 조작 결과다. 실패도 명령이 은신 굴림까지 간 결과라
  // 해제한다(magic:cast 선례, #247).
  'world:hid': true,
  // 본인 물건 숨기기 결과 — 실패도 명령이 굴림까지 간 결과라 해제한다(world:hid 선례, #206).
  'world:itemHid': true,
  // 본인 검색·추적 결과 — 굴림 실패·흔적 없음도 명령이 굴림까지 간 결과라 해제한다(world:hid 선례, #344).
  'world:searched': true,
  'world:tracked': true,
  // 본인 엿봐·훔쳐 결과 — 실패도 명령이 굴림까지 간 결과라 해제한다(world:hid 선례, #344).
  'world:peeked': true,
  'world:stole': true,
  // 본인 문 명령 결과 — 요청 소켓에만 돌아가는 본인 조작 결과다. 따기 실패도 명령이 굴림까지 간 결과라
  // 해제한다(world:hid 선례, #272).
  'world:doorResult': true,
  // 본인 상점 품목·결과 — 요청 소켓에만 돌아가는 본인 조작 결과다. 수리 파손도 명령이 굴림까지 간 결과라
  // 해제한다(world:doorResult 선례).
  'shop:list': true,
  'shop:result': true,
  // 본인 은행 보관물·결과 — 정착 시점 sendToCharacter로 본인에게만 보내는 본인 조작 결과다(shop:list·shop:result 선례).
  'bank:list': true,
  'bank:result': true,
  // 본인 몬스터 상점 선택 목록·구입 결과 — 요청 소켓에만 돌아가는 본인 조작 결과다(shop:list·shop:result 선례).
  'merchant:list': true,
  'merchant:result': true,
  // 본인 정보 조회 결과(비교·상태·시간) — 요청 소켓에만 돌아가는 본인 조회 결과다(shop:list 선례).
  'info:result': true,
  // 본인 이동 중 은신 실패 통지 — 이동하는 본인에게만 돌아가는 본인 조작 결과다(#247).
  'world:stealthFailed': true,
  // 본인 등반 낙상 결과 — 이동하는 본인에게만 돌아가는 본인 조작 결과다(world:stealthFailed 선례).
  'world:fell': true,
  // 본인 귀환·경계 결과 — 요청 소켓에만 돌아가는 본인 조작 결과다(world:hid 선례, movement-command-extensions).
  'world:recalled': true,
  'world:prepared': true,
  // 본인 설정 목록·해제 결과 — 요청 소켓에만 돌아가는 본인 조작 결과다(combat:upDmgResult 선례, #198).
  'character:options': true,
  // 줄임말 표 — 본인 요청(목록·설정·삭제·동기화)의 성공.
  'alias:table': true,
  'character:optionCleared': true,
  // 본인 설정 결과·작별·저장 완료 — 요청 소켓에만 돌아가는 본인 조작 결과다(account-environment-commands).
  'character:optionSet': true,
  'session:farewell': true,
  'character:saved': true,
  // 이야기 발신 확인·듣기거부 목록·토글 결과 — 요청한 본인에게만 돌아가는 조작 결과다(chat-channels-and-tell).
  'chat:tellSent': true,
  'chat:ignoreList': true,
  'chat:ignoreChanged': true,
  // 다른 플레이어가 일으키는 통지라 자신의 조작 결과가 아니다.
  'world:presence': false,
  'chat:said': false,
  'chat:told': false,
  'chat:yellEchoed': false,
  'chat:acted': false,
  'chat:notice': false,
  // 재생 틱 등 조작과 무관한 경로에서도 오는 상태 동기화다. 공격 성공은 함께 오는 combat:attacked가 해제를 맡는다.
  'character:stats': false,
  // 입장할 때와 남에게 전수받을 때도 오는 상태 동기화다. 연마 성공은 함께 오는 progress:studied가 해제를 맡는다.
  'character:spells': false,
  // 몬스터 tick이 일으키는 라운드 결과 통지다. 자신의 조작에 대한 응답이 아니다.
  'combat:round': false,
  // 다른 플레이어의 공격 통지라 본인 조작 결과가 아니다(D9). 처치 뒤 함께 오는 world:room은 해제한다.
  'combat:observed': false,
  // 다른 플레이어가 나를 친 피격 통지라 본인 조작 결과가 아니다(combat:round 선례, pvp-gate-opening).
  'combat:pvpReceived': false,
  // 다른 플레이어끼리의 공격 관찰 통지라 본인 조작 결과가 아니다(combat:observed 선례, pvp-gate-opening).
  'combat:pvpObserved': false,
  // 몬스터 tick이 일으키는 선공 시작 통지다. 본인 조작 결과가 아니다.
  'combat:aggro': false,
  // 몬스터 tick이 일으키는 경험치 흡수 관찰 통지다. 본인 조작 결과가 아니다(combat:aggro 선례).
  'combat:drainObserved': false,
  // 몬스터 tick의 자동 반격에서도 오는 무기 떨굼 통지다. 공격 성공은 함께 오는 combat:attacked·combat:pvpAttacked가 해제를 맡는다.
  'combat:weaponDropped': false,
  // 다른 플레이어의 줍기·버리기·넣기·꺼내기·착용 계열(#201) 통지라 본인 조작 결과가 아니다(world:presence 선례). 함께 오는 world:room은 해제한다.
  'item:observed': false,
  // 다른 플레이어의 봐(생물) 통지라 본인 조작 결과가 아니다(item:observed 선례, info-look-target 계획 P2).
  'info:observed': false,
  // 다른 플레이어의 숨어 통지라 본인 조작 결과가 아니다(item:observed 선례, #247).
  'world:hideObserved': false,
  // 다른 플레이어의 물건 숨기기 통지라 본인 조작 결과가 아니다(world:hideObserved 선례, #206).
  'world:itemHideObserved': false,
  // 다른 플레이어의 검색·추적 통지라 본인 조작 결과가 아니다(world:hideObserved 선례, #344).
  'world:searchObserved': false,
  'world:trackObserved': false,
  // 다른 플레이어의 엿봐·훔쳐 대상 통지·관찰자 통지라 본인 조작 결과가 아니다(world:hideObserved 선례, #344).
  'world:peekNoticed': false,
  'world:peekObserved': false,
  'world:stealNoticed': false,
  'world:stealObserved': false,
  // 다른 플레이어의 문 명령 통지라 본인 조작 결과가 아니다(world:hideObserved 선례, #272).
  'world:doorObserved': false,
  // 다른 플레이어의 등반 낙상 통지라 본인 조작 결과가 아니다(world:hideObserved 선례).
  'world:fellObserved': false,
  // 다른 플레이어의 귀환·경계 통지라 본인 조작 결과가 아니다(world:hideObserved 선례).
  'world:recallObserved': false,
  'world:prepareObserved': false,
  // 다른 플레이어의 상점 거래 통지라 본인 조작 결과가 아니다(world:doorObserved 선례).
  'shop:observed': false,
  // 다른 플레이어의 몬스터 상점 구입 통지라 본인 조작 결과가 아니다(shop:observed 선례).
  'merchant:observed': false,
  // 다른 플레이어의 은행 보관·인출 통지라 본인 조작 결과가 아니다(shop:observed 선례).
  'bank:observed': false,
  // 다른 플레이어의 잠력격발 통지라 본인 조작 결과가 아니다(world:hideObserved 선례, #249).
  'combat:upDmgObserved': false,
  // 잠력격발 효과 만료의 시스템 통지다. 만료 슬롯이 조작과 무관하게 보내므로 본인 조작 결과가 아니다(#249).
  'combat:upDmgExpired': false,
  // 다른 플레이어의 자기 강화 기술 통지·효과 만료의 시스템 통지라 본인 조작 결과가 아니다(combat:upDmg* 선례).
  'skill:selfBuffObserved': false,
  'skill:selfBuffExpired': false,
  // 다른 플레이어의 직업 전투 기술에 맞은 피해자·관찰자 통지라 본인 조작 결과가 아니다(combat:pvp* 선례).
  'skill:meleeReceived': false,
  'skill:meleeObserved': false,
  'skill:turnCooldownObserved': false,
  // 다른 플레이어의 주문 시전 통지라 본인 조작 결과가 아니다(combat:observed 선례, #122 §3.1). 처치 뒤 함께
  // 오는 world:room은 해제한다.
  'magic:observed': false,
  // 다른 플레이어의 디버프 시전 통지라 본인 조작 결과가 아니다(magic:observed 선례, #230).
  'magic:debuffObserved': false,
  // 타인 시전의 대상 통지라 본인 조작 결과가 아니다(magic:observed 선례, #228 §3.1).
  'magic:received': false,
  // 타인 전수의 대상 통지라 본인 조작 결과가 아니다(magic:received 선례).
  'progress:learned': false,
  // 같은 방 다른 플레이어의 전수 관찰 통지라 본인 조작 결과가 아니다(magic:observed 선례).
  'progress:teachObserved': false,
  // 타인 시전의 버프 대상 통지라 본인 조작 결과가 아니다(magic:debuffObserved 선례, #229).
  'magic:buffReceived': false,
  // 다른 플레이어의 버프 시전 통지라 본인 조작 결과가 아니다(magic:debuffObserved 선례, #229).
  'magic:buffObserved': false,
  // 다른 플레이어가 나에게 건 공격 주문 피격 통지라 본인 조작 결과가 아니다(combat:pvpReceived 선례).
  'magic:pvpReceived': false,
  // 다른 플레이어끼리의 공격 주문 관찰 통지라 본인 조작 결과가 아니다(combat:pvpObserved 선례).
  'magic:pvpObserved': false,
  // 다른 플레이어가 나에게 건 디버프 통지라 본인 조작 결과가 아니다(magic:buffReceived 선례).
  'magic:debuffReceived': false,
  // 투명 해제 통지 — 방 전원에게 가는 상태 통지라 본인 조작 결과가 아니다(magic:debuffObserved 선례, #229).
  // 본인 공격·시전의 응답 배열에 함께 실려도 해제는 같은 배열의 magic:cast·combat:attacked가 맡는다.
  'world:unveiled': false,
  // 핸드셰이크 응답이다.
  'system:hello': false,
  // 재연결·재동기 지시 통지다.
  'system:reload': false,
  // 진단용 echo 응답이다.
  'debug:echo:result': false,
  // 목록 데이터일 뿐 성공 신호가 아니다.
  'session:characterList': false,
  // 오류 자체다.
  error: false,
  // 우편 쓰기 허락·보냄·목록·지움은 본인 요청의 성공이고, 편지 알림은 요청 응답이 아닌 접속 통지다.
  'mail:composing': true,
  'mail:sent': true,
  'mail:letters': true,
  'mail:deleted': true,
  'mail:waiting': false,
  // 따라·내보내 결과와 그룹 목록은 본인 요청의 성공이고, 그룹말·통지는 남의 행동으로도 온다.
  'group:followed': true,
  'group:lost': true,
  'group:members': true,
  'group:said': false,
  'group:notice': false,
  // 패거리 대화 단계·결과·목록은 본인 요청의 성공이고, 통지는 남의 행동으로 온다.
  'family:composing': true,
  'family:result': true,
  'family:notice': false,
  'family:listing': true,
  'family:said': false,
  'family:newsShown': true,
  // 결혼·이혼 결과는 본인 요청의 성공이고, 통지·사랑말은 상대의 행동으로도 온다.
  'marriage:result': true,
  'marriage:notice': false,
  'marriage:said': false,
  // 초대 명단과 그 변경은 본인 요청의 성공이다.
  'house:inviteList': true,
  'house:inviteChanged': true,
  // 지역 지도는 본인에게만 온다. 화면이 저절로 다시 청한 답은 예외다(clearsTransientErrorOn).
  'map:result': true,
  // 임무 완료는 본인 조작의 결과로 보고, 이미 완료한 임무 안내는 처치에 딸려 오는 통지라 해제하지 않는다.
  'quest:completed': true,
  'quest:alreadyCompleted': false,
  // 게시판 목록·쓰기 허락·등록·글·삭제는 본인 요청의 성공이고, 관찰 통지는 타인 행동 통지다.
  'board:listing': true,
  'board:composing': true,
  'board:posted': true,
  'board:article': true,
  'board:deleted': true,
  'board:observed': false,
}

/** 사용자가 닫을 때까지 남아야 하는 오류 코드인지 판정한다. */
export function isStickyError(code: ErrorCode): boolean {
  return ERROR_LIFETIME[code] === 'sticky'
}

/** 이 이벤트 타입 수신이 남아 있는 transient 오류를 해제하는지 판정한다(타입 분류표). */
export function clearsTransientError(type: ServerEvent['type']): boolean {
  return CLEARS_TRANSIENT_ERROR[type]
}

/**
 * 수신한 이벤트 하나가 transient 오류를 해제하는지 판정한다. 타입 분류표를 따르되, `refresh` 표지가 붙은
 * `world:room`은 틱 처리가 보낸 같은 방 갱신(배회 몬스터 등장·퇴장 등)이라 본인 조작 결과가 아니므로 해제하지
 * 않는다. 표지가 붙은 `inventory:updated`(자동 반격의 무기 떨굼)와, 있는 방이 바뀌어 화면이 저절로 다시 청한 지역
 * 지도의 답(automaticMap)도 같은 까닭으로 해제하지 않는다.
 */
export function clearsTransientErrorOn(event: ServerEvent, automaticMap = false): boolean {
  if (event.type === 'world:room' && event.refresh === true) return false
  if (event.type === 'inventory:updated' && event.refresh === true) return false
  if (event.type === 'map:result' && automaticMap) return false
  return clearsTransientError(event.type)
}

/**
 * 수신한 이벤트 하나가 걸려 있는 오류를 지우는지 판정한다. sticky 오류는 어떤 이벤트로도 지우지 않는다.
 * heldOnSuccess 알림은 앞선 명령의 성공과 상관없어 세션에 새로 들어갔을 때만 지운다.
 */
export function clearsLastErrorOn(
  error: LastError,
  event: ServerEvent,
  automaticMap: boolean,
): boolean {
  if (isStickyError(error.code)) return false
  if (error.heldOnSuccess === true) {
    return event.type === 'session:entered' || event.type === 'session:resumed'
  }
  return clearsTransientErrorOn(event, automaticMap)
}

/** 선택 화면을 새로 열 때 걸려 있는 오류를 지우는지. 아직 들어가기 전이라 heldOnSuccess 알림은 남긴다. */
export function clearsLastErrorOnSelectOpen(error: LastError): boolean {
  return !isStickyError(error.code) && error.heldOnSuccess !== true
}
