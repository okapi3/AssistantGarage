# AssistantGarage v0.1.0 ｜ アシさん（Asista）

LINE のテストグループ 1 室でテキストを受信・保存する試作。架空の会話で試してください。AI 送信・自動返信・TaskGarage 同期・閲覧画面は未実装です。

- 開発方針と禁止事項: [AGENTS.md](AGENTS.md)
- 現在の進捗と次の作業: [docs/HANDOFF.md](docs/HANDOFF.md)

## 構成

| パス | 役割 |
| --- | --- |
| `src/worker.js` | Webhook 受信（`POST /line/webhook` のみ）、署名検証、毎時の清掃 |
| `src/memory.js` | LINE イベントから D1 への SQL 生成、7 日経過分の削除 |
| `migrations/` | D1 のスキーマ |
| `test.mjs` / `demo.mjs` / `local.mjs` | Node 内蔵 SQLite を使う接続なしのテストとデモ |
| `smoke.cjs` | ビルド済み Worker と一時 D1（Miniflare）を使う結合確認 |
| `wrangler.toml` | Worker `assistant-garage-test` と D1 `asista-test` の設定 |

## 環境構築（別の Mac で clone して再現する）

前提: Node.js 22.19 以上（wrangler 4.177.0 の要件）（`.nvmrc` は 24。Node 24.12.0 で確認済み）、npm、Git。

```sh
git clone https://github.com/okapi3/AssistantGarage.git
cd AssistantGarage
nvm use            # nvm を使う場合。fnm / volta / mise でも .nvmrc を読める
npm ci             # package-lock.json どおりに入れる。wrangler も devDependencies に固定済み
npm run check      # テスト、デモ、Wrangler ビルド、smoke をまとめて実行
```

clone 先は任意です。スクリプトとドキュメントは特定の Mac の絶対パスに依存しません。

`npm test` と `npm run demo` はメモリ内 SQLite を使い、終了時に破棄します（Node の `ExperimentalWarning: SQLite` は無視してよい）。`npm run smoke` は `dist/` にビルドしてから一時 D1 で確認し、ローカルポートを一時的に使います。どれも Cloudflare には接続しません。

### Cloudflare を操作する Mac だけ追加で行う

```sh
npx wrangler login     # ブラウザでログイン。認証情報はユーザー設定に保存され、リポジトリには入らない
npx wrangler whoami    # 接続先が okapi3@mac.com のアカウントであることを確認
```

複数アカウントが見える Mac では `.env.example` を `.env` に複製して `CLOUDFLARE_ACCOUNT_ID` で接続先を固定します。`wrangler dev` でローカル実行する場合は `.dev.vars.example` を `.dev.vars` に複製し、ダミー値だけを入れます。

## テスト環境（構築済み）

| 項目 | 値 |
| --- | --- |
| Cloudflare アカウント | okapi3@mac.com の個人アカウント |
| D1 | `asista-test`（APAC、マイグレーション `0001.sql` 適用済み） |
| Worker | `assistant-garage-test`（cron `17 * * * *`） |
| Webhook URL | `https://assistant-garage-test.okapi-community.workers.dev/line/webhook` |

コードを変えたら `npm run check` が通ることを確認してから `npx wrangler deploy` します。マイグレーションを追加したら `npx wrangler d1 migrations apply asista-test --remote` を先に実行します。

## 秘密情報の登録（本人が自分のターミナルで行う）

秘密値は Cursor のエージェントチャット、Slack、Git、報告書に貼らないこと。エージェントに代行させず、自分のターミナルで対話入力します。

```sh
npx wrangler secret put LINE_CHANNEL_SECRET   # LINE Developers のチャネルシークレットを貼り付け
openssl rand -hex 16                          # 使い捨てのペアリングコードを生成して控える
npx wrangler secret put PAIR_CODE             # 上で生成した 32 桁を貼り付け
npx wrangler secret list                      # 名前だけ表示される。値は表示されない
```

`LINE_CHANNEL_SECRET` が未登録の間は、Webhook はすべて 401 を返します（LINE Developers の「検証」も失敗します）。

## LINE との接続手順

1. 専用の LINE 公式アカウントで Messaging API を有効にし、グループ参加を許可、あいさつ・自動応答をオフにします。既存案件のチャネルは転用しません。
2. 上記の手順でチャネルシークレットとペアリングコードを登録します。
3. LINE Developers の Webhook URL に上記の URL を設定し、検証後に Webhook と再送を有効化します。送信用トークンは不要です。
4. 参加者に保存内容を説明して合意を得てから、テストグループへ招待します。グループで「/asista コード」（半角空白の後に 32 桁）を送ります。最初に一致した一室に固定され、以降のテキストが保存されます。Bot は発言しません。コードは送信から 5 分以内のみ有効です。
5. 登録を確認したら `npx wrangler secret delete PAIR_CODE` でコードを無効化します。
6. 送信取消後に本文が消えることを確認します。「/asista stop」を送るか Bot を退出させると新規保存が停止します。停止後は再開できません。
7. テスト終了時は Webhook・Worker・テスト DB を片付けます。

## 管理者だけが確認するコマンド

```sh
npx wrangler d1 execute asista-test --remote --command "SELECT started, stopped FROM room"
npx wrangler d1 execute asista-test --remote --command "SELECT datetime(sent/1000,'unixepoch','+9 hours') AS jst, sender, body FROM memory WHERE withdrawn=0 ORDER BY sent DESC LIMIT 20"
```

出力には会話と ID が含まれるため共有しないこと。公開読み取り API はありません（`POST /line/webhook` 以外は 404）。

## 保存範囲と制約

- room はグループ ID、開始・停止時刻を保持。memory はメッセージ ID・発言時刻・送信者 ID（取得時）・原文を保持。毎時 17 分の清掃で 7 日経過分を削除。グループ設定は DB に残ります。
- 取消イベントを受けると送信者と本文を消し、再配信対策用の ID と時刻は保持します。停止は既存ログを消しません。参加前の履歴、個人トーク、画像等は取り込みません。
- 署名検証後に処理。再配信はグループ ID とメッセージ ID で重複排除。開始・停止イベントの遅延や欠落により保存漏れ・停止反映の遅れがあり得ます。実案件投入前に権限分離、参加者変更時の再同意、削除と障害監視、実機検証が必要です。

## 複数端末での開発

M4 MacBook Air、横浜常設の M1 MacBook Air、iPhone からの Cursor Remote Control で開発します。ブランチ運用は [AGENTS.md の「ブランチ運用」](AGENTS.md#ブランチ運用) に従い、作業の終わりに [docs/HANDOFF.md](docs/HANDOFF.md) を更新して push します。
