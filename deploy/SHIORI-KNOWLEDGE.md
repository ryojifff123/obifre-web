# SHIORIダッシュボードと資料検索

## 配置と移行

GitHubの開発ブランチと配置ZIPはレビュー用です。本番配置は承認後に行います。

1. テスト用DBで `deploy/shiori-briefing.sql` が適用済みであることを確認し、`deploy/shiori-knowledge.sql` を実行します。追加は検索索引と使用量の2テーブルです。SHAREの既存テーブル、NAV LOG、台本履歴はそのまま使います。
2. テストサイトにZIP内の `api/`、`tracker/`、`library/` の各ファイルを同じ相対パスで配置します。既存の `tracker/index.html`、`tracker/briefing.*`、`library/index.html` は先に控えてください。SQLファイルは公開ディレクトリに置きません。
3. メインのASSISTを開き、FLIGHT認証を行います。SHIORI CHATから確定NAV LOGを検索し、チームアクセスでふりかえり、発表共有事項、MTG、SHARE資料の検索を確認します。
4. Webの既存adminセッションでSHIORI CHATを開くと、使用状況、PDF索引件数、ページ別テキスト登録が表示されます。共有PDFのIDはSHAREのURLにある `id` です。PDFを更新すると旧索引は検索対象から外れます。共有PDFを削除すると、その索引も外部キーで削除されます。
5. iOSで同じ画面を使う場合は `tracker/briefing.css`、`tracker/briefing.js`、`tracker/shiori.js`、`tracker/shiori-hero.webp`、`tracker/shiori-icon.webp` をWeb同梱マニフェストに含め、TRACKERを更新します。LIBRARYのページ指定対応は、ネイティブ固有の既存差分を維持しながら取り込んでください。

## 外部AI

PHP設定の `shiori_ai.enabled` は既定で無効です。Groqの設定はサイト外の既存 `OBIFRE_CONFIG_PATH` のファイルで管理します。外部送信の承認とデータ設定の確認後にのみ有効化してください。キーをチャット、GitHub、JSに貼らないでください。

設定キーは `enabled`、`key`、`model`、`daily_requests`、`session_daily_requests`、`daily_tokens`、`minute_requests`、`minute_tokens`、`cache_dir`、`approved_public`、`allow_public_chat` です。上限未設定時は生成を止めます。設定上限は契約に合わせてプロバイダーの上限より低く設定します。専用の書き込み可能なキャッシュディレクトリを公開領域外に置きます。

`approved_public` は項目ごとに `approved`、`title`、`url`、`keywords`、`excerpt` を設定します。公開可であることを資料単位・抜粋単位で確認してください。公開資料の整理モードでは、承認済み公開抜粋を最大3件だけ送ります。自由会話は別設定 `allow_public_chat => true` と画面上の送信同意が必要です。このモードでは公開用に入力した今回と前回の質問のみ送信し、内部検索結果・台本・資料ファイルは送信しません。自由会話の回答はサーバーキャッシュに保存しません。氏名や機密情報は入力しないでください。生成処理は同時1件、全体とセッション単位で回数を制限し、UTC日付で集計します。セッション制限は個人単位ではありません。現行の共有アクセスコードでは個人を識別できません。

[Groqのモデル・上限](https://console.groq.com/docs/rate-limits)では確認時に `openai/gpt-oss-120b` のFree Plan欄に30 RPM、1,000 RPD、8,000 TPM、200,000 TPDが掲載されていました。実際の組織の表示を使用してください。[Groqのデータ取り扱い](https://console.groq.com/docs/your-data)には通常の保持と一部例外・ZDR設定が記載されています。無償プランでも処理条件を個別に確認してください。

## 監査結果と範囲

- 本番のSHARE一覧は未認証でHTTP 401。旧LIBRARYの一覧は未認証でHTTP 200。提供された旧LIBRARYのPHPでは、教材PDF配信分岐が管理者認証チェックより前にあります。旧教材の公開範囲を確認し、必要なら既存iOSを含めた権限移行が必要です。本更新のSHIORI検索索引はアクセス制御済みのSHARE PDFのみ対象です。
- 個人識別は既存システムで提供されていません。SHIORIの資料検索は各APIと同じboard・flightの権限で絞り、管理処理はadmin・CSRFで確認します。質問・内部検索結果の表示履歴は現在のタブのメモリに限ります。
- PDFページ索引は管理者入力が利用できます。ConoHa上の自動抽出・OCR、内部資料の外部AI送信、AIによる全台本の直接生成・差分比較、管理画面からの外部接続設定変更は未実装です。
- 添付のデザイン素材を基にアイコンと人物の切り抜きを制作し、キャラクター表示に使用しています。肖像・画像の公開利用権は運用側で確認してください。
