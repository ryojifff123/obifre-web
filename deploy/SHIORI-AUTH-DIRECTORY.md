# OBIFRE 認証・SHIORI・名簿の差し替え

## ConoHa

MySQLのバックアップを取得し、対象DBで `deploy/shiori-private-memory.sql` を実行します。このSQLは新しい個人記憶テーブルを作成します。既存の共有記憶、資料、名簿のテーブルはそのまま使います。既存のSHIORI環境には `shiori-memory-oral.sql` と `shiori-shared-memory.sql` が適用されている前提です。

ZIP内の `deploy/` 以外のファイルを、Web公開ディレクトリの同名パスへ配置します。`deploy/shiori-sync.php` と `deploy/obifre-unlock-login.php` は、公開ディレクトリ外の既存の `obifre_private` に置きます。名簿IDは既存のMySQL JSONから初回読み込み時に割り当て、最初の正常な保存と同じトランザクションで永続化します。

ログインロックはアクセス元と権限ごとに10回・15分です。HTTP 429の応答に残り秒数が含まれます。SSHから、対象のWebルート・アクセス元IP・権限に対して実行できます。

```sh
php obifre-unlock-login.php /絶対パス/公開ディレクトリ 192.0.2.10 board --status
php obifre-unlock-login.php /絶対パス/公開ディレクトリ 192.0.2.10 board
```

## iPhone・iPad

アプリ用ZIPの `OBIFRE/www/` または `Team-Tasks/www/` を対応するCapacitorプロジェクトの `www/` に上書きします。Macで依存をインストール済みのプロジェクトから `npx cap sync ios` を実行し、`npx cap open ios` でXcodeを開きます。既存の署名設定を使い、実機またはTestFlightへ反映します。Webの配置だけではアプリ内に同梱されたファイルは更新されません。

## 個人記憶と回期共有

共通アクセスコードを利用する端末は同一人物とみなしません。個人記憶を使う場合は、管理者が個別の十分に長い乱数のコードを作り、SHA-256ダイジェストを生徒の固定IDに割り当てます。既存のアクセスコード入力欄に個人コードを入力します。次のコマンドは発行するコードと、設定に使うハッシュを管理端末にだけ表示します。

```sh
php -r '$code="obm_".rtrim(strtr(base64_encode(random_bytes(32)), "+/", "-_"), "="); echo $code, PHP_EOL, hash("sha256", $code), PHP_EOL;'
```

非公開の設定の最上位に `'member_access_digests' => ['発行したダイジェスト' => '固定のメンバーID'],` を追加します。既存名簿のIDは管理権限のある端末で `GET /api/board.php` の `data.directory.members` から確認できます。コード自体は対象本人にだけ渡します。

SHIORI CHATで「自分の記憶を確認」「自分の記憶を削除」が使えます。確認は直近100件を表示します。回期に共有する指摘は「回期共有：」を先頭につけます。過去に記録された共有テーブルの未分類の会話は保存したまま、AIの検索から外します。

`shiori_ai.allowed_source_types` に `private_memory` を含めると、本人の関連記憶を回答生成に使います。回期共有の関連記憶は `shared_memory`、既存LIBRARYは `library`、MEMORYの資料は `memory`、NAV LOGは `navlog` です。従来の `gemini_model` が既定です。Google AI Studioで利用可能なIDを確認した場合に、非公開設定の `gemini_models` の `chat`・`oral`・`briefing` と `gemini_fallback_model` に指定できます。代替候補を指定した場合は利用枠を保守的に予約します。

## 資料解析

定期同期の環境で `OBIFRE_TESSERACT` と `OBIFRE_PDFTOPPM` に各実行ファイルの絶対パスを設定すると、テキストが空のPDFページにOCRを試します。既定言語は `jpn+eng` です。ConoHa側で日本語データが利用できるか確認してください。空欄になったページはMEMORYの解析件数から確認できます。既存LIBRARYの検索は現在のPDFと索引のハッシュが一致するときだけ返します。

## 復旧

PHPとWebファイルは直前のバックアップへ差し戻せます。追加した個人記憶テーブルは保全してください。名簿の新設ID・履歴を保護するため、サーバー側を差し戻している間は旧アプリからの書き込みを止めてください。
