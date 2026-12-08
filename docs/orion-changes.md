# Orion 対応 fork の変更点

対象は `main`（上流 v3.40.9、`0fe0fc0`）から `orion`（`576d7a6`）までの 9 コミットで、13 ファイル（1,208 行追加・19 行削除）が変わった。時刻はすべて UTC。

## 要約

- iPhone / iPad 版 Orion Browser に入れる ZIP を `-b orion` で作れるようにした。タグを push すると GitHub Actions が ZIP をリリースに添付する。
- Orion で起きていた 4 つの不具合を直した（ポップアップのはみ出し、ニコニコ検索が 0 件、storage のリスナー解除エラー、Prime Video で自動検索しない）。サイドパネル API が無いことで起きるエラーも、起きる前に防いだ。
- 実機では、ニコニコ検索と、Prime Video の 2 作品でのコメント表示まで確かめた。ただしこれは組み直す前のビルドでの確認。今のコードは Orion での動作が組み直す前と同じになるように作ったが、実機ではまだ試していない。
- Chrome / Firefox の Prime Video は上流と同じ動作のまま。違いは、作品情報（catalog）が無い応答を保存しないことだけ。Orion 用の処理はビルドの段階で Chrome / Firefox の ZIP から消える。マニフェストは上流とバイト単位で同じ。

## 1. できるようになったこと

| 操作 | できるようになったこと | 実機での確認 |
|---|---|---|
| Orion に入れる | Orion 用の ZIP（`ncoverlay-<版>-orion.zip`）を作れる。サイドパネルは含まない | 診断ビルドを実機に入れて動かした |
| ポップアップを開く | 画面の大きさに合わせて伸び縮みする。動画を認識していれば 2 列、していなければ 1 列 | 12/08 00:54 にはみ出しが解消したことを確認 |
| ニコニコを検索する | キーワード検索と動画 ID 検索が結果を返す。コメント取得も同じ修正で通る | 12/07 18:30 に「らき☆すた 1話」が出た。12/08 01:43 の診断で通信 13 件がすべて HTTP 200 |
| Prime Video を再生する | 画面にタイトル要素が無くても作品と話数を特定し、自動検索からコメント表示まで進む | 組み直す前のビルドで、12/08 00:54 に 2 作品で確認。01:43 に「アオのハコ 第2期 第27話 憧れ / duration: 1486」を取得 |
| Orion 版をリリースする | `v<版>-orion.<連番>` のタグを push すると、ZIP を作って GitHub Release（プレリリース）に添付する | 未実行 |

次のことはまだ確かめていない。

- 組み直した後のビルド（`576d7a6`）での実機の動作
- Prime Video で次話へ切り替わる場合と、広告を挟む場合
- iPad 実機
- dアニメストア、ニコニコ動画、DMM TV での動作
- GitHub Actions でのリリース

## 2. 変わったもの・増えたもの

### コミット一覧

| コミット | 内容 | Chrome / Firefox への影響 |
|---|---|---|
| `fb94fff` | 調査メモ `docs/orion-notes.md` を追加 | なし（文書のみ） |
| `c5199d7` | ビルド対象 `orion` と `webext.isOrion` を追加。サイドパネルを Orion ビルドから外す | なし |
| `f3971a1` | `sidePanel` を呼ぶ前に API があるかを確かめる | API があれば動作は同じ |
| `76233a9` | ポップアップの大きさを親に合わせる | なし（Orion のみ） |
| `17bb51b` | background の `fetch` に渡す引数を直す | なし（Orion の background のみ） |
| `de61ff8` | storage の購読解除が失敗してもコールバックを止める | 正常に解除できる環境では動作は同じ |
| `04053a7` | Prime Video で catalog が無い応答を保存しない | あり（全ビルド、5 章を参照） |
| `c8242df` | Prime Video でタイトル要素が無いときの代わりの経路を Orion だけに追加 | なし（Orion のみ） |
| `576d7a6` | リリースワークフロー `release-orion.yml` を追加 | なし（fork 専用） |

組み直す前の履歴（`6ec7271` まで）は、ローカルのブランチ `orion-backup-6ec7271` に残している。

### 変更ファイル

