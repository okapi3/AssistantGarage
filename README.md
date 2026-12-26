# AssistantGarage v0.4.0 ｜ アシさん（Asista）

LINE のテストグループ 1 室でテキストを受信・保存する試作。v0.1.1 で保存の一時停止・再開、v0.2.0 で AI 会話解析の基盤（要約・タスク・ボール・事実の抽出）、v0.3.0 で解析結果のモデル（事実の版管理、依頼とタスクの分離、条件付きの約束）を追加し、v0.3.1 で実 API 検証で見つかったタスクの重複と完了扱いの不具合を直し、v0.3.2 で緊急停止を強化してテストグループ限定で AI 解析を有効にしました。AI 解析はグループごとに既定で無効で、管理者の `/asista ai on` で有効になります。v0.4.0 で LINE ログイン付きの閲覧画面を追加しました。自動返信・通知・Bot の発言・TaskGarage 同期は未実装です。

- 開発方針と禁止事項: [AGENTS.md](AGENTS.md)
- 現在の進捗と次の作業: [docs/HANDOFF.md](docs/HANDOFF.md)

## 構成

| パス | 役割 |
| --- | --- |
| `src/worker.js` | 入口。`POST /line/webhook` と `/admin`（要ログイン）。それ以外は 404。Cron（5 分ごと）で清掃と解析 |
| `src/channels/line/` | LINE 固有の処理。`webhook.js` 署名検証、`events.js` イベントから D1 への SQL 生成・停止再開・取消 |
| `src/core/admin.js` | 管理者判定（現在は秘密値 `ADMIN_USER_IDS` と照合） |
| `src/core/scheduler.js` | 解析の起動条件、ロック、再試行、予算予約、結果の一括確定 |
| `src/core/privacy.js` / `prompt.js` | マスキングと送信者の仮名化、外部 AI への入力組み立て（ID は含めない） |
| `src/core/validate.js` / `views.js` | AI 出力の検証・正規化、利用者ごとの立場への変換 |
| `src/core/retention.js` | 保持期間の削除 |
| `src/ai/` | AI プロバイダーの差し替え口（`provider.js`）と OpenAI 実装（`openai.js`） |
| `src/budget/budget.js` | 価格表からの料金計算、月・日の予算の予約と精算 |
| `migrations/` | D1 のスキーマ（`0001` 基本、`0002` 停止・再開、`0003` AI 解析、`0004`〜`0006` 解析モデル、`0007` ログインと権限） |
| `tests/` / `demo.mjs` / `local.mjs` | Node 内蔵 SQLite を使う接続なしのテスト（架空シナリオ 69 件を含む）とデモ |
| `smoke.cjs` | ビルド済み Worker と一時 D1（Miniflare）を使う結合確認 |
| `src/admin/` / `dashboard/` | 管理ダッシュボード。本番は LINE ログイン後、本人が参加する会話だけを返す。デモは `dashboard/wrangler.toml` のまま独立（D1 なし）。`dashboard/wrangler.toml` で `wrangler deploy` はしない。詳細は [docs/design/v0.4-auth.md](docs/design/v0.4-auth.md) |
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
| D1 | `asista-test`（APAC、マイグレーション `0001.sql`〜`0006.sql` 適用済み。`0007` は準備済みで未適用） |
| Worker | `assistant-garage-test`（cron `*/5 * * * *`、2026-12-26 からテストグループ限定で `AI_ENABLED="true"`。グループごとの有効化は管理者の `/asista ai on`） |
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

### 管理者 ID の登録（`/asista start` で再開できる人）

`ADMIN_USER_IDS` が未登録の間は、誰も保存を再開できません（停止は全員が可能）。

1. 管理者本人の LINE ユーザー ID（`U` で始まる 33 文字）を調べます。
   - LINE Developers コンソールでチャネル「アシさん｜Asista」の「チャネル基本設定」を開き、下部の「あなたのユーザーID」を使います。Provider「Garage」内の ID なので、Bot が受け取る ID と一致します。
   - コンソールのメンバーでない人は、テストグループで本人に 1 件発言してもらい、管理者が自分のターミナルで `npx wrangler d1 execute asista-test --remote --command "SELECT DISTINCT sender FROM memory WHERE sender IS NOT NULL"` を実行して照合します。出力は共有しないこと。
