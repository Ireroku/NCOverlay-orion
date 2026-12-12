# Orion 対応 fork の変更点

対象は `main`（上流 v3.40.9、`0fe0fc0`）から `orion` までのコミットです。この文書を除くと、13 ファイル（1,265 行追加・12 行削除）を変更しました。時刻はすべて UTC です。

## 要約

- iPhone / iPad 版 Orion Browser に入れる ZIP を `-b orion` で作成できるようにしました。タグを push すると、GitHub Actions が ZIP をリリースに添付します。
- Orion で起きていた 5 つの不具合を修正しました（ポップアップのはみ出し、ニコニコ検索が 0 件になる問題、storage のリスナー解除エラー、Prime Video で自動検索しない問題、Prime Video で本編の長さが取れず公式チャンネルが検索に出ない問題）。サイドパネル API が無いことで起きるエラーも、事前に防いでいます。
- 狭いポップアップでは、コメントのカードをサムネイルと情報の二段に組み替えます。
- 実機（iPad）では、現在のビルド（`cb54c66`）で Prime Video の自動検索が公式チャンネルと dアニメストアの両方を見つけ、カードが二段で表示されることを確認しました。
- Chrome / Firefox の Prime Video は上流と同じ動作のままです。違いは、作品情報（catalog）が無い応答を保存しない点だけです。Orion 用の処理はビルド時に Chrome / Firefox の ZIP から除外されます。マニフェストは上流とバイト単位で同じです。

## 1. できるようになったこと

| 操作 | できるようになったこと | 実機での確認 |
|---|---|---|
| Orion に入れる | Orion 用の ZIP（`ncoverlay-<版>-orion.zip`）を作成できます。サイドパネルは含みません | 診断ビルドを実機に入れて動かしました |
| ポップアップを開く | 画面の大きさに合わせて伸び縮みします。動画を認識していれば 2 列、していなければ 1 列になります | 12/08 00:54 にはみ出しが解消したことを確認しました |
| コメントのカードを見る | カードの幅が 24rem 未満のときは、サムネイルを上、情報を下の二段にします。サムネイルは右のボタンの手前まで広がり、ボタン 3 つは上下に均等に並びます | 12/08 07:51 に iPad で確認しました |
| ニコニコを検索する | キーワード検索と動画 ID 検索が結果を返します。コメント取得も同じ修正で通ります | 12/07 18:30 に「らき☆すた 1話」が出ました。12/08 01:43 の診断で通信 13 件がすべて HTTP 200 でした |
| Prime Video を再生する | 画面にタイトル要素が無くても作品と話数を特定し、本編の長さで自動検索してコメント表示まで進みます | 組み直す前のビルドで、12/08 00:54 に 2 作品で確認しました。12/08 07:51 に `cb54c66` のビルドで「葬送のフリーレン 第2期 第29話」の公式チャンネルと dアニメストアが自動検索で出ることを確認しました |
| Orion 版をリリースする | `v<版>-orion.<連番>` のタグを push すると、ZIP を作成して GitHub Release（プレリリース）に添付します | `v3.40.9-orion.1` で 12/08 05:00 にプレリリースが作成されました |

次の項目はまだ確認していません。

- iPhone 実機での現在のビルドの動作
- Prime Video で次話へ切り替わる場合（本編に広告が継ぎ込まれた動画では、本編の長さで検索することを確認済み）
- Prime Video のフリーレン以外の作品で、本編の長さが `vodPlaybackUrls` に入るか
- dアニメストア、ニコニコ動画、DMM TV での動作

## 2. 変わったもの・増えたもの

### コミット一覧

