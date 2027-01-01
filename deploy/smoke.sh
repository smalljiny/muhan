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
unset MONGODB_DB_NAME LOG_LEVEL SMOKE_HTTP_PORT SMOKE_HTTPS_PORT
unset COMPOSE_FILE COMPOSE_PROFILES COMPOSE_PROJECT_NAME COMPOSE_ENV_FILES

WORK="$(mktemp -d)"
# 끝까지 갔을 때만 1이 된다. bash 3.2는 없는 변수를 읽고 죽어도 EXIT trap에 0을 넘긴다.
COMPLETED=0

# 모든 compose 호출은 이 함수를 거친다. --env-file을 주어 루트의 .env(운영 값)를 읽지 않는다.
dc() {
  docker compose --env-file "$WORK/smoke.env" -p "$PROJECT" \
    -f "$ROOT/compose.prod.yml" -f "$ROOT/deploy/compose.smoke.yml" "$@"
}

# prod_config <env 파일> [인자…]: 겹치지 않은 운영 파일을 읽기만 한다.
prod_config() {
  local env_file="$1"
  shift
  docker compose --env-file "$env_file" -p "$PROJECT" -f "$ROOT/compose.prod.yml" config "$@"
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
  # env 파일을 쓰기 전이면 띄운 것이 없다.
  if [ ! -f "$WORK/smoke.env" ]; then
    rm -rf "$WORK"
    exit "$status"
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

# 둘을 동시에 열어 서로 다른 빈 포트를 받는다.
free_ports() {
  node -e "
    const { createServer } = require('node:net')
    const servers = [createServer(), createServer()]
    let waiting = servers.length
    for (const server of servers) {
      server.listen(0, '127.0.0.1', () => {
        waiting -= 1
        if (waiting > 0) return
        console.log(servers.map((each) => each.address().port).join(' '))
        for (const each of servers) each.close()
      })
    }
  "
}

PORTS="$(free_ports)"
SMOKE_HTTP_PORT="${PORTS% *}"
SMOKE_HTTPS_PORT="${PORTS#* }"

# 키 파일은 컨테이너의 node 사용자가 읽을 수 있어야 한다. 모든 값은 가짜다.
echo '{}' >"$WORK/firebase-key.json"
chmod 644 "$WORK/firebase-key.json"
cat >"$WORK/smoke.env" <<ENV
SITE_ADDRESS=localhost
FIREBASE_PROJECT_ID=smoke-project
FIREBASE_WEB_API_KEY=smoke-web-api-key
FIREBASE_AUTH_DOMAIN=smoke-project.example.com
FIREBASE_KEY_FILE=$WORK/firebase-key.json
SMOKE_HTTP_PORT=$SMOKE_HTTP_PORT
SMOKE_HTTPS_PORT=$SMOKE_HTTPS_PORT
ENV

# ---- 도움 함수 ----

up() { dc up -d --wait --wait-timeout 300 "$@"; }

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

check_required_values() {
  local name
  # 다 채우면 통과해야 아래의 실패가 비운 값 때문인 것을 알 수 있다.
  prod_config "$WORK/smoke.env" -q || fail '필수 값을 채우면 구성을 읽는다' 'config가 실패했다'
  for name in SITE_ADDRESS FIREBASE_PROJECT_ID FIREBASE_WEB_API_KEY FIREBASE_AUTH_DOMAIN FIREBASE_KEY_FILE; do
    sed "s|^$name=.*|$name=|" "$WORK/smoke.env" >"$WORK/blank.env"
    if prod_config "$WORK/blank.env" -q 2>"$WORK/blank.err"; then
      fail "필수 값이 비면 멈춘다 ($name)" '비어 있는데 통과했다'
    fi
    grep -q "$name" "$WORK/blank.err" || fail "필수 값이 비면 멈춘다 ($name)" '오류에 이름이 없다'
    pass "필수 값이 비면 이름을 알리고 멈춘다 ($name)"
  done
}

check_ports() {
  local service
  for service in mongo server; do
    expect_equal "${service}는 포트를 열지 않는다" 0 \
      "$(inspect "$service" '{{len .HostConfig.PortBindings}}')"
  done
}

# 이미지에 없어야 할 것을 찾아 찍는다. 살펴볼 폴더가 없으면 헛되이 통과하지 않게 그것도 찍는다.
FIND_UNWANTED='
  for dir in /app/packages/server/dist /app/packages/shared/dist /app/node_modules/.pnpm; do
    [ -d "$dir" ] || echo "없음: $dir"
  done
  for path in /app/packages/*/src \
    /app/node_modules/.pnpm/tsx@* /app/node_modules/.pnpm/vitest@* \
    /app/node_modules/.pnpm/typescript@* /app/node_modules/.pnpm/vite@*; do
    if [ -e "$path" ]; then echo "$path"; fi
  done
  find /app -name node_modules -prune -o \
    "(" -name .env -o -name ".env.*" -o -name .secrets ")" -print
'

check_server_image() {
  local unwanted image_env
  expect_equal '서버는 root가 아닌 사용자로 돈다' 1000 "$(dc exec -T server id -u </dev/null)"
  # 개발용 로그인은 키 파일을 읽지 않으므로 붙은 것과 읽히는 것을 따로 본다.
  dc exec -T server sh -c 'test -r "$GOOGLE_APPLICATION_CREDENTIALS"' </dev/null ||
    fail '서버가 Firebase 키 파일을 읽을 수 있다' '파일이 없거나 권한이 없다'
  pass '서버가 Firebase 키 파일을 읽을 수 있다'
  unwanted="$(dc exec -T server sh -c "$FIND_UNWANTED" </dev/null)" ||
    fail '서버 이미지에 소스, 개발 의존성, 비밀 값이 없다' '이미지를 살펴보지 못했다'
  expect_equal '서버 이미지에 소스, 개발 의존성, 비밀 값이 없다' '' "$unwanted"
  image_env="$(docker image inspect --format '{{range .Config.Env}}{{println .}}{{end}}' \
    "$(inspect server '{{.Image}}')")" || fail '서버 이미지에 로그인 설정이 없다' 'inspect가 실패했다'
  # 값은 찍지 않고 이름만 견준다.
  expect_equal '서버 이미지에 로그인 설정이 없다' '' \
    "$(printf '%s\n' "$image_env" | sed -n 's/^\(FIREBASE[^=]*\)=.*/\1/p; s/^\(GOOGLE[^=]*\)=.*/\1/p')"
}

