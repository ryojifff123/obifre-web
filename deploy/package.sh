#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 ]]; then
    echo "Usage: $0 /path/to/task-check-app /path/to/obifre-conoha.zip" >&2
    exit 2
fi

obifre=$(cd "$(dirname "$0")/.." && pwd)
team=$(cd "$1" && pwd)
archive=$(realpath -m "$2")
if [[ -e "$archive" ]]; then
    echo "Archive already exists: $archive" >&2
    exit 1
fi
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT

# Both clients must ship the same request and board synchronization code.
for file in obifre-api.js board-sync.js; do
    cmp "$obifre/$file" "$team/www/$file"
done

mkdir -p "$stage/public/tracker" "$stage/public/api" "$stage/public/team-tasks/icons" "$stage/gas"
cp "$obifre"/{index,tasks,flight,oral}.html "$stage/public/"
cp "$obifre"/{layout.css,obifre-api.js,board-sync.js,logo.png,copilot.png,OBIFRE-AppIcon.png} "$stage/public/"
cp "$obifre"/api/{auth,board,bootstrap,flight,health,navlog,session,tracker,tracker-lib}.php "$stage/public/api/"
cp "$team"/www/{index.html,manifest.json,obifre-api.js,board-sync.js} "$stage/public/team-tasks/"
cp "$team"/www/icons/icon-{192,512}.webp "$stage/public/team-tasks/icons/"
cp "$obifre"/tracker/index.html "$stage/public/tracker/"
cp "$obifre"/deploy/{CONOHA.md,obifre-config.example.php,navlog-index-migration.sql,tracker-schema.sql,tracker-collect.php} "$stage/"
cp "$obifre"/gas/{Code.gs,navlog-sync.gs} "$stage/gas/"
printf 'OBIFRE %s\nTeam Tasks Checklists %s\n' \
    "$(git -C "$obifre" rev-parse HEAD)" "$(git -C "$team" rev-parse HEAD)" > "$stage/REVISIONS.txt"
(cd "$stage" && zip -q -r "$archive" .)
