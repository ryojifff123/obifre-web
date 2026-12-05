# SHIORI MEMORY・資料同期・口述試験

## テスト配置

1. `deploy/shiori-shared-memory.sql` に続き、`deploy/shiori-memory-oral.sql` を対象DBで実行します。いずれも追加テーブルを作成します。
2. ZIP内の `api/`、`memory/`、`tracker/` を既存サイトの同名パスに配置します。配置先の非公開設定・LIBRARY・SHARE・NAV LOG取込はそのまま使います。
3. ASSISTANTからMEMORYまたはAI口述試験を開きます。閲覧・登録・出題には既存board権限、資料名・分類の変更と削除にはadmin権限を使います。
4. ConoHaのCLIで `pdftotext` を使用できる場合、配布の `deploy/shiori-sync.php` を公開フォルダ外へ置き、cronで次のように実行します。既存SHARE PDFとLIBRARYを初回から全ページ対象で取り込みます。内容ハッシュが一致する文書は再解析せず、追加・更新・削除は次回実行時に反映します。SHAREで本文変更・削除された資料は検索時にも除外します。

```sh
OBIFRE_ROOT=/実際のサイト公開フォルダ OBIFRE_PDFTOTEXT=/実際のpdftotextのパス php /公開外の配置先/shiori-sync.php
```

## Geminiと音声

既存のサーバー側Geminiキーとモデルを使います。許可された資料は `shiori_ai.allowed_source_types` に設定します。MEMORY本文の抜粋は `memory`、LIBRARYは `library`、SHARE PDFは `pdf`、共有の口述復習トピックは `oral_results` です。口述回答をGeminiに送る場合はこれに加えて `oral_answer` を設定します。設定が無い場合も根拠を表示する資料ベースの練習ができます。話した内容を外部AIに渡さず音声認識するには、ブラウザの端末内日本語音声認識が必要です。

MEMORYにアップロードした原本はMySQLに保存し、閲覧権限を確認したAPIから取得します。PDF.js、JSZip、Tesseract.jsをブラウザで実行します。スキャンPDFの画像からの文字抽出は、本文が取れないページで行います。解析中にページを閉じると処理が中断するので、一覧から再解析できます。失敗したページは検索可能なページ数に含まれません。旧形式のDOC・PPT、図表・数式の構造解析、バックグラウンドOCR、ベクトル検索は対象外です。

テスト端末ではPDFの43ページ目が索引に入ることを確認しています。試験モードの講評は終了操作後に表示します。現状の試験は1問単位で、弱点克服は回期の復習履歴を優先します。
