#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/deploy" "$tmp/dev/scripts"
cp "$root/scripts/start-docker.sh" "$tmp/dev/scripts/"
touch "$tmp/dev/docker-compose.dev.yml"
export PATH="$tmp/bin:$PATH" CALLS="$tmp/calls" DEPLOY="$tmp/deploy"

cat > "$tmp/bin/docker" <<'EOF'
#!/usr/bin/env bash
echo "$*" >> "$CALLS"
case "$*" in
  'info --format '*'DockerRootDir'*) printf '/unmounted/docker\n' ;;
  *'exec -T postgres df -Pk /'*)
    available="${DOCKER_FREE:-30000000}"
    if grep -qx 'compose pull' "$CALLS"; then available="${AFTER_PULL_FREE:-$available}"; fi
    printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\noverlay 50000000 1 %s 1%% /\n' "$available"
    ;;
  *'exec -T postgres psql '*) echo 104857600 ;;
  *'exec -T agent sh -c '*) echo 100000 ;;
  *'exec -T backend wget '*) printf '{"version":"%s"}\n' "$(sed -n 's/^IMAGE_TAG=//p' "$DEPLOY/.env")" ;;
  *'config --images'*) printf '%s\n' mirror/team/video-canvas-backend:"$(sed -n 's/^IMAGE_TAG=//p' "$DEPLOY/.env")" postgres:16-alpine ;;
  'compose images -q') printf '%s\n' backend backend agent ;;
  'image inspect --format {{.Size}} agent backend') printf '%s\n' 52428800 104857600 ;;
  'container ls -aq'*) echo container ;;
  'container inspect '*) echo sha256:inuse ;;
  'image ls '*) cat <<'IMAGES'
mirror/team/video-canvas-backend 0.1.0 sha256:old
mirror/team/video-canvas-backend v0.1.0 sha256:old
mirror/team/video-canvas-backend 0.2.0 sha256:inuse
mirror/team/video-canvas-backend 0.3.0 sha256:previous
mirror/team/video-canvas-backend 0.4.0 sha256:current
mirror/team/video-canvas-backend 0.5.0 sha256:future
mirror/team/video-canvas-backend latest sha256:future
mirror/other/video-canvas-backend 0.1.0 sha256:other
postgres 16-alpine sha256:postgres
IMAGES
    ;;
  'compose ps --status running --services') echo web ;;
  'compose exec -T postgres pg_dump '*) echo dump ;;
  'compose run --rm --no-deps -T --entrypoint sh agent '*) printf 'SQLite format 3\0backup\n' ;;
  'compose up -d --remove-orphans')
    if grep -qx 'IMAGE_TAG=0.4.0' "$DEPLOY/.env"; then exit "${UP_STATUS:-0}"; fi
    ;;
esac
EOF
printf '#!/bin/sh\nexit 1\n' > "$tmp/bin/curl"
cat > "$tmp/bin/df" <<'EOF'
#!/usr/bin/env bash
printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\nbackup 50000000 1 %s 1%% /\n' "${BACKUP_FREE:-30000000}"
EOF
chmod +x "$tmp/bin/"*

reset_deploy() {
  printf 'IMAGE_TAG=0.3.0\nAGENT_SERVICE_TOKEN=00000000000000000000000000000000\n' > "$DEPLOY/.env"
  touch "$DEPLOY/docker-compose.yml"
  : > "$CALLS"
}

update() { bash "$root/scripts/update.sh" --dir "$DEPLOY" "$@"; }
expect() { grep -Fq -- "$1" "$2" || { printf '缺少 %s\n' "$1" >&2; cat "$2" >&2; exit 1; }; }
reject() { if grep -Fq -- "$1" "$2"; then printf '意外出现 %s\n' "$1" >&2; cat "$2" >&2; exit 1; fi; }

reset_deploy
if DOCKER_FREE=1024 update --tag 0.4.0 --no-backup > "$tmp/output" 2>&1; then
  echo 'Docker 磁盘空间不足时升级应失败' >&2
  exit 1