| コミット | 内容 | Chrome / Firefox への影響 |
|---|---|---|
| `fb94fff` | 調査メモ `docs/orion-notes.md` を追加 | なし（文書のみ） |
| `c5199d7` | ビルド対象 `orion` と `webext.isOrion` を追加。サイドパネルを Orion ビルドから外す | なし |
| `f3971a1` | `sidePanel` を呼ぶ前に API があるかを確かめる（`17e0f9a` で置き換え） | API があれば動作は同じ |
| `76233a9` | ポップアップの大きさを親に合わせる（`64b5971` で置き換え） | なし（Orion のみ） |
| `17bb51b` | background の `fetch` に渡す引数を直す | なし（Orion の background のみ） |
| `de61ff8` | storage の購読解除が失敗してもコールバックを止める | 正常に解除できる環境では動作は同じ |
| `04053a7` | Prime Video で catalog が無い応答を保存しない | あり（全ビルド、5 章を参照） |
| `c8242df` | Prime Video でタイトル要素が無いときの代わりの経路を Orion だけに追加 | なし（Orion のみ） |
| `576d7a6` | リリースワークフロー `release-orion.yml` を追加 | なし（fork 専用） |
| `94c97df` | この文書を追加 | なし（文書のみ） |
| `239c694` | この文書を推敲 | なし（文書のみ） |
| `17e0f9a` | Orion では `webext.ts` に何もしないサイドパネルの代替を置き、`f3971a1` で付けた `?.` を上流と同じに戻す。クイックパネルのボタンはビルド定数で外す | なし（呼び出し側が上流と同じに戻る） |
| `64b5971` | Orion のポップアップを `App.orion.tsx` に分け、`main.tsx` で切り替える。`App.tsx` は上流と同じに戻す | なし |
| `e16efb5` | `fetch` の包み直しをビルド定数で判定し、`webext.isOrion` を消す | なし（Chrome / Firefox のビルドから消える） |
| `78cbd08` | この文書を現在の実装に合わせる | なし（文書のみ） |
| `03b9df8` | Orion でカードが狭いときは、サムネイルと情報を二段にする | なし（共通の CSS にクラスが増えるだけ。5 章を参照） |
| `1b9952e` | 二段のカードでサムネイルを広げ、ボタンを均等に並べる | なし（同上） |
| `cb54c66` | Orion の Prime Video で、本編の長さを HLS 用の応答（`vodPlaybackUrls`）からも読む | なし（Orion のみ） |

組み直す前の履歴（`6ec7271` まで）は、ローカルのブランチ `orion-backup-6ec7271` に残しています。

### 変更ファイル

- ビルドの設定: `package.json`、`wxt.config.ts`、`src/entrypoints/sidepanel/index.html`
- Orion だけで分岐する所: `src/utils/webext.ts`、`src/entrypoints/popup/main.tsx`、`src/entrypoints/popup/App.orion.tsx`（新規）、`src/entrypoints/popup/MainTabs/QuickPanel/index.tsx`、`src/components/SlotItem/index.tsx`
- 全ビルド共通の変更: `src/utils/storage/extension.ts`
- Prime Video: `src/entrypoints/page-primeVideo.content/index.ts`（上流との差は +22/−2 行）、`src/entrypoints/page-primeVideo.content/fallback.ts`（新規、819 行）
- fork 専用: `docs/orion-notes.md`、`.github/workflows/release-orion.yml`、この文書

`vod-primeVideo.content` と `README.md` は上流から変更していません。

### ビルド対象 `-b orion`

- `bun run dev:orion`、`bun run build:orion`、`bun run zip:orion` が WXT に `-b orion` を渡します。出力先は `dist/orion-mv3/` です。
- `wxt.config.ts` の `case 'orion'` は空で、共通の Manifest V3 の設定をそのまま使います。Chrome 用の `sidePanel` 権限と最低バージョン 116、Firefox 用の Gecko 設定は付きません。
- 一括の `bun run build` と `bun run zip` は `build:*` / `zip:*` を順に実行するため、Orion も対象に加わりました。

### Orion かどうかの判定

- 判定はどれも `import.meta.env.BROWSER === 'orion'` で、ビルド時に決まる定数です。実行時にブラウザを判別する仕組み（UA の判定など）ではありません。Chrome / Firefox のビルドでは、Orion 用の分岐はビルド時に消えます。
- この定数で分岐するのは、`webext.ts` の Orion 用のブロック（サイドパネルの代替と `fetch` の包み直し）、ポップアップの切り替え（`main.tsx`）、クイックパネルのサイドパネルボタン（`QuickPanel/index.tsx`）、コメントのカードの二段組み（`SlotItem/index.tsx`）、Prime Video のページ側（`page-primeVideo.content/index.ts`）です。
- `webext.isFirefox` のような実行時のフラグ（`webext.isOrion`）は置いていません。フラグにすると、値が `false` でも `false && …` の形で Chrome / Firefox のビルドにコードが残るためです。

### fork 専用のファイル

- `docs/orion-notes.md`: 着手前の調査メモ（229 行）です。上流 v3.40.9 時点の記述なので、ポップアップの固定サイズなど、後のコミットで修正した項目もそのまま残っています。
- `.github/workflows/release-orion.yml`: 次の節で説明します。
- この文書（`docs/orion-changes.md`）。

