# TRACKER / SHIORI テスト環境への配置

## 追加ファイルと配置先

| ファイル | 配置先 |
| --- | --- |
| `tracker/index.html` | テストサイトの `tracker/index.html` |
| `tracker/briefing.css` | テストサイトの `tracker/briefing.css` |
| `tracker/briefing.js` | テストサイトの `tracker/briefing.js` |
| `api/briefing.php` | テストサイトの `api/briefing.php` |
| `deploy/shiori-briefing.sql` | テスト用MySQLで実行 |
| `deploy/SHIORI-BRIEFING.md` | 作業用。公開フォルダへの配置は不要 |

TRACKERのベースは既存の機能ブランチと、提供されたConoHa版のTRACKERです。FLIGHT・NAV LOG取込・Team Tasksのファイルは置き換えません。

1. テスト用ドキュメントルートと独立したテスト用DBを確認します。テスト用の既存TRACKER・認証・NAV LOGを用意し、現在の `tracker/index.html` を退避します。
2. テスト用DBで `deploy/shiori-briefing.sql` を実行します。`briefing_scripts` の追加のみです。
3. 上表の4ファイルをテストサイトに配置します。既存の `api/session.php`、`api/bootstrap.php`、`api/tracker-lib.php` を利用します。PHPに cURL、PDO MySQL が必要です。テスト専用の外部配置設定で `writes_enabled` を有効化すると台本を保存できます。
4. TRACKERでFLIGHT認証を行い、BRIEFINGで確定済みNAV LOGを選びます。地図と断面図、METAR・TAFの取得時刻、台本生成、根拠表示、発表、印刷を確認します。共有保存・履歴の確認にはチームアクセスコードも使います。
5. FlyItalyADSBの契約範囲・キー用途・呼出上限・再表示条件を確認した場合、テスト環境の非公開設定に `'briefing_traffic_radius_km' => 契約範囲内の整数` を追加します。既存の `flyitaly_api_key` を使用し、気象5分・交通60秒の共有キャッシュはPHPの一時ディレクトリに保存します。TRAFFICの航跡は閲覧中に受信した最大10点です。既存訓練機履歴とは分離されています。
6. Capacitorのテストビルドでは、同梱先のTRACKER 3ファイルを更新し、アプリ側 `web-assets.json` に `tracker/briefing.css` と `tracker/briefing.js` を追加してください。テストビルド用の `data-native-api` をテストドメインに変更してから `npm run prepare:web` と `npx cap sync ios` を行います。PHP・SQL・設定は同梱対象外です。

## データと権限

- 台本保存は確定済みNAV LOGへの追加履歴です。既存のチームアクセスコードは共有の認証なので、台本は同じコードを持つFLIGHT認証済みメンバーに共有されます。班ごとの閲覧分離には、班を識別できる認証が必要です。
- 予報の有効期間と観測・取得時刻はJSTで表示します。AviationWeather.govで配信されない資料は要確認と表示します。公式AIP・NOTAMはAIS JAPANで確認し、その原文や出典を台本に記録できます。
- ADS-Bのエアライン相当は送信カテゴリでの参考抽出です。運航・安全判断には使えません。24時間・7日・30日の広域記録は、保存と再表示の許諾・契約範囲が確認できるまで有効化しません。
- 公式空港詳細の構造化データ、AIPチャートの重ね合わせ、SIGMET自動取得、地形・公示高度・交通高度の断面表示は未実装です。SHIORIのイラストは画像ファイルが利用可能になり次第、吹き出し横のアイコンに適用します。
- 確認完了まで本番デプロイは行いません。画面だけ戻す場合は退避したTRACKERを復元し、台本データのテーブルは保持してください。

## 外部資料

- [FlyItalyADSB APIエンドポイント](https://flyitalyadsb.com/data/api/docs/endpoints/#aircraft-within-a-radius)
- [FlyItalyADSB 利用上限](https://flyitalyadsb.com/data/api/docs/limits-and-errors/)
- [FlyItalyADSB 利用規約](https://flyitalyadsb.com/terms/)
- [AviationWeather.gov Data API](https://aviationweather.gov/data/api/)
- [AIS JAPAN](https://aisjapan.mlit.go.jp/)