- ビルドの設定: `package.json`、`wxt.config.ts`、`src/entrypoints/sidepanel/index.html`
- Orion だけで分岐する所: `src/utils/webext.ts`、`src/entrypoints/popup/App.tsx`
- サイドパネル API の存在確認: `src/entrypoints/background/index.ts`、`src/entrypoints/popup/MainTabs/QuickPanel/index.tsx`、`SidePanelButton.tsx`
- 全ビルド共通の変更: `src/utils/storage/extension.ts`
- Prime Video: `src/entrypoints/page-primeVideo.content/index.ts`（上流との差は +22/−2 行）、`src/entrypoints/page-primeVideo.content/fallback.ts`（新規、811 行）
- fork 専用: `docs/orion-notes.md`、`.github/workflows/release-orion.yml`、この文書

`vod-primeVideo.content` と `README.md` は上流から変えていない。

### ビルド対象 `-b orion`

- `bun run dev:orion`、`bun run build:orion`、`bun run zip:orion` が WXT に `-b orion` を渡す。出力先は `dist/orion-mv3/`。
- `wxt.config.ts` の `case 'orion'` は空で、共通の Manifest V3 の設定をそのまま使う。Chrome 用の `sidePanel` 権限と最低バージョン 116、Firefox 用の Gecko 設定は付かない。
- 一括の `bun run build` と `bun run zip` は `build:*` / `zip:*` を順に実行するので、Orion も対象に加わった。

### Orion かどうかの判定

- 判定はどれも `import.meta.env.BROWSER === 'orion'` で、ビルドしたときに決まる定数。実行時にブラウザを判別する仕組み（UA の判定など）ではない。Chrome / Firefox のビルドでは、Orion 用の分岐はビルドの段階で消える。
- `webext.isOrion` を使うのは、ポップアップの寸法（`App.tsx`）と background の `fetch` の包み直し（`webext.ts`）の 2 か所。
- Prime Video のページ側（`page-primeVideo.content/index.ts`）は `webext` を読み込むと副作用があるので、`import.meta.env.BROWSER` を直接見る。

### fork 専用のファイル

- `docs/orion-notes.md`: 着手前の調査メモ（229 行）。上流 v3.40.9 時点の記述なので、ポップアップの固定サイズなど、後のコミットで直した項目もそのまま残っている。
- `.github/workflows/release-orion.yml`: 次の節で説明する。
- この文書（`docs/orion-changes.md`）。

### `release-orion.yml` とリリースの手順

- `v*-orion.*` に合うタグを push したときだけ動く。手動実行はできない。
- 最初にタグを確かめる。形式が `v<版>-orion.<連番>`（連番は 1 から、先頭に 0 を付けない）で、`<版>` が `package.json` の `version` と同じでなければ失敗する。
- 次に `bun install --frozen-lockfile`、`bun run pre`、`bun run zip:orion` を実行する。`dist/*-orion.zip` が無ければ失敗する。
- 最後に `gh release create --verify-tag --prerelease` で、タグと同じ名前のプレリリースを作り、ZIP を添付する。
- 版番号の更新とストアへの提出はしない。既存の `release.yml` は手動実行だけで動くので、タグの push で一緒に動くことはない。
- fork の Settings → Actions でワークフローを有効にしておく必要がある。

リリースするときは、`orion` を push したあとでタグを 1 つずつ push する。GitHub は一度に 4 つ以上のタグを push するとワークフローを起動しないので、`git push --tags` は使わない。

```bash
git push origin orion
git tag v3.40.9-orion.1 orion
git push origin v3.40.9-orion.1
```

同じ版で作り直すときは連番を上げる（`v3.40.9-orion.2`）。上流を取り込んで版が変わったら、連番は 1 に戻す。

```mermaid
flowchart TD
    Src["orion ブランチ"] --> Local["手元で bun run zip:orion"]
    Src --> Tag["タグ v版-orion.連番 を push"]
    Local --> Zip["dist/ncoverlay-版-orion.zip"]
    Tag --> Check{"タグの形式は正しいか<br>版は package.json と同じか"}
    Check -->|いいえ| Fail["失敗で終わる"]
    Check -->|はい| Prep["bun install と bun run pre"]
    Prep --> Build["bun run zip:orion"]
    Build --> Has{"ZIP はあるか"}
    Has -->|いいえ| Fail
    Has -->|はい| Rel["gh release create<br>プレリリースに ZIP を添付"]
    Zip --> Orion["Orion の拡張メニューから ZIP を読み込む"]
    Rel --> Orion
```