2. 自分のターミナルで登録します。複数人はカンマ区切りで 1 つの値にします（再登録すると値全体が置き換わります）。

```sh
npx wrangler secret put ADMIN_USER_IDS   # 例の形式: Uxxxxxxxx...,Uyyyyyyyy...
npx wrangler secret list                 # ADMIN_USER_IDS が表示されれば登録済み（値は表示されない）
```

管理者を外すときは、残す ID だけで登録し直します。全員外すときは `npx wrangler secret delete ADMIN_USER_IDS` を実行します。

### LINE ログイン（管理画面）

LINE Login チャネルは Messaging API とは別に、同じ Provider「Garage」へ作ります。手順と Callback URL は [docs/design/v0.4-auth.md](docs/design/v0.4-auth.md) を見てください。チャネルは Developing のままにします。Channel ID は `wrangler.toml` の `LINE_LOGIN_CHANNEL_ID`、Channel Secret は `LINE_LOGIN_CHANNEL_SECRET` です。既存の `LINE_CHANNEL_SECRET` は上書きしません。

```sh
npx wrangler secret put LINE_LOGIN_CHANNEL_SECRET
```

ログインできるのは `ADMIN_USER_IDS` に入っている LINE ユーザーだけです。ログインしただけでは、参加していないグループは見えません。

## LINE との接続手順

1. 専用の LINE 公式アカウントで Messaging API を有効にし、グループ参加を許可、あいさつ・自動応答をオフにします。既存案件のチャネルは転用しません。
2. 上記の手順でチャネルシークレットとペアリングコードを登録します。
3. LINE Developers の Webhook URL に上記の URL を設定し、検証後に Webhook と再送を有効化します。送信用トークンは不要です。
4. 参加者に保存内容を説明して合意を得てから、テストグループへ招待します。グループで「/asista コード」（半角空白の後に 32 桁）を送ります。最初に一致した一室に固定され、以降のテキストが保存されます。Bot は発言しません。コードは送信から 5 分以内のみ有効です。
5. 登録を確認したら `npx wrangler secret delete PAIR_CODE` でコードを無効化します。
6. 送信取消後に本文が消えることを確認します。
7. テスト終了時は Webhook・Worker・テスト DB を片付けます。

## グループでの操作

| 送信内容 | できる人 | 動作 |
| --- | --- | --- |
| `/asista stop` | 参加者全員 | 保存を一時停止。停止中の発言は保存しない |
| `/asista start` | `ADMIN_USER_IDS` に登録された管理者のみ | 保存を再開。管理者以外が送っても何も起きない |
| `/asista ai off` | 参加者全員 | このグループの AI 解析を止める（緊急停止）。未解析の発言・再試行待ちの解析も外部 AI に送らず、解析中の結果は保存しない。再開しても停止前後の発言はさかのぼらない |
| `/asista ai on` | 管理者のみ | このグループの AI 解析を有効にする。以降の発言だけが対象（過去分はさかのぼらない） |
| Bot を退出させる | — | 恒久停止。再開もペアリングのやり直しもできない |

- 停止と再開は何度でもできます。制御コマンド自体は保存しません。Bot は何も発言しないため、反映は管理者が D1 で確認します。
- 停止中でも、過去の発言の送信取消は反映されます（本文と送信者 ID を消す）。
- 判定は届いた順ではなく LINE の発言時刻で行います。停止が遅れて届いた場合は、その停止期間に先に保存された発言を取り除きます。同時刻の停止と再開は停止を優先します。

## AI 会話解析（v0.2.0、グループごとに既定で無効）

