# HANDOFF — AssistantGarage

作業を区切るたびに更新する。秘密値は書かない。

最終更新: 2026-12-25（M4 MacBook Air）

## 現在の状態

- v0.2.0（AI 会話解析の基盤）を [PR #2](https://github.com/okapi3/AssistantGarage/pull/2) で main にマージし、テスト環境へデプロイ済み。**本番の AI 解析は無効のまま**（本番 D1 の会話は外部 AI に一度も送っていない）。
- 2026-12-25 夜、承認を得て架空データだけで実 API 検証を実施（68 件 × 3 回、238 回、$0.0658）。結果は [docs/eval/2026-12-25-real-api.md](eval/2026-12-25-real-api.md)。検証コードは `eval/`（[PR #3](https://github.com/okapi3/AssistantGarage/pull/3) でマージ済み）。
- 続けて精度改善（未了承の依頼と時期をぼかす約束を要確認に、プロンプトに社交辞令・複数成果物の扱いを追記）を実装し、再検証（68 件 × 1 回 + 不安定だった 13 件 × 2 回、111 回、$0.0232。累計 $0.0890 / 上限 $0.10）。結果は [docs/eval/2026-12-25-real-api-after.md](eval/2026-12-25-real-api-after.md)。[PR #4](https://github.com/okapi3/AssistantGarage/pull/4) でマージし、デプロイ済み（AI は無効のまま）。
- `npm run check`（テスト 106 件 = 既存 14・架空シナリオ 71・単体 21、デモ、Wrangler ビルド、Miniflare D1 での結合確認）が main で通る。
- **v0.3.0 をブランチ `feat/v0.3.0` に実装済み（未 push・未マージ・未デプロイ、移行 0004〜0006 は本番に未適用）。** 事実の版管理・依頼とタスクの分離・条件付きの約束の 3 機能。`npm run check` はテスト 143 件で通る（既存 106 件のうち 2 件は「未了承の依頼はタスクでなく依頼にする」仕様変更に合わせて更新）。
  - コミットは機能ごと: `refactor`（挙動を変えない準備）→ 事実の版管理（0004）→ 依頼とタスクの分離（0005）→ 条件付きの約束（0006）→ `chore`（再生評価スクリプト）。各機能は単独でも 2 つ同時でも `git revert` が衝突せず、戻した状態で `npm run check` が通ることを確認済み。コードだけ戻して移行を残した状態（本番で移行を適用したあとの切り戻し）も確認済み。
  - 既存データの保護: 移行ごとのテスト（`tests/migration-0004〜0006.test.mjs`）で、v0.2 時点の架空データの全テーブルの行が移行の前後で変わらないことを確認。本番 D1 のスキーマだけ（`--no-data`）を書き出し、0001〜0003 から作るスキーマと一致すること、そのスキーマに架空データを入れて 0004〜0006 を当てても既存行が変わらず外部キー違反・整合性エラーが無いことを確認した。本番の解析結果のテーブルは全て 0 行、`memory` 6 行（移行は触らない）。
  - 改善前後の精度: 記録済みの実 API 出力を両方のコードに通し直して比較（課金なし）。判定・ホールドアウトの指標とも改善前と同じで悪化なし。未了承の依頼は要確認タスクから返答待ちの依頼に移った（ホールドアウトでタスク 19 → 16 件、開発用 58 → 52 件）。結果は [docs/eval/2026-12-25-v0.3.0-replay.md](eval/2026-12-25-v0.3.0-replay.md)。新しい項目を AI が使ったときの精度は実 API の再検証が必要（予算上限の変更の承認が要る）。
- Cloudflare テスト環境は okapi3@mac.com の個人アカウント。

| 項目 | 値 |
| --- | --- |
| D1 | `asista-test`（ID `ebe7acee-ecea-4423-9a77-4a501380ef9a`、APAC）。`0001.sql`〜`0003.sql` 適用済み |
| Worker | `assistant-garage-test`、現行バージョン ID `26f6442e-a89a-4bfd-a98c-9dcbe381846b`（2026-12-25 23:19 頃、main `1f76fa3` を再デプロイ。中身は `6460f09e`（23:13、精度改善入り）と同じ。ホールドアウト評価用の版のアップロード後に最新版を本番に揃えるため。AI は無効のまま） |
| Cron | `*/5 * * * *`（清掃と解析。重い清掃は毎時 15 分のみ） |
| Webhook URL | `https://assistant-garage-test.okapi-community.workers.dev/line/webhook` |
| 秘密値（名前のみ） | `LINE_CHANNEL_SECRET`・`ADMIN_USER_IDS`・`OPENAI_API_KEY`・`ID_HASH_KEY` 登録済み。`PAIR_CODE` 削除済み。`ID_HASH_KEY` は 2026-12-25 にユーザーの明示指示でエージェントが `openssl rand -hex 32` をパイプで登録（値は画面・ファイルに出していない。一度決めたら変えない） |
| AI の状態 | `AI_ENABLED="false"`、`ai_settings.enabled='0'`、会話 1 件の `ai_enabled=0`。解析ジョブ・使用量・参加者の行は 0 件 |
| 検証用の版 | `f9ebf998-…`（改善前）、`71d7c69c-…`（改善後）、`eefae479-…`（ホールドアウト）。いずれも本番に配信していない、D1 なし。トークンは削除済みで、利用期限（2026-12-26 01:47 頃・02:09 頃・01:17 頃）後は 410 を返す |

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
- Provider「Garage」（ID `2005999972`）、Channel ID `2013414798`、Messaging API 有効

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
- 依頼: `requests`（key は R1 …、状態 received / awaiting_reply / accepted / declined / answered / cancelled / invalidated）と `request_revisions`。AI が `commitment=false` のタスクを返しても、依頼のあとに相手が発言していなければ依頼に変換する（発言していれば従来どおり要確認タスク）。了承でタスクを作り（`tasks.request_id`）、段階（`tasks.stage`）は前にだけ進める（差し戻しを除き、戻る報告は要確認）。
- 導出ボール: 返答待ちの依頼は依頼された人に、確認待ちのタスクは依頼者に `reply` のボールを作る（`balls.origin='derived'`、解析のたびに作り直す）。AI が同じ人に返答・作業のボールを付けていれば作らない。
- 条件付きの約束: `tasks.strength`（firm / conditional / tentative）と `tasks.trigger_text`。社交辞令（social）はタスクにしない。
- 確定 batch の順: 要約・ボール → 事実 → タスク → 依頼 → 取消済み根拠の無効化 → 事実の復元 → 予算精算 → 導出ボール → ジョブ完了 → 約束の強さ → ロック解除。
- `evidence` は種別 `request` を足すため 0005 で作り直す（行はそのまま移し、索引も作り直す）。

## 次の作業

1. okapi: v0.3.0（ブランチ `feat/v0.3.0`）と比較結果（[docs/eval/2026-12-25-v0.3.0-replay.md](eval/2026-12-25-v0.3.0-replay.md)）を確認し、push・PR・マージを判断する。
2. （マージ後、承認を得て main から 1 台で）本番への反映:
   - 適用前に Time Travel の復元ポイントを控える（`npx wrangler d1 time-travel info asista-test`）。
   - `npx wrangler d1 migrations apply asista-test --remote`（0004〜0006）→ 行数を前後で比べる → `npx wrangler deploy`。AI は無効のまま。
   - 切り戻すときは、該当機能のコミットを `git revert` し、移行ファイルは残して（`git checkout <revert 前> -- migrations/000N.sql`）デプロイする。移行は追加のみなので旧コードはそのまま動く。ただし事実の版管理を戻すと、置き換え済み（superseded）の古い事実も有効な事実として読まれる。
3. （別承認が必要）新しい項目を使った精度の実 API 再検証。見込み費用はホールドアウト約 $0.008、開発用約 $0.022。累計予算の残りは約 $0.005 なので上限の変更の承認が要る。
4. 残る改善候補（詳細は設計提案 [docs/design/v0.3-roadmap.md](design/v0.3-roadmap.md)）:
   - Project モデル、会議・音声文字起こしの取り込み（設計のみ）
   - 「来週」など日付が一意に決まらない期限で、了承済みでも要確認になることがある（who-01、colloq-04）
   - 名前での指名（「B さん、C さん」）は仮名と結び付けられない（group-01）
5. （別承認が必要）テストグループでの AI 有効化: `AI_ENABLED="true"` で deploy、`ai_settings.enabled='1'`、管理者が `/asista ai on`。
6. v0.2.0 の確認が済んだら `backups/` のエクスポート（0002 前・0003 前）を削除する。
7. 実 API 検証を再実行するときは、`eval/.local/token.js`（Git 管理外）を作り直し、`npx wrangler versions upload -c eval/wrangler.toml` で検証用の版を上げる。終わったら main を再デプロイして最新版を本番に揃える。

## 残作業・既知の課題

- マスキングは形式の決まった情報（メール、電話、URL、カード・口座番号など）だけ。氏名・住所・社名は検出できないため、実案件の会話は送らない。
- Flex 処理（半額）は未対応。Standard で様子を見てから検討する。
- LINE の表示名を AI に送らないため、「B さん」のような名前での指名は仮名と結び付けられない（検証では推測で当たる場合と外れる場合があった）。
- 結果には [EMAIL_1] などの置換記号がそのまま残る。閲覧画面を作るときに表示方法を決める。
- 改善後はシステムプロンプトとスキーマの合計が 1024 トークンを超え、検証では入力の約 87% がキャッシュになった。本番は解析の間隔が空くため外れることが多い見込み（月額予測はキャッシュなしで計算）。
- 実 API 検証の予算は累計 $0.0951 / $0.10 を使用（残り約 $0.005）。これ以上の検証は新たな承認が必要。
- 評価は開発用（`eval/cases.mjs`、68 件）とホールドアウト（`eval/holdout.mjs`、25 件、正解ラベルはコミット `0201754` で実行前に固定）に分けている。ホールドアウトは結果を見て書き換えない。指標は `eval/metrics.mjs`。
- 解析結果の閲覧画面は無い（D1 を直接確認）。自動返信・通知・TaskGarage 同期は対象外。
- 再開より後の発言が再開コマンドより先に届くと保存されない（安全側の仕様。README に記載）。
- 実案件投入前に必要なもの: 権限分離、参加者変更時の再同意、削除と障害の監視、実機検証。
- テスト終了時は Webhook、Worker、D1 を片付ける。
