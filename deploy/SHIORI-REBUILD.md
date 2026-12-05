# SHIORI Gemini・回期共有記憶

## 配置

1. テスト用MySQLで `deploy/shiori-shared-memory.sql` を実行してから、配布ZIP内の `api/` と `tracker/` のファイルを同じ場所に配置します。
2. 認証済みのSHIORI CHATで、テスト用の質問と訂正を送ります。チーム権限のある別端末から同じ話題を質問して、引用された記憶を確認します。
3. 現行のConoHa用 `obifre_private/obifre-config.php` に既存のGemini設定を保持します。会話画面に送信確認は追加しません。

## サーバー設定

非公開の `shiori_ai` 設定に `allowed_source_types` を追加します。外部送信を許可した種類を配列に書きます。候補は `reflection`、`sharing`、`mtg`、`share`、`pdf`、`navlog`、`saved_briefing`、`shared_memory` です。空配列または未指定の場合、外部AIには質問のみ送ります。閲覧権限を確認してから、許可された最大5件の資料抜粋だけを渡します。Geminiキーは非公開設定に保持します。

例 `'allowed_source_types' => ['pdf', 'share', 'shared_memory'],`。回期の会話記憶はチーム権限があるときだけ使用します。利用者別ログインや自動的な旧履歴の移行はありません。共有履歴の対象はこれからの会話です。過去の会話列を個人別とみなすことはできず、以前のテーブルはそのまま保持します。

## 今回の範囲

- 添付された本番ZIPのGeminiプロバイダーとSHIORI APIを基準としています。既存SHARE・振り返り・確定NAV LOG・共有PDF索引を閲覧権限の範囲内で検索します。
- 共有会話は固定件数で切り捨てず、全期間から関連語を検索し、訂正を優先します。回答に渡す件数は制限しています。
- 新しいMEMORY画面、全資料の自動解析とOCR、意味検索、口述試験、記憶の統合・失効判定、外部情報取得はこのパッケージの対象に含まれていません。
