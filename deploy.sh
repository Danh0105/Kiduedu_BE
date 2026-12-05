#!/usr/bin/env bash
# Deploy Kiduedu_BE trên VPS production. Chạy trên server, trong thư mục repo, với quyền root:
#   cd /var/www/kidoedu/be/be && bash deploy.sh            # hỏi trước khi chạy SQL mới (nếu có)
#   bash deploy.sh --migrate                                 # tự chạy SQL mới, không hỏi
#   bash deploy.sh --no-migrate                              # bỏ qua SQL mới (chỉ khi chắc chắn code không cần)
#   bash deploy.sh --dry-run                                 # chỉ xem sẽ làm gì
#   bash deploy.sh --branch develop                          # mặc định: branch đang checkout
#
# Các bước: kiểm tra → git fetch + fast-forward → npm ci (nếu package-lock đổi) → build →
#           (có SQL mới) backup DB + chạy scripts/sql/*.sql chưa áp dụng → pm2 restart → health check.
# SQL đã chạy được ghi ở bảng public.deploy_sql_history (file .down.sql không bao giờ tự chạy).
set -Eeuo pipefail

APP_NAME="kiduedu-be"
PORT="${PORT_CHECK:-3000}"
HEALTH_URL="http://127.0.0.1:${PORT}/products?page=1&limit=1"
DB_NAME="postgres"
DB_OWNER_ROLE="kidoedu_owner"   # chủ các bảng: DDL phải chạy bằng role này
BACKUP_DIR="/root"

MIGRATE="ask"
DRY_RUN=0
BRANCH=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --migrate) MIGRATE="yes" ;;
    --no-migrate) MIGRATE="no" ;;
    --dry-run) DRY_RUN=1 ;;
    --branch) BRANCH="$2"; shift ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "Tham số không hợp lệ: $1"; exit 2 ;;
  esac
  shift
done

