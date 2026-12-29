# MUD 웹 클라이언트 스탯 패널·전투 로그 UI 설계 패턴: Research Report
*Generated: 2026-12-07 | Sources: 31 | Adapters: [adapter-exa, adapter-firecrawl] | Failed: 없음*

## Executive Summary

기존 MUD 클라이언트(Grapevine 웹 클라이언트, Mudlet, Evennia 웹 클라이언트)는 모두 "서버가 보내는 구조화 데이터(GMCP `Char.Vitals` 등)에서 현재값·최대값 쌍을 받아 게이지를 그린다"는 같은 모델을 쓴다. 무한대전의 `character:stats` 스냅샷은 이 모델과 그대로 맞아서, 프롬프트 파싱 없이 바로 게이지를 바인딩할 수 있다 ([Grapevine Docs](https://grapevine.haus/docs), [Mudlet UI 매뉴얼](https://wiki.mudlet.org/w/Manual:Mudlet_User_Interface)). 스탯 바는 시맨틱상 `meter`(진행률이 아닌 범위 내 측정값)이고, 숫자 표기(`현재/최대`)와 `aria-valuetext`를 함께 둔다. 피해량을 보여 주는 "고스트(지연) 바"는 게임 UI에서 표준으로 굳은 패턴이다 ([W3C APG Meter](https://www.w3.org/WAI/ARIA/apg/patterns/meter/), [Pere Dolcet](https://peredolcet.com/how-i-programmed-that-2/)). 전투 로그는 "수신 버퍼 → 일정 주기 rAF flush → 상한 N줄 유지 → 바닥에 있을 때만 자동 스크롤 + '최신으로' 버튼" 조합이 반복해서 권장된다 ([CompleteFrontend](https://completefrontend.com/system-design/problems/live-comments), [use-stick-to-bottom](https://github.com/stackblitz-labs/use-stick-to-bottom/)). 접근성은 로그에 `role="log"`(+중복 `aria-live="polite"`)를 쓰는 것이 W3C 기법이다. 다만 Mudlet의 Orca 사례처럼 출력이 많으면 스크린 리더가 줄을 건너뛰므로, 읽어 줄지 여부를 사용자가 끌 수 있게 하고 스탯 변화는 별도의 요약 알림으로 분리해야 한다 ([W3C ARIA23](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA23), [Mudlet Accessibility on Linux](https://wiki.mudlet.org/w/Accessibility_on_Linux)).

## 1. 웹 MUD 클라이언트 선례: 스탯 게이지의 데이터 모델

- **Grapevine 웹 클라이언트**: 게이지 하나를 `Name`(예: "HP"), `Package`(예: "Char 1"), `Message`(예: "Char.Vitals"), `Value` 경로(예: "hp"), `Max` 경로(예: "maxhp"), `Color`, `Docked`(프롬프트 위에 고정 / 우상단 부유)로 정의한다. 메시지 하나에 현재값과 최대값이 모두 있어야 게이지가 동작하고, 게이지 여러 개가 같은 메시지를 공유할 수 있다 ([Grapevine Docs](https://grapevine.haus/docs)). 이 클라이언트는 GMCP 협상을 끝까지 마친 게임에서만 게이지를 켠다 ([r/MUD: Grapevine Web Client](https://www.reddit.com/r/MUD/comments/aptpf9/grapevine_web_client/)).
- **Mudlet 기본 UI**: health·mana·experience·movement·enemy health 가운데 게임이 보고하는 항목으로 최대 4개 게이지를 그린다. 적 체력 바는 상대가 있을 때만 나타난다. 데이터 소스는 GMCP(`Char.Vitals`/`Char.Maxstats`/`Char.Status`, `hp`/`health`, `maxhp`/`max_hp` 같은 변형 필드명 허용) → MSDP → 프롬프트·score 파싱 순서로 내려가며, 더 나은 소스가 나타나면 게이지 소유권을 넘긴다 ([Mudlet UI 매뉴얼](https://wiki.mudlet.org/w/Manual:Mudlet_User_Interface)).
- **Evennia 웹 클라이언트**: `evennia.js`가 WebSocket 통신을 맡고 `webclient_gui.js` 플러그인 매니저가 `onText`·`onPrompt`·`onGotOptions` 같은 콜백으로 플러그인에 이벤트를 나눠 준다. 플러그인은 정해진 순서로 실행되며, `true`를 반환하면 이후 플러그인 호출이 끊긴다 ([Evennia Web Client](https://www.evennia.com/docs/latest/Components/Webclient.html)). 상태 갱신은 OOB(Out-of-Band) 메시지로 전달하는 구조다 ([Evennia OOB](https://www.evennia.com/docs/latest/Concepts/OOB.html)). Evennia Health Bar contrib은 최대값을 넘거나 0 아래로 내려간 값을 바를 꽉 채우거나 비운 상태로 그리고, 숫자는 바 안에 그대로 표시한다 ([Evennia Health Bar](https://www.evennia.com/docs/latest/Contribs/Contrib-Health-Bar.html)).
- **최근 사례**: IsharMud는 xterm.js 기반 브라우저 클라이언트 위에 GMCP 기반 "Mudlet 수준" HUD를 추가하는 작업을 했다. 모바일에서는 HUD를 기본으로 숨기고 토글로 여는 방식이다 ([IsharMud/ishar-web #56](https://github.com/IsharMud/ishar-web/issues/56)). 단일 출처라 검증되지 않았다.

**시사점(추론)**: 위 선례들은 모두 "구조화 이벤트 → 게이지"와 "텍스트 스트림 → 메인 창"을 서로 다른 채널로 다룬다. 무한대전은 이미 `character:stats` 스냅샷(구조화)과 전투 이벤트(로그)를 분리해서 보내므로 같은 분리를 클라이언트 상태에서도 유지하면 된다. Grapevine이 요구하는 "현재·최대 동시 포함" 계약은 스냅샷 방식이 기본으로 만족한다.

## 2. 스탯 바 표현: current/max, 델타 플래시, 시맨틱

- **시맨틱**: W3C APG는 범위 안에서 변하는 수치(배터리, 연료)에 `meter`를 쓰고, 진행률·완료율 표시에는 쓰지 말라고 한다. 퍼센트만으로 의미가 부족하면 `aria-valuetext`(예: `"50% (6 hours) remaining"`)로 보완하고, 보이는 레이블이 있으면 `aria-labelledby`로 연결한다 ([W3C APG Meter](https://www.w3.org/WAI/ARIA/apg/patterns/meter/)). MDN은 가능하면 `meter` 역할보다 네이티브 `<meter>` 요소를 쓰라고 권한다 ([MDN meter role](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Roles/meter_role)). 반면 `progressbar` 역할은 위젯과 라이브 영역의 혼합으로 분류되므로 ([MDN Live regions](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Guides/Live_regions)) HP 바에 쓰면 의도하지 않은 낭독이 생길 수 있다(추론).
  - 적용 예(추론): `<div role="meter" aria-label="체력" aria-valuemin=0 aria-valuemax={maxHp} aria-valuenow={hp} aria-valuetext="체력 320 / 500">`. 시각적으로 `320/500` 텍스트를 항상 함께 표시한다.
- **고스트(지연) 바**: 실제 채움은 즉시 줄이고, 옅은 "고스트" 레이어가 잠시 머문 뒤 따라 내려와 방금 받은 피해량을 보여 준다 ([Design Atlas: Delayed Ghost Bar](https://design.solhun.com/en/game-ui/health-bar/), [How It Plays: Delayed damage bar](https://mystickcal.github.io/how-it-plays/e/delayed-health-bar/index.html)). Pere Dolcet의 구현은 hold 시간(정지) 뒤 decay(감소) 순서이고, 프레임 비의존 버전으로는 "직전값·새값·타임스탬프를 담은 최근 피해 이벤트 목록"을 두고 그중 가장 큰 값을 고스트 위치로 쓰는 방식을 제안한다 ([Pere Dolcet](https://peredolcet.com/how-i-programmed-that-2/)). 실제 체력과 지연 트레일을 따로 관리해야 연속 피격이나 회복과 겹칠 때 처리가 단순해진다는 가이드도 있다 ([FrameSprite](https://www.framesprite.com/guides/health-bar-damage-chip-delayed-fill)).
- **추가 장치**: 텍스트 HP, 부드러운 감소, 피해 트레일, 흔들림/플래시, 회복 트레일, 체력 비율별 색상, 저체력 경고 같은 단계적 강화 목록이 정리돼 있다 ([SpriteCook: 9 health bar tricks](https://www.spritecook.ai/blog/health-bar-ui-damage-trail-low-hp-warning)). 이 출처들은 게임 UI 블로그라 웹 접근성 측면은 다루지 않는다.

**시사점(추론)**: MUD는 틱 단위 스냅샷이라 값이 띄엄띄엄 바뀐다. 그래서 "이전 스냅샷 대비 델타"로 고스트 트레일과 `-35` 같은 델타 텍스트를 잠깐 띄우는 방식이 잘 맞는다. 색상만으로 정보를 전달하지 않도록 숫자를 함께 표시하고, `prefers-reduced-motion`에서는 플래시·흔들림을 끄는 것이 바람직하다. `prefers-reduced-motion` 관련 출처는 이번 검색에서 확보하지 못했다.

## 3. 전투 로그: 제한 버퍼, 배치 렌더링, 자동 스크롤, 가상화

- **배치 flush**: WebSocket `message` 이벤트는 각각 별도 태스크로 들어온다. 메시지마다 상태를 바꾸면 메시지 수만큼 렌더가 일어나지만, 실제로 보이는 것은 페인트 시점의 상태뿐이다. 해법은 큐에 쌓아 두었다가 프레임 단위로 반영하는 것이다 ([RTWebSocket: rAF batching](https://www.real-time-websocket.com/frontend-real-time-state-hooks-ui-patterns/real-time-rendering-performance/batching-websocket-updates-with-requestanimationframe/), [Tan Nguyen](https://ryenguyen.dev/blog/websocket-clients-under-load-ui-stability/)). 라이브 댓글 설계 사례는 "150ms마다 rAF flush, flush당 최대 20개(최신 우선), 목록 상한 200행"으로 최악의 경우 비용을 고정하고, 탭이 숨겨지면 tick을 멈추라고 한다 ([CompleteFrontend: Live comments](https://completefrontend.com/system-design/problems/live-comments)). 네트워크 계층이 React 렌더를 직접 일으키지 않도록 분리하라는 원칙도 같은 방향이다 ([SitePoint](https://www.sitepoint.com/streaming-backends-react-controlling-re-render-chaos/)).
- **상한 버퍼와 가상화의 상호작용**: react-virtuoso에서 `followOutput='auto'` 상태로 앞쪽 메시지를 `slice(-500)`로 잘라 내면 자동 스크롤이 멈추거나 바닥에 틈이 생긴다는 보고가 있고, 답변으로 확정된 해법은 없다 ([react-virtuoso Discussion #1244](https://github.com/petyosi/react-virtuoso/discussions/1244)). Virtuoso 자체는 `followOutput`, `atBottomStateChange`, `atBottomThreshold`, `alignToBottom`을 제공한다 ([Virtuoso API](https://virtuoso.dev/react-virtuoso/api-reference/virtuoso/)).
- **자동 스크롤(stick-to-bottom)**: 업계 공통 규칙은 "사용자가 이미 바닥에 있을 때만 따라가고, 위로 스크롤하면 고정을 풀고, 다시 임계값 안으로 내려오면 재고정, 떨어져 있으면 '최신으로 이동' 버튼 표시"다 ([react-scroll-to-bottom](https://github.com/compulim/react-scroll-to-bottom/tree/main), [MUI X Chat scrolling](https://mui.com/x/react-chat/behavior/scrolling/), [Kernel Message Scroller](https://www.kernelui.com/components/message-scroller/)). `use-stick-to-bottom`은 의존성이 없고 `ResizeObserver`로 크기 변화를 감지한다. Safari가 지원하지 않는 `overflow-anchor`에 기대지 않고, 사용자 스크롤과 애니메이션 스크롤을 구분하며, `isAtBottom`·`scrollToBottom`을 컨텍스트로 노출한다 ([use-stick-to-bottom](https://github.com/stackblitz-labs/use-stick-to-bottom/)). Kernel은 "고정 여부는 DOM만 아는 사실이라 controlled prop으로 두지 않는다"고 설명하고 기본 임계값을 24px로 둔다 ([Kernel Message Scroller](https://www.kernelui.com/components/message-scroller/)).

**시사점(추론)**: MUD 전투 로그는 초당 수십 줄 수준이라 수백~1천 줄 상한이면 가상화 없이 일반 DOM으로도 충분할 가능성이 높다. 이러면 Virtuoso의 "앞쪽 잘라내기 + followOutput" 충돌(#1244)도 피할 수 있다. 가상화는 상한을 크게 잡을 때만 도입하자. 상한 버퍼는 불변 배열(`[...prev, ...batch].slice(-N)`)로 구현하고, 항목마다 단조 증가 id를 key로 줘야 잘라낼 때 React 재조정이 안정된다.

## 4. 접근성: 라이브 영역 정책과 스크린 리더 범람 방지

- **로그 역할**: `role="log"`의 암묵 값은 `aria-live="polite"`, `aria-atomic="false"`다. 덧붙은 항목만 읽히고 채팅·서버 로그가 대표 예다 ([W3C ARIA23](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA23)). MDN은 log를 "Chat, error, game or other type of log"로 정의하고, 호환성을 높이려면 `aria-live="polite"`를 중복으로 붙이라고 권한다 ([MDN Live regions](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Guides/Live_regions)). 라이브 영역은 초기 마크업에 미리 두고 나중에 내용을 채워야 안정적으로 읽힌다 (같은 출처).
- **politeness**: `assertive`는 현재 낭독을 끊으므로 시간이 중요한 경고에만 아껴 쓴다. `role="alert"`와 `aria-live="assertive"`를 같이 쓰면 iOS VoiceOver에서 두 번 읽힌다 ([MDN Live regions](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Guides/Live_regions)). polite는 피드·채팅 로그에 맞고, assertive는 즉시 행동이 필요한 경우용이다 ([Sara Soueidan](https://www.sarasoueidan.com/blog/accessible-notifications-with-aria-live-regions-part-1/)).
- **범람(flooding) 문제의 실증 사례**: Linux의 Orca는 게임에서 들어오는 텍스트가 너무 많으면 읽기를 건너뛰고 마지막 줄만 읽는다. Mudlet은 "Announce incoming text in screen reader" 옵션(기본 켜짐)을 끌 수 있게 하고, 별도 TTS 패키지로 대체하는 길을 열어 둔다 ([Mudlet Accessibility on Linux](https://wiki.mudlet.org/w/Accessibility_on_Linux), [Mudlet Screen Readers](https://wiki.mudlet.org/w/Manual:Screen_Readers)). Mudlet은 또 입력줄↔메인 창 전환 단축키(Ctrl+Tab/F6), Ctrl+Home/Ctrl+End로 버퍼 처음·최신으로 이동하며 음성 안내, 빈 줄 숨김 옵션을 제공한다 ([Mudlet Screen Readers](https://wiki.mudlet.org/w/Manual:Screen_Readers)).
- **스트리밍 채팅에서 온 교훈**: 토큰이 들어오는 요소에 바로 `aria-live`를 걸면 반쪽짜리 단어가 끊기며 읽힌다. "조용히 표시하고 완성된 단위로 한 번 알린다"는 경계를 지키는 것이 핵심이다 ([Accessibility.build](https://accessibility.build/guides/accessible-ai-chat), [Balázs Csorba](https://balazscsorba.com/blog/vue-ai-chat-ui-streaming-accessibility)).

**시사점(추론)**:
1. 전투 로그 컨테이너는 `role="log" aria-live="polite"`를 쓰되, 낭독 켜기/끄기(또는 "중요 이벤트만") 사용자 설정을 둔다.
2. 스탯 바 자체는 라이브 영역으로 만들지 않는다. 틱마다 HP가 바뀔 때마다 읽히기 때문이다. 대신 별도의 시각적으로 숨긴 `role="status"` 영역에 임계값 교차(예: HP 30% 미만 진입)나 사망·레벨업 같은 이산 이벤트만 요약해서 넣는다.
3. 한 flush 배치(예: 150ms) 안의 전투 줄은 라이브 영역에 한 번에 붙여서 낭독 큐 폭주를 줄인다.
4. "최신으로 이동" 버튼과 키보드 단축키(Mudlet의 Ctrl+End 대응)를 제공한다.

1·4는 Mudlet 선례에 근거한 추론이고, 2·3은 일반 원칙을 적용한 추론으로 이번 검색에서 직접 검증한 출처는 없다.

## Key Takeaways

- `character:stats` 스냅샷은 Grapevine/Mudlet의 GMCP `Char.Vitals` 게이지 모델(현재값 + 최대값 동시 전달)과 같다. 클라이언트는 프롬프트 파싱 없이 스냅샷을 그대로 게이지에 바인딩하면 된다.
- HP/MP 바는 `role="meter"`(또는 `<meter>`)에 `aria-valuetext="체력 320 / 500"`을 붙이고, 숫자 텍스트를 항상 함께 보여 준다. `progressbar`는 쓰지 않는다.
- 피해 표현은 "실제 바 즉시 감소 + 고스트 트레일(hold 후 decay)"로 하고, 직전 스냅샷과의 델타를 이벤트 목록으로 관리해 연속 피격·회복을 처리한다. 모션 감소 설정에서는 플래시를 끈다(추론).
- 전투 로그는 수신 큐 → 약 150ms rAF flush(배치 상한) → 상한 N줄 불변 버퍼 → stick-to-bottom(임계값 약 24px, 위로 스크롤하면 해제, '최신으로' 버튼) 파이프라인으로 구성한다. 상한이 1천 줄 이하라면 가상화는 보류한다. Virtuoso와 앞쪽 잘라내기를 함께 쓰면 자동 스크롤이 깨진다는 보고가 있다(#1244).
- 접근성: 로그에는 `role="log"` + 중복 `aria-live="polite"`를 초기 마크업부터 두고, 스탯 바는 라이브 영역에서 빼고, 이산 이벤트만 `role="status"`로 요약해 알린다. Mudlet처럼 "수신 텍스트 낭독" 끄기 옵션과 Ctrl+End 류의 최신 이동 단축키를 제공한다.
- 검증이 덜 된 영역: 한국어 스크린 리더(센스리더·NVDA 한국어)에서 MUD 로그의 실제 동작, `prefers-reduced-motion` 적용 사례는 이번 조사에서 근거를 찾지 못했다. 구현 시 직접 테스트해야 한다.

## Sources

1. [Grapevine Docs](https://grapevine.haus/docs) — 웹 클라이언트 GMCP 게이지 설정(Name/Package/Message/Value/Max/Color/Docked)
2. [r/MUD: Grapevine Web Client](https://www.reddit.com/r/MUD/comments/aptpf9/grapevine_web_client/) — 게이지 활성화에 GMCP 전체 협상 필요
3. [Manual: Mudlet User Interface](https://wiki.mudlet.org/w/Manual:Mudlet_User_Interface) — 기본 UI 게이지 4종, 데이터 소스 우선순위(GMCP→MSDP→프롬프트)
4. [Manual: Screen Readers – Mudlet](https://wiki.mudlet.org/w/Manual:Screen_Readers) — 스크린 리더 설정, 창 전환·버퍼 이동 단축키
5. [Accessibility on Linux – Mudlet](https://wiki.mudlet.org/w/Accessibility_on_Linux) — Orca의 대량 출력 줄 건너뛰기와 낭독 끄기 대응
6. [Evennia Web Client](https://www.evennia.com/docs/latest/Components/Webclient.html) — evennia.js, 플러그인 매니저 콜백 구조
7. [Evennia OOB](https://www.evennia.com/docs/latest/Concepts/OOB.html) — OOB 메시지로 클라이언트 상태 갱신
8. [Evennia Health Bar contrib](https://www.evennia.com/docs/latest/Contribs/Contrib-Health-Bar.html) — 범위 밖 값 클램프 표시
9. [IsharMud/ishar-web #56](https://github.com/IsharMud/ishar-web/issues/56) — 브라우저 클라이언트에 GMCP HUD 추가, 모바일 토글
10. [W3C APG Meter Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/meter/) — meter 역할, aria-valuetext, 진행률에는 사용 금지
11. [MDN: ARIA meter role](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Roles/meter_role) — 네이티브 `<meter>` 우선 권고
12. [MDN: ARIA live regions](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Guides/Live_regions) — politeness, log/status/alert 역할, 초기 마크업 권고, VoiceOver 중복 낭독
13. [W3C WCAG Technique ARIA23](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA23) — role=log 암묵 polite/atomic=false
14. [Sara Soueidan: Accessible notifications with ARIA live regions](https://www.sarasoueidan.com/blog/accessible-notifications-with-aria-live-regions-part-1/) — polite와 assertive 사용 기준
15. [Accessibility.build: Accessible AI Chat](https://accessibility.build/guides/accessible-ai-chat) — 스트리밍 텍스트 낭독 대신 완성 단위로 알림
16. [Balázs Csorba: Streaming AI chat, accessible by design](https://balazscsorba.com/blog/vue-ai-chat-ui-streaming-accessibility) — WCAG 4.1.3, role=log/status/alert 구분
17. [Design Atlas: Health Bar (Delayed Ghost Bar)](https://design.solhun.com/en/game-ui/health-bar/) — 고스트 바 정의와 CSS 구현
18. [How It Plays: Delayed damage bar](https://mystickcal.github.io/how-it-plays/e/delayed-health-bar/index.html) — 지연 피해 바의 별칭과 동작
19. [Pere Dolcet: Health Bar Damage Animation](https://peredolcet.com/how-i-programmed-that-2/) — hold/decay 알고리즘, 이벤트 기반 프레임 비의존 버전
20. [FrameSprite: Delayed Damage Chip](https://www.framesprite.com/guides/health-bar-damage-chip-delayed-fill) — 실제 체력과 지연 트레일 분리, 연속 피격·회복 처리
21. [SpriteCook: 9 health bar tricks](https://www.spritecook.ai/blog/health-bar-ui-damage-trail-low-hp-warning) — 체력 바 강화 기법 목록
22. [CompleteFrontend: Live comments system design](https://completefrontend.com/system-design/problems/live-comments) — 150ms rAF flush, flush/목록 상한
23. [RTWebSocket: Batching WebSocket updates with rAF](https://www.real-time-websocket.com/frontend-real-time-state-hooks-ui-patterns/real-time-rendering-performance/batching-websocket-updates-with-requestanimationframe/) — 메시지별 렌더 낭비의 원인과 큐잉
24. [Tan Nguyen: WebSocket clients under load](https://ryenguyen.dev/blog/websocket-clients-under-load-ui-stability/) — 메시지마다 setState 호출 금지
25. [SitePoint: Streaming backends & React](https://www.sitepoint.com/streaming-backends-react-controlling-re-render-chaos/) — 전송 계층과 렌더 분리
26. [react-virtuoso Discussion #1244](https://github.com/petyosi/react-virtuoso/discussions/1244) — 상한 잘라내기와 followOutput 충돌
27. [Virtuoso API reference](https://virtuoso.dev/react-virtuoso/api-reference/virtuoso/) — followOutput/atBottomStateChange/atBottomThreshold
28. [stackblitz-labs/use-stick-to-bottom](https://github.com/stackblitz-labs/use-stick-to-bottom/) — 의존성 없는 stick-to-bottom 훅, ResizeObserver 기반
29. [compulim/react-scroll-to-bottom](https://github.com/compulim/react-scroll-to-bottom/tree/main) — tail -f식 자동 스크롤과 '최신으로' 버튼
30. [MUI X Chat: Scrolling](https://mui.com/x/react-chat/behavior/scrolling/) — 버퍼 픽셀 기반 자동 스크롤 일시정지
31. [Kernel UI: Message Scroller](https://www.kernelui.com/components/message-scroller/) — role=log 뷰포트, 고정 임계값 24px, 비제어 pinning

## Methodology

검색 쿼리 10개를 실행했다(쿼리마다 adapter-exa `/search`(type auto, 8건)와 adapter-firecrawl `/v1/search`(limit 8)를 함께 사용). Adapters used: adapter-exa, adapter-firecrawl. Adapters failed: 없음. 심층 읽기는 adapter-exa `/contents`로 URL 12개를 한 번에 가져왔고, 나머지는 검색 하이라이트·스니펫을 근거로 썼다.

Sub-questions investigated:
1. 기존 웹 MUD 클라이언트(Grapevine, Mudlet, Evennia)는 HP/MP 게이지를 어떤 데이터 모델로 표시하는가?
2. 스탯 바의 current/max 표기, 델타 플래시(고스트 바), 시맨틱(meter vs progressbar)은 어떻게 설계하는가?
3. React에서 고빈도 실시간 로그를 제한 버퍼·배치·자동 스크롤·가상화로 어떻게 렌더링하는가?
4. 게임·채팅 로그의 aria-live 정책과 스크린 리더 범람 방지 방법은?

Sources analyzed: 31(본문에 인용). 주의: 일부 게임 UI·프론트엔드 블로그(FrameSprite, SpriteCook, Design Atlas, CompleteFrontend, Kernel UI 등)는 2026년에 나온 상업·개인 사이트라 권위가 낮고, 해당 수치(150ms, 24px 등)는 참고 예시로만 봐야 한다. 웹 표준 관련 주장은 W3C·MDN 1차 문서로 교차 확인했다.
