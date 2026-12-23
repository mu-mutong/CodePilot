#!/usr/bin/env bash
# CodePilot MongoDB 备份脚本：mongodump -> tar.gz -> 清理过期归档
# 用法：BACKUP_DIR=/backup/codepilot MONGODB_URI="mongodb://localhost:27017/CodePilot" ./scripts/backup.sh
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/backup/codepilot}"
MONGODB_URI="${MONGODB_URI:-mongodb://localhost:27017/CodePilot}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
STAMP="$(date +%Y%m%d_%H%M%S)"
WORK_DIR="$BACKUP_DIR/work_$STAMP"
ARCHIVE="$BACKUP_DIR/codepilot_$STAMP.tar.gz"

mkdir -p "$BACKUP_DIR" "$WORK_DIR"

if ! command -v mongodump >/dev/null 2>&1; then
    echo "mongodump not found in PATH; install MongoDB Database Tools first" >&2
    exit 1
fi

cleanup() {
    rm -rf "$WORK_DIR"
}
trap cleanup EXIT

mongodump --uri="$MONGODB_URI" --out "$WORK_DIR"
tar -czf "$ARCHIVE" -C "$WORK_DIR" .

# 只清理脚本生成的归档，且限定在备份目录内
find "$BACKUP_DIR" -maxdepth 1 -type f -name "codepilot_*.tar.gz" -mtime +"$RETENTION_DAYS" -delete

echo "Backup completed: $ARCHIVE ($(du -h "$ARCHIVE" | cut -f1))"
