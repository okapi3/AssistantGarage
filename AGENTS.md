# AGENTS.md — AssistantGarage 開発方針

人間とエージェント（Cursor など）の共通ルール。作業前に [README.md](README.md) と [docs/HANDOFF.md](docs/HANDOFF.md) を読む。

## 開発方針

- 範囲は「LINE テストグループ 1 室のテキストを署名検証して D1 に保存し、7 日で消す」（v0.1）と「承認済みの条件での AI 会話解析と結果の D1 保存」（v0.2.0 以降）。範囲を広げる重要な仕様変更は、下の「承認ルール」に従って人間に確認する。
- 実装は Cloudflare Workers + D1、依存は `wrangler`（devDependencies に固定）のみ。ランタイム依存を足すときは理由を書いて確認を取る。
- 失敗は安全側に倒す。署名検証できないものは 401、Webhook 以外は 404、DB エラーは 503（成功扱いにしない）。
- 変更したら `npm run check` を通す。挙動を変えたら `tests/` にテストを足す（AI の解析パターンは `tests/fixtures/scenarios.mjs`）。
- テストとデモのデータは架空のものだけ使う。
- 返答、コミットメッセージ、ドキュメントは日本語。
- 特定の Mac の絶対パス（`/Users/...` など）をコード、設定、ドキュメントに書かない。リポジトリ相対パスで書く。
- 作業を区切るときは docs/HANDOFF.md の「現在の状態」と「次の作業」を更新する。

## 承認ルール

### 都度の承認は不要（自律的に最後まで進める）

- 開発ブランチの作成
- 実装、修正、リファクタリング
- テスト、静的解析
- コミット、push、PR の作成
- 全テスト（`npm run check`）成功後の `main` へのマージ
- `assistant-garage-test` へのデプロイ
- バックアップ取得後の非破壊的な DB マイグレーション（列・テーブル・索引の追加など、既存の行を変えないもの。適用前に D1 Time Travel の復元ポイントを控える）
- ドキュメント、HANDOFF の更新
- 架空データだけを使う実 API 検証（月額合計 $1 以内。`eval/.local/ledger.json` で月ごとに集計する）
- 軽微な不具合の修正と再検証

### 明示的な承認が必要

- 実際の会話データを外部 AI へ送ること
- AI 解析の有効化（`AI_ENABLED`、`ai_settings.enabled`、`/asista ai on`）
- LINE への実際のメッセージ送信
- 実業務グループへの導入
- 破壊的な DB 変更、既存データの削除
- 有料サービスの新規契約
- 月額の検証予算（$1）の超過
- 新しい外部サービスとの接続
- テスト環境（`assistant-garage-test` / `asista-test`）以外へのデプロイ
- 重要な仕様変更

### 進め方

- 承認不要の範囲は、途中の細かい確認を省いて最後まで進める。
- 判断が必要な事項はできるだけまとめて質問し、推奨案とその理由を添える。
- 完了時は、実装内容、テスト結果、費用、デプロイ状況、残課題をまとめて報告する。

## 禁止事項

- 秘密値（LINE Channel Secret、PAIR_CODE、ID_HASH_KEY、OpenAI などの API キー・トークン、Cloudflare の認証情報）を Git、ログ、チャット、報告書、HANDOFF に書くこと。秘密値の登録は人間が自分のターミナルで `wrangler secret put` する。エージェントは代行しない。
- `.env` / `.dev.vars` のコミット。見本は `.env.example` / `.dev.vars.example` に、値を入れずに置く。
- 実際の LINE 会話データ（本番 D1 の中身を含む）をテスト、ログ、Git、報告に使うこと。
- KISEKI LABO、SSU、既存 Garage シリーズ（marketing-garage、party-garage、community-garage など）の Cloudflare リソースの変更・削除。
- 同名リソースの上書き。新しいリソースを作る前に `wrangler d1 list` などで重複を確認する。
- Cloudflare の接続先が不明なまま操作すること。`npx wrangler whoami` で okapi3@mac.com のアカウントであることを確かめる。
- 有料プランへの変更、有料機能の有効化。
- 実際の LINE 会話（D1 に保存された会話を含む）を開発・検証のために外部 AI へ送ること。実 API の検証は架空データだけで行う。
- LINE のユーザー ID・グループ ID・メッセージ ID を外部 AI に送ること。会話本文・個人情報・API キーをログに出すこと。
- AI の自動返信（Bot の発言）、能動通知、TaskGarage への実登録、管理画面の実装。次の段階で指示があるまで行わない。
- 利用できないモデルの代わりに高額なモデルへ勝手に切り替えること。
- LINE 公式アカウント・LINE Developers の設定変更（MUSE の担当）。
- `main` への force push、`git init` の再実行、remote の変更。

## ブランチ運用

端末: M4 MacBook Air、横浜常設の M1 MacBook Air、iPhone（Cursor Remote Control で M1 などを操作）。

- `main` は常に `npm run check` が通り、そのまま deploy できる状態に保つ。直接コミットは小さなドキュメント修正だけにする。
- 作業はトピックブランチで行う。名前は `feat/<内容>`、`fix/<内容>`、`docs/<内容>`、`chore/<内容>`（例: `feat/line-reply`）。
- 1 つのブランチを同時に 2 台で触らない。端末を移る前に、移る元でコミットして push する（作業途中なら `wip:` を付けたコミットでよい）。
- 作業開始時は必ず `git fetch` → `git switch <branch>` → `git pull --ff-only` で最新にしてから始める。ローカルに未 push のコミットや未コミットの変更が残っていたら、先にどちらが新しいかを確かめる。
- iPhone から Remote Control で作業したときも、終わりに操作先の Mac でコミット・push まで行い、HANDOFF を更新する。
- `main` へは Pull Request でマージする。マージ前に `main` を取り込み（rebase か merge）、`npm run check` を通す。共有済みブランチの履歴は書き換えない。
- Cloudflare への `wrangler deploy` と `d1 migrations apply --remote` は `main` から、1 台だけで行う。移行の前に復元ポイントを控え、実行したら HANDOFF にバージョン ID・復元ポイント・日時を残す。
- `wrangler login` は端末ごとに行う。認証情報はリポジトリに入れない。
