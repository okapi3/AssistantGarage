# HANDOFF — AssistantGarage

作業を区切るたびに更新する。秘密値は書かない。

最終更新: 2026-12-25（M4 MacBook Air）

## 現在の状態

- v0.2.0（AI 会話解析の基盤）を [PR #2](https://github.com/okapi3/AssistantGarage/pull/2) で main にマージし、テスト環境へデプロイ済み。**本番の AI 解析は無効のまま**（本番 D1 の会話は外部 AI に一度も送っていない）。
- 2026-12-25 夜、承認を得て架空データだけで実 API 検証を実施（68 件 × 3 回、238 回、$0.0658）。結果は [docs/eval/2026-12-25-real-api.md](eval/2026-12-25-real-api.md)。検証コードは `eval/`（[PR #3](https://github.com/okapi3/AssistantGarage/pull/3) でマージ済み）。
- 続けて精度改善（未了承の依頼と時期をぼかす約束を要確認に、プロンプトに社交辞令・複数成果物の扱いを追記）をブランチ `feat/ai-accuracy-fixes` に実装し、再検証（68 件 × 1 回 + 不安定だった 13 件 × 2 回、111 回、$0.0232。累計 $0.0890 / 上限 $0.10）。結果は [docs/eval/2026-12-25-real-api-after.md](eval/2026-12-25-real-api-after.md)。**未 push・未デプロイ**（確認待ち）。
- `npm run check`（テスト 106 件 = 既存 14・架空シナリオ 71・単体 21、デモ、Wrangler ビルド、Miniflare D1 での結合確認）が `feat/ai-accuracy-fixes` で通る（main は 103 件）。
- Cloudflare テスト環境は okapi3@mac.com の個人アカウント。

| 項目 | 値 |
| --- | --- |
| D1 | `asista-test`（ID `ebe7acee-ecea-4423-9a77-4a501380ef9a`、APAC）。`0001.sql`〜`0003.sql` 適用済み |
| Worker | `assistant-garage-test`、現行バージョン ID `3e67686f-1f0e-450a-984e-9832356e7dfa`（2026-12-25 23:11 頃、main `f62cf84` を再デプロイ。中身は v0.2.0 のまま。検証用版のアップロード後に最新版を本番に揃えるため） |
| Cron | `*/5 * * * *`（清掃と解析。重い清掃は毎時 15 分のみ） |
| Webhook URL | `https://assistant-garage-test.okapi-community.workers.dev/line/webhook` |
| 秘密値（名前のみ） | `LINE_CHANNEL_SECRET`・`ADMIN_USER_IDS`・`OPENAI_API_KEY`・`ID_HASH_KEY` 登録済み。`PAIR_CODE` 削除済み。`ID_HASH_KEY` は 2026-12-25 にユーザーの明示指示でエージェントが `openssl rand -hex 32` をパイプで登録（値は画面・ファイルに出していない。一度決めたら変えない） |
| AI の状態 | `AI_ENABLED="false"`、`ai_settings.enabled='0'`、会話 1 件の `ai_enabled=0`。解析ジョブ・使用量・参加者の行は 0 件 |
| 検証用の版 | `f9ebf998-…`（改善前）と `71d7c69c-…`（改善後）。どちらも本番に配信していない、D1 なし。トークンは削除済みで、利用期限（それぞれ 2026-12-26 01:47 頃・02:09 頃）後は 410 を返す |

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

## 次の作業

1. okapi: 改善後の報告（docs/eval/2026-12-25-real-api-after.md）を確認し、`feat/ai-accuracy-fixes` の push・PR・マージ・デプロイ（AI は無効のまま）を判断する。
2. 残る改善候補:
   - 日程・期限の事実が変更後も古いまま有効に残る（sched-01）。同じ対象の事実を置き換える仕組みを足す
   - 「来週」など日付が一意に決まらない期限で、了承済みでも要確認になることがある（who-01、colloq-04）。許容するか規則を緩めるか決める
   - 名前での指名（「B さん、C さん」）は仮名と結び付けられない（group-01、3 回中 1 回 NG）
3. （別承認が必要）テストグループでの AI 有効化: `AI_ENABLED="true"` で deploy、`ai_settings.enabled='1'`、管理者が `/asista ai on`。
4. v0.2.0 の確認が済んだら `backups/` のエクスポート（0002 前・0003 前）を削除する。
5. 実 API 検証を再実行するときは、`eval/.local/token.js`（Git 管理外）を作り直し、`npx wrangler versions upload -c eval/wrangler.toml` で検証用の版を上げる。終わったら main を再デプロイして最新版を本番に揃える。

## 残作業・既知の課題

- マスキングは形式の決まった情報（メール、電話、URL、カード・口座番号など）だけ。氏名・住所・社名は検出できないため、実案件の会話は送らない。
- Flex 処理（半額）は未対応。Standard で様子を見てから検討する。
- LINE の表示名を AI に送らないため、「B さん」のような名前での指名は仮名と結び付けられない（検証では推測で当たる場合と外れる場合があった）。
- 結果には [EMAIL_1] などの置換記号がそのまま残る。閲覧画面を作るときに表示方法を決める。
- 改善後はシステムプロンプトとスキーマの合計が 1024 トークンを超え、検証では入力の約 87% がキャッシュになった。本番は解析の間隔が空くため外れることが多い見込み（月額予測はキャッシュなしで計算）。
- 実 API 検証の予算は残り約 $0.011。これ以上の検証は新たな承認が必要。
- 解析結果の閲覧画面は無い（D1 を直接確認）。自動返信・通知・TaskGarage 同期は対象外。
- 再開より後の発言が再開コマンドより先に届くと保存されない（安全側の仕様。README に記載）。
- 実案件投入前に必要なもの: 権限分離、参加者変更時の再同意、削除と障害の監視、実機検証。
- テスト終了時は Webhook、Worker、D1 を片付ける。
