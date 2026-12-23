# 사용자정보·대장간·직업전환의 후속 정리 Spec

**Status**: Draft
**Date**: 2026-12-23
**Author**: @mario
**Issue**: #394

> **Scope**: 사용자정보(#394), 대장간(#375), 직업전환(#380)의 리뷰에서 미룬 작은 항목을 정리한다. 정상 데이터에서 보이는 동작은 바뀌지 않는다.

## 1. Overview

### 1.1 Background

- 캐릭터 이름 상한 40은 네 곳에 따로 적혀 있다. 와이어(`protocol/payloads.ts`), 저장 스키마(`schema/character.ts`), 클라이언트의 `FINGER_NAME_MAX`와 `WHOIS_TARGET_MAX`다. 두 shared 배럴이 같은 이름을 내보내면 충돌해서 나눠 둔 것이다.
- `MailRepository.latestSentAt`은 문서의 시각을 검증 없이 돌려준다. 손상된 시각은 `finger:result`의 스키마(0 이상의 정수)와 어긋난다. 같은 저장소의 다른 읽기는 문서를 검증한다.
- `applyClassChange`는 경험치가 100,000 이상이라는 전제를 주석으로만 둔다. 어기면 음수 경험치가 저장된다.
- 전투 중 직업전환에서 전투상태의 체력이 새 최대치를 넘는 경우와 전투상태의 직업·레벨 갱신을 확인하는 테스트가 없다.
- 대장간 테스트는 실제 제작 경로와 다른 플래그 전이로 검증하고, 통합 테스트의 주석 둘이 직업과 재료 이름을 잘못 적는다. 사용자정보의 원본 함수 범위 주석은 끝 줄이 하나 모자란다.

### 1.2 Purpose

같은 값을 여러 곳에서 고치지 않게 하고, 전제가 깨진 데이터가 조용히 퍼지지 않게 한다.

### 1.3 Coupling Rationale

세 이슈의 항목은 각각 몇 줄이고 서로 다른 파일이라 충돌하지 않는다. 따로 진행하면 PR과 검증이 세 번 돈다.

## 2. Goals

- **G1**: 캐릭터 이름 상한의 숫자는 코드 한 곳에만 있고, 클라이언트는 shared의 값을 쓴다.
- **G2**: 가장 최근 편지의 시각이 올바른 시각이 아니거나 음수이면 `latestSentAt`이 실패한다. 편지가 없으면 지금처럼 `null`이다.
- **G3**: `applyClassChange`는 경험치가 100,000 미만인 입력에 `RangeError`를 던진다.
- **G4**: 전투 중 직업전환의 체력·도력 한도와 전투상태의 직업·레벨을 테스트가 고정한다.
- **G5**: 대장간 테스트가 실제 제작 경로와 같은 플래그 전이를 쓰고, §1.1의 잘못된 주석이 바르다.

## 3. Architecture

### 3.1 이름 상한 (G1)

`protocol/payloads.ts`의 상수를 유일한 정의로 두고, `schema/character.ts`는 그것을 가져와 같은 이름으로 다시 내보낸다. 두 배럴이 같은 정의를 가리키므로 이름이 충돌하지 않는다. protocol 배럴에도 이 이름을 더해 클라이언트가 `shared/protocol`에서 가져온다. `FINGER_NAME_MAX`와 `WHOIS_TARGET_MAX`는 지운다. 상한의 경계(40자 통과, 41자 거부)를 보는 테스트는 남긴다.

### 3.2 편지 시각 (G2)

`latestSentAt`은 읽은 시각을 편지 문서와 같은 날짜 규칙에 0 이상 조건을 더해 검증한다. 실패는 그대로 던진다. 사용자정보 명령은 저장소 읽기가 실패할 때의 지금 경로로 답한다.

### 3.3 직업전환 (G3, G4)

검사는 계산을 시작하기 전에 한다. 유일한 호출자는 판정을 통과한 뒤에만 부르므로 사용자가 보는 동작은 같다. 전투 중 테스트는 실제 전투 저장소를 쓰는 지금의 하네스에 사례를 더한다.

### 3.4 대장간과 주석 (G5)

`items/forge.realData.test.ts`는 `purchaseTransition`을 명시한다. 주석의 직업과 재료 이름은 실제 상수와 원본에서 확인해 고친다. 사용자정보의 원본 범위는 `command11.c:394-468`이다.

### 3.5 문서

`docs/specs/user-finger.md`, `docs/specs/mail.md`, `docs/specs/growth-personal-commands.md` 가운데 위 동작을 설명하는 자리를 맞춘다.

## 4. Decisions

| Item | Decision | Rationale |
|------|----------|-----------|
| D1 손상된 편지 시각 | 편지가 없는 것으로 보지 않고 실패한다 | 같은 저장소의 다른 읽기와 같고, 손상을 감추지 않는다 |
| D2 제작 개수 상한(#375) | 두지 않고 항목을 닫는다 | 원본 동작이고, 소지품 상한 정책을 정할 때 다시 본다고 이슈가 적었다 |
| D3 800줄에 가까운 파일의 분할(#380) | 다루지 않는다 | 세 파일은 여러 토픽이 함께 고치는 등록 표라 따로 정한다 |

## 5. Non-goals

- 이름 상한 값, 와이어, 저장 형식의 변경
- 대장간과 직업전환의 규칙 변경

## 6. Open Questions

없음.

## 7. Related Documents

- 이슈 #394, #375, #380
- `docs/specs/user-finger.md`, `docs/specs/mail.md`, `docs/specs/growth-personal-commands.md`
- `packages/shared/src/protocol/payloads.ts`, `packages/shared/src/schema/character.ts`, `packages/server/src/repo/mailRepository.ts`, `packages/server/src/progression/classChange.ts`, `packages/server/src/items/forge.realData.test.ts`