### `release-orion.yml` とリリースの手順

- `v*-orion.*` に一致するタグを push したときだけ動作します。手動実行はできません。
- 最初にタグを確認します。形式が `v<版>-orion.<連番>`（連番は 1 から、先頭に 0 を付けない）で、`<版>` が `package.json` の `version` と同じでなければ失敗します。
- 次に `bun install --frozen-lockfile`、`bun run pre`、`bun run zip:orion` を実行します。`dist/*-orion.zip` が無ければ失敗します。
- 最後に `gh release create --verify-tag --prerelease` で、タグと同じ名前のプレリリースを作成し、ZIP を添付します。
- 版番号の更新とストアへの提出は行いません。既存の `release.yml` は手動実行のみで動作するため、タグの push で一緒に動くことはありません。
- fork の Settings → Actions でワークフローを有効にしておく必要があります。

リリースするときは、`orion` を push したあとでタグを 1 つずつ push します。GitHub は一度に 4 つ以上のタグを push するとワークフローを起動しないため、`git push --tags` は使いません。

```bash
git push origin orion
git tag v3.40.9-orion.1 orion
git push origin v3.40.9-orion.1
```

同じ版で作り直すときは連番を上げます（`v3.40.9-orion.2`）。上流を取り込んで版が変わったら、連番は 1 に戻します。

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

Orion iOS では拡張機能のログ（`logger` の出力や `fetch` の記録）が見えません。そこで、値を storage に保存する一時的な診断ビルドを実機に入れ、ポップアップからコピーして持ち帰る方法で原因を調査しました。診断用のコードはコミットしていないため、git の履歴には残っていません。3.6 の調査では、NCOverlay の診断ビルドの代わりに、Prime Video の通信と `<video>` の長さだけを記録する別の小さな拡張機能を使いました。これも fork には含めていません。

### 3.1 サイドパネル API が無い（予防）

- 症状: 実機で発生する前に塞いだため、利用者には見えていません。
- 原因 1: Orion iOS には Chrome の画面横に表示される「サイドパネル」の仕組みがありません（Kagi の API 対応表で `sidePanel` は未登録）。そのため `webext.sidePanel` は `undefined` になります。
- 原因 2: 上流は存在を確認せずに `webext.sidePanel.setOptions(...)` などを呼び出します。Firefox では `webext.ts` が `sidebarAction` を使った代替を置いているため、この呼び方で動きます。Orion にはどちらも無いため、そのまま呼ぶと例外になります。background の起動時に呼ぶ箇所もあり、そこで例外が発生すると以降の初期化が走りません（実機では観測していません）。
- 原因 3: WXT は `sidepanel/` エントリを見つけると、マニフェストに `side_panel` と `sidePanel` 権限を自動で追加します。設定から権限を外すだけでは消えないことを、`build:orion` の出力を見て確認しました。

### 3.2 ポップアップが画面からはみ出す

- 症状: iPad 版 Orion でポップアップを開くと、画面の外にはみ出した部分を操作できません。
- 原因: 上流のポップアップは大きさが固定されています（動画を認識しているときは約 800×585px、していないときは高さ 508px）。デスクトップでは中身に合わせてウィンドウが広がりますが、Orion ではウィンドウの大きさをブラウザが決めるため、はみ出た部分に届きません。

### 3.3 ニコニコ検索が常に 0 件になる

- 症状: キーワード検索を行うと、読み込み表示がすぐ終わって 0 件になります。エラーも表示されません。
- 原因: Orion iOS の background では、`fetch` に `URL` オブジェクトを渡すと `TypeError: Load failed` になります。文字列で渡せば成功します。検索に使うライブラリ `@midra/nco-utils` は `URL` オブジェクトのまま渡していました。
- 失敗が見えなかった理由: ライブラリが例外を握りつぶして `null` を返し、ポップアップはそれを「0 件」として描画します。拡張機能内のメッセージも正常な応答として返るため、どこにもエラーが出ません。
- 確認方法: 診断ビルドで同じ URL を `fetch(URL)`、`fetch(文字列)`、XHR の 3 通りで取得しました。`fetch(URL)` だけが失敗し、ほかは HTTP 200 でした。
- 影響の広さ: `@midra/nco-utils` 1.4.7 の `fetch` の呼び出し 24 か所のうち、19 か所が `URL` オブジェクトを渡しています。検索だけでなく、コメント取得（`threads`）も同じ理由で失敗していました。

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

