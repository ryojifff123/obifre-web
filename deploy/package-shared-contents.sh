#!/usr/bin/env bash
set -euo pipefail
if [[ $# != 1 ]]; then
  echo "Usage: $0 /absolute/path/obifre-shared-contents.zip" >&2
  exit 2
fi
archive=$(realpath -m "$1")
if [[ -e "$archive" ]]; then
  echo "Archive already exists: $archive" >&2
  exit 1
fi
cd "$(dirname "$0")/.."
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/public/"{api,contents,library,tracker}
cp index.html tasks.html flight.html oral.html policy.html obifre-nav.js obifre-shell.css \
  obifre-airplane.webp obifre-api.js contents.js contents.css "$stage/public/"
cp api/contents.php "$stage/public/api/"
cp contents/index.html "$stage/public/contents/"
cp library/{index.html,pdf-links.js} "$stage/public/library/"
cp tracker/index.html "$stage/public/tracker/"
cp deploy/{SHARED-CONTENTS.md,shared-contents.sql} "$stage/"
(cd "$stage" && zip -qr "$archive" .)