5 分ごとの Cron が、AI が有効なグループの未解析発言を調べ、「最後の発言から 5 分静か」「30 件たまった」「最初の未解析発言から 30 分」のいずれかで 1 回解析します。結果（要約、タスク、ボール、日程などの事実）は根拠の発言とともに D1 に保存し、LINE には何も送りません。

外部 AI を呼ぶのは次のすべてを満たすときだけです。

1. `wrangler.toml` の `AI_ENABLED` が `"true"`（テスト環境では 2026-12-26 から `"true"`）
2. D1 の `ai_settings` の `enabled` が `'1'`（既定は `'0'`）
3. グループの `conversations.ai_enabled` が 1（新しいグループも既定は 0。管理者の `/asista ai on` で有効）
4. 秘密値 `OPENAI_API_KEY` と `ID_HASH_KEY` が登録済み、かつ今月・今日の予算に残りがある

### 解析結果のモデル（v0.3.0）

- 事実の版管理: 日程・期限・金額・場所は対象（`fact_subjects`）ごとに版を残します。「〜に変更できますか？」のような提案は現在値を変えず、確定した変更だけが前の版を置き換えます（`facts.state`、`superseded_by`）。確定の発言が取消されたら前の値に戻します。
- 依頼とタスクの分離: 相手がまだ応じていない依頼はタスクにせず、返答待ちの依頼（`requests`）として保存し、依頼された人に返答のボールを導きます（`balls.origin='derived'`）。了承されたらタスクになり、タスクは段階（`tasks.stage`: 引き受け済み → 着手 → 作業済み → 確認待ち → 完了）を前にだけ進めます。作業済み・確認待ち・承認でタスクは完了扱い（`status=done`）になり、確認待ちのタスクは依頼者に返答のボールを導きます。同じ発言でタスクとして引き受けられた依頼は、依頼としては記録しません（v0.3.1）。
- 条件付きの約束: 約束の強さ（`tasks.strength`: firm / conditional / tentative）と実行の条件（`tasks.trigger_text`、例: 資料が届いたら）を保存します。条件が分かる条件付きの約束は、期限が無いことだけでは要確認にしません。社交辞令と判定したものはタスクにしません。

### 外部 AI に送るもの・送らないもの

- 送る: 解析対象の発言本文（マスキング済み、1 件 500 文字まで）、発言時刻（日本時間）、仮名（P1, P2 …）、直前の解析済み発言（最大 10 件）、前回の要約、未完了タスク、返答待ちの依頼、版管理中の事実（現在値と提案中の値）。
- 送らない: LINE のユーザー ID・グループ ID・メッセージ ID、AI 無効中・停止中・v0.2.0 以前の発言、取消済みの発言。
- 仮名は送信者 ID の HMAC（鍵 `ID_HASH_KEY`）で対応付け、D1 にはハッシュだけを保存します。
- OpenAI には `store: false` で送り、応答は Structured Outputs（strict）で受けてからコード側で再検証します。
- マスキング対象: URL、メールアドレス、カード番号らしき 13〜16 桁、12 桁の番号、電話番号、郵便番号、口座番号。氏名・住所・社名・自由記述の個人情報は検出できないため、実案件の会話は送らないでください。

### 秘密値の登録（AI を有効にする承認が出てから、本人が行う）

```sh
openssl rand -hex 32                         # 仮名化用の鍵を生成して控える（一度決めたら変えない）
npx wrangler secret put ID_HASH_KEY          # 上で生成した値を貼り付け
npx wrangler secret put OPENAI_API_KEY       # OpenAI のプロジェクト API キーを貼り付け
```

OpenAI 側でもプロジェクトの月額上限を設定しておきます。

### 料金と予算

- 料金は D1 の `ai_prices`（USD / 100 万トークン）から計算します。初期値は `gpt-6-luna`（入力 0.10、キャッシュ済み入力 0.01、キャッシュ書き込み 0.125、出力 0.50）。価格が変わったら新しい `effective_from` の行を追加します。
- 呼び出し前に想定最大額を月・日の予算から予約し、呼び出し後に実額で精算します。上限は `ai_settings` の `monthly_limit_usd`（既定 3）と `daily_limit_usd`（既定 0.2）。超えそうなときは呼ばずに待ちます。
- 失敗時の再試行は 5 分・15 分・60 分後の最大 3 回。タイムアウトなど課金量が不明なときは予約額を使ったものとして記録します。

