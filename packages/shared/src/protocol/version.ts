/**
 * 와이어 프로토콜 버전 — 봉투·payload 계약의 호환성 단일 출처.
 *
 * 계약이 하위 비호환으로 바뀔 때마다 1씩 단조 증가시킨다. 핸드셰이크(system:ready·system:hello)가
 * 이 값을 실어 client·server가 같은 계약 세대를 쓰는지 대조한다.
 *
 * 46 — account-environment-commands: 끝·저장 명령, 작별·저장 완료·설정 결과 이벤트, 설정 키 확장과 설정 목록
 * familyRecall 필드. 병행 토픽과 겹치면 나중에 병합하는 쪽이 develop + 1로 다시 번호를 매긴다(D12).
 *
 * 47 — chat-channels-and-tell: chat:message.channel에서 broadcast를 빼고 pose를 더한다(하위 비호환). 전역·개인
 * 채팅 명령(chat:global·chat:tell·chat:reply·chat:ignore)과 외침 전파·이야기·듣기거부 이벤트, chat:said 채널
 * pose·cheer. 와이어를 바꾸는 병행 토픽과 겹치면 나중에 병합하는 쪽이 develop을 병합한 뒤 병합 직전 develop
 * 값 + 1로 다시 번호를 매긴다(D13).
 * 48 — class-self-buff-skills: skill: 네임스페이스의 자기 강화 기술 명령(skill:selfBuff)과 본인 결과·관찰자·
 * 만료 이벤트(skill:selfBuffResult·skill:selfBuffObserved·skill:selfBuffExpired). 병합 직전 develop 값(47) + 1이며,
 * develop이 다시 앞서면 develop을 병합한 뒤 develop + 1로 다시 매긴다(D14).
 *
 * 49 — social-actions-and-world-notices: 자유 별칭을 싣던 옛 감정표현 명령을 지우고 chat:said.channel에서
 * emote를 뺀다(하위 비호환). 감정표현 명령 chat:action(40개 정규 동사 허용 목록)과 시점별 결과 이벤트
 * chat:acted, 전 서버 공지 이벤트 chat:notice(입장·퇴장·사망·레벨 상승·초인 승급)를 신설한다.
 *
 * 50 — command-aliases: 줄임말 목록·설정·삭제 명령(alias:list·alias:define·alias:delete)과 줄임말 표 이벤트
 * alias:table. 병합 직전 develop 값(49) + 1이며, develop이 다시 앞서면 develop을 병합한 뒤 develop + 1로 다시
 * 매긴다(D5).
 *
 * 51 — melee-attack-skills: 직업 전투 기술(기습·교란·맹공·차기) 명령 skill:melee 하나와 본인 결과·사람 피해자·
 * 관찰자 이벤트(skill:meleeResult·skill:meleeReceived·skill:meleeObserved), world:unveiled cause 'skill'을
 * 더한다. 병합 직전 develop 값(50) + 1이며, develop이 다시 앞서면 develop을 병합한 뒤 develop + 1로 다시
 * 매긴다(D15).
 *
 * 52 — post-office-mail: 우편 명령 4종(mail:compose·mail:send·mail:read·mail:delete)과 이벤트 5종
 * (mail:composing·mail:sent·mail:letters·mail:deleted·mail:waiting). 병합 직전 develop 값(51) + 1이며,
 * develop이 다시 앞서면 develop을 병합한 뒤 develop + 1로 다시 매긴다(D11).
 *
 * 53 — turn-cooldown-skills: 직업 대기 공유 기술(혈도봉쇄·독살포·방혼술·흡성대법) 명령 skill:turnCooldown과
 * 본인 결과·관찰자 이벤트(skill:turnCooldownResult·skill:turnCooldownObserved), world:unveiled cause
 * 'turnCooldown'을 더한다. 판별 union variant·열거 확대로 구버전이 거부한다. 번호는 병합 직전 develop 값(52) + 1이며,
 * develop이 다시 앞서면 develop을 병합한 뒤 develop + 1로 다시 매긴다(D15).
 *
 * 54 — room-bulletin-boards: 게시판 명령 5종(board:list·board:compose·board:post·board:read·board:delete)과
 * 이벤트 6종(board:listing·board:composing·board:posted·board:article·board:deleted·board:observed).
 * 병합 직전 develop 값(53) + 1이며, develop이 다시 앞서면 develop을 병합한 뒤 develop + 1로 다시
 * 매긴다(D14).
 *
 * 55 — exit-prefix-go-command: 출구 접두·서수 이동 명령 world:go 하나를 더한다. 판별 union variant 추가로 구버전이
 * 거부한다. 병합 직전 develop 값(54) + 1이며, develop이 다시 앞서면 develop + 1로 다시 매긴다(D13).
 *
 * 56 — status-health-info-commands: info:query에 action health·info를, info:result에 건강·정보 결과 둘을
 * 더한다. 판별 union variant 추가로 구버전이 거부한다. 병합 직전 develop 값(55) + 1이며, develop이 앞서면
 * develop + 1로 다시 매긴다(D10).
 *
 * 57 — item-give-command: 줘 명령 item:give·item:giveGold와 이벤트 item:given·item:received·item:giveObserved.
 * 판별 union variant 추가로 구버전이 거부한다. 병합 직전 develop 값(56) + 1이며, 앞서면 다시 매긴다(D14).
 *
 * 58 — item-burn-appraise: 태워·소각 명령 item:incinerate와 이벤트 item:incinerated·item:incinerateObserved.
 * 판별 union variant 추가로 구버전이 거부한다. 병합 직전 develop 값(57) + 1이며, 앞서면 다시 매긴다(D14).
 * 같은 버전에 info:query action appraise와 info:result 감정 결과도 더한다.
 *
 * 59 — search-track-skills: 검색·추적 명령 world:search·world:track과 이벤트 world:searched·world:searchObserved·
 * world:tracked·world:trackObserved. 판별 union variant 추가로 구버전이 거부한다. 병합 직전 develop 값(58) + 1이며,
 * develop이 앞서면 develop + 1로 다시 매긴다(D13).
 *
 * 60 — help-welcome-commands: info:query에 action help·welcome을, info:result에 도움말·환영 줄 배열 결과 둘을
 * 더한다. 판별 union variant 추가로 구버전이 거부한다. 병합 직전 develop 값(59) + 1이며, 앞서면 다시
 * 매긴다(D11).
 *
 * 61 — smithy-forge-commands: 대장간 명령 forge:open·forge:make와 이벤트 forge:composing·forge:made·forge:observed.
 * 판별 union variant 추가로 구버전이 거부한다. 병합 직전 develop 값(60) + 1이며, 앞서면 다시 매긴다(D12).
 *
 * 62 — peek-steal-skills: 엿봐·훔쳐 명령 world:peek·world:steal과 이벤트 6종. 판별 union variant 추가로 구버전이
 * 거부한다. 병합 직전 develop 값(61) + 1이며, 앞서면 develop + 1로 다시 매긴다(PS12).
 *
 * 63 — item-rename-stone-memory: 명명·기억 명령 item:rename·item:remember와 이벤트 item:renamed·item:renameObserved·
 * item:remembered·item:rememberObserved. 판별 union variant 추가로 구버전이 거부한다. 병합 직전 develop 값(62)
 * + 1이며, 앞서면 다시 매긴다(D13).
 *
 * 64 — class-change-command: 직업전환 명령 progress:classChangeOpen·progress:classChange와 이벤트
 * progress:classChangeComposing·progress:classChanged. 판별 union variant 추가로 구버전이 거부한다. 병합 직전
 * develop 값(63) + 1이며, 앞서면 develop + 1로 다시 매긴다(D12).
 *
 * 65 — title-description-commands: 칭호·묘사 명령 character:showTitle·character:setTitle·character:clearTitle·character:setDescription과
 * 이벤트 character:title·character:described, info:result 누구 접속자·사용자검색·건강·정보의 선택 키 title. 판별 union variant 추가와
 * strictObject 새 키로 구버전이 거부한다. 병합 직전 develop 값(64) + 1이며, 앞서면 develop + 1로 다시 매긴다(D16).
 *
 * 66 — offline-memo-notes: 메모 명령 memo:write와 이벤트 memo:written·memo:delivered. 판별 union variant 추가로
 * 구버전이 거부한다. 병합 직전 develop 값(65) + 1이며, 앞서면 develop + 1로 다시 매긴다(D12).
 *
 * 67 — stat-upgrade-purchase: 향상 명령 progress:statUpgrade와 이벤트 progress:statUpgraded, chat:notice kind
 * statUpgrade. 판별 union variant와 공지 kind 추가로 구버전이 거부한다. 병합 직전 develop 값(66) + 1이며, 앞서면
 * develop + 1로 다시 매긴다(D12).
 *
 * 68 — name-invisible-char-hardening: 이름 금지 집합 확장으로 이름을 싣는 양방향 refine이 좁아지고, item:rename은 공백만 있는
 * 이름을 거부하며, alias:table 이름은 금지 문자 검사가 빠져 넓어진다. 구버전과 섞이면 프레임을 거부한다. 병합 직전
 * develop 값(67) + 1이며, 앞서면 develop + 1로 다시 매긴다(D11).
 *
 * 69 — user-finger-lookup: 사용자정보 명령 finger:lookup과 이벤트 finger:result. 판별 union variant 추가로 구버전이
 * 거부한다. 병합 직전 develop 값(68) + 1이며, 앞서면 develop + 1로 다시 매긴다(D15).
 *
 * 70 — item-trade-command: 교환 명령 item:trade와 이벤트 item:traded·item:tradeObserved. 판별 union variant 셋
 * 추가로 구버전이 거부한다. 병합 직전 develop 값(69) + 1이며, 앞서면 develop + 1로 다시 매긴다(D11).
 *
 * 71 — monster-keyword-talk: 대화 명령 talk:ask와 이벤트 talk:replied·talk:observed. 판별 union variant 셋
 * 추가로 구버전이 거부한다. 병합 직전 develop 값(70) + 1이며, 앞서면 develop + 1로 다시 매긴다(D13).
 *
 * 72 — follow-group-commands: 추종·그룹 명령 group:follow·group:lose·group:list·group:say와 이벤트 group:followed·
 * group:lost·group:members·group:said·group:notice. 판별 union variant 아홉 추가로 구버전이 거부한다. 병합 직전
 * develop 값(71) + 1이며, 앞서면 develop + 1로 다시 매긴다(D13).
 *
 * 73 — vote-booth-ballot: 투표 명령 vote:open·vote:cast와 이벤트 vote:composing·vote:recorded. 판별 union variant 넷
 * 추가로 구버전이 거부한다. 병합 직전 develop 값(72) + 1이며, 앞서면 develop + 1로 다시 매긴다(D18).
 *
 * 74 — monster-talk-cast: 대화 이벤트 talk:replied·talk:observed의 action variant(cast·castRefused·castApology,
 * 관찰 cast) 추가로 구버전이 거부한다. 병합 직전 develop 값(73) + 1이며, 앞서면 develop + 1로 다시 매긴다(D6).
 *
 * 75 — marriage-commands: 명령 marriage:marry·marriage:divorce·marriage:say, 이벤트 marriage:result·marriage:notice·
 * marriage:said, chat:notice kind 둘(married·divorced), 봐 선택 키 spouse. 판별 union variant 추가로 구버전이 거부한다.
 * 병합 직전 develop 값(74) + 1이며, 앞서면 develop + 1로 다시 매긴다(D12).
 *
 * 76 — family-guild-membership: 패거리 명령 family:joinOpen·apply·approve·leaveOpen·leave·expel·who·members·list와 이벤트
 * family:composing·result·notice·listing, chat:notice kind familyJoined·familyLeft, info:result who familyName. 판별 union
 * variant·공지 kind·strict 새 키로 구버전이 거부한다. 병합 직전 develop 값(75) + 1이며, 앞서면 develop + 1로 다시 매긴다(D11).
 *
 * 77 — quest-completion-rewards: 이벤트 quest:completed와 info:result{action:'info'}의 필수 questProgress. 판별 union
 * variant·strict 새 키로 구버전이 거부한다. 병합 직전 develop 값(76) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 78 — family-talk-news: 명령 family:say·family:news·family:newsWrite, 이벤트 family:said·family:newsShown 신설,
 * family:composing step과 family:result kind 추가. 병합 직전 develop 값 + 1이다.
 *
 * 79 — recall-and-uncurse-spells: 지원 주문 효과 kind 둘(uncurse·teleport{resisted}). 판별 union variant 추가로 구버전이
 * 거부한다. 병합 직전 develop 값(78) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 80 — monster-experience-drain: combat:round의 melee received에 필수 expDrained, 이벤트 combat:drainObserved. strict 새
 * 키·판별 union variant 추가로 구버전이 거부한다. 병합 직전 develop 값(79) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 81 — stored-name-rule-gaps: 이름 금지 집합에 거의 보이지 않는 문자를 더해 이름을 싣는 양방향 refine이 좁아지고,
 * memo:delivered.sender도 이름 금지 문자를 거부하며, alias:delete 이름은 금지 문자 검사가 빠져 넓어진다. 구버전과 섞이면
 * 프레임을 거부한다. 병합 직전 develop 값(80) + 1이며, 앞서면 develop + 1로 다시 매긴다(D4).
 *
 * 82 — stored-family-names: 이름 금지 집합에 U+16FE4를 더해 이름을 싣는 양방향 refine이 좁아진다. 구버전과 섞이면
 * 프레임을 거부한다. 병합 직전 develop 값(81) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 83 — monster-kill-quests: quest:completed의 source에 kill, 이벤트 quest:alreadyCompleted. 열거 값·판별 union variant
 * 추가로 구버전이 거부한다. 병합 직전 develop 값(82) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 84 — private-house-invite: 명령 house:invite와 이벤트 house:inviteList·house:inviteChanged. 판별 union variant 셋
 * 추가로 구버전이 거부한다. 병합 직전 develop 값(83) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 85 — play-time-display: info:result{action:'info'}의 필수 playedSeconds와 info:result{action:'whois'}의 필수 age. strict
 * 새 키로 구버전이 거부한다. 병합 직전 develop 값(84) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 86 — hide-room-object: 물건 숨기기 명령 world:hideItem과 이벤트 world:itemHid·world:itemHideObserved. 판별 union
 * variant 셋 추가로 구버전이 거부한다. 병합 직전 develop 값(85) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 87 — known-spells-event: 배운 주문 목록 이벤트 character:spells. 판별 union variant 추가로 구버전이 거부한다. 병합
 * 직전 develop 값(86) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 88 — board-post-permanent-delete: 이벤트 board:deleted에서 필수 키 restored를 뺀다(지운 글을 되살리지 않는다). 구버전은
 * 키가 없어서, 새 버전은 strict라 모르는 키여서 서로의 프레임을 거부한다. 병합 직전 develop 값(87) + 1이며, 앞서면
 * develop + 1로 다시 매긴다.
 *
 * 89 — family-war: 명령 family:war, chat:notice의 kind warDeclared·warCancelled·warAccepted·warLost, info:result
 * {action:'who'}의 선택 키 war. 판별 union variant와 strict 새 키 추가로 구버전이 거부한다. 병합 직전 develop 값(88) +
 * 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 90 — character-create-screen: 명령 session:createCharacter·session:deleteCharacter, 이벤트 session:nameRejected를
 * 더하고, 단계마다 묻던 대화의 이벤트 session:prompt와 명령 session:reply를 없앤다. 판별 union variant의 추가와
 * 제거로 구버전과 서로의 프레임을 거부한다. 병합 직전 develop 값(89) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 91 — region-map-exploration: world:room과 info:result{action:'look', kind:'room'}의 필수 exitPlaces, 지역 지도 명령
 * map:view와 이벤트 map:result. strict 새 키·판별 union variant 추가로 구버전이 거부한다. 병합 직전 develop 값(90) +
 * 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 92 — fumble-weapon-drop: 무기 떨굼 알림 이벤트 combat:weaponDropped와 inventory:updated의 선택 필드 refresh. 판별
 * union variant와 strict 객체 필드 추가로 구버전이 거부한다. 병합 직전 develop 값(91) + 1이며, 앞서면 develop + 1로
 * 다시 매긴다.
 *
 * 93 — context-aware-buttons: character:stats의 필수 class, world:room과 info:result{action:'look', kind:'room'}의
 * creatures[]에 필수 unkillable, 같은 두 방 정보에 필수 trainingClass. strict 객체의 필수 필드 추가로 구버전과 서로
 * 거부한다. 명령 talk:ask는 target이 선택이 되고 instanceId를 받는다(둘 중 정확히 하나). 이름 지목은 그대로지만
 * 구버전 서버가 instanceId 지목을 거부한다. 병합 직전 develop 값(92) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 94 — wandering-creature-notices: 배회 몬스터의 등장·퇴장 알림 이벤트 world:wandered. 판별 union variant 추가로 구버전이
 * 거부한다. 병합 직전 develop 값(93) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 95 — combat-target-health-bar: 공격한 사람의 다섯 결과 combat:attacked, combat:pvpAttacked, combat:round의 counter,
 * skill:meleeResult, magic:cast{hit}에 대상의 체력 막대 targetHealth. strict 객체의 필수 필드 추가로 구버전과 서로
 * 거부한다. 병합 직전 develop 값(94) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 96 — combat-state-notice: 본인의 싸움 상태 이벤트 combat:state. 판별 union variant 추가로 구버전이 거부한다. 병합 직전
 * develop 값(95) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 97 — equip-buttons: 소지품 항목(InventoryItemView)에 착용 명령의 종류 equipVerb. 선택 필드지만 strict 객체라 구버전이
 * 모르는 키로 거부한다. 병합 직전 develop 값(96) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 98 — room-service-buttons: world:room과 info:result{action:'look', kind:'room'}의 필수 services(상점, 은행, 우체국).
 * strict 객체의 필수 필드 추가로 구버전과 서로 거부한다. 병합 직전 develop 값(97) + 1이며, 앞서면 develop + 1로 다시
 * 매긴다.
 *
 * 99 — board-room-buttons: world:room과 info:result{action:'look', kind:'room'}의 services에 값 board(게시판). 구버전의
 * strict enum이 새 값을 거부한다. 병합 직전 develop 값(98) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 100 — pawn-repair-buttons: 같은 services에 값 pawn(전당포)과 repair(수리점), 명령 item:shop의 선택 objectId(sell·value·
 * repair), shop:result{action:'value'}의 필수 objectId. 구버전은 strict enum의 새 값과 strict 객체의 새 키를 거부하고, 새
 * 버전은 objectId가 없는 가치 결과를 거부한다. 병합 직전 develop 값(99) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 101 — mail-delete-button: mail:letters의 편지에 필수 id, mail:delete에 선택 letterIds. strict 객체의 필드 추가로
 * 구버전과 서로 거부한다. 병합 직전 develop 값(100) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 102 — self-name-title: character:stats에 필수 name(캐릭터 이름)과 title(고른 칭호, 없으면 null). strict 객체의 필수
 * 필드 추가로 구버전과 서로 거부한다. 병합 직전 develop 값(101) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 103 — shop-item-kinds: shop:list의 상품에 필수 kind(물건의 종류, 알려 줄 종류가 없으면 null). strict 객체의 필수
 * 필드 추가로 구버전과 서로 거부한다. 병합 직전 develop 값(102) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 *
 * 104 — essential-admin-commands: chat:notice에 종류 announcement(운영자 공지), 관리 명령 admin:run(친 줄 line과
 * action broadcast·users·restrict)과 본인 결과 admin:result(users·restricted). 판별 union variant 추가로 구버전이
 * 거부한다. 병합 직전 develop 값(103) + 1이며, 앞서면 develop + 1로 다시 매긴다.
 */
export const PROTOCOL_VERSION = 104
