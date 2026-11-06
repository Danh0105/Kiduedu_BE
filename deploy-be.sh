#!/bin/bash

# ===== CẤU HÌNH =====
PROJECT_DIR="/var/www/kidoedu/be"
BRANCH="develop"
PM2_APP_NAME="kiduedu-be"

echo "===== DEPLOY START ====="
date

cd "$PROJECT_DIR" || {
  echo "❌ Không vào được thư mục project"
  exit 1
}

echo ">>> Git pull (no rebase)"
git pull --no-rebase origin $BRANCH || {
  echo "❌ Git pull lỗi"
  exit 1
}

echo ">>> Build project"
npm run build || {
  echo "❌ Build lỗi"
  exit 1
}

echo ">>> Restart PM2 app"
pm2 restart $PM2_APP_NAME || {
  echo "❌ PM2 restart lỗi"
  exit 1
}

echo "===== DEPLOY DONE ====="
date
