# OBIFRE SHARE・CONTENTSの配置

現行のConoHa公開画面をクライアントの基準にし、TRACKERのGitHubソースと添付APIに合わせています。配置先は `obifre.and-otterslab.com` の既存ドキュメントルートです。

## 配置ファイル

| 配置先（ドキュメントルートから） | 内容 |
| --- | --- |
| `index.html`, `tasks.html`, `flight.html`, `oral.html`, `policy.html`, `tracker/index.html` | 共通ヘッダー・ナビゲーションと関連資料の入口 |
| `obifre-nav.js`, `obifre-shell.css`, `obifre-airplane.webp` | POLICY基準の共通UIと金色の飛行機ロゴ |
| `obifre-api.js`, `contents.js`, `contents.css`, `contents/index.html` | 認証付き共有ライブラリ、検索、登録、関連リンク |
| `library/index.html`, `library/pdf-links.js` | 既存BOOK・DOLPHINのリンク対応と両ライブラリ共通のPDF閲覧 |
| `api/contents.php` | 共有資料・関連リンクAPI |
| `deploy/shared-contents.sql` | MySQLで実行する追加テーブルのDDL |

`bash deploy/package-shared-contents.sh /絶対パス/obifre-shared-contents.zip` で選択したファイルだけを梱包できます。ZIP内の `public/` の中身がアップロード対象です。SQLとこの文書は公開領域の外に保管します。

## 更新手順

1. 現行のドキュメントルートと `hi325_obifre` をバックアップします。LIBRARYの `library/api.php`、PDF・表紙・目次・棚の保存先は現行の配置を使用します。既存のPHP設定ファイル、認証コード、NAV LOGのAPI・Apps Scriptも現在の設定を使用します。
2. phpMyAdminで `hi325_obifre` を選び、`deploy/shared-contents.sql` を実行します。既存テーブルや既存行を変更せず、`obifre_contents` と `obifre_content_links` を作成します。アプリのDBユーザーには新規2テーブルのSELECT・INSERT・UPDATE・DELETEが必要です。PHPの `pdo_mysql`、`fileinfo`、`mbstring` を有効にします。アップロード上限は1件8 MiBで、PHPの `upload_max_filesize` は8M以上、`post_max_size` とMySQLの `max_allowed_packet` は12M以上にします。
3. ZIPの `public/` 内のファイルを既存ディレクトリに重ねて配置します。フォルダ単位で置き換える場合、既存の `library/api.php` と教材データ、`api/` 内の既存エンドポイントも引き続き配置されていることを確認してください。
4. チームコードでログインし、テスト用資料を登録して、PDFの表紙、BOOK・DOLPHIN両モードのリンク、関連するふりかえり・発表共有事項・MTGへの往復を確認します。管理者コードで編集と削除を確認します。設定の `writes_enabled` が既存どおり有効な環境で登録できます。
5. 切り戻しは更新した公開ファイルをバックアップ版に戻します。登録済みの共有資料を再利用できるよう、追加テーブルは保持します。

## 運用上の仕様

- 既存のチームコードを知るメンバーは、PDF・PNG・JPEG・WebP・GIF・HTTP(S) URLを投稿できます。投稿者は登録画面で入力する表示名です。管理者は既存のOBIFRE管理者コードで資料の編集・差し替え・削除ができます。
- PDFの表紙はPDF.jsで第1ページから生成します。設定済みの既存LIBRARYの表紙・教材・棚には変更を加えません。英文目次はPDFの文字位置と航空用語を使って整形し、既知の分割語だけを結合します。
- お気に入りはブラウザーまたはWebViewに保存します。デバイス間の同期には個人識別が必要なため、この機能は端末単位です。
- 資料との関係は既存の共有項目IDを使います。資料の関連リンクは投稿保存後に追加でき、その画面から資料の新規登録もできます。既存投稿が削除されると逆リンク一覧から外れ、投稿の取り消し操作で同じIDが戻れば再表示されます。
- 既存iOS・Androidクライアントの認証、ボードJSON、飛行計画APIの契約を保ちます。新しい画面をアプリに含める場合は、今回の静的ファイルと `contents/`、`library/`、`tracker/` をアプリへ同梱して再ビルドします。共有PDFは既存のネイティブ認証ヘッダーで取得し、旧LIBRARYは既存のConoHaの本棚を開きます。管理者操作はWebブラウザーから行います。

## 検証環境

隔離MariaDB、添付API、テスト用PDFと画像を使って操作を検証します。既存LIBRARY側の入力には同じAPI形式を返す検証用本棚を使用します。実際の本番教材での確認は配置手順に含めています。
