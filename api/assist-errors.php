<?php
declare(strict_types=1);

// Explain only known failure classes. Never return paths, credentials, or raw SQL/provider errors.
function assist_error(Throwable $error): void {
    if ($error instanceof ParseError) {
        obifre_json(['error'=>'ConoHaの非公開PHP設定に書式エラーがあります。直前に追加した shiori_ai の括弧とカンマを確認してください'],503);
    }
    if ($error instanceof TypeError && str_contains($error->getMessage(),'obifre_config')) {
        obifre_json(['error'=>'ConoHaの非公開設定の形式が不正です。既存の return 配列の中に shiori_ai を追加してください'],503);
    }
    if ($error instanceof PDOException) {
        if ($error->getCode()==='42S02') {
            obifre_json(['error'=>'必要なテーブルが見つかりません。ConoHaの接続DBと、SHIORIの追加SQLを確認してください'],503);
        }
        $driverCode=(int)($error->errorInfo[1]??0);
        if (in_array($driverCode,[1044,1045,1049,2002,2003,2005,2006],true)) {
            obifre_json(['error'=>'ConoHaからMySQLに接続できません。非公開設定の既存のDB接続項目を確認してください'],503);
        }
    }
    if ($error instanceof RuntimeException && $error->getMessage()==='Private configuration unavailable') {
        obifre_json(['error'=>'ConoHaの非公開設定ファイルをPHPが読み込めません'],503);
    }
    obifre_failure($error);
}