- 症状: 実機のログに `Doesn't have permission for module action. (storage)` が続けて出力されました（run2 のログで 30 件）。検索の失敗とは無関係です。
- 原因: 動画プレイヤーを閉じると、購読していた `storage.onChanged` のリスナーを解除します。Orion は、コンテンツスクリプトから呼ばれたこの解除（`removeListener`）だけを拒否します。ポップアップからであれば成功します。Orion 側の不具合か制限と見ていますが、詳細は確認していません。
- 確認方法: ログの直前に `storage.remove` が 7 回並んでいました。これは破棄時の `clearAll()` が消すキーの数と一致しており、動画読み込み時の `clear()`（5 キー）とは区別できました。

### 3.5 Prime Video で自動検索が動かない（2 段の原因）

上流はページの通信を横取りして再生情報（本編の長さを含む）とカタログ（作品名・話数）を保存しておき、画面のタイトル要素の文字列を使って、保存した情報から作品を引きます。iPhone / iPad の Orion では、これが 2 か所で止まっていました。

- 1 段目: 再生画面にタイトル要素 `.atvwebplayersdk-title-text` がありません。上流はタイトルが取れないと、保存した情報を見ずに `null` を返します。ログでは動画の読み込みから 7 秒後（2 秒待ちと 5 秒の探索の合計）に検索せず終了していました。診断ビルド diag2 で、タイトル探索が 5,050ms でタイムアウトしていることを確認しました。
- 2 段目: 代わりの経路を入れても動きませんでした。診断ビルド diag3 で調べると、必要な通信はすべて取れていましたが、再生情報の応答の `fullTitleDurationMs`（本編の長さ）が `null` でした。登録処理は長さが無い応答を最初に捨てるため、照合に使う情報が 1 件も登録されていませんでした。
- `null` になる理由は 3.6 で分かりました。応答の構造が iOS 向けでは違っていました。

### 3.6 Prime Video で公式チャンネルが検索に出ない

- 症状: 自動検索で dアニメストアは出ますが、ニコニコの公式チャンネルが出ません。macOS の Firefox では同じ話で公式チャンネルが出ます。
- 原因 1: Orion は iOS の Safari として扱われるため、Prime Video は HLS（FairPlay）で再生を要求します。このとき `GetVodPlaybackResources` の応答では、`playbackUrls` が `vodPlaylistedPlaybackUrls` ではなく `vodPlaybackUrls` の下に入ります。DASH（Widevine）で要求する Chrome / Firefox は `vodPlaylistedPlaybackUrls` です。`fallback.ts` は前者しか読まなかったため、本編の長さが `null` になっていました（3.5 の 2 段目）。
- 原因 2: 本編の長さが無い経路では、`video.duration` を長さとして検索に使います。HLS では広告が本編の動画に継ぎ込まれるため、この値は本編より長くなります。nco-utils は公式チャンネルと dアニメストアの結果を長さ ±15 秒で絞り込むため、公式チャンネルが外れていました。dアニメストアは分割版の結果が長さで絞り込まれないため残っていました。
- 確認方法: 12/08 07:44〜07:46 に「葬送のフリーレン 第2期 第29話」を Firefox と Orion で再生し、応答を比べました。

| | Firefox | Orion |
|---|---|---|
| 再生の方式 | DASH / Widevine | HLS / FairPlay |
| 本編の長さが入る所 | `vodPlaylistedPlaybackUrls.result.playbackUrls` | `vodPlaybackUrls.result.playbackUrls` |
| `fullTitleDurationMs` | 1440000 | 1440000 |
| `video.duration` | 1440 | 1515.082（再生リストの継ぎ目 5 か所） |

- NCOverlay が読むほかの値（作品名・話のタイトル・期と話の番号、`sessionHandoffToken`、trickplay の URL、StartSession の token）は、両方の応答にそろっていました。

## 4. どう実現したか

### Chrome / Firefox を巻き込まないための切り替え方