```sh
npx wrangler d1 execute asista-test --remote --command "SELECT period, limit_usd, spent_usd, reserved_usd FROM ai_budget ORDER BY period DESC LIMIT 4"
npx wrangler d1 execute asista-test --remote --command "SELECT status, count(*) AS n, sum(cost_usd) AS usd, sum(input_tokens) AS input, sum(output_tokens) AS output FROM ai_usage GROUP BY status"
npx wrangler d1 execute asista-test --remote --command "SELECT status, error_code, count(*) AS n FROM analysis_jobs GROUP BY status, error_code"
```

全体を止めるときは `npx wrangler d1 execute asista-test --remote --command "UPDATE ai_settings SET value='0' WHERE key='enabled'"` を実行します（すぐ効き、再試行待ちの解析も次の Cron で取り消す）。恒久的に止めるときは `wrangler.toml` の `AI_ENABLED` を `"false"` にして deploy します。

### 保持期間

| データ | 期間 |
| --- | --- |
| 発言（memory） | 7 日 |
| 要約 | 置き換え後 30 日（最新の 1 件は残す） |
| タスク・事実・ボール | 有効なものは最終更新から 90 日、完了・取消・無効は 30 日 |
| 解析ジョブ | 30 日 |
| 使用量（ai_usage） | 約 400 日（月次の集計用） |

根拠の発言が取り消されると、その発言を根拠にした結果は無効になり、同じ結果の他の根拠の発言は再解析に回ります。

## 管理者だけが確認するコマンド

```sh
npx wrangler d1 execute asista-test --remote --command "SELECT started, stopped FROM room"
npx wrangler d1 execute asista-test --remote --command "SELECT datetime(at/1000,'unixepoch','+9 hours') AS jst, action FROM control ORDER BY at DESC LIMIT 5"
npx wrangler d1 execute asista-test --remote --command "SELECT datetime(sent/1000,'unixepoch','+9 hours') AS jst, sender, body FROM memory WHERE withdrawn=0 ORDER BY sent DESC LIMIT 20"
```

出力には会話と ID が含まれるため共有しないこと。管理 API は LINE ログインと会話への参加が無いと 401 または空の一覧になります。Webhook 以外の未定義パスは 404 です。

## 保存範囲と制約

- room はグループ ID、開始・停止時刻を保持。memory はメッセージ ID・発言時刻・送信者 ID（取得時）・原文・解析状態を保持。5 分ごとの清掃で 7 日経過分を削除。グループ設定は DB に残ります。
- control は停止・再開コマンドのメッセージ ID・発言時刻・種別だけを保持し、送信者 ID は保持しません。7 日経過分を削除しますが、現在の状態を保つためグループごとに期限前の最新 1 件は残します。
- 取消イベントを受けると送信者と本文を消し、再配信対策用の ID と時刻は保持します。停止はそれより前の発言を消しません。参加前の履歴、個人トーク、画像等は取り込みません。
- 署名検証後に処理。再配信はグループ ID とメッセージ ID で重複排除。開始・停止イベントの遅延や欠落により保存漏れ・停止反映の遅れがあり得ます。特に再開より後の発言が再開コマンドより先に届いた場合、その発言は保存されず後から復元できません（停止中に保存してしまうより安全な側に倒しています）。実案件投入前に権限分離、参加者変更時の再同意、削除と障害監視、実機検証が必要です。

## 複数端末での開発

M4 MacBook Air、横浜常設の M1 MacBook Air、iPhone からの Cursor Remote Control で開発します。ブランチ運用は [AGENTS.md の「ブランチ運用」](AGENTS.md#ブランチ運用) に従い、作業の終わりに [docs/HANDOFF.md](docs/HANDOFF.md) を更新して push します。
