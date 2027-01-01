# 컨테이너 권한 축소 Spec

**Status**: Draft
**Date**: 2027-01-02
**Author**: @smalljiny
**Issue**: #209 (partial)

> **Scope**: 운영 구성(`compose.prod.yml`)의 세 컨테이너에서 쓰지 않는 Linux 권한을 빼고, 그 상태를 `deploy/smoke.sh`가 확인하게 한다. 게임 코드와 이미지는 바꾸지 않는다.

## 1. Overview

### 1.1 Background

- `compose.prod.yml`의 `web`, `server`, `mongo`에는 권한에 관한 설정이 없다. 컨테이너는 Docker가 기본으로 주는 권한(capability) 묶음을 갖고, 그 안의 프로세스가 setuid 파일로 권한을 올릴 수도 있다.
- `server`는 이미 `node` 사용자(UID 1000)로 돈다. `web`은 root로 돈다. `mongo`는 이미지의 시작 스크립트가 root로 떠서 데이터 폴더의 주인을 바꾼 뒤 `mongodb` 사용자(UID 999)로 내려간다. `mongo`에서 `docker compose exec`와 준비 검사로 도는 명령은 root다.
- `docs/deploy.md`의 「아직 없는 것」과 `docs/specs/production-stack.md`의 Constraints가 이 일을 남은 항목으로 적어 두었다.

저장소의 사본에서 구성을 바꿔 `deploy/smoke.sh`를 돌려 본 결과(2027-01-02, Docker Engine 29.9.3, `mongo:7`, `caddy:2-alpine`의 Caddy 2.11.9)는 다음과 같다.

| 시험 | 결과 |
|---|---|
| 세 서비스에 `cap_drop: ALL`과 `no-new-privileges`, `mongo`에 `user: mongodb`와 `HOME=/tmp` | 검사가 모두 통과했다 |
| `mongo`에 `user` 없이 권한만 뺌 | 뜨지 못한다(`failed switching to 'mongodb': operation not permitted`) |
| `mongo`에 `user: mongodb`만 주고 `HOME`은 그대로 둠 | 돌지만 `mongosh`가 기록을 DB 볼륨의 `/data/db/.mongodb`에 쓴다. 준비 검사가 30초마다 `mongosh`를 돌린다 |
| `web`에 `NET_BIND_SERVICE`를 남기지 않음 | 80과 443이 열리고 검사가 모두 통과했다 |

### 1.2 Purpose

한 컨테이너가 뚫려도 그 안에서 할 수 있는 일을 줄인다. 첫 배포 전에 넣어, 이미 도는 볼륨을 옮기는 일 없이 시작한다.

## 2. Goals

1. `web`, `server`, `mongo`의 프로세스가 Linux 권한을 하나도 갖지 않고, 실행 중에 새로 얻지도 못한다.
2. `mongo`는 처음부터 `mongodb` 사용자로 돈다. 준비 검사와 백업, 복구 명령도 같은 사용자로 돈다.
3. `mongosh`의 기록이 DB 볼륨에 쌓이지 않는다.
4. `deploy/smoke.sh`가 위 세 가지를 떠 있는 컨테이너에서 확인하고, 설정이 빠지면 실패한다.
5. 기동, HTTPS, 로그인, 소켓, 백업, 복구, 다시 띄우기의 동작과 `docs/deploy.md`의 명령은 그대로다.

## 3. Architecture

### 3.1 compose.prod.yml

세 서비스 모두에 다음을 더한다.

```yaml
security_opt: ['no-new-privileges:true']
cap_drop: ['ALL']
```

`mongo`에는 두 가지를 더 둔다.

```yaml
user: mongodb
environment:
  HOME: /tmp
```

- `user`에 이름을 쓴다. 이미지의 `/etc/passwd`에 있는 사용자다.
- `HOME`을 바꾸는 까닭(준비 검사의 `mongosh` 기록이 DB 볼륨에 쌓인다)을 주석 한 줄로 적는다.
- 새 볼륨은 이미지의 `/data/db`, `/data/configdb`의 주인(`mongodb`)을 그대로 받으므로 주인을 바꾸는 단계가 필요 없다.
- `cap_add`는 어느 서비스에도 두지 않는다. Docker Engine은 20.10부터 컨테이너 안에서 1024보다 낮은 포트를 권한 없이 열게 하고, 이 구성은 25 이상을 요구한다.