| 切り替え方 | 使った所 | Chrome / Firefox での動作 |
|---|---|---|
| ビルド時に除外（`manifest.exclude`） | サイドパネルのエントリ | 変わりません。マニフェストは上流とバイト単位で同じです |
| ビルド定数で分岐 | サイドパネルの代替、ポップアップの切り替え、クイックパネルのサイドパネルボタン、コメントのカードの二段組み、background の `fetch` の包み直し、Prime Video の代わりの経路 | 分岐ごとビルドから消えるため変わりません（カードの CSS は共通の CSS に残ります） |
| 分岐しない（全ビルド共通） | storage の購読解除、Prime Video の catalog の確認 | storage は正常な環境では同じです。catalog は 5 章を参照してください |

### サイドパネル（`17e0f9a`）

- Orion ビルドでは、`webext.ts` が何もしない `webext.sidePanel` を置きます。`setOptions` などは何もせず、`getOptions` は `enabled: false` を返します。Firefox で `sidebarAction` を使った代替を置いているのと同じ考え方で、background などの呼び出し側は上流のままにしています。
- クイックパネルのサイドパネルボタンと区切り線は、Orion ビルドでは描画しません。代替は何もしないため、ボタンを出すと押しても反応しないからです。
- サイドパネルのエントリは `manifest.exclude` で Orion ビルドから外します。外さないと、WXT が `side_panel` と `sidePanel` 権限をマニフェストに自動で追加します（3.1 の原因 3）。

### ポップアップ（`76233a9`、`64b5971`）

- Orion ビルドでは、`main.tsx` が `App.tsx` の代わりに `App.orion.tsx` を描画します。WXT は同じ名前のエントリを 2 つ置けない（`include` / `exclude` で絞り込む前に、名前の重複でエラーになる）ため、エントリごとではなく中の `App` を切り替えています。
- `App.orion.tsx` は固定の高さと幅をやめます。外枠に `flex h-screen w-screen`、内側に `m-2 min-h-0 min-w-0 flex-1`、左右の列に `min-w-0 flex-1` を付け、画面の大きさに合わせて伸び縮みさせます。それ以外の構成は `App.tsx` と同じです。
- `App.tsx` は上流と同じです。Chrome / Firefox のビルドからは `App.orion.tsx` が消えます。

### コメントのカード（`03b9df8`、`1b9952e`）

- `SlotItem/index.tsx` で、Orion ビルドのときだけカードを container query の基準（`@container`）にし、`@max-sm:`（カードの幅が 24rem 未満）のクラスを付けます。
- 二段のときは、行を折り返し可能にし、情報の列を `order-last` と `basis-full` で 2 段目へ回します。
- サムネイルは `aspect-video` と `flex-1` で、右のボタンの列の手前まで広げます。
- 右のボタンの列は `justify-between` のまま、内側のボタン 2 つを包む要素を `contents` にして、ボタン 3 つを上下に均等に並べます。
- カードが 24rem 以上あるとき（横長のポップアップなど）は、上流と同じ一段の表示です。

### background の `fetch`（`17bb51b`、`e16efb5`）

- Orion ビルドで、かつ `webext.inBackground` のときだけ `globalThis.fetch` を包み直します。nco-utils の呼び出し元は変えずに、background 内のすべての `fetch` 呼び出しを対象にします。
- `URL` オブジェクトは `.href`（文字列）に変換して本来の `fetch` に渡します。文字列と `Request` はそのまま渡します。
- `init.headers` が `Headers` オブジェクトか配列の場合は、通常のオブジェクトに変換します。これは予防措置であり、実機で失敗を観測したわけではありません。

### storage の購読解除（`de61ff8`）

- 購読ごとに `active` フラグを持たせます。解除するときは先に `active = false` にしてから `removeListener` を呼び、例外は握りつぶします。
- コールバックは最初に `active` を確認するため、解除に失敗してリスナーが Orion 側に残っても、利用側の処理は呼ばれません。
- 共通コードなので全ビルドに入りますが、正常に解除できる環境では動作は変わりません。

### Prime Video の代わりの経路（`c8242df`）

処理は `page-primeVideo.content/fallback.ts` にまとめました。`index.ts` からは、上流の処理の 3 か所につなぐだけにしています。

- 開始時: Orion ビルドのときだけ `createPlaybackFallback()` で照合の準備をします。上流のキュー（`playbackUrlsQueue` と `catalogQueue`）を渡して共有します。
- タイトルが取れないとき: 上流が `null` を返す箇所で、`fallback?.getPlaybackInfo() ?? null` を返します。Chrome / Firefox では `fallback` が `null` のため、上流と同じく `null` になります。
- 通信の横取り: Orion ビルドでは、上流の `fetch` と XHR の差し替えの代わりに `fallback.installNetworkHooks()` を呼んで戻ります。フック一式を丸ごと差し替えるため、Orion の通信の観測は組み直す前と同じ順序で動きます。