## 3. 何が問題だったか

Orion iOS では拡張のログ（`logger` の出力や `fetch` の記録）が見えない。そこで、値を storage に保存する一時的な診断ビルドを実機に入れ、ポップアップからコピーして持ち帰る方法で原因を確かめた。診断用のコードはコミットしていないので、git の履歴には残っていない。

### 3.1 サイドパネル API が無い（予防）

- 症状: 実機で起きる前に塞いだので、利用者には見えていない。
- 原因 1: Orion iOS には Chrome の画面横に出る「サイドパネル」の仕組みが無い（Kagi の API 対応表で `sidePanel` は未登録）。そのため `webext.sidePanel` は `undefined` になる。
- 原因 2: 上流は存在を確かめずに `webext.sidePanel.setOptions(...)` などを呼ぶ。background の起動時に呼ぶ箇所もあり、そこで例外になると後ろの初期化が走らない（実機では観測していない）。
- 原因 3: WXT は `sidepanel/` エントリを見つけると、マニフェストに `side_panel` と `sidePanel` 権限を自動で足す。設定から権限を外すだけでは消えない。`build:orion` の出力を見て確かめた。

### 3.2 ポップアップが画面からはみ出す

- 症状: iPad 版 Orion でポップアップを開くと、画面の外にはみ出した部分を操作できない。
- 原因: 上流のポップアップは大きさが固定（動画を認識しているときは約 800×585px、していないときは高さ 508px）。デスクトップでは中身に合わせて窓が広がるが、Orion では窓の大きさをブラウザが決めるので、はみ出た部分に届かない。

### 3.3 ニコニコ検索が常に 0 件になる

- 症状: キーワード検索をすると、読み込み表示がすぐ終わって 0 件になる。エラーも出ない。
- 原因: Orion iOS の background では `fetch` に `URL` オブジェクトを渡すと `TypeError: Load failed` になる。文字列で渡せば成功する。検索に使うライブラリ `@midra/nco-utils` は `URL` オブジェクトのまま渡していた。
- 失敗が見えなかった理由: ライブラリが例外を握りつぶして `null` を返し、ポップアップはそれを「0 件」と描く。拡張内のメッセージも正常な応答として返るので、どこにもエラーが出ない。
- 確かめ方: 診断ビルドで同じ URL を `fetch(URL)`、`fetch(文字列)`、XHR の 3 通りで取得した。`fetch(URL)` だけが失敗し、ほかは HTTP 200 だった。
- 影響の広さ: `@midra/nco-utils` 1.4.7 の `fetch` の呼び出し 24 か所のうち 19 か所が `URL` オブジェクトを渡す。検索だけでなく、コメント取得（`threads`）も同じ理由で失敗していた。

```mermaid
sequenceDiagram
    participant P as ポップアップ
    participant B as background のメッセージ処理
    participant U as nco-utils の snapshotV2
    participant W as 包み直した fetch
    participant F as Orion の fetch
    participant N as ニコニコの API
    P->>B: 拡張内メッセージで検索を依頼
    B->>U: snapshotV2 を呼ぶ
    alt 修正前
        U->>F: URL オブジェクトを渡す
        F-->>U: TypeError Load failed
        U-->>B: 例外を握りつぶして null を返す
        B-->>P: 正常な応答として null を返す
        Note over P: 0 件と表示し、エラーは出ない
    else 修正後 17bb51b
        U->>W: URL オブジェクトを渡す
        W->>F: 文字列の URL に直して渡す
        F->>N: HTTP 要求
        N-->>F: HTTP 200
        F-->>U: 応答
        U-->>B: 検索結果
        B-->>P: 検索結果
    end
```

### 3.4 storage のリスナー解除がエラーになる

