# Implementation Plan: container-least-privilege

## Overview

운영 구성(`compose.prod.yml`)의 `web`, `server`, `mongo`에서 Linux 권한(capability)을 모두 빼고 실행 중에 권한을 새로 얻지 못하게 한다. `mongo`는 처음부터 `mongodb` 사용자로 띄우고, `mongosh`의 기록이 DB 볼륨에 쌓이지 않게 `HOME`을 옮긴다. `deploy/smoke.sh`의 새 검사 `check_privileges`가 떠 있는 컨테이너에서 이를 확인한다.

Story는 둘이다. 검사와 구성(1), 문서(2) 순서다. 검사만 먼저 커밋하면 그 커밋에서 CI의 `deploy-smoke`가 실패하므로 검사와 구성을 한 커밋에 넣는다. 문서는 1의 결과를 적으므로 뒤에 온다.

## Spec Reference

> Based on: `docs/topics/container-least-privilege/spec.md`

## 시작 조건

`server-health-log` 토픽이 develop에 병합된 뒤 그 develop에서 토픽 브랜치를 만든다. 시작하기 전에 다음을 본다.

- `grep -c 'check_health_log' deploy/smoke.sh`가 2 이상을 찍는다(정의와 호출).
- `grep -c '메트릭을 모아 보는 화면과 경보' docs/specs/production-stack.md`가 1을 찍는다.
- `git status --short`에 이 토픽과 관계없는 변경이 없다.

## 공통 규칙

- 명령은 모두 저장소 루트에서 돌린다. `deploy/smoke.sh`에는 Docker, Node.js 24, `pnpm install`이 필요하다.
- 고칠 곳은 줄 번호가 아니라 함수, 서비스, 절의 이름으로 찾는다.
- `deploy/smoke.sh`는 한 번에 하나만 돌린다. 앞의 실행이 정리까지 마친 뒤 다음을 돌린다.
- 이 컴퓨터의 다른 컨테이너(`muhan-mongo-1`, `muhan-server-1`, `chaos-marble-postgres-1`)를 멈추거나 지우지 않는다. `docker system prune`, `docker volume prune` 같은 전체 정리 명령을 쓰지 않는다. 검사가 남긴 것이 있으면 이름이 `muhan-smoke-`로 시작하는 것만 지운다.
- `Dockerfile`, `deploy/compose.smoke.yml`, `deploy/Caddyfile`, `.github`, `packages`는 고치지 않는다.

## Story List

### [x] Story 1: 세 컨테이너의 권한을 모두 빼고 검사로 확인한다

