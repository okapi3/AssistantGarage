# HANDOFF — AssistantGarage

作業を区切るたびに更新する。秘密値は書かない。

最終更新: 2026-12-24（M4 MacBook Air）

## 現在の状態

- v0.1.0 のソースを正式リポジトリに統合済み。`npm run check`（テスト 8 件、デモ、Wrangler ビルド、smoke）が通る。
- 開発用の wrangler を 4.177.0 に更新済み（Node 22.19 以上が必要）。`npm audit` は 0 件。更新後は `npm run check` のみ実施し、Cloudflare への再デプロイはしていない（稼働中の Worker は 4.167.0 でビルドしたもの。Worker のコードは同じ）。
- Cloudflare テスト環境を okapi3@mac.com の個人アカウントに構築済み。

| 項目 | 値 |
| --- | --- |
| D1 | `asista-test`（ID `ebe7acee-ecea-4423-9a77-4a501380ef9a`、APAC）。`0001.sql` 適用済み、データ 0 件 |
| Worker | `assistant-garage-test`、現行バージョン ID `8a9f1e6f-4841-481f-871d-dc96d767ccb6`（2026-12-24、不正イベント無視の修正を反映） |
| Cron | `17 * * * *`（7 日経過分の削除） |
| Webhook URL | `https://assistant-garage-test.okapi-community.workers.dev/line/webhook` |
| 秘密値 | `LINE_CHANNEL_SECRET`、`PAIR_CODE` とも未登録（Webhook は全リクエスト 401） |

公開 URL での確認結果（2026-12-24）:

- `POST /line/webhook` に不正署名・署名なし・壊れた署名 → すべて 401
- `GET /line/webhook`、`GET /`、`GET /memory`、`POST /` → すべて 404（公開読み取り不可）
- D1 は `room` / `memory` テーブルがあり、どちらも 0 件

LINE 側（完了済み、MUSE 担当）:

- 公式アカウント「アシさん｜Asista」（Basic ID `@230gpawl`）
- Provider「Garage」（ID `2005999972`）、Channel ID `2013414798`、Messaging API 有効

## MUSE への引き継ぎ

1. okapi が Channel Secret を `npx wrangler secret put LINE_CHANNEL_SECRET` で登録するまで、Webhook の「検証」は 401 で失敗する。登録後に検証する。
2. Webhook URL に `https://assistant-garage-test.okapi-community.workers.dev/line/webhook` を設定し、「Webhook の利用」と「Webhook の再送」をオンにする。
3. グループ・複数人トークへの参加を許可し、あいさつメッセージと自動応答メッセージをオフにする。
4. 送信用のチャネルアクセストークンは今回不要（Bot は発言しない）。
5. テストグループは架空の会話専用にし、参加者に保存内容（7 日保存、送信取消で本文削除）を説明して合意を得る。

## 次の作業

1. okapi: Channel Secret と PAIR_CODE を自分のターミナルで登録する（README「秘密情報の登録」）。
2. MUSE: LINE Developers で Webhook URL を設定・検証する。
3. テストグループで `/asista <コード>` を送り、`room` に 1 件入ることを確認後、`npx wrangler secret delete PAIR_CODE`。
4. 架空のテキスト送信、送信取消、`/asista stop` を実機で確認する（README「管理者だけが確認するコマンド」）。
5. 次にコードを変えて deploy するときは、wrangler 4.177.0 でビルドされる。deploy 後に公開 URL で 401 / 404 を再確認する。

## 残作業・既知の課題

- 実案件投入前に必要なもの: 権限分離、参加者変更時の再同意、削除と障害の監視、実機検証。
- AI 連携、自動返信、TaskGarage 同期、閲覧画面は未着手（指示待ち）。
- テスト終了時は Webhook、Worker、D1 を片付ける。