- 症状: 実機のログに `Doesn't have permission for module action. (storage)` が続けて出た（run2 のログで 30 件）。検索の失敗とは関係が無い。
- 原因: 動画プレイヤーを閉じると、購読していた `storage.onChanged` のリスナーを解除する。この解除（`removeListener`）だけを、Orion はコンテンツスクリプトから呼ばれたときに拒否する。ポップアップからなら成功する。Orion 側の不具合か制限と見ているが、確かめてはいない。
- 確かめ方: ログの直前に `storage.remove` が 7 回並んでいた。これは破棄時の `clearAll()` が消すキーの数と一致し、動画読み込み時の `clear()`（5 キー）とは区別できた。

### 3.5 Prime Video で自動検索が動かない（2 段の原因）

上流はページの通信を横取りして再生情報（本編の長さを含む）とカタログ（作品名・話数）を保存しておき、画面のタイトル要素の文字列でそこから作品を引く。iPhone / iPad の Orion ではこれが 2 か所で止まっていた。

- 1 段目: 再生画面にタイトル要素 `.atvwebplayersdk-title-text` が無い。上流はタイトルが取れないと、保存した情報を見ずに `null` を返す。ログでは動画の読み込みから 7 秒後（2 秒待ちと 5 秒の探索の合計）に検索せず終わっていた。診断ビルド diag2 で、タイトル探索が 5,050ms でタイムアウトしていることを確かめた。
- 2 段目: 代わりの経路を入れても動かなかった。診断ビルド diag3 で調べると、必要な通信はすべて取れていたが、再生情報の応答の `fullTitleDurationMs`（本編の長さ）が `null` だった。登録処理は長さが無い応答を最初に捨てるので、照合に使う情報が 1 件も登録されていなかった。
- `null` になる理由は分かっていない。iOS 向けの応答で構造が違う可能性はあるが、確かめていない。

## 4. どう実現したか

### Chrome / Firefox を巻き込まないための切り替え方

| 切り替え方 | 使った所 | Chrome / Firefox での動作 |
|---|---|---|
| ビルド時に除外（`manifest.exclude`） | サイドパネルのエントリ | 変わらない。マニフェストは上流とバイト単位で同じ |
| ビルド定数で分岐 | ポップアップの寸法、background の `fetch` の包み直し、Prime Video の代わりの経路 | 分岐ごとビルドから消えるので変わらない |
| API があるかで分岐（`?.`） | background の `setOptions` 3 か所、ポップアップのサイドパネルボタン | API があれば上流と同じ |
| 分岐しない（全ビルド共通） | storage の購読解除、Prime Video の catalog の確認 | storage は正常な環境では同じ。catalog は 5 章を参照 |

### ポップアップ（`76233a9`）

- Orion ビルドのときだけ、固定の高さと幅をやめる。外枠に `flex h-screen w-screen`、内側に `m-2 min-h-0 min-w-0 flex-1`、左右の列に `min-w-0 flex-1` を付け、画面の大きさに合わせて伸び縮みさせる。
- Chrome / Firefox では上流と同じ `w-fit`、高さ 585 / 508px、左右 `w-107` / `w-93` を使う。
- サイドパネル API が無いときは、クイックパネルのサイドパネルボタンと区切り線を描かない。

### background の `fetch`（`17bb51b`）

- `webext.isOrion && webext.inBackground` のときだけ `globalThis.fetch` を包み直す。nco-utils の呼び出し元は変えずに、background の中のすべての `fetch` の呼び出しを対象にする。
- `URL` オブジェクトは `.href`（文字列）にして本来の `fetch` に渡す。文字列と `Request` はそのまま渡す。
- `init.headers` が `Headers` オブジェクトか配列なら、普通のオブジェクトに直す。これは予防で、実機で失敗を観測したわけではない。

### storage の購読解除（`de61ff8`）

- 購読ごとに `active` フラグを持たせる。解除するときは先に `active = false` にしてから `removeListener` を呼び、例外は握りつぶす。
- コールバックは最初に `active` を見るので、解除に失敗してリスナーが Orion 側に残っても、利用側の処理は呼ばれない。
- 共通コードなので全ビルドに入るが、正常に解除できる環境では動作は変わらない。

### Prime Video の代わりの経路（`c8242df`）

処理は `page-primeVideo.content/fallback.ts` にまとめた。`index.ts` からは、上流の処理の 3 か所につなぐだけにしている。

