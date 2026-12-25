# AGENTS.md — AssistantGarage 開発方針

人間とエージェント（Cursor など）の共通ルール。作業前に [README.md](README.md) と [docs/HANDOFF.md](docs/HANDOFF.md) を読む。

## 開発方針

- 範囲は「LINE テストグループ 1 室のテキストを署名検証して D1 に保存し、7 日で消す」（v0.1）と「承認済みの条件での AI 会話解析と結果の D1 保存」（v0.2.0）。範囲を広げる前に人間に確認する。
- AI 解析の有効化（`AI_ENABLED`、`ai_settings.enabled`、`/asista ai on`）、実 API の呼び出し、予算上限の変更は人間の承認を得てから行う。
- 実装は Cloudflare Workers + D1、依存は `wrangler`（devDependencies に固定）のみ。ランタイム依存を足すときは理由を書いて確認を取る。
- 失敗は安全側に倒す。署名検証できないものは 401、Webhook 以外は 404、DB エラーは 503（成功扱いにしない）。
- 変更したら `npm run check` を通す。挙動を変えたら `tests/` にテストを足す（AI の解析パターンは `tests/fixtures/scenarios.mjs`）。
- テストとデモのデータは架空のものだけ使う。
- 返答、コミットメッセージ、ドキュメントは日本語。
- 特定の Mac の絶対パス（`/Users/...` など）をコード、設定、ドキュメントに書かない。リポジトリ相対パスで書く。
- 作業を区切るときは docs/HANDOFF.md の「現在の状態」と「次の作業」を更新する。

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
- 人間の確認前の push（確認後に行う運用）。

## ブランチ運用

端末: M4 MacBook Air、横浜常設の M1 MacBook Air、iPhone（Cursor Remote Control で M1 などを操作）。

- `main` は常に `npm run check` が通り、そのまま deploy できる状態に保つ。直接コミットは小さなドキュメント修正だけにする。
- 作業はトピックブランチで行う。名前は `feat/<内容>`、`fix/<内容>`、`docs/<内容>`、`chore/<内容>`（例: `feat/line-reply`）。
- 1 つのブランチを同時に 2 台で触らない。端末を移る前に、移る元でコミットして push する（作業途中なら `wip:` を付けたコミットでよい）。
- 作業開始時は必ず `git fetch` → `git switch <branch>` → `git pull --ff-only` で最新にしてから始める。ローカルに未 push のコミットや未コミットの変更が残っていたら、先にどちらが新しいかを確かめる。
- iPhone から Remote Control で作業したときも、終わりに操作先の Mac でコミット・push まで行い、HANDOFF を更新する。
- `main` へは Pull Request でマージする。マージ前に `main` を取り込み（rebase か merge）、`npm run check` を通す。共有済みブランチの履歴は書き換えない。
- Cloudflare への `wrangler deploy` と `d1 migrations apply --remote` は `main` から、1 台だけで行う。実行したら HANDOFF にバージョン ID と日時を残す。
- `wrangler login` は端末ごとに行う。認証情報はリポジトリに入れない。