log()  { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m[!] %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m[x] %s\033[0m\n' "$*"; exit 1; }
trap 'die "Lỗi ở dòng $LINENO (lệnh: $BASH_COMMAND). App CHƯA restart trừ khi đã qua bước pm2."' ERR

cd "$(dirname "$(readlink -f "$0")")"
export LC_ALL=C.UTF-8
psql_db() { sudo -u postgres psql -d "$DB_NAME" -v ON_ERROR_STOP=1 -X "$@"; }

[[ $EUID -eq 0 ]] || die "Chạy bằng root (cần sudo -u postgres và pm2 của root)."
command -v pm2 >/dev/null || die "Không thấy pm2"
[[ -f .env ]] || die "Thiếu .env trong $(pwd)"

# ------------------------------------------------------------------ 1) git
BRANCH="${BRANCH:-$(git rev-parse --abbrev-ref HEAD)}"
log "Repo: $(pwd) — branch $BRANCH"

# package-lock.json hay bị npm trên server sửa lặt vặt (trường libc) → trả lại bản trong git.
if ! git diff --quiet -- package-lock.json; then
  warn "package-lock.json bị sửa cục bộ → khôi phục bản trong git"
  [[ $DRY_RUN -eq 1 ]] || git checkout -- package-lock.json
fi
DIRTY="$(git status --porcelain --untracked-files=no | grep -v ' package-lock.json$' || true)"
[[ -z "$DIRTY" ]] || die "Có file đã sửa trên server, commit/khôi phục trước khi deploy:
$DIRTY"

git fetch --quiet origin "$BRANCH"
OLD="$(git rev-parse HEAD)"
NEW="$(git rev-parse "origin/$BRANCH")"
if [[ "$OLD" == "$NEW" ]]; then
  log "Code đã mới nhất ($(git log --oneline -1))"
else
  log "Commit mới:"
  git log --oneline "$OLD..$NEW"
fi
LOCK_CHANGED=0
git diff --quiet "$OLD" "$NEW" -- package-lock.json package.json || LOCK_CHANGED=1

# ------------------------------------------------------------------ 2) SQL chưa áp dụng (tính trên code mới)
psql_db -q -c "SET client_min_messages = warning" -c "SET ROLE $DB_OWNER_ROLE" -c "CREATE TABLE IF NOT EXISTS public.deploy_sql_history (
  filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now(), git_commit text)" >/dev/null
APPLIED="$(psql_db -tAc 'SELECT filename FROM public.deploy_sql_history')"
PENDING=()
while IFS= read -r f; do
  [[ -n "$f" ]] || continue
  grep -qxF "$f" <<<"$APPLIED" || PENDING+=("$f")
done < <(git ls-tree --name-only "$NEW" scripts/sql/ | xargs -rn1 basename | grep -E '\.sql$' | grep -v '\.down\.sql$' | sort)

if [[ ${#PENDING[@]} -gt 0 ]]; then
  log "SQL chưa áp dụng:"
  printf '   - %s\n' "${PENDING[@]}"
  if [[ "$MIGRATE" == "ask" && $DRY_RUN -eq 0 ]]; then
    [[ -t 0 ]] || die "Có SQL mới: chạy lại với --migrate hoặc --no-migrate."
    read -r -p "Backup DB rồi chạy các file trên? [y/N] " ans
    [[ "$ans" =~ ^[Yy]$ ]] && MIGRATE="yes" || MIGRATE="no"
  fi
  [[ "$MIGRATE" != "no" ]] || warn "Bỏ qua SQL — code mới có thể lỗi nếu cần schema mới."
else
  log "Không có SQL mới"
fi

if [[ $DRY_RUN -eq 1 ]]; then
  log "Dry run: dừng ở đây (npm ci: $LOCK_CHANGED, migrate: $MIGRATE)."
  exit 0
fi

# ------------------------------------------------------------------ 3) code + build (app cũ vẫn chạy)
if [[ "$OLD" != "$NEW" ]]; then
  log "Cập nhật code"
  git merge --ff-only "origin/$BRANCH"
fi
if [[ $LOCK_CHANGED -eq 1 || ! -d node_modules ]]; then
  log "npm ci (dependencies đổi)"
  # Cài bằng pnpm (store dùng chung, tiết kiệm dung lượng); package-lock.json vẫn là nguồn chuẩn
  pnpm import && pnpm install --frozen-lockfile --config.node-linker=hoisted --allow-build=esbuild --allow-build=canvas --allow-build=sharp --allow-build=bcrypt --allow-build=msgpackr-extract --allow-build=@swc/core --allow-build=@prisma/engines --allow-build=prisma --allow-build=argon2 --config.strict-dep-builds=false
fi
log "Build"
npm run build
[[ -f dist/main.js ]] || die "Build xong nhưng không thấy dist/main.js"

# ------------------------------------------------------------------ 4) backup + SQL
if [[ ${#PENDING[@]} -gt 0 && "$MIGRATE" == "yes" ]]; then
  BK="$BACKUP_DIR/backup_$(date +%Y%m%d_%H%M%S)_predeploy.dump"
  log "Backup DB → $BK"
  sudo -u postgres pg_dump -Fc -d "$DB_NAME" > "$BK"
  ls -lh "$BK"
  for f in "${PENDING[@]}"; do
    log "SQL: $f"
    psql_db -q -c "SET ROLE $DB_OWNER_ROLE" -f - < "scripts/sql/$f" \
      || die "SQL $f lỗi — DB giữ nguyên phần trước đó (mỗi file chạy trong transaction riêng). App CHƯA restart. Backup: $BK"
    psql_db -q -c "SET ROLE $DB_OWNER_ROLE" \
      -c "INSERT INTO public.deploy_sql_history (filename, git_commit) VALUES ('$f', '$NEW')"
  done
fi

# ------------------------------------------------------------------ 5) restart + health check
log "Restart PM2: $APP_NAME"
trap - ERR
if pm2 describe "$APP_NAME" >/dev/null 2>&1; then
  pm2 restart "$APP_NAME" --update-env >/dev/null
else
  pm2 start ecosystem.config.js --only "$APP_NAME" >/dev/null
  pm2 save >/dev/null
fi

log "Health check: $HEALTH_URL"
for i in $(seq 1 30); do
  code="$(curl -s -o /dev/null -w '%{http_code}' "$HEALTH_URL" || true)"
  if [[ "$code" == "200" ]]; then
    printf '\n\033[1;32m✅ Deploy xong: %s (HTTP 200 sau %ss)\033[0m\n' "$(git log --oneline -1)" "$i"
    exit 0
  fi
  sleep 1
done
warn "Health check thất bại (HTTP $code). Log gần nhất:"
pm2 logs "$APP_NAME" --lines 40 --nostream || true
cat <<EOF

Quay lại code cũ:  git reset --hard $OLD && npm run build && pm2 restart $APP_NAME
SQL đã chạy (nếu có) có file .down.sql tương ứng trong scripts/sql/, hoặc khôi phục từ backup ở $BACKUP_DIR.
EOF
exit 1