- 開始時: Orion ビルドのときだけ `createPlaybackFallback()` で照合の準備をする。上流のキュー（`playbackUrlsQueue` と `catalogQueue`）を渡して共有する。
- タイトルが取れないとき: 上流は `null` を返すところで、`fallback?.getPlaybackInfo() ?? null` を返す。Chrome / Firefox では `fallback` が `null` なので、上流と同じく `null` になる。
- 通信の横取り: Orion ビルドでは、上流の `fetch` と XHR の差し替えの代わりに `fallback.installNetworkHooks()` を呼んで戻る。フック一式を丸ごと差し替えるので、Orion の通信の観測は組み直す前と同じ順序で動く。

`fallback.ts` が外に見せるのは `createPlaybackFallback()` と、それが返す `installNetworkHooks()` / `getPlaybackInfo()` だけ。再生情報の JSON から値を取り出すパスも、Orion 用はこのファイルの中にまとめてある。

照合の手がかりは次の 4 つ。

- trickplay: シークのときに出る縮小画像の束（`.bif` ファイル）。再生情報の応答に載っている `.bif` の URL と、そのあと実際に要求された `.bif` の URL を照合する。
- セッショントークン: 再生情報の応答にある `sessionHandoffToken` と、そのあと送られる `/pes/StartSession` 要求の本文の文字列を照合する。
- 動画の切り替え: 最後の再生情報の要求のあとに、`<video>` 要素か `src` が変わったか。
- 長さ: `video.duration` と本編の長さを比べる。広告で長くなる分は 1.5 倍＋3 秒まで許す。本編の長さが無い応答では、同じ応答に入っていた「`.bif` とトークンの組」で照合し、動画が 60 秒以上ならその長さを使う。

1 件に絞れなければ `null` を返し、別の話を誤って検索しないようにしている。

拡張側（`vod-primeVideo.content`）へ返す値は上流と同じ形 `{ id, playbackUrls, catalog }` で、拡張側は `playbackUrls.fullTitleDurationMs / 1000` を長さに使う。本編の長さが無いときは、照合した動画の長さを 1000 倍して `fullTitleDurationMs` に入れる。拡張側で動画を読み直すと、要素が入れ替わったときに長さが食い違うので、照合に使った長さをページ側で決めて返す。秒→ミリ秒→秒の往復で浮動小数点の誤差が出るが、拡張側で切り捨てるので結果は変わらない。

```mermaid
flowchart TD
    Ask["vod-primeVideo が 2 秒待ってページ側に問い合わせる"] --> Title{"画面にタイトルがあるか<br>最大約 5 秒探す"}
    Title -->|ある| Dom{"タイトルとカタログが一致し<br>再生情報もあるか"}
    Dom -->|はい| ApiDur["本編の長さを返す"]
    Dom -->|いいえ| Null["null を返す<br>自動検索しない"]
    Title -->|ない| IsOrion{"Orion のビルドか"}
    IsOrion -->|いいえ| Null
    IsOrion -->|はい| Seq{"最新の再生情報の要求のあとに<br>.bif と StartSession が送られたか"}
    Seq -->|いいえ| Null
    Seq -->|はい| Match{".bif の URL とトークンが<br>同じ作品と長さを指すか"}
    Match -->|いいえ| Null
    Match -->|はい| Cat{"同じ作品 ID のカタログがあるか"}
    Cat -->|いいえ| Null
    Cat -->|はい| Switch{"要求のあと video 要素か src が変わったか<br>または要求時に video が無かったか"}
    Switch -->|いいえ| Null
    Switch -->|はい| Known{"再生情報に本編の長さがあるか"}
    Known -->|ある| Range{"動画の長さが<br>本編の長さ - 3 秒から 1.5 倍 + 3 秒の範囲か"}
    Range -->|はい| ApiDur
    Range -->|いいえ| Null
    Known -->|ない| Pair{"同じ応答の .bif とトークンの組で<br>動画が 60 秒以上か"}
    Pair -->|はい| VideoDur["動画の長さを返す"]
    Pair -->|いいえ| Null
```

設計で受け入れた限界は次の 2 つ。

- 次話の先読みが問い合わせより前に起き、次話の長さが同じだと、次話を選ぶ。先読みは再生の終盤、問い合わせは再生の開始時なので、通常は起きない想定。
- 本編の長さが無い経路では、返す長さに広告が含まれることがある。