`fallback.ts` が外部に公開しているのは `createPlaybackFallback()` と、その戻り値である `installNetworkHooks()` / `getPlaybackInfo()` だけです。再生情報の JSON から値を取り出すパスも、Orion 用はこのファイルの中にまとめています。

照合の手がかりは次の 4 つです。

- trickplay: シーク時に表示される縮小画像の束（`.bif` ファイル）です。再生情報の応答に載っている `.bif` の URL と、そのあと実際に要求された `.bif` の URL を照合します。
- セッショントークン: 再生情報の応答にある `sessionHandoffToken` と、そのあと送られる `/pes/StartSession` 要求の本文の文字列を照合します。
- 動画の切り替え: 最後の再生情報の要求のあとに、`<video>` 要素か `src` が変わったかどうかを見ます。
- 長さ: `video.duration` と本編の長さを比べます。広告で長くなる分は 1.5 倍＋3 秒まで許容します。本編の長さが無い応答では、同じ応答に入っていた「`.bif` とトークンの組」で照合し、動画が 60 秒以上ならその長さを使います。

1 件に絞れなければ `null` を返し、別の話を誤って検索しないようにしています。

本編の長さは、`vodPlaylistedPlaybackUrls` が無ければ `vodPlaybackUrls` から読みます（`cb54c66`、3.6）。読むパスは `fallback.ts` の `getPlaybackUrls` の 1 か所だけで、上流の型定義には手を入れていません。

拡張側（`vod-primeVideo.content`）へ返す値は上流と同じ形 `{ id, playbackUrls, catalog }` で、拡張側は `playbackUrls.fullTitleDurationMs / 1000` を長さに使います。本編の長さが無いときは、照合した動画の長さを 1000 倍して `fullTitleDurationMs` に入れます。拡張側で動画を読み直すと要素が入れ替わったときに長さが食い違うため、照合に使った長さをページ側で決めて返します。秒→ミリ秒→秒の往復で浮動小数点の誤差が出ますが、拡張側で切り捨てるため結果は変わりません。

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

設計で受け入れた限界は次の 2 つです。

- 次話の先読みが問い合わせより前に起き、かつ次話の長さが同じだと、次話を選びます。先読みは再生の終盤、問い合わせは再生の開始時に行われるため、通常は起きない想定です。
- 本編の長さが無い経路では、返す長さに広告が含まれることがあります。

### catalog が無い応答（`04053a7`）

上流は再生情報の応答から catalog を取り出してそのまま保存します。catalog が `null` の応答が 1 件でもあると、あとでタイトルと照合するときに `TypeError` になり、作品を特定できません。そこで、`catalog == null` のときは保存しないようにしました。全ブラウザに入る変更で、上流にも提案できます。

### 組み直したときの確認

組み直したあと、次の点を確認しました。

- 全 9 コミットで `bun run compile` の型エラーが `main` と同じ 3 件（TS2503 が 2 件、TS7006 が 1 件）です。
- Chrome / Firefox のバンドルに `pes/StartSession` と `prototype.open` が 0 件です。
- `main` とのバンドルの差は、catalog の確認の 2 行だけです。
- Orion のバンドルは組み直す前（`6ec7271`）と比べ、通信の横取りの処理が同じです。違いは、拡張側へ返す値の形だけです。

`17e0f9a`〜`e16efb5` のあとにも、次の点を確認しました。

- 3 コミットとも `bun run compile` の型エラーは同じ 3 件です。
- Chrome / Firefox のバンドルを `main` と比べると、差は storage の購読解除、catalog の確認、クイックパネルの Fragment 1 つ、共通 CSS の `.m-2` 1 つだけです。Orion 用の代替・`fetch` の包み直し・`App.orion.tsx` は入っていません。マニフェストは `main` とバイト単位で同じです。
- Orion のバンドルには、サイドパネルの代替と `fetch` の包み直しが共通チャンクに入り、background もそれを読み込みます。ポップアップは `App.orion.tsx` のレイアウトです。マニフェストは `239c694` と同じです。
- Bun 上の模擬テスト（27 場面 × Chrome 相当 / Orion 相当）がすべて合格しました。ただし模擬テストのファイルは一時ディレクトリに置いていたため、すでに失われています。

