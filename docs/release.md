# 릴리스와 버전

## 버전 체계

- 저장소 전체에 SemVer 태그 하나를 쓴다: `vMAJOR.MINOR.PATCH`.
- 버전 숫자는 루트 `package.json`에만 적는다. workspace 패키지(`server`·`client`·`shared`·`port`)는 `private`이고 함께 배포되므로 `0.0.0`으로 둔다.
- 태그는 주석 태그(`git tag -a`)로 만들고 `main`에만 붙인다.

### 1.0 이전 규칙

| 시점 | 버전 |
|---|---|
| 로드맵 체크포인트 통과 (CP1, CP2, CP3 …) | MINOR 증가 — CP1 = `v0.1.0`, CP2 = `v0.2.0` |
| 체크포인트는 아니지만 그동안 쌓인 기능을 묶어 배포할 때 | MINOR 증가 — 첫 운영 구성 = `v0.4.0` |
| `main`의 결함 수정 | PATCH 증가 — `v0.1.1` |
| 외부 테스터용 사전 배포 | pre-release 접미사 — `v0.2.0-rc.1` |
| 원작과 기능이 동등해지고 공개 운영 시작 | `v1.0.0` |

### 마일스톤

CP2부터는 체크포인트마다 GitHub 마일스톤 `v<버전> (CP<n>)`을 만들고, 그 체크포인트의 게이트 이슈를 넣는다. 예: `v0.2.0 (CP2)`. 마일스톤의 열린 이슈가 0건이 되면 릴리스 절차를 시작한다.

### 프로토콜 버전

`packages/shared/src/protocol/version.ts`의 `PROTOCOL_VERSION`은 클라이언트와 서버의 호환 계약이다. 앱 버전과 별개로, 프로토콜이 바뀔 때마다 1씩 올린다. 릴리스 노트에 해당 릴리스의 프로토콜 버전을 적는다.

## 절차

브랜치는 git flow를 따른다 (`main` = production, `develop` = 통합).

### 정기 릴리스

1. `develop`에서 `release/<버전>` 브랜치를 만든다.
2. 루트 `package.json`의 `version`을 올린다.
3. `release/<버전>` → `main` PR을 만들어 병합한다 (merge commit).
4. `main`의 병합 커밋에 주석 태그 `v<버전>`을 붙이고 push한다.
5. GitHub 릴리스를 만든다: `gh release create v<버전> --generate-notes`. 자동 노트 위에 체크포인트 요약, 프로토콜 버전, 알려진 제약을 덧붙인다.
6. `main`을 `develop`에 역병합한다.

릴리스를 내도 배포가 저절로 되지는 않는다. 운영 서버에 올리는 방법은 [`docs/deploy.md`의 갱신](deploy.md#갱신)을 따른다.

### 핫픽스

1. `main`에서 `hotfix/<버전>` 브랜치를 만든다.
2. 수정과 함께 `package.json`의 PATCH를 올린다.
3. `main`에 병합하고 태그를 붙인 뒤 GitHub 릴리스를 만든다.
4. `main`을 `develop`에 역병합한다.

## 릴리스 이력

| 버전 | 날짜 | 체크포인트 | 프로토콜 |
|---|---|---|---|
| v0.1.0 | 2026-11-27 | CP1 걸어볼 수 있는 무한 | 7 |
| v0.2.0 | 2026-12-09 | CP2 싸울 수 있는 무한 | 18 |
| v0.3.0 | 2026-12-25 | CP3 as-shipped 무한 | 89 |
| v0.4.0 | 2027-01-02 | 없음 — 첫 운영 구성 | 104 |