### catalog が無い応答（`04053a7`）

上流は再生情報の応答から catalog を取り出してそのまま保存する。catalog が `null` の応答が 1 件でもあると、あとでタイトルと照合するときに `TypeError` になり、作品を特定できない。`catalog == null` のときは保存しないようにした。全ブラウザに入る変更で、上流にも提案できる。

### 組み直したときの確認

組み直したあと、次のことを確かめた。

- 全 9 コミットで `bun run compile` の型エラーが `main` と同じ 3 件（TS2503 が 2 件、TS7006 が 1 件）。
- Chrome / Firefox のバンドルに `pes/StartSession` と `prototype.open` が 0 件。
- `main` とのバンドルの差は、catalog の確認の 2 行だけ。
- Orion のバンドルは組み直す前（`6ec7271`）と比べ、通信の横取りの処理が同じ。違うのは、拡張側へ返す値の形だけ。
- Bun 上の模擬テスト（27 場面 × Chrome 相当 / Orion 相当）がすべて合格。ただし模擬テストのファイルは一時ディレクトリに置いていて、すでに失われている。

## 5. 上流への影響と注意点

### Chrome / Firefox で変わること

- Prime Video: catalog が `null` の応答を保存しない（`04053a7`）。上流ではこの応答があると照合が `TypeError` で止まるので、良くなる方向の変化。
- storage の購読解除: 解除のあとに届いた通知を無視する。正常な環境では通知の回数は変わらない。
- サイドパネル: API があるかを確かめてから呼ぶ。API があれば動作は同じ。
- 一括の `bun run build` / `bun run zip` は 3 対象になり、README の一括の例を実行すると Orion の出力が増える。既存の `release.yml` は個別のスクリプトを使うので影響しない。
- 配布 ZIP の中身: `page-primeVideo.js` が 25,720 → 25,770 バイト。`sidepanel.html` に除外用の meta タグが残る。Firefox 提出用のソース ZIP には `docs/orion-notes.md` などの fork 専用ファイルが入る。

### 上流を取り込むときの手順

Orion ビルドでは、`index.ts` が `fallback.installNetworkHooks()` を呼んだ時点で戻る。そのため、上流が `fetch` や XHR の差し替えを直しても、競合なしでマージできたうえで Orion には届かない。取り込む前に差分を読み、`fallback.ts` に移すかを決める。

**1. マージする前に、上流の差分を読む。** リポジトリのルートで実行する。前回確認した上流 SHA は、最初は `0fe0fc039a34d662b8b8ea9161466d4303bb92fb`。

```bash
(
  set -euo pipefail
  read -r -p '前回確認した上流 SHA: ' old
  read -r -p '今回取り込む上流 SHA または ref: ' new
  old=$(git rev-parse --verify --end-of-options "${old}^{commit}")
  new=$(git rev-parse --verify --end-of-options "${new}^{commit}")
  git merge-base --is-ancestor "$old" "$new"
  paths=(
    src/entrypoints/page-primeVideo.content
    src/entrypoints/vod-primeVideo.content
    src/messaging/page.ts
    src/utils/queue.ts
    src/utils/convertURL.ts
    src/utils/dom/querySelectorAsync.ts
    src/utils/extension/page/checkVodEnable.ts
    src/types/vod/primeVideo
  )
  printf '上流の比較範囲 %s..%s\n' "$old" "$new"
  # ファイルの移動や、新しい共通モジュールの追加も一覧で拾う
  git diff --name-status --find-renames "$old..$new"
  git diff --find-renames "$old..$new" -- "${paths[@]}"
)
```

比較の起点が新しい上流の祖先でなければ止まる。上流のフックが新しいモジュールを読み込むようになっていたら、そのファイルも同じ範囲で比べる。

**2. Orion に移すものを決める。**

