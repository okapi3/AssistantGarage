# HANDOFF — AssistantGarage

作業を区切るたびに更新する。秘密値は書かない。

最終更新: 2026-12-26（M4 MacBook Air）

## 現在の状態

- v0.2.0（AI 会話解析の基盤）を [PR #2](https://github.com/okapi3/AssistantGarage/pull/2) で main にマージし、テスト環境へデプロイ済み。**本番の AI 解析は無効のまま**（本番 D1 の会話は外部 AI に一度も送っていない）。
- 2026-12-25 夜、承認を得て架空データだけで実 API 検証を実施（68 件 × 3 回、238 回、$0.0658）。結果は [docs/eval/2026-12-25-real-api.md](eval/2026-12-25-real-api.md)。検証コードは `eval/`（[PR #3](https://github.com/okapi3/AssistantGarage/pull/3) でマージ済み）。
- 続けて精度改善（未了承の依頼と時期をぼかす約束を要確認に、プロンプトに社交辞令・複数成果物の扱いを追記）を実装し、再検証（68 件 × 1 回 + 不安定だった 13 件 × 2 回、111 回、$0.0232。累計 $0.0890 / 上限 $0.10）。結果は [docs/eval/2026-12-25-real-api-after.md](eval/2026-12-25-real-api-after.md)。[PR #4](https://github.com/okapi3/AssistantGarage/pull/4) でマージし、デプロイ済み（AI は無効のまま）。
- **v0.3.0 を本番（テスト環境）に反映済み。** [PR #7](https://github.com/okapi3/AssistantGarage/pull/7) でマージし、2026-12-25 23:54 JST に移行 0004〜0006 を適用して `5f41fb59` をデプロイ（AI は無効のまま）。事実の版管理・依頼とタスクの分離・条件付きの約束の 3 機能。
  - コミットは機能ごとに分かれ、各機能は単独でも `git revert` が衝突しない（コードだけ戻して移行を残す切り戻しも確認済み）。
  - 既存データの保護は移行ごとのテスト（`tests/migration-0004〜0006.test.mjs`）と、本番スキーマ（`--no-data`）への架空データでの適用で確認。
- 承認ルールを [PR #6](https://github.com/okapi3/AssistantGarage/pull/6) で AGENTS.md に反映（都度承認不要の範囲と、明示的な承認が必要な事項）。実 API 検証の予算は月額合計 $1（`eval/run.mjs` が月ごとに集計）。
- 2026-12-26 未明、v0.3.0 を架空データで実 API 検証し、見つかったタスクの重複・完了扱いの不具合を修正（ブランチ `fix/v030-real-api`）。ホールドアウトは 19 → 24 / 25 件（修正後の実行は結果を見たあとなので参考値）、開発用は 63 → 65 / 68 件。記録済みの出力を通し直す比較でも悪化なし。結果は [docs/eval/2026-12-25-v0.3.0-real-api.md](eval/2026-12-25-v0.3.0-real-api.md)。
- 2026-12-26、テストグループ限定の AI 解析の有効化が承認された（対象 `assistant-garage-test` の `asista-test` の 1 室、有効化後の新着だけをマスキング・仮名化して送信）。有効化前の確認で次を直した（v0.3.2、[docs/design/v0.4-dashboard.md](design/v0.4-dashboard.md) は次期の設計提案）:
  - タスクの重複判定が担当者・依頼者の一致だけで、同じ二人の別の依頼がタスクにならなかった → 根拠の発言の重なりで判定（req-15・15b・15c）
  - 差し戻しが履歴に残らなかった → 変更履歴に出来事を記録。未解決（未完了・作業済み・確認待ち）の条件を `views.js` の `UNRESOLVED_TASK` / `isUnresolved` にまとめた（req-18・18b）
  - テストが実行時刻に依存していた → `tests/helpers.mjs` の `fixClock` で Date を固定。JST の 0 時をまたぐ予算・日付は固定時刻で検証（budget-02b、date-01b）
  - 停止後も再試行待ちのジョブが再開時に動き、解析中に停止しても結果が保存された → 停止コマンド・定期実行・保存直前の 3 か所で取り消す（stop-01〜04）
- 2026-12-26、v0.4.0 管理ダッシュボードの開発が承認された（当初は Access のメールのワンタイムコード、本人だけ、`/admin`、閲覧のみ、スマートフォン優先）。架空データだけのフロントエンドとプレビューまで完了。詳細は [docs/design/v0.4-dashboard.md](design/v0.4-dashboard.md) の「10. 実装状況」、画面は [docs/design/screenshots/v0.4/](design/screenshots/v0.4/)。
  - 同日、公式キャラクター（青い羽の生えたメガネ猫）とキャッチコピー「猫の手、貸します。」を組み込み、ホームを改善（表情 6 種の切り替え、上位 3 件、絞り込み、案件別・相手別、折りたたみ、縦の長さ 3660px → 1511px）。詳細と変更前後の比較は [docs/design/v0.4-brand.md](design/v0.4-brand.md)。
  - プレビュー（最新）: `https://ab0a74c0-assistant-garage-test.okapi-community.workers.dev/admin/`（版 `ab0a74c0-5779-4bc5-b334-fce46f025b27`）。変更前の版 `https://b3f641c7-assistant-garage-test.okapi-community.workers.dev/admin/` も残っている。どちらも本番に配信しない版、D1 なし、架空データのみ。上げ直しは `npm run dashboard:preview`、場面は `?scene=day|morning|night|done`
- 2026-12-26、ダッシュボードのデザインが承認され、認証を LINE ログインに変更して実データ接続を実装し、[PR #12](https://github.com/okapi3/AssistantGarage/pull/12) で main にマージした（`1b830e6`）。同日、MUSE が LINE Login チャネル `2013437060` を作成し、公式アカウントと連携した（Developing のまま）。正式な Callback は `/admin/auth/callback`。Channel ID は環境変数、Secret 名は `LINE_LOGIN_CHANNEL_SECRET`（[PR #13](https://github.com/okapi3/AssistantGarage/pull/13)）。**Secret の登録、移行 0007 の適用、本番デプロイはまだ。** 設定が揃うまで本番 Worker は従来どおり（現行デプロイは v0.3.2）。詳細は [docs/design/v0.4-auth.md](design/v0.4-auth.md)。
- `npm run check`（テスト 187 件、デモ、Wrangler ビルド、Miniflare D1 での結合確認、ダッシュボードのビルド）が通る。
- Cloudflare テスト環境は okapi3@mac.com の個人アカウント。

| 項目 | 値 |
| --- | --- |
| D1 | `asista-test`（ID `ebe7acee-ecea-4423-9a77-4a501380ef9a`、APAC）。`0001.sql`〜`0006.sql` 適用済み（0004〜0006 は 2026-12-25 14:54:36 UTC）。`0007.sql` は追加のみで準備済み、未適用 |
| Worker | `assistant-garage-test`、現行バージョン ID `920dc1fe-16e8-4a75-92ea-1fef54450255`（2026-12-26 00:24 JST、main `58fae8a`、v0.3.2、`AI_ENABLED="true"`）。前の版は `f9e519ab-dbb3-4566-b9c9-d3b3f9f113de`（00:06、v0.3.1） |
| Cron | `*/5 * * * *`（清掃と解析。重い清掃は毎時 15 分のみ） |
| Webhook URL | `https://assistant-garage-test.okapi-community.workers.dev/line/webhook` |
| 秘密値（名前のみ） | `LINE_CHANNEL_SECRET`・`ADMIN_USER_IDS`・`OPENAI_API_KEY`・`ID_HASH_KEY` 登録済み。`PAIR_CODE` 削除済み。`LINE_LOGIN_CHANNEL_SECRET` は未登録（MUSE が登録予定）。`LINE_LOGIN_CHANNEL_ID` は秘密値ではなく環境変数。`ID_HASH_KEY` は 2026-12-25 にユーザーの明示指示でエージェントが `openssl rand -hex 32` をパイプで登録（値は画面・ファイルに出していない。一度決めたら変えない） |
| AI の状態 | 2026-12-26 00:24 JST に `ai_settings.enabled='1'` に変更（変更前の復元ポイント `000000a7-00000000-0000514c-697ed929e46cec131d5b1d3a8cd3c977`、15:24:20 UTC）。上限は月 $3・日 $0.2 のまま。会話 1 件は `ai_enabled=0`（管理者の `/asista ai on` 待ち）。保存済みの発言 6 件はすべて解析対象外（`job=0`）。解析ジョブ・使用量は 0 件 |
| ダッシュボードのプレビュー | 最新 `ab0a74c0-5779-4bc5-b334-fce46f025b27`（2026-12-26 01:22 JST、キャラクター組み込み後）、変更前 `b3f641c7-6e38-413e-82d9-609526a60f48`（00:51 JST）。`dashboard/wrangler.toml`、本番に配信しない、D1 なし、架空データのみ。この設定で `wrangler deploy` しない |
| 検証用の版 | v0.2 系の `f9ebf998-…`・`71d7c69c-…`・`eefae479-…`、v0.3.0 の `46255d24-…`（修正前）・`7f304cb1-…`（修正後）。いずれも本番に配信していない、D1 なし。トークンは削除済みで、利用期限（遅いもので 2026-12-26 02:05 頃）後は 410 を返す |

v0.3.0 反映時のバックアップ（2026-12-25）:

- D1 Time Travel の復元ポイント `00000011-00000004-0000514c-5a4578cf14a49d7702a2c472930cfa42`（14:54:27 UTC、移行 0004 の適用前。7 日以内なら `npx wrangler d1 time-travel restore asista-test --bookmark=<上の値>`）
- SQL エクスポートを作業した Mac の `backups/asista-test-pre-0004-20261225.sql`（Git 管理外、権限 600）。会話データを含むので共有しない

v0.2.0 デプロイ時の確認（2026-12-25）:

- マイグレーション前のバックアップ:
  - D1 Time Travel の復元ポイント `00000011-00000000-0000514c-04c1395aebd363d5b59332bc494117f8`（7 日以内なら `npx wrangler d1 time-travel restore asista-test --bookmark=<上の値>`）
  - SQL エクスポートを作業した Mac の `backups/asista-test-pre-0003-20261225.sql`（Git 管理外、権限 600）。会話データを含むので共有しない
- マイグレーション前後・Cron 実行後とも既存データは不変（room 1 件・退出なし、memory 6 件・有効 5 件、control 2 件）
- 既存の発言はすべて解析対象外（`job=0`）。conversations 1 件（`ai_enabled=0`）、解析ジョブ・使用量・予算の行は 0 件
- 公開 URL: 不正署名・署名なし → 401、`GET /line/webhook`・`GET /`・`POST /control` → 404
- デプロイ後の Cron（12:17、cron 変更の反映前の旧スケジュール）は outcome `ok`

過去の実機検証: v0.1.0（ペアリング、保存、重複排除、送信取消）、v0.1.1（`/asista stop`・管理者の `/asista start`）とも合格。

LINE 側（MUSE 担当、設定済み）:

- 公式アカウント「アシさん｜Asista」（Basic ID `@230gpawl`）
- Provider「Garage」（ID `2005999972`）、Messaging API Channel ID `2013414798`
- LINE Login Channel ID `2013437060`（Developing、公式アカウント連携済み）。Callback は `https://assistant-garage-test.okapi-community.workers.dev/admin/auth/callback`

## v0.2.0 の設計メモ

- 解析は Cron（5 分ごと）。起動条件は「最後の発言から 5 分」「未解析 30 件」「最初の未解析から 30 分」。1 回に最大 2 会話・60 件、文脈は解析済み発言から最大 10 件。
- `memory.job`: NULL = 未解析、0 = 解析対象外（AI 無効・停止中・v0.2.0 以前）、正の値 = 解析ジョブ ID。
- 外部 AI へは仮名（P1 …、HMAC で対応付け）とマスキング済み本文だけを送り、LINE の ID は送らない。根拠は送信内だけの ref（m1, c1 …）で受け、サーバ側でメッセージ ID に戻す。
- 結果の確定は 1 回の D1 batch。`analysis_commits` の主キーで二重確定を防ぎ、会話ごとのロック（10 分）で同時解析を防ぐ。
- 予算は呼び出し前に想定最大額を月・日の両方で予約し、実額で精算。上限は `ai_settings`（月 $3、日 $0.2）。
- 根拠の発言が取消されたら結果を無効化し、他の根拠の発言を再解析に回す。
- AI 出力は `src/core/validate.js` で再検証（根拠なし・存在しない参照・指示文だけが根拠の結果は捨て、確信度 0.6 未満、期限が曖昧、相手が未了承、根拠の発言に時期をぼかす表現があるものは要確認）。

## v0.3.0 の設計メモ

- 事実: `fact_subjects`（対象、key は F1 …）と `facts.state`（proposed / confirmed / superseded / rejected / withdrawn）。AI は open_facts の key を target にして op（assert / propose / confirm / reject / withdraw）を返す。対象の分からない確定・却下は要確認の事実に、確信の低い確定は提案に倒す。確定の発言が取消されたら、置き換えた版を確定に戻す（`src/core/facts.js`）。
- 依頼: `requests`（key は R1 …、状態 received / awaiting_reply / accepted / declined / answered / cancelled / invalidated）と `request_revisions`。AI が `commitment=false` のタスクを返しても、依頼のあとに相手が発言していなければ依頼に変換する（発言していれば従来どおり要確認タスク）。了承でタスクを作り（`tasks.request_id`）、段階（`tasks.stage`）は前にだけ進める（差し戻しを除き、戻る報告は要確認）。作業完了・確認依頼・承認で `status=done`（確認待ち・作業完了のタスクは次の解析にも渡す）。同じ解析で引き受けたタスクと重なる依頼は記録しない。
- 導出ボール: 返答待ちの依頼は依頼された人に、確認待ちのタスクは依頼者に `reply` のボールを作る（`balls.origin='derived'`、解析のたびに作り直す）。AI が同じ人に返答のボールを付けていれば作らない。
- 条件付きの約束: `tasks.strength`（firm / conditional / tentative）と `tasks.trigger_text`。社交辞令（social）はタスクにしない。
- 確定 batch の順: 要約・ボール → 事実 → タスク → 依頼 → 取消済み根拠の無効化 → 事実の復元 → 予算精算 → 導出ボール → ジョブ完了 → 約束の強さ → ロック解除。
- `evidence` は種別 `request` を足すため 0005 で作り直す（行はそのまま移し、索引も作り直す）。

## 次の作業

1. okapi: テストグループで管理者として `/asista ai on` を送る（送った時刻より後の発言だけが解析対象）。5〜30 分後に下の確認用 SQL で結果を見る。止めるときは `/asista ai off`（誰でも可）。
2. 有効化後の確認（エージェントが行う場合も本文は出力しない）:
   - `SELECT status, error_code, count(*) FROM analysis_jobs GROUP BY 1, 2`
   - `SELECT period, limit_usd, spent_usd, reserved_usd FROM ai_budget ORDER BY period DESC LIMIT 4`
   - `SELECT count(*) FROM tasks` などの件数のみ
3. v0.4.0 の本番反映（設定が揃ってから）:
   - MUSE: LINE Developers の Callback URL に `https://assistant-garage-test.okapi-community.workers.dev/admin/auth/callback` を登録する。Cloudflare に `LINE_LOGIN_CHANNEL_SECRET` を登録する。`LINE_CHANNEL_SECRET` は上書きしない。
   - そのあと（エージェント、main から）: バックアップ、移行 0007 の適用、デプロイ。未ログインでは API が 401 のままなので、秘密値が無いあいだ実データは出ない。
   - okapi: 自分の LINE でログインし、テストグループだけが見えることを確認する。中身は報告に書かない。
4. 残る精度の課題（詳細は [docs/eval/2026-12-25-v0.3.0-real-api.md](eval/2026-12-25-v0.3.0-real-api.md)）:
   - 1 つの依頼を複数タスクに分ける（h-pol-02）、その場で済んだ変更をタスクにする（h-fact-01）
   - 名前での指名（「B さん、C さん」）は仮名と結び付けられない（group-01）
   - 「来週」など日付が一意に決まらない期限で、了承済みでも要確認になることがある
5. 設計のみの候補: Project モデル、会議・音声文字起こしの取り込み（[docs/design/v0.3-roadmap.md](design/v0.3-roadmap.md)）。
6. v0.3 系の確認が済んだら `backups/` のエクスポート（0002 前・0003 前・0004 前）を削除する。
7. 切り戻すときは、該当機能のコミットを `git revert` し、移行ファイルは残して（`git checkout <revert 前> -- migrations/000N.sql`）デプロイする。移行は追加のみなので旧コードはそのまま動く。ただし事実の版管理を戻すと、置き換え済み（superseded）の古い事実も有効な事実として読まれる。
8. 実 API 検証を再実行するときは、`eval/.local/token.js`（Git 管理外）を作り直し、`npx wrangler versions upload -c eval/wrangler.toml` で検証用の版を上げる。1 回の上限は `--max-usd`。終わったら main を再デプロイして最新版を本番に揃え、トークンを消す。

## 残作業・既知の課題

- マスキングは形式の決まった情報（メール、電話、URL、カード・口座番号など）だけ。氏名・住所・社名は検出できないため、実案件の会話は送らない。
- Flex 処理（半額）は未対応。Standard で様子を見てから検討する。
- LINE の表示名を AI に送らないため、「B さん」のような名前での指名は仮名と結び付けられない（検証では推測で当たる場合と外れる場合があった）。
- 結果には [EMAIL_1] などの置換記号がそのまま残る。閲覧画面を作るときに表示方法を決める。
- 改善後はシステムプロンプトとスキーマの合計が 1024 トークンを超え、検証では入力の約 87% がキャッシュになった。本番は解析の間隔が空くため外れることが多い見込み（月額予測はキャッシュなしで計算）。
- 実 API 検証の予算は月額合計 $1。2026-12 は $0.1500 を使用（v0.3.0 の検証と修正の確認で $0.0549）。
- 評価は開発用（`eval/cases.mjs`、68 件）とホールドアウト（`eval/holdout.mjs`、25 件、正解ラベルはコミット `0201754` で実行前に固定）に分けている。ホールドアウトは結果を見て書き換えない。指標は `eval/metrics.mjs`。
- 閲覧画面のコードは main にあるが、本番デプロイと LINE ログイン設定が済むまで実データは出ない。デモのプレビューは架空データのまま。自動返信・通知・TaskGarage 同期は対象外。LINE ログイン用チャネルの一般公開、LINE へのメッセージ送信、新規グループの AI 有効化はしない。
- 再開より後の発言が再開コマンドより先に届くと保存されない（安全側の仕様。README に記載）。
- テストグループの会話は実際の会話なので、解析結果（D1）の中身をテスト・ログ・Git・報告・外部 AI の評価に使わない。確認は件数と状態だけで行う。
- 実案件投入前に必要なもの: 権限分離、参加者変更時の再同意、削除と障害の監視、実機検証。
- テスト終了時は Webhook、Worker、D1 を片付ける。