- **Type**: infra
- **Goal**: 세 서비스가 권한 없이 돌고 `mongo`가 `mongodb` 사용자로 돌며, 설정이 빠지면 `deploy/smoke.sh`가 실패한다.
- **Tasks**:
  - [x] T1.1 — smoke.sh에 check_privileges를 더한다
    - 파일: `deploy/smoke.sh`. 함수는 `check_server_image` 뒤에 두고, 맨 아래 차례에서도 `check_server_image` 바로 뒤, `check_ops_command` 앞에서 부른다.
    - 확인의 이름과 차례는 다음과 같다. 사용자를 맨 먼저 보아야 지금 구성에서 그 확인이 실패하는 것을 볼 수 있다. 뒤에 두면 권한의 확인이 먼저 실패해 가린다.

      | 차례 | 확인의 이름 | 기대 |
      |---|---|---|
      | 1 | `mongo에서 돌린 명령의 사용자는 mongodb다` | `dc exec -T mongo id -u`가 `999` |
      | 2 | `<서비스>에 Linux 권한이 없다` (`mongo`, `server`, `web` 차례) | `CapPrm`, `CapEff`, `CapBnd`를 빈칸으로 이은 값이 0 열여섯 개씩 셋 |
      | 3 | `<서비스>는 권한을 새로 얻지 못한다` (2와 같은 반복 안) | `NoNewPrivs`가 `1` |
      | 4 | `mongo의 첫 프로세스는 mongodb로 돈다` (반복에서 `mongo`일 때) | `Uid`의 첫 값(실제 사용자)이 `999` |
      | 5 | `mongosh의 기록은 DB 볼륨 밖에 남는다` | 두 경로 가운데 있는 것이 `/tmp/.mongodb` 하나 |
    - 2~4는 서비스마다 `/proc/1/status`를 한 번 받아 `$WORK/status`에서 읽는다. 받지 못하면 `fail`로 끝낸다. 값을 읽는 작은 함수를 「도움 함수」 절에 둔다. 항목이 없으면 빈 값이 되어 `expect_equal`이 실패한다.

      ```bash
      # process_status <항목>: 받아 둔 /proc/1/status에서 그 항목의 첫 값을 찍는다.
      process_status() { awk -v name="$1:" '$1 == name { print $2 }' "$WORK/status"; }
      ```
      ```bash
      dc exec -T "$service" cat /proc/1/status </dev/null >"$WORK/status" ||
        fail "${service}의 권한을 읽는다" '/proc/1/status를 읽지 못했다'
      ```
    - 5는 있는 경로를 찍게 하고 그 글자를 견준다. 그래야 `exec`가 실패하거나 `mongosh`가 기록을 남기지 않은 때에도 통과하지 않는다.

      ```bash
      expect_equal 'mongosh의 기록은 DB 볼륨 밖에 남는다' /tmp/.mongodb \
        "$(dc exec -T mongo sh -c \
          'for path in /tmp/.mongodb /data/db/.mongodb; do if [ -e "$path" ]; then echo "$path"; fi; done' \
          </dev/null)"
      ```
    - 함수 위 주석에 두 가지를 적는다: 설정의 글자가 아니라 떠 있는 프로세스를 보는 까닭(적용되지 않은 설정도 드러난다), 5가 앞에서 `mongosh`를 돌린 준비 검사와 `check_transaction`에 기대는 것.
    - bash 3.2에서 도는 문법만 쓴다. `fail`과 `expect_equal`을 `$( … )` 안에서 부르지 않고, `dc exec`에는 모두 `-T`와 `</dev/null`을 준다.
  - [x] T1.2 — 지금 구성에서 새 검사가 실패하는 것을 본다
    - `compose.prod.yml`을 고치지 않고 `bash deploy/smoke.sh`를 돌린다. `not ok - mongo에서 돌린 명령의 사용자는 mongodb다: 기대 '999', 실제 '0'`으로 끝나고 exit 1이다. 다른 확인에서 먼저 실패하면 그 까닭부터 찾는다.
  - [x] T1.3 — compose.prod.yml에서 권한을 빼고 mongo의 사용자를 정한다
    - 세 서비스 모두에 더한다.

      ```yaml
      security_opt: ['no-new-privileges:true']
      cap_drop: ['ALL']
      ```
    - `mongo`에는 `user: mongodb`와 `environment`의 `HOME: /tmp`도 더한다. `HOME` 위에 까닭을 주석 한 줄로 적는다: 준비 검사가 돌리는 `mongosh`가 기록을 `$HOME`에 쓰는데, 그대로 두면 DB 볼륨에 쌓인다.
    - `cap_add`는 두지 않는다. 포트, 볼륨, 네트워크, 준비 검사, 실행 명령은 그대로 둔다.
    - `bash deploy/smoke.sh`를 돌려 끝까지 통과하는지 본다.
  - [x] T1.4 — 설정을 하나씩 빼어 검사가 저마다 실패하는지 본다
    - 시작하기 전에 `KEEP="$(mktemp)" && cp compose.prod.yml "$KEEP" && echo "$KEEP"`로 완성본을 남긴다. 아래 표의 차례로 **하나만** 빼고, 돌리고, 완성본을 되돌려 놓은 뒤 다음으로 간다. 셸이 바뀌면 찍힌 경로를 그대로 쓴다.

      | 잠시 빼는 것 | 실패하는 확인 | 실제 값 |
      |---|---|---|
      | `server`의 `cap_drop` | `not ok - server에 Linux 권한이 없다` | 앞의 둘은 0, 셋째(`CapBnd`)만 0이 아니다. `server`는 root가 아니어서 `CapBnd`에만 드러난다 |
      | `web`의 `security_opt` | `not ok - web는 권한을 새로 얻지 못한다` | `0` |
      | `mongo`의 `environment`(`HOME`) | `not ok - mongosh의 기록은 DB 볼륨 밖에 남는다` | `/data/db/.mongodb` |
    - 세 실행이 찍은 `not ok` 줄을 그대로 Story 보고에 적는다.
    - `mongo`의 `user`만 빼는 시험은 돌리지 않는다. 권한이 없어 사용자를 바꾸지 못하고 기동부터 실패하므로(`failed switching to 'mongodb': operation not permitted`, 스펙 §1.1) `check_privileges`까지 가지 못하고 `not ok - 스택이 준비된다`로 끝난다. 사용자의 확인이 실패할 수 있다는 것은 T1.2에서 본다.
    - 표의 차례 4(첫 프로세스의 사용자)는 지금 구성에서도 999라 실패하는 것을 보지 못한다. Story 보고에 그렇게 적는다.
    - 끝나면 `cmp compose.prod.yml "$KEEP"`이 exit 0인지 보고 `"$KEEP"`을 지운다.
  - [x] T1.5 — 되돌린 구성으로 전체 검사를 다시 돌린다
    - 걸린 시간을 재어 Story 보고에 적는다. 구성을 고쳐 본 사본에서는 이미지 캐시가 있을 때 48~62초였고, 그 뒤 더해진 `check_health_log`가 더 기다릴 수 있다.