check_ops_command() {
  dc exec -T server node packages/server/dist/ops/nameCheckMain.js check </dev/null ||
    fail '이미지 안에서 운영 명령이 돈다' '종료 코드가 0이 아니다'
  pass '이미지 안에서 운영 명령이 돈다'
}

check_server_stop() {
  local started elapsed
  started=$SECONDS
  dc stop server || fail '서버를 멈춘다' 'stop이 실패했다'
  elapsed=$((SECONDS - started))
  if [ "$elapsed" -ge 60 ]; then
    fail '서버가 60초 안에 끝난다' "${elapsed}초 걸렸다"
  fi
  pass '서버가 60초 안에 끝난다'
  expect_equal '서버가 종료 코드 0으로 끝난다' 0 "$(inspect server '{{.State.ExitCode}}')"
  up || fail '서버를 다시 띄운다' 'up --wait가 실패했다'
  expect_equal '다시 띄운 서버가 준비된다' healthy "$(inspect server '{{.State.Health.Status}}')"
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

check_required_values
up --build || fail '스택이 준비된다' 'up --wait가 실패했다'
expect_equal '스택이 준비된다' healthy "$(inspect server '{{.State.Health.Status}}')"
check_transaction
check_ports
check_server_image
check_ops_command
check_server_stop
check_persistence
COMPLETED=1
echo '모두 통과했다.'