## 5. 上流への影響と注意点

### Chrome / Firefox で変わること

- Prime Video: catalog が `null` の応答を保存しません（`04053a7`）。上流ではこの応答があると照合が `TypeError` で止まるため、改善になる変更です。
- storage の購読解除: 解除のあとに届いた通知を無視します。正常な環境では通知の回数は変わりません。
- クイックパネル: サイドパネルボタンと区切り線を Fragment で包んだため、要素の構造が 1 段変わります。表示と動作は同じです。
- 一括の `bun run build` / `bun run zip` は 3 対象になり、README の一括の例を実行すると Orion の出力が増えます。既存の `release.yml` は個別のスクリプトを使うため影響しません。
- 配布 ZIP の中身: `page-primeVideo.js` が 25,720 → 25,770 バイトになります。`sidepanel.html` には除外用の meta タグが残ります。Tailwind はソース全体からクラスを集めるため、共通の CSS には Orion だけが使うクラスが入ります。`App.orion.tsx` の `.m-2` と、カードの二段組みの `@container` と `@container not (width>=24rem)` の規則です。Chrome / Firefox ではカードにこれらのクラスが付かないため、表示は変わりません。Firefox 提出用のソース ZIP には `docs/orion-notes.md` などの fork 専用ファイルが入ります。

### 上流を取り込むときの手順

Orion ビルドでは、`index.ts` が `fallback.installNetworkHooks()` を呼んだ時点で戻ります。そのため、上流が `fetch` や XHR の差し替えを直しても、競合なしでマージできたうえで Orion には反映されません。取り込む前に差分を読み、`fallback.ts` に移すかを判断します。