- **Completion Criteria**:
  - [x] `bash -n deploy/smoke.sh`가 exit 0이다.
  - [x] T1.2의 실행이 적은 문구로 실패하고 exit 1이다.
  - [x] T1.4의 세 실행이 표의 문구로 실패하고 저마다 exit 1이다.
  - [x] `bash deploy/smoke.sh`가 exit 0이고 `모두 통과했다.`를 찍는다. 출력에 `ok - mongo에 Linux 권한이 없다`, `ok - server에 Linux 권한이 없다`, `ok - web에 Linux 권한이 없다`와 `ok - mongosh의 기록은 DB 볼륨 밖에 남는다`가 있다.
  - [x] 같은 출력에 `ok - 서버를 끄지 않고 백업한다`, `ok - 서버를 멈추고 복구한다`, `ok - 스택을 내렸다 올려도 문서가 남는다`, `ok - 스택을 내렸다 올려도 인증서가 그대로다`가 있다.
  - [x] `grep -cF "cap_drop: ['ALL']" compose.prod.yml`과 `grep -cF "security_opt: ['no-new-privileges:true']" compose.prod.yml`이 모두 3을 찍는다.
  - [x] `grep -n 'cap_add' compose.prod.yml`이 exit 1이고 아무것도 찍지 않는다.
  - [x] `docker ps -a --filter 'name=muhan-smoke-' -q`가 exit 0이고 아무것도 찍지 않는다.
  - [x] 첫 실행 전과 마지막 실행 뒤의 `docker ps -a --format '{{.Names}} {{.ID}}' | sort`가 같다. 달라졌으면 이 작업이 한 일인지 확인해 보고에 적는다.
  - [x] `git diff --quiet "$(git merge-base develop HEAD)" -- Dockerfile deploy/compose.smoke.yml deploy/Caddyfile .github packages`가 exit 0이다.
  - [x] `git diff --name-only -- . ':!docs/topics'`가 `compose.prod.yml`과 `deploy/smoke.sh`만 찍는다.
  - [x] Docker를 쓸 수 없으면 이 Story를 끝낸 것으로 치지 않고 멈춰 알린다. 실패를 보는 단계는 CI로 대신할 수 없다.
- **Done**: 368cbd94fc699219cfb51421ac664074a4b1834c
- **Commit**: `feat(build): 운영 컨테이너에서 쓰지 않는 권한을 모두 뺀다`
  ```
  한 컨테이너가 뚫려도 그 안에서 할 수 있는 일을 줄인다. mongo는 권한
  없이는 시작 스크립트가 사용자를 바꾸지 못해 처음부터 mongodb로 띄운다.
  mongosh의 기록이 DB 볼륨에 쌓이지 않게 HOME도 옮긴다.
  운영 구성 검사가 떠 있는 프로세스의 권한과 사용자를 확인한다.
  ```

### [ ] Story 2: 권한 축소를 기준 문서와 배포 안내에 적는다