| 上流で変わった所 | 確かめる Orion のコード |
|---|---|
| `fetch`、XHR の `open`・`send`・`onload`、対象の URL や入力の型 | `fallback.ts` の `installNetworkHooks`。元の呼び出し、連番の取得、応答の読み取り、キューへの登録の順序を照らし合わせる |
| 再生情報やカタログの JSON のパス、型、欠けた値の扱い | `fallback.ts` の JSON の読み取りと登録の条件。型定義が変わっていなくても、上流の取り出し方と比べる |
| `LRUQueue`、ページ間メッセージの形、拡張側が読む項目 | `fallback.ts` が使うキュー、`getPlaybackInfo` の戻り値、`index.ts` の `onPageMessage` |
| タイトルの照合と `main()` の初期化 | 早期に戻る位置より後ろに共通の初期化が増えたら、Orion でも必要か。必要ならフックを付ける前に実行する |

移さないと決めた変更は、理由を取り込みの記録（マージコミットの本文など）に書く。

**3. 取り込んだあとで確かめる。** 取り込む前に `bun run build:orion` で作った `dist/orion-mv3/content-scripts/page-primeVideo.js` を、`dist/` の外（例: `~/orion-before.js`）に写しておく。取り込みと移植をコミットしたら、次を実行する。メモリが少ない環境ではビルドを並列にせず、1 つずつ実行する。

```bash
(
  set -euo pipefail
  export NODE_OPTIONS=--max-old-space-size=480
  before=~/orion-before.js

  # 型エラーは main と同じ 3 件が基準。増えていたら原因を調べる
  errors=$(bun run compile 2>&1 | rg -c 'error TS' || true)
  printf 'compile の型エラー: %s 件（基準 3 件）\n' "$errors"

  for browser in chrome firefox orion; do
    bun run "build:$browser"
  done

  # Chrome / Firefox には Orion 用の処理が無いこと
  for browser in chrome firefox; do
    for marker in 'pes/StartSession' 'prototype.open'; do
      if rg -qF -- "$marker" "dist/$browser-mv3"; then
        printf '%s に Orion 用の %s が入っています\n' "$browser" "$marker" >&2
        exit 1
      fi
    done
  done

  # Orion には残っていること（検索の文字列が変わって素通りするのを防ぐ）
  rg -qF 'pes/StartSession' dist/orion-mv3/content-scripts/page-primeVideo.js

  # Orion のページ側の処理が、取り込む前からどう変わったか
  fmt() { node_modules/.bin/biome format --stdin-file-path=page.js < "$1"; }
  diff <(fmt "$before") <(fmt dist/orion-mv3/content-scripts/page-primeVideo.js) || true
)
```

最後の差分に、移植した変更以外の違いが無いかを読む。ビルドごとに変わる識別子による差は無視してよい。確かめたら、今回の上流 SHA を次回の比較の起点にする。

### 上流を取り込むときに競合しやすい所

- `src/entrypoints/page-primeVideo.content/index.ts`: 上流はこのファイルを直近 12 か月で 11 回更新している。fork の変更は `fallback.ts` への接続点と catalog の確認だけなので、競合してもすぐ直せる。危ないのは競合しないずれのほうで、上の手順で防ぐ。
- `src/entrypoints/popup/App.tsx`: 分岐が外枠・行・左右の列の 4 か所にある。
- `package.json`: 上流が `scripts` に対象を足すと、隣の行で競合する。
- `src/utils/webext.ts`: 上流も `fetch` を包むようになったら、包む順序を確かめる。
- `release-orion.yml`: 上流の `release.yml` の更新（Actions や Bun の版）は自動では入らない。

### 上流に提案できる改善

- サイドパネル API があるかを確かめてから呼ぶ（`f3971a1`）。
- storage の購読解除が失敗してもコールバックを止める（`de61ff8`）。
- Prime Video で catalog が無い応答を保存しない（`04053a7`）。

### Orion で残っている懸念（未検証）

- dアニメストアのページ側（`page-dAnime`）は、ページの環境で `fetch(URL)` を呼ぶ。今回の包み直しは background だけなので、ここは対象外。
- `StorageSizes.tsx` は共通処理を通らずに `removeListener` を直接呼ぶ。ページ側の購読（`src/utils/storage/page.ts`）は登録のたびにリスナーが増える。
- background かどうかの判定は `extension.getBackgroundPage() === window` に頼っている。今回の実機では成り立っていた。
- Orion iOS 1.5.7 でポップアップが半分の高さのシートになった。その高さに追従できるかは実機で見ていない。
