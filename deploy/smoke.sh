#!/usr/bin/env bash
# 운영 구성(compose.prod.yml)을 비밀 값 없이 띄워 확인한다. 사용: bash deploy/smoke.sh
# 자기 프로젝트 이름으로 띄우고, 실패해도 자기가 만든 컨테이너·볼륨·네트워크·이미지만 지운다.
# SMOKE_LOG_DIR을 주면 실패했을 때 그 폴더의 compose.log에 로그를 남긴다.
# macOS의 bash 3.2에서도 돌아야 한다.
set -euo pipefail

ROOT="$(CDPATH= cd "$(dirname "$0")/.." && pwd)"
PROJECT="muhan-smoke-$$"
# 게임 서버와 같은 URI로 붙어 복제셋 구성원의 주소도 함께 확인한다.
MONGO_URI='mongodb://mongo:27017/?replicaSet=rs0'

# ---- 보고 ----

pass() { printf 'ok - %s\n' "$1"; }

# $( … ) 안에서 부르지 않는다. 출력이 삼켜진다.
fail() {
  printf 'not ok - %s: %s\n' "$1" "$2"
  exit 1
}

# expect_equal <이름> <기대> <실제>
expect_equal() {
  if [ "$2" = "$3" ]; then
    pass "$1"
  else
    fail "$1" "기대 '$2', 실제 '$3'"
  fi
}

# ---- 준비 ----

if ! docker compose version >/dev/null 2>&1; then
  echo 'Docker와 Compose 플러그인이 필요합니다.' >&2
  exit 1
fi
if ! node --version >/dev/null 2>&1; then
  echo 'Node.js가 필요합니다.' >&2
  exit 1
fi

# 셸에 있는 값은 --env-file보다 우선하므로 먼저 지운다.
unset SITE_ADDRESS FIREBASE_PROJECT_ID FIREBASE_WEB_API_KEY FIREBASE_AUTH_DOMAIN FIREBASE_KEY_FILE
unset MONGODB_DB_NAME LOG_LEVEL
unset COMPOSE_FILE COMPOSE_PROFILES COMPOSE_PROJECT_NAME COMPOSE_ENV_FILES

WORK="$(mktemp -d)"
# 끝까지 갔을 때만 1이 된다. bash 3.2는 없는 변수를 읽고 죽어도 EXIT trap에 0을 넘긴다.
COMPLETED=0

# 모든 compose 호출은 이 함수를 거친다. --env-file을 주어 루트의 .env(운영 값)를 읽지 않는다.
dc() {
  docker compose --env-file "$WORK/smoke.env" -p "$PROJECT" -f "$ROOT/compose.prod.yml" "$@"
}

# docker inspect와 compose config의 전체 출력에는 환경 변수가 들어 있으므로 찍지 않는다.
save_logs() {
  if [ -n "${SMOKE_LOG_DIR:-}" ]; then
    mkdir -p "$SMOKE_LOG_DIR"
    {
      dc ps -a
      dc logs --no-color --timestamps
    } >"$SMOKE_LOG_DIR/compose.log" 2>&1
  else
    {
      dc ps -a
      dc logs --no-color --timestamps --tail 50
    } >&2
  fi
}

cleanup() {
  local status=$?
  set +e
  # 정리가 도중에 끊기지 않게 한다.
  trap '' HUP INT TERM
  if [ "$status" -eq 0 ] && [ "$COMPLETED" -ne 1 ]; then
    status=1
  fi
  if [ "$status" -ne 0 ]; then
    save_logs
  fi
  if ! dc down -v --rmi local; then
    echo "정리하지 못했습니다. 프로젝트 이름: $PROJECT" >&2
    if [ "$status" -eq 0 ]; then
      status=1
    fi
  fi
  rm -rf "$WORK"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

: >"$WORK/smoke.env"

# ---- 도움 함수 ----

up() { dc up -d --build --wait --wait-timeout 300; }

# inspect <서비스> <형식>
inspect() { docker inspect --format "$2" "$(dc ps -a -q "$1")"; }

mongo_eval() { dc exec -T mongo mongosh "$MONGO_URI" --quiet --eval "$1" </dev/null; }

# has_document <_id>: 있으면 1, 없으면 0을 찍는다.
has_document() {
  mongo_eval "print(db.getSiblingDB('muhan').smoke_check.countDocuments({ _id: '$1' }))"
}

replica_set_id() { mongo_eval 'print(rs.conf().settings.replicaSetId.toString())'; }

# ---- 확인 ----

check_transaction() {
  mongo_eval "
    const session = db.getMongo().startSession()
    session.startTransaction()
    session.getDatabase('muhan').smoke_check.insertOne({ _id: 'kept' })
    session.commitTransaction()
    session.endSession()
  " >/dev/null || fail '트랜잭션이 커밋된다' 'mongosh가 실패했다'
  expect_equal '트랜잭션이 커밋된다' 1 "$(has_document kept)"
}

check_ports() {
  expect_equal 'mongo는 포트를 열지 않는다' 0 "$(inspect mongo '{{len .HostConfig.PortBindings}}')"
}

check_persistence() {
  local before
  before="$(replica_set_id)" || fail '복제셋의 식별자를 읽는다' 'mongosh가 실패했다'
  dc stop || fail '스택을 멈춘다' 'stop이 실패했다'
  expect_equal 'mongo가 종료 코드 0으로 끝난다' 0 "$(inspect mongo '{{.State.ExitCode}}')"
  dc down || fail '스택을 내린다' 'down이 실패했다'
  up || fail '스택을 다시 올린다' 'up --wait가 실패했다'
  expect_equal '스택을 내렸다 올려도 문서가 남는다' 1 "$(has_document kept)"
  expect_equal '스택을 내렸다 올려도 복제셋이 그대로다' "$before" "$(replica_set_id)"
}

up || fail '스택이 준비된다' 'up --wait가 실패했다'
pass '스택이 준비된다'
check_transaction
check_ports
check_persistence
COMPLETED=1
echo '모두 통과했다.'