- **Type**: config
- **Goal**: 기준 문서가 세 컨테이너의 권한과 사용자를 적고, 두 문서의 남은 일 목록에서 이 항목이 빠진다.
- **Tasks**:
  - [ ] T2.1 — production-stack.md에 권한, 검사, 결정을 적는다
    - 「서비스」: 표 아래 목록에 항목 둘을 더한다.
      - 세 서비스 모두 Linux 권한을 모두 빼고(`cap_drop: ALL`) 실행 중에 새로 얻지 못하게 한다(`no-new-privileges`). 되돌려 주는 권한은 없다. `server`는 `node`, `mongo`는 `mongodb`(UID 999), `web`은 권한 없는 root로 돈다.
      - `mongo`의 준비 검사, 백업, 복구 명령도 `mongodb`로 돈다. `HOME`이 `/tmp`라 `mongosh`의 기록은 DB 볼륨에 쌓이지 않고 컨테이너와 함께 사라진다.
    - 「검사」: 확인하는 것의 목록에 한 줄을 더한다. 세 컨테이너의 첫 프로세스에 권한이 없고 새로 얻지 못하는 것, `mongo`의 사용자, `mongosh`의 기록이 남는 곳이다.
    - 「Constraints」: "… HSTS, CSP, 컨테이너의 권한 축소는 없다"에서 "컨테이너의 권한 축소"만 빼고 나머지는 그대로 둔다.
    - 「Decisions」: 스펙 §4의 다섯 결정(뺄 권한, `mongo`의 사용자, `mongosh`의 기록, `web`의 사용자, 확인하는 곳)을 결정과 까닭으로 한 행씩 더한다. 1024보다 낮은 포트를 권한 없이 여는 것은 Docker Engine 20.10부터이고 이 구성은 25 이상을 요구한다는 것을 "뺄 권한"의 까닭에 넣는다.
  - [ ] T2.2 — deploy.md의 「아직 없는 것」에서 권한 축소를 뺀다
    - `- 컨테이너의 권한 축소(...)` 한 줄만 지운다. 다른 줄과 명령은 고치지 않는다.
  - [ ] T2.3 — 같은 사실을 적은 다른 기준 문서를 찾는다
    - `grep -rnE 'cap_drop|no-new-privileges|권한 축소|컨테이너의 권한|mongosh|root로 (돈|돌|뜬)' README.md docs --include='*.md' --exclude-dir=topics --exclude-dir=_local --exclude-dir=notes`
    - 계획을 쓸 때 이 일을 적은 곳은 `docs/deploy.md`와 `docs/specs/production-stack.md`뿐이었다. 더 나오면 운영 구성의 이야기인지 읽고, 맞지 않게 된 문장만 고쳐 Story 보고에 적는다. 개발용 구성(`docker-compose.yml`, `Dockerfile.dev`)의 이야기는 그대로 둔다.
- **Completion Criteria**:
  - [ ] `grep -n '권한 축소' docs/deploy.md docs/specs/production-stack.md`가 exit 1이고 아무것도 찍지 않는다(고치기 전에는 두 줄을 찍는다).
  - [ ] `git diff --numstat "$(git merge-base develop HEAD)" -- docs/deploy.md`가 더한 줄 0, 지운 줄 1을 찍는다.
  - [ ] `for word in cap_drop no-new-privileges 999 HOME /proc/1/status; do grep -qF -- "$word" docs/specs/production-stack.md || echo "$word"; done`이 아무것도 찍지 않는다.
  - [ ] production-stack.md의 「Decisions」에 스펙 §4의 다섯 결정이 모두 있고, 「Constraints」의 그 문장에 접근 로그, 메트릭, 무중단 배포, HSTS, CSP가 남아 있다.
  - [ ] T2.3의 grep을 다시 돌려, 나온 줄이 모두 `compose.prod.yml`의 지금 내용과 맞는다.
  - [ ] `git diff --name-only -- . ':!docs/topics'`가 T2.1~T2.3에서 고친 문서만 찍는다.
- **Commit**: `docs(specs): 운영 컨테이너의 권한과 사용자를 적는다`
  ```
  세 컨테이너가 권한 없이 도는 것과 그렇게 정한 까닭, 검사가 보는 것을
  기준 문서에 둔다. 배포 안내의 남은 일에서 이 항목을 뺀다.
  ```

## 스펙 목표와 Story

| 스펙의 목표 | Story와 확인 |
|---|---|
| 1. 권한이 없고 새로 얻지 못한다 | 1. `check_privileges`의 차례 2, 3 |
| 2. `mongo`와 그 명령이 `mongodb`로 돈다 | 1. 차례 1, 4. 준비 검사는 `exec`와 같은 컨테이너 설정을 쓴다 |
| 3. `mongosh`의 기록이 DB 볼륨에 쌓이지 않는다 | 1. 차례 5 |
| 4. 설정이 빠지면 검사가 실패한다 | 1. T1.2와 T1.4 |
| 5. 나머지 동작과 명령은 그대로다 | 1. 전체 검사. 2. deploy.md는 한 줄만 지운다 |

## Risks and Mitigations

- **`mongo:7`의 새 이미지에서 사용자의 번호나 기록의 자리가 바뀐다**: 검사가 999와 `/tmp/.mongodb`를 글자로 견주므로 실패로 드러난다. 그때는 이미지의 `/etc/passwd`와 `mongosh`의 기록 자리를 보고 고친다.
- **CI의 Docker가 로컬과 다르게 움직인다**: PR의 `deploy-smoke` job이 통과하는지 본다. 실패하면 `cap_add`로 넘기지 않고, 어느 서비스의 무엇이 실패했는지 보고 멈춰 알린다.
- **구성을 잠시 고친 채 커밋한다**: T1.4의 `cmp`와, 커밋 전 grep의 개수 3이 잡는다.