fi
expect '空间不足' "$tmp/output"
expect 'IMAGE_TAG=0.3.0' "$DEPLOY/.env"
reject 'compose pull' "$CALLS"

reset_deploy
if BACKUP_FREE=5400000 update --tag 0.4.0 > "$tmp/output" 2>&1; then
  echo '已低于计入备份的余量时升级应失败' >&2
  exit 1
fi
expect '空间不足' "$tmp/output"
reject 'compose pull' "$CALLS"

reset_deploy
if DOCKER_FREE=5300000 update --tag 0.4.0 --no-backup > "$tmp/output" 2>&1; then
  echo '拉取前必须为现有镜像的估算体积预留空间' >&2
  exit 1
fi
expect '空间不足' "$tmp/output"
reject 'compose pull' "$CALLS"

reset_deploy
if AFTER_PULL_FREE=1024 update --tag 0.4.0 > "$tmp/output" 2>&1; then
  echo '拉取后磁盘空间不足时升级应失败' >&2
  exit 1
fi
expect '空间不足' "$tmp/output"
expect 'IMAGE_TAG=0.3.0' "$DEPLOY/.env"
expect 'compose pull' "$CALLS"
reject 'pg_dump' "$CALLS"
reject 'compose up' "$CALLS"

reset_deploy
if UP_STATUS=1 update --tag 0.4.0 --no-backup > "$tmp/output" 2>&1; then
  echo '服务启动失败时升级应回退' >&2
  exit 1
fi
expect '已退回 0.3.0' "$tmp/output"
reject 'image rm' "$CALLS"

reset_deploy
update --tag 0.4.0 --no-backup > "$tmp/output" 2>&1
grep -F 'image rm ' "$CALLS" > "$tmp/removed"
printf '%s\n' 'image rm --no-prune mirror/team/video-canvas-backend:0.1.0' 'image rm --no-prune mirror/team/video-canvas-backend:v0.1.0' > "$tmp/expected"
diff -u "$tmp/expected" "$tmp/removed"

: > "$CALLS"
update --prune-preview > "$tmp/output" 2>&1
expect 'mirror/team/video-canvas-backend:0.1.0' "$tmp/output"
reject 'image rm' "$CALLS"
reject 'compose pull' "$CALLS"

reset_deploy
mkdir -p "$DEPLOY/backups"
for suffix in dump agent.sqlite; do
  printf 'old' > "$DEPLOY/backups/pre-0.20.0-20200101000000.$suffix"
  printf 'recent' > "$DEPLOY/backups/pre-0.1.0-20200102000000.$suffix"
done
update --tag 0.4.0 --keep-backups 2 --no-prune > "$tmp/output" 2>&1
for suffix in dump agent.sqlite; do
  test ! -f "$DEPLOY/backups/pre-0.20.0-20200101000000.$suffix"
  test -f "$DEPLOY/backups/pre-0.1.0-20200102000000.$suffix"
done

reset_deploy
update --tag 0.4.0 --no-backup --no-prune > "$tmp/output" 2>&1
reject 'image rm' "$CALLS"

reset_deploy
printf 'UPDATE_PRUNE_OLD_IMAGES=false\n' >> "$DEPLOY/.env"
update --tag 0.4.0 --no-backup > "$tmp/output" 2>&1
reject 'image rm' "$CALLS"

: > "$CALLS"
bash "$tmp/dev/scripts/start-docker.sh" --no-build -d > "$tmp/output" 2>&1
reject ' build' "$CALLS"
expect 'image prune --force --filter label=io.video-canvas.dev=true' "$CALLS"
awk '/ up /{up=NR} /image prune/{prune=NR} END{exit !(up && up<prune)}' "$CALLS"

: > "$CALLS"
bash "$tmp/dev/scripts/start-docker.sh" > "$tmp/output" 2>&1
awk '/ build$/{build=NR} / up -d /{up=NR} /image prune/{prune=NR} / up --no-build --no-recreate$/{attach=NR} END{exit !(build && build<up && up<prune && prune<attach)}' "$CALLS"
printf 'Docker 运维脚本回归测试通过\n'