`web`은 root 사용자 그대로 두되 권한이 없다. `Dockerfile`, `deploy/compose.smoke.yml`, `deploy/Caddyfile`은 바꾸지 않는다.

### 3.2 deploy/smoke.sh

`check_privileges`를 더해 `check_server_image` 바로 뒤에서 부른다. 서비스마다 컨테이너의 첫 프로세스(`/proc/1/status`)를 읽어 다음을 본다.

| 볼 것 | 기대 |
|---|---|
| `CapPrm`, `CapEff`, `CapBnd` | 모두 0 |
| `NoNewPrivs` | 1 |
| `mongo`의 `Uid`(실제 사용자) | 999 |

그리고 `mongo`에서 다음을 본다.

- `docker compose exec`로 돈 명령의 사용자도 999다.
- `/data/db/.mongodb`가 없다. 이 시점에는 준비 검사와 `check_transaction`이 `mongosh`를 이미 돌렸다. 헛되이 통과하지 않도록 `/tmp/.mongodb`가 있는 것도 함께 본다.

`server`의 사용자는 이미 `check_server_image`가 본다. 설정의 글자가 아니라 떠 있는 프로세스의 상태를 보므로, 설정이 있어도 적용되지 않은 경우까지 드러난다.

`deploy/compose.smoke.yml`은 이 설정들을 덮지 않으므로 검사한 상태가 운영 파일의 상태다.

### 3.3 문서

- `docs/specs/production-stack.md`: 「서비스」에 세 컨테이너의 권한과 사용자를, 「검사」에 새 확인을, Decisions에 §4의 결정을 적는다. Constraints의 "컨테이너의 권한 축소는 없다"에서 이 항목을 뺀다.
- `docs/deploy.md`: 「아직 없는 것」에서 이 항목을 뺀다. 명령은 바꾸지 않는다.

### 3.4 시작 조건

`server-health-log` 토픽이 `deploy/smoke.sh`, `docs/specs/production-stack.md`, `docs/deploy.md`를 함께 고친다. 그 토픽이 develop에 병합된 뒤 구현을 시작한다.

## 4. Decisions

| Item | Decision | Rationale |
|---|---|---|
| 뺄 권한 | 모두 뺀다. 되돌려 주는 것은 없다 | 시험에서 세 서비스 모두 권한 없이 돌았다 |
| `mongo`의 사용자 | compose에서 `mongodb`로 정한다 | root로 뜨면 권한 없이 사용자를 바꾸지 못해 기동이 실패한다. `CHOWN`, `SETUID`, `SETGID`를 되돌려 주는 방법은 권한을 남긴다 |
| `mongosh`의 기록 | `HOME=/tmp` | DB 볼륨과 백업 대상 폴더에 도구의 기록을 섞지 않는다. 컨테이너를 새로 만들면 사라져도 되는 기록이다 |
| `web`의 사용자 | root 그대로 둔다 | 권한을 모두 빼면 root도 파일 권한을 넘지 못한다. 사용자를 바꾸려면 이미지를 고쳐 인증서 볼륨의 주인을 맞춰야 한다 |
| 확인하는 곳 | 떠 있는 프로세스의 `/proc/1/status` | compose 파일의 글자만 보면 적용되지 않은 것을 놓친다 |

## 5. Non-goals

- 읽기 전용 파일 시스템(`read_only`), seccomp과 AppArmor 프로필, 사용자 네임스페이스, 메모리와 프로세스 수의 제한
- `web`을 root가 아닌 사용자로 돌리는 일
- MongoDB의 비밀번호
- 개발용 `docker-compose.yml`과 `Dockerfile.dev`
- HSTS와 CSP(#209의 다른 항목)
- 실제 배포

## 6. Open Questions

없다.

## 7. Related Documents

- `docs/specs/production-stack.md`, `docs/deploy.md`
- `compose.prod.yml`, `deploy/smoke.sh`, `deploy/compose.smoke.yml`, `Dockerfile`
- 이슈 #209
