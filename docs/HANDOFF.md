# HANDOFF — AssistantGarage

作業を区切るたびに更新する。秘密値は書かない。

最終更新: 2026-12-25（M4 MacBook Air）

## 現在の状態

- v0.1.1（保存の一時停止・再開）を [PR #1](https://github.com/okapi3/AssistantGarage/pull/1) で main にマージし、テスト環境へデプロイ済み。
- `npm run check`（テスト 14 件、デモ、Wrangler ビルド、smoke）が main で通る。wrangler 4.177.0、`npm audit` 0 件。
- Cloudflare テスト環境は okapi3@mac.com の個人アカウント。

| 項目 | 値 |
| --- | --- |
| D1 | `asista-test`（ID `ebe7acee-ecea-4423-9a77-4a501380ef9a`、APAC）。`0001.sql`・`0002.sql` 適用済み |
| Worker | `assistant-garage-test`、現行バージョン ID `5b6e83f1-71dd-40fd-8c7b-79253f8a7d8a`（2026-12-24 23:59 頃、main の v0.1.1） |
| Cron | `17 * * * *`（7 日経過分の削除） |
| Webhook URL | `https://assistant-garage-test.okapi-community.workers.dev/line/webhook` |
| 秘密値（名前のみ） | `LINE_CHANNEL_SECRET` 登録済み。`PAIR_CODE` 削除済み。`ADMIN_USER_IDS` 未登録（再開できる人がいない状態） |

実機検証済み（v0.1.0、2026-12-24）:

- ペアリング成功（room 1 件）
- テキスト 5 件中 5 件保存、重複 0 件
- 送信取消で本文と送信者 ID が消える

v0.1.1 デプロイ時の確認（2026-12-24）:

- マイグレーション前のバックアップ:
  - D1 Time Travel の復元ポイント `00000002-00000000-0000514b-cc3ba40c116e840306344312e612e499`（無料プランでは 7 日以内なら `npx wrangler d1 time-travel restore asista-test --bookmark=<上の値>` で戻せる）
  - SQL エクスポートを作業した Mac の `backups/`（Git 管理外、権限 600）に保存。会話データを含むので共有しない。v0.1.1 の実機確認が済んだら削除する
- マイグレーション後も既存データは不変（room 1 件・停止なし、memory 5 件・有効 4 件、control 0 件）
- 公開 URL: 不正署名・署名なし → 401、`GET /line/webhook`・`GET /`・`GET /control` → 404

LINE 側（MUSE 担当、設定済み）:

- 公式アカウント「アシさん｜Asista」（Basic ID `@230gpawl`）
- Provider「Garage」（ID `2005999972`）、Channel ID `2013414798`、Messaging API 有効

## v0.1.1 の設計メモ

- 管理者判定は `src/admin.js` の `isAdmin(env, gid, userId)`。今は秘密値 `ADMIN_USER_IDS`（カンマ区切り）と完全一致で照合し、未設定・送信者 ID なしは管理者ではない。複数グループ・D1 管理へ移すときはこの関数の中身だけ差し替える（非同期で gid を受け取る形にしてある）。
- `control` テーブルに停止・再開を記録し、発言時刻以前の最新の制御で保存可否を決める（同時刻は停止優先）。遅れて届いた停止は、停止期間に保存済みの発言を除去する。
- 退出（leave）は従来どおり恒久停止。`/asista stop` は恒久停止から一時停止に変わった。

## 次の作業

1. okapi: 自分のターミナルで `ADMIN_USER_IDS` を登録する（README「管理者 ID の登録」）。
2. 実機確認（架空の会話で）:
   - 参加者が `/asista stop` → 停止中の発言が保存されない
   - 管理者以外の `/asista start` では再開しない
   - 管理者の `/asista start` → 再開後の発言が保存される
   - 停止中に過去の発言を送信取消 → 本文と送信者 ID が消える
   - 確認は README「管理者だけが確認するコマンド」の集計で行う
3. 確認が済んだら `backups/` のエクスポートを削除する。

## 残作業・既知の課題

- 再開より後の発言が再開コマンドより先に届くと保存されない（安全側の仕様。README に記載）。
- 実案件投入前に必要なもの: 権限分離、参加者変更時の再同意、削除と障害の監視、実機検証。
- AI 連携、自動返信、TaskGarage 同期、閲覧画面は未着手（指示待ち）。
- テスト終了時は Webhook、Worker、D1 を片付ける。
