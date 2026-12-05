#!/bin/sh
# Place alongside shiori-sync.php under the account's obifre_private folder.
set -eu
umask 077
private_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
export OBIFRE_ROOT="${OBIFRE_ROOT:-$HOME/public_html/obifre.and-otterslab.com}"
pdf_tool="${OBIFRE_PDFTOTEXT:-$(command -v pdftotext || true)}"
php_tool="${OBIFRE_SYNC_PHP:-$(command -v php || true)}"
[ -n "$php_tool" ] || php_tool=/usr/local/bin/php
exec >>"$private_dir/shiori-sync.log" 2>&1
date '+%Y-%m-%d %H:%M:%S %z'
if [ ! -x "$php_tool" ]; then
    echo 'PHP CLI was not found. Set OBIFRE_SYNC_PHP to the executable path.'
    exit 1
fi
if [ -z "$pdf_tool" ] || [ ! -x "$pdf_tool" ]; then
    echo 'pdftotext was not found. Set OBIFRE_PDFTOTEXT to the executable path.'
    exit 1
fi
export OBIFRE_PDFTOTEXT="$pdf_tool"
exec "$php_tool" "$private_dir/shiori-sync.php"
