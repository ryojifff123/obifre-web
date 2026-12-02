# OBIFRE と Team Tasks Checklists の ConoHa WING 移行

OBIFRE は `https://obifre.and-otterslab.com/`、Team Tasks Checklists のWeb・PWA版は `https://obifre.and-otterslab.com/team-tasks/` に配置します。Team Tasks Checklists のiOS・Android版も同じHTTPS APIに接続します。すべてのクライアントは `/api/board.php` を経由して `hi325_obifre.team_task_boards` の `班タスク共有ボード-7f3b2a9c` を読み書きします。表示中のタスク画面は約15秒ごとに更新を確認します。競合時は保存を止め、そのタブの未同期データを保存できます。

## 承認前の確認

1. ZIPを展開し、`public/` の中身、特に `api/` と `team-tasks/` をセットで配置します。承認前の配置確認には公開URLから隔離された検証先とテストDBを使います。文書、ZIP、DB設定は公開ディレクトリの外に置きます。
2. PHP 8.3以上と `pdo_mysql` を使用します。既存の `OBIFRE_CONFIG_PATH` は、Webの公開ディレクトリ外の既存設定を指すようにします。同梱のサンプルを参照して設定を追記します。`login_rate_dir` にはPHPの実行ユーザーのみが書き込める公開領域外のディレクトリを指定します。セッションもPHP実行ユーザーが利用できる専用保存先を使用します。
3. チーム、FLIGHT、管理用のアクセスコードを個別に決め、`password_hash(コード, PASSWORD_DEFAULT)` で生成したハッシュだけを設定します。チームとFLIGHTのコードは、必要に応じて現行コードの再入力で引き継げます。既存ログインセッションは移行時に再ログインが必要です。
4. 本番DBの接続確認では `writes_enabled` を `false` のままにし、管理権限で `GET /api/health.php` を実行します。取得するのは5テーブルの件数のみです。phpMyAdminで確認済みの基準値は下表です。

| テーブル | 基準件数 |
| --- | ---: |
| `team_task_boards` | 1 |
| `flight_plans` | 6 |
| `flight_positions` | 16 |
| `navlog_plans` | 0 |
| `navlog_sync_state` | 1 |
| 合計 | 24 |

管理用セッションは `GET /api/auth.php` で取得したCSRFとCookieを使い、同URLへ `POST` します。JSONには `action=login`、`role=admin`、管理コードを指定します。以降はログイン時に更新されたCookieを使います。

5. `task-check-app` の移行ブランチからネイティブ版をビルドします。既存の署名と配布経路を使い、iOSとAndroidの実機で起動、ログイン、共有の双方向反映、再ログインを確認します。本番ドメイン以外を使う検証ビルドでは、`www/index.html` の `data-native-api` を隔離環境のHTTPS APIへ向けます。iOSは `capacitor://localhost`、Androidは `https://localhost` の既定オリジンを使います。ブラウザー版は同一オリジンのCookie、ネイティブ版はメモリー内の期限付きセッショントークンで接続します。
6. 検証DBで OBIFRE、Team Tasks Web、iOS、Androidから同じタスク・ふりかえりを相互に確認し、FLIGHTの登録・編集・削除およびログアウト後の拒否を確認します。既存経路が使われていないことを各クライアントの通信先で確認します。

## 承認後の切替

1. 旧アプリは運用終了済みです。現行Web・ネイティブ版はConoHa APIだけを使用し、旧データ経路への接続コードは撤去済みです。NAV LOGはGoogle Apps Scriptから署名付きでConoHaへ同期します。
2. 最終停止時点の共有ボードと飛行計画を照合します。確認済みの件数は行の内容やその後の更新を保証しません。差分があれば書き込みを再開する前に内容と扱いを確認します。既存5テーブルを作成・上書きするSQLは同梱していません。
3. 両Webエントリと更新済みネイティブ版が同じAPIを参照することを確認してから、1つのPHP設定で `writes_enabled` を `true` にし、両アプリの書き込みをまとめて開始します。本番の双方から相互反映を確認します。
4. 切り戻す場合は、先にConoHaの書き込みを停止し、MySQLデータを保持したまま直前のConoHa配布版へ戻します。旧Supabase環境へ書き戻す切り戻しは行いません。

## NAVLOG

FLIGHT PLANNING ASSISTANTのGoogle Apps ScriptがGoogle DriveのNAV LOG生成コピーを走査し、「訓練計画情報」シートの状態が「確定」のものを5分ごとに同期します。状態が「取消」または「作成中」に戻された場合もその状態を反映し、FLIGHTの確定済み一覧から外します。監視対象のDriveフォルダからコピーが削除・移動された場合は、DBの履歴を残したまま「削除」扱いにします。確定済みコピーの必須情報や経路が不正になった場合は、古い確定データを表示し続けないよう「作成中」に戻し、同期メッセージに理由を残します。送信先は署名付き `POST /api/navlog.php` です。APIは `navlog_plans` の既存スキーマ（source_name / total_ete / legs / warnings / source_updated_atを含む）に合わせて登録・更新し、`navlog_sync_state` を更新します。既存ダンプでは `navlog_plans.source_id` に一意インデックスがないため、同梱の `navlog-index-migration.sql` の重複確認クエリを先に実行し、重複がないことを確認してから一度だけインデックスを追加します。これによりsource_idはGoogle DriveのファイルID（191文字以内）を使用し、MySQL 5.7のutf8mb4インデックス上限にも対応するprefix付き一意インデックスで、原子的なUPSERTと重複防止を行います。重複を避けるためGoogleスプレッドシートのファイルIDをsource_idとして使います。

GAS側は `gas/Code.gs` で既存のNAV LOG生成コードを更新し、`gas/navlog-sync.gs` を同じApps Scriptプロジェクトへ追加します。Apps Scriptのプロジェクト設定→スクリプト プロパティに `OBIFRE_SPREADSHEET_ID`（NAV LOG元スプレッドシートID）、`OBIFRE_NAVLOG_FOLDER_ID`（共有NAV LOGフォルダID）、`OBIFRE_NAVLOG_SYNC_SECRET`（32文字以上のランダムな秘密鍵）を登録します。IDや秘密鍵はGitHubのソースへ直接書かないでください。新しいNAV LOGコピーには `訓練計画情報` シートが自動作成されます。既存の古いコピーには同シートがないため、必要なものだけ情報シートを追加するか、新しいコードで再生成します。ConoHaの非公開設定 `navlog_sync_secret` とApps Scriptの `OBIFRE_NAVLOG_SYNC_SECRET` に同一の32文字以上の秘密鍵を設定します。ConoHa側の `writes_enabled` を有効化した後、GASで `installNavlogSyncTrigger()` を一度実行して権限を許可します。各コピーの訓練日・班・記入者・機体・開始/終了時刻を入力して状態を「確定」にします。

このGAS連携はGitHubに実装案を追加済みですが、Apps Scriptプロジェクトへの反映・権限許可・実データでの同期テストは未実施です。


## GitHub Pages

開発ブランチ・mainへのpushではGitHub Pagesを自動公開しません。公開が必要な場合のみ、GitHub Actionsの `Deploy OBIFRE` を `workflow_dispatch` で手動実行します。ConoHa本番切替とは別の公開経路として扱います。