**1. マージする前に、上流の差分を読みます。** リポジトリのルートで実行します。前回確認した上流 SHA は、最初は `0fe0fc039a34d662b8b8ea9161466d4303bb92fb` です。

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
    src/entrypoints/popup/App.tsx
  )
  printf '上流の比較範囲 %s..%s\n' "$old" "$new"
  # ファイルの移動や、新しい共通モジュールの追加も一覧で拾う
  git diff --name-status --find-renames "$old..$new"
  git diff --find-renames "$old..$new" -- "${paths[@]}"
)
```

比較の起点が新しい上流の祖先でなければ止まります。上流のフックが新しいモジュールを読み込むようになっていたら、そのファイルも同じ範囲で比較します。

**2. Orion に移すものを決めます。**

| 上流で変わった所 | 確認する Orion のコード |
|---|---|
| `fetch`、XHR の `open`・`send`・`onload`、対象の URL や入力の型 | `fallback.ts` の `installNetworkHooks`。元の呼び出し、連番の取得、応答の読み取り、キューへの登録の順序を照らし合わせます |
| 再生情報やカタログの JSON のパス、型、欠けた値の扱い | `fallback.ts` の JSON の読み取りと登録の条件。型定義が変わっていなくても、上流の取り出し方と比べます |
| `LRUQueue`、ページ間メッセージの形、拡張側が読む項目 | `fallback.ts` が使うキュー、`getPlaybackInfo` の戻り値、`index.ts` の `onPageMessage` |
| `src/entrypoints/popup/App.tsx` | `App.orion.tsx`。寸法以外の変更（子の部品の追加など）を反映します |
| タイトルの照合と `main()` の初期化 | 早期に戻る位置より後ろに共通の初期化が増えたら、Orion でも必要か確認します。必要ならフックを付ける前に実行します |

移さないと決めた変更は、理由を取り込みの記録（マージコミットの本文など）に残します。

**3. 取り込んだあとで確認します。** 取り込む前に `bun run build:orion` で作った `dist/orion-mv3/content-scripts/page-primeVideo.js` を、`dist/` の外（例: `~/orion-before.js`）にコピーしておきます。取り込みと移植をコミットしたら、次を実行します。メモリが少ない環境ではビルドを並列にせず、1 つずつ実行します。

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

最後の差分に、移植した変更以外の違いが無いかを確認します。ビルドごとに変わる識別子による差は無視して構いません。確認したら、今回の上流 SHA を次回の比較の起点にします。

### 上流を取り込むときに競合しやすい所

- `src/entrypoints/page-primeVideo.content/index.ts`: 上流はこのファイルを直近 12 か月で 11 回更新しています。fork の変更は `fallback.ts` への接続点と catalog の確認だけなので、競合してもすぐ直せます。注意が必要なのは競合しないずれのほうで、上の手順で防ぎます。
- `src/entrypoints/popup/App.tsx`: fork では変えていないため競合しません。そのかわり、上流の変更は `App.orion.tsx` に自動では入りません。手順 1 の差分で確認します。
- `src/entrypoints/popup/main.tsx`、`QuickPanel/index.tsx`: Orion 用の分岐がそれぞれ 1 か所あります。
- `src/components/SlotItem/index.tsx`: カードの 4 つの要素の `className` に Orion 用のクラスを足しています。上流がカードの構成を変えると、隣の行で競合します。
- `package.json`: 上流が `scripts` に対象を追加すると、隣の行で競合します。
- `src/utils/webext.ts`: 上流も `fetch` を包むようになったら、包む順序を確認します。
- `release-orion.yml`: 上流の `release.yml` の更新（Actions や Bun の版）は自動では入りません。

### 上流に提案できる改善

- storage の購読解除が失敗してもコールバックを止めます（`de61ff8`）。
- Prime Video で catalog が無い応答を保存しません（`04053a7`）。

### Orion で残っている懸念（未検証）

- dアニメストアのページ側（`page-dAnime`）は、ページの環境で `fetch(URL)` を呼びます。今回の包み直しは background だけなので、ここは対象外です。
- ~~`StorageSizes.tsx` は共通処理を通らずに `removeListener` を直接呼びます。ページ側の購読（`src/utils/storage/page.ts`）は登録のたびにリスナーが増えます。~~ → 解消済み（`3c6acb9`・`84e82be` で単一リスナー化および `try/catch`・アンマウント保護を実施。詳細は `docs/orion-audit-notes.md` を参照）。
- background かどうかの判定は `extension.getBackgroundPage() === window` に頼っています。今回の実機では成り立っていました。
- Orion iOS 1.5.7 でポップアップが半分の高さのシートになりました。その高さに追従できるかは実機で確認していません。
- Prime Video の本編の長さが `vodPlaybackUrls` に入ることは、1 作品の 1 話でしか確かめていません。見つからない作品では、これまでどおり広告を含む動画の長さで検索します。

### 安定性・メモリリーク・WebKit/タッチ互換性の追加修正（`3c6acb9` 〜 `4ddc8e2`）

実機ログ解析とコードベース全体の監査に基づき、以下を追加修正しました（詳細は `docs/orion-audit-notes.md` を参照）。

- **Storage / Messaging / WebExt**: `storage.onChange` を単一ネイティブリスナー＋JS 側 `Map<key, Set<cb>>` 化して Orion の `removeListener` 権限エラーとゾンビリスナー蓄積を解消。Orion では受信者不在の `bg:timeupdate` 4Hz 送信を停止し、`webext.ts` の `fetch` / `getBytesInUse` / `sidePanel` / `openPopout` 互換性を強化（`3c6acb9`, `7e0c314`）。
- **NCOverlay コア / Background / Proxy**: `dispose()` の同期資源先行解放・`#disposed` ガード、旧 Canvas バッキングストア解放（`width = height = 0`）、`rAF` 停止条件強化、`NCOSearcher` / `NCOState` のバッチ更新・ES2025 回避、`background` の Port 監視・`contextMenus` / `tabs.onUpdated` の Orion ガード、Proxy/Messaging の安全性強化（`a67f2f7`, `1a0b3d5`）。
- **Prime Video / 全 VOD / Plugin**: `page-primeVideo` / `page-dAnime` / `page-unext` の `fetch`・XHR フック修正、全 13 VOD の `MutationObserver` `try/finally` 保護・安全可視性判定（`isElementVisible`）・`duration` 有限値正規化、`vod-niconico` / `vod-nhkOne` / `plugin-*` のリーク・例外修正（`3cbf53d`, `d5cfcb4`）。
- **Orion UI / Hooks / API**: `ExportSettingsModal` / `ImportSettingsModal` / `capture.ts` / `SlotItem` / `SettingsInput` / `StorageSizes` / `Directories` / `popout/open.ts` の WebKit・タッチ互換性と例外保護、`useStorage` / `useNcoState` の非同期レース対策、各 API クライアントの `try/catch` と検証強化（`84e82be`, `4ddc8e2`）。これにより `tsc` の型エラーも 0 件になりました。
