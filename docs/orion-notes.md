# Orion Browser 対応 調査メモ

本ドキュメントは `Midra429/NCOverlay`（基準: `v3.40.9`）を iPad 版 Orion Browser で動作させるための事前調査メモである。
コードから直接確認した**事実**と、実機未検証の**推測**を区別して記載する。

---

## 1. 命名規則・ディレクトリ構成・ブラウザ分岐

### ディレクトリ構成（事実）

WXT (`srcDir: 'src'`, `outDir: 'dist'`, `imports: false`) を採用している。

- `src/entrypoints/`: 拡張機能のエントリポイント群
  - `background/`: Service Worker / Background Script（`index.ts`, `registerMessaging.ts`, `requestPermissions.ts`, `migration.ts`, `clearTemporaryData.ts`）
  - `content/`: `<all_urls>` に `document_start` で常駐する Content Script（`world: 'MAIN'` 向けストレージ中継のみ担当）
  - `vod-<vodKey>.content/`: 各動画配信サービス向けの Content Script（isolated world, `runAt: 'document_end'`）
  - `page-<vodKey>.content/`: `world: 'MAIN'` で動作し、ページの `fetch` / `XMLHttpRequest` をフックして再生情報を取得する Content Script（`primeVideo`, `dAnime`, `unext` の 3 サイト）
  - `plugin-<vodKey>.content/`: サイト固有の補助プラグイン（`world: 'MAIN'`: `abema`, `bandaiChannel`, `dAnime`, `tver`）
  - `popup/`: アクションポップアップ UI（React + HeroUI）
  - `sidepanel/`: サイドパネル（コメントリスト）UI
  - `popout/`: Firefox デスクトップ向けの別ウィンドウ表示用 UI（設定インポート/エクスポート・コメントファイル選択）
  - `player/`: ローカル動画ファイル再生用プレイヤー画面
- `src/messaging/`: 拡張内・ページ間メッセージングのプロトコル定義（`extension.ts`, `page.ts`）
- `src/proxy/nco-utils/`: `@midra/nco-utils` (`api`, `search`) をバックグラウンド経由で呼ぶためのプロキシ定義（`extension.ts`, `page.ts`）
- `src/ncoverlay/`: オーバーレイ本体（`index.ts`: `NCOverlay`, `patcher.ts`: `NCOPatcher`, `searcher.ts`: `NCOSearcher`, `renderer.ts`, `state.ts`, `keyboard.ts`）
- `src/utils/`: 汎用ユーティリティ、`webext.ts`、API ラッパー（`api/`）、拡張機能ヘルパー（`extension/`）、プロキシ基盤（`proxy-service/`）、ストレージ/設定ラッパー（`storage/`, `settings/`）
- `src/hooks/`: React Hooks（`useNco.ts`, `useSettings.ts`, `useStorage.ts`, `useTheme.ts`, `useSystemTheme.ts`）
- `src/components/`: 共通 UI コンポーネント
- `src/constants/`: 定数（`vods.ts`, `matches.ts`, `channels.ts`, `markers.ts`, `settings/` 等）
- `src/types/`: 型定義（`global.d.ts`, `constants.d.ts`, `storage.d.ts`, `vod/`）

### 命名規則・コードスタイル（事実）

- ファイル名:
  - React コンポーネントは PascalCase（例: `SidePanelButton.tsx`, `Layout.tsx`）
  - ユーティリティ・フック・設定は camelCase（例: `webext.ts`, `useNco.ts`, `searchNiconico.ts`）
  - コンテキスト別の同名モジュールは `extension.ts`（拡張コンテキスト用）と `page.ts`（`world: 'MAIN'` 用）で分離している
- フォーマッタ / リンタ（`biome.json`）:
  - インデント: スペース 2、行幅 80、LF
  - JS/TS: シングルクォート、セミコロンなし（`asNeeded`）、末尾カンマ ES5
  - `useImportType: separatedType`、import のグループ順・Tailwind クラス順を自動整形

### ブラウザ分岐の書き方（事実）

1. **マニフェスト分岐（`wxt.config.ts`）**:
   - `manifest: ({ browser }) => ...` 内で `switch (browser)` により `permissions`・`minimum_chrome_version`・`browser_specific_settings` を切り替えている（現状は `chrome` と `firefox`）。
2. **ランタイム/ビルド時分岐（`src/utils/webext.ts`）**:
   - `wxt/browser` の `browser` を `webext` として拡張・再エクスポートしている。
   - ブラウザ判定フラグは WXT のビルド時環境変数を使用:
     - `webext.isChrome = import.meta.env.CHROME || import.meta.env.EDGE || import.meta.env.OPERA`
     - `webext.isFirefox = import.meta.env.FIREFOX`
     - `webext.isSafari = import.meta.env.SAFARI`
   - `webext.ts` 内でブラウザ差分を吸収する設計:
     - Chrome: `webext.sidePanel` の `path` / `open`（Proxy）/ `close` / `openPopout` を拡張
     - Firefox: `webext.storage.local.getBytesInUse` をポリフィル、`sidebarAction` を `webext.sidePanel` 互換インターフェースにラップ
3. **その他のブラウザ分岐箇所（全件）**:
   - `src/entrypoints/background/requestPermissions.ts`: `webext.isFirefox` のみホスト権限のリクエスト導線を設定
   - `src/entrypoints/popout/open.ts`: `shouldOpenPopout()` で `webext.isFirefox && os !== 'android'` を返す
   - `src/entrypoints/popup/PlayingVideo/Header.tsx`: `webext.isFirefox` のとき動画選択ボタンを `visibility: 'hidden'`
   - `src/utils/extension/getFormsUrl.ts`: 不具合報告フォームのブラウザ欄を `webext.isChrome` / `webext.isFirefox` で分岐

---

## 2. メッセージング・proxy・検索とページ情報取得の流れ

### メッセージング構造（事実）

3 種類の通信経路が使い分けられている。

1. **拡張機能内通信（`src/messaging/extension.ts`, `src/utils/messaging.ts`）**:
   - `@webext-core/messaging` の `defineExtensionMessaging` を `defineMessaging` でラップ。
   - `content:*` メッセージで `tabId` が省略された場合、`webext.getCurrentActiveTabId()` で自動補完する。
   - 送信エラーは `.catch(() => {})` で握りつぶし、`undefined` を返す。
   - 主なメッセージ: `bg:getCurrentTab`, `bg:setBadge`, `bg:captureTab`, `bg:openPopout`, `bg:timeupdate`, `content:getCurrentTime`, `content:rerender`, `content:reload`, `content:jumpMarker`, `content:capture`, `content:selectVideoFile`。
2. **`world: 'MAIN'` <-> Content Script 通信**:
   - **ページ情報取得（`src/messaging/page.ts`）**: `@webext-core/messaging/page` の `defineCustomEventMessaging`（namespace: `${EXT_BUILD_ID}:page`）。`page:primeVideo:getPlaybackInfo`, `page:dAnime:getPlaybackInfo`, `page:unext:getPlaybackInfo` 等を定義。
   - **ストレージ中継（`src/utils/storage/messaging.ts`, `src/utils/storage/page.ts`, `src/entrypoints/content/registerStorageMessage.ts`）**: `defineWindowMessaging`（namespace: `${EXT_BUILD_ID}:storage/messaging`）。`src/entrypoints/content/index.ts` が `<all_urls>` に `document_start` で常駐し、`world: 'MAIN'` 側からの `storage.get/set/remove/getBytesInUse/onChange/watch` を `webext.storage.local` へ中継する。
3. **Proxy Service（`src/utils/proxy-service/`, `src/proxy/nco-utils/`）**:
   - `src/entrypoints/background/index.ts` が起動時に以下を登録:
     - `registerProxy('ncoApi', ncoApi, onProxyMessage)`
     - `registerProxy('ncoSearch', ncoSearch, onProxyMessage)`
   - 呼び出し側（popup / content script）は `src/proxy/nco-utils/{api,search}/extension.ts` が生成する JS `Proxy`（`ncoApiProxy`, `ncoSearchProxy`）を使う。メソッド呼び出しを `{ paths, args }` にシリアライズし、`@webext-core/messaging`（メッセージキー `proxy-service:ncoApi` / `proxy-service:ncoSearch`）経由で `background` 上の `@midra/nco-utils` を実行する。
   - `src/proxy/nco-utils/{api,search}/page.ts`（`defineWindowMessaging` 経由）も定義されているが、現行コード内からの直接参照はない。

### ニコニコ動画検索の流れ（事実）

- **ポップアップからの手動検索**:
  1. `src/entrypoints/popup/MainTabs/Search/index.tsx` の `searchNiconico()` が入力を判定。
  2. 動画 ID の場合は `searchNiconicoByIds()` -> `ncoApiProxy.niconico.watch(id, credentials)`。
  3. キーワードの場合は `searchNiconicoByKeyword()`（`src/utils/api/niconico/searchNiconico.ts`）-> `ncoApiProxy.niconico.snapshotV2({ ..., _context: EXT_USER_AGENT })`。
  4. いずれも `popup` -> `defineExtensionMessaging` -> `background` (`registerProxy`) -> `@midra/nco-utils` による外部 HTTP リクエスト -> 結果をポップアップへ返却、という経路を通る。
- **再生動画からの自動検索**:
  1. `NCOPatcher`（`src/ncoverlay/patcher.ts`）の `loadedmetadata` / `reload` ハンドラが `NCOSearcher.autoSearch()`（`src/ncoverlay/searcher.ts`）を呼ぶ。
  2. `ncoSearchProxy.niconico({ ..., userAgent: EXT_USER_AGENT })`（および設定に応じて `syobocal`, `nicolog`）を `background` 経由で実行。
  3. 該当動画ごとに `getNiconicoComment()`（`src/utils/api/niconico/getNiconicoComment.ts`）が `ncoApiProxy.niconico.watch` および `ncoApiProxy.niconico.threads` を呼んでコメントを取得し、`NCOState`（`storage.local` の `state:${tabId}:*`）に書き込む。

### ページ情報取得とポップアップ連携の流れ（事実）

- **共通ライフサイクル**:
  1. `vod-*.content` が `<video>` 要素を検出し `patcher.setVideo(video)` を実行。
  2. `sendExtensionMessage('bg:getCurrentTab', null)` で自タブの `tabId` を取得し、`new NCOverlay(tabId, video)` を生成。
  3. `NCOverlay` は `webext.runtime.connect({ name: 'instance' })` で `background` とポート接続する。`background` は 10 秒間隔で `ping` を送り、15 秒応答がないか切断されたら `state:${ncoId}:*` を `storage.local` から削除する。
  4. `loadedmetadata`（または既に `HAVE_METADATA` 以上なら 100ms 後）に `getInfo()` を実行し、取得した動画情報を `state:${tabId}:info` へ保存。
  5. ポップアップは起動時（`src/entrypoints/popup/main.tsx`）に `initializeNcoState()` -> `webext.getCurrentActiveTabId()` でアクティブタブ ID を取得し、`storage.local` の `state:${tabId}:*` を購読して表示を切り替える（`state:${tabId}:vod` が存在すれば `isActive = true`）。
- **対象 4 サイトの `getInfo()` 実装**:
  - **Prime Video**（`page-primeVideo.content` + `vod-primeVideo.content`）: `world: 'MAIN'` で `window.fetch` と `XMLHttpRequest.prototype.send` をフックし、`GetVodPlaybackResources` / `playerChromeResources/v1` を `LRUQueue` に保存。`vod-primeVideo.content` は 2 秒待機後、`sendPageMessage('page:primeVideo:getPlaybackInfo', null)` で DOM 上のタイトル・サブタイトルと突き合わせた情報を取得。
  - **dアニメストア**（`page-dAnime.content` + `vod-dAnime.content`）: `world: 'MAIN'` で `/animestore/rest/WS010105` の XHR をフック（未キャッシュ時は URL の `partId` から直接 `part(id)` を取得）。`vod-dAnime.content` から `sendPageMessage('page:dAnime:getPlaybackInfo', null)` で取得。
  - **ニコニコ動画**（`vod-niconico.content`）: `world: 'MAIN'` は不使用。`location.pathname` から `videoId` を取り出し、`ncoApiProxy.niconico.watch(videoId)` で取得。
  - **DMM TV**（`vod-dmmTv.content`）: `world: 'MAIN'` は不使用。URL クエリの `season` / `content` から `ncoApiProxy.dmmTv.video` / `stream` で取得。

---

## 3. コミットの粒度とメッセージの傾向（事実）

直近 60 コミットの `git log` から確認した傾向:

- **粒度**: 1 コミット 1 変更（機能修正・依存更新・整理を細かく分離）。リリース時はバージョン番号のみのタグ付きコミットを独立して作成。
- **メッセージ形式**:
  - Conventional Commits 等の接頭辞は付けない。
  - 日本語の短い一文（句点なし）。体言止め・連用形・終止形が使われる。
  - GitHub Issue 番号（`#123` 等）は含めない。
- **実例**:
  - `APIの仕様変更に対応`
  - `放送年を使わない`
  - `複数回の初期化を防ぐ`
  - `作品情報の取得を改善`
  - `Firefoxで正しく表示されるように`
  - `依存関係を更新`
  - `` `@midra/nco-utils v1.4.5` ``
  - `v3.40.9`（リリースコミット）

---

## 4. ビルドとリリースの流れ（事実）

- **ツールチェーン**: Bun (`bun.lock`), WXT (`^0.21.4`), React 19 + React Compiler (`@rolldown/plugin-babel` + `babel-plugin-react-compiler`), Tailwind CSS v4, HeroUI v2, TypeScript 7, Biome 2。
- **主なスクリプト（`package.json`）**:
  - `bun run pre`: `wxt prepare`（`.wxt/` 配下の型定義生成）
  - `bun run dev:chrome` / `dev:firefox`: 開発サーバー
  - `bun run build:chrome` / `build:firefox`: ビルド（`dist/` へ出力）
  - `bun run zip:chrome` / `zip:firefox`: 配布用 ZIP 生成（`dist/*-chrome.zip`, `dist/*-firefox.zip`, Firefox は `*-sources.zip` も生成）
  - `bun run compile`: `tsc --noEmit --skipLibCheck`
  - `bun run check`: `biome check --write`
  - `postversion`: `git push && git push --tags`（※ローカルで `bun pm version` を実行すると自動 push される点に注意）
- **マニフェスト共通設定（`wxt.config.ts`）**:
  - `manifestVersion: 3`
  - 共通権限: `storage`, `unlimitedStorage`, `tabs`, `contextMenus`, `clipboardWrite`, `clipboardRead`, `downloads`
  - `host_permissions: ['<all_urls>']`
  - `chrome` のみ追加: `permissions.push('sidePanel')`, `minimum_chrome_version = '116'`
  - `firefox` のみ追加: `browser_specific_settings.gecko`
  - `vite.define`: `EXT_BUILD_ID`（ビルドごとにランダム生成）, `EXT_USER_AGENT`（`NCOverlay/${version}`）
- **リリースワークフロー（`.github/workflows/release.yml`）**:
  - `workflow_dispatch` で手動実行（`bump_type`: `major`/`minor`/`patch`/`none`、各ストア提出の真偽値入力）。
  - `bun install --frozen-lockfile` -> `bun run pre` ->（`bump_type != 'none'` なら `bun pm version`）-> `bun run zip:chrome` / `zip:firefox` -> `gh release create` -> `publish-extension` で Chrome Web Store / Edge Add-ons / Firefox Add-ons へ提出。

---

## 5. Orion（iPadOS / iOS 版）で問題になりそうな API・実装の洗い出し

### 5.1 `sidePanel` 関連（事実 + 推測）

- **事実（使用箇所）**:
  - `src/entrypoints/background/index.ts:132,147,188`: `webext.sidePanel.setOptions(...)` を存在チェックなしで直接呼び出している（特に 188 行目はバックグラウンド起動時のトップレベル処理）。
  - `src/entrypoints/popup/MainTabs/QuickPanel/SidePanelButton.tsx:16,28,30`: `webext.sidePanel.getOptions` / `open` / `close` を存在チェックなしで呼び出している。
  - `src/entrypoints/sidepanel/Header/index.tsx:35`: `webext.sidePanel.close()` を呼び出している。
  - `src/entrypoints/sidepanel/index.html`: エントリポイントが存在する。
- **推測・注意点**:
  - Orion 用ビルドで `sidePanel` 権限を外すと、`webext.sidePanel` が `undefined` になり、`background/index.ts` の 188 行目や `tabs.onUpdated`（147 行目）で例外が発生する。特に `QuickPanel` 描画時に `SidePanelButton` もエラーになる。
  - WXT は `src/entrypoints/sidepanel/index.html` を見つけると `manifest.json` に `side_panel` キーを自動出力する可能性がある。`-b orion` ビルド時に生成された `manifest.json` を確認し、必要なら除外・ガードする。
  - 既存の Chrome ビルドを Orion に読み込んだ場合でも、Orion 側が `chrome.sidePanel` を実装していなければ同様に `background/index.ts` で落ちる可能性がある。

### 5.2 `windows.*` 関連（事実 + 推測）

Orion iOS/iPadOS 対応表では空欄（未対応とみなす）。

- **事実（使用箇所）**:
  - `src/utils/webext.ts:133`: `openPopout` 内の `webext.windows.create(...)`
  - `src/entrypoints/popout/open.ts:25,38`: `webext.windows.get` / `webext.windows.create`（`shouldOpenPopout()` が `webext.isFirefox && os !== 'android'` のため、Firefox 以外では呼ばれない）
  - `src/entrypoints/background/registerMessaging.ts:28`: `bg:openPopout` ハンドラ経由の `openPopout`
  - `src/utils/extension/capture.ts:36`: キャプチャ機能で `capture:method` が `copy` 以外のときに `webext.windows.create(...)` を呼ぶ
- **推測・注意点**:
  - 通常操作では `capture`（新規ウィンドウ表示）以外で `windows.*` が呼ばれる経路は限定的だが、キャプチャ時のフォールバックや `sidepanel/Header/index.tsx` の別ウィンドウボタンには注意が必要。

### 5.3 ポップアップの固定サイズ（事実）

- **事実（使用箇所）**:
  - `src/entrypoints/popup/App.tsx:17-31`: ルートコンテナが `w-fit` かつ `style={{ height: isActive ? 585 : 508 }}`。左ペイン `w-107`（428px）、右ペイン `w-93`（372px）の固定幅（アクティブ時 800x585px）。
- **既知不具合 1 との対応**:
  - iPad 版 Orion のポップアップは固定サイズモーダルで開くため、この固定サイズにより画面外へはみ出して操作不能になる直接原因となっている。

### 5.4 ヘッダー関連・外部通信（事実 + 推測）

- **事実**:
  - リポジトリ内で `declarativeNetRequest` / `webRequest` は一切使用していない。
  - `EXT_USER_AGENT`（`NCOverlay/${version}`）は以下の 3 箇所で渡している:
    - `src/utils/api/niconico/searchNiconico.ts:105`: Snapshot v2 API のクエリパラメータ `_context`
    - `src/ncoverlay/searcher.ts:86,94`: `ncoSearchProxy.niconico` / `ncoSearchProxy.syobocal` の `userAgent` 引数
    - `src/utils/api/jikkyo/getJikkyoKakolog.ts`: `ncoApiProxy.jikkyo.kakolog` の `userAgent` 引数
- **推測（既知不具合 3「ニコニコ検索しても何も起きない」との関連）**:
  - 検索は `popup` -> `defineExtensionMessaging` (`proxy-service:ncoApi`) -> `background` (`registerProxy`) -> `@midra/nco-utils` (`fetch`) の経路を通る。
  - 以下のいずれかが原因候補として考えられる（実機ログ確認が必要）:
    1. `background/index.ts` が初期化中（例: `webext.sidePanel.setOptions` や `webext.contextMenus`）で例外停止し、または Service Worker が正しく動作せず、`proxy-service:ncoApi` の応答が返らない。
    2. `@webext-core/messaging` による `popup` <-> `background` の非同期レスポンス返却が Orion 側で機能していない。
    3. `@midra/nco-utils` 内部の `fetch` で設定しているヘッダーや `credentials`、あるいは `host_permissions: ['<all_urls>']` の扱いによりリクエストがブロック/失敗している。

### 5.5 `runtime.getPlatformInfo()` の戻り値（事実 + 推測）

- **事実（使用箇所）**:
  - `src/components/SettingsInput/KbdShortcut.tsx:145`: `os` を見てキー表示を切替（`common` / `win` / `mac` のみ定義、未知 OS でもフォールバックあり）
  - `src/entrypoints/popout/open.ts:13`: `webext.isFirefox && os !== 'android'`
  - `src/entrypoints/sidepanel/Header/index.tsx:19`: `!webext.inPopout && os !== 'android'`
  - `src/utils/extension/getFormsUrl.ts:130`: `OS_NAMES` に `win`/`mac`/`linux`/`cros`/`android` のみ定義（未定義 OS ならフォーム URL への付与をスキップ）
- **推測・注意点**:
  - iPadOS / iOS 版 Orion で `getPlatformInfo()` がどの値（`ios` / `mac` 等）を返すか、あるいは未実装で reject されないかは実機確認が必要。未実装・reject の場合、`getFormsUrl()` や `shouldOpenPopout()` の `await` が例外になる。

### 5.6 その他の注意点・既知不具合 2 に関する仮説（事実 + 推測）

- **`storage.local.getBytesInUse`（事実 + 推測）**:
  - `src/utils/storage/extension.ts:48-59` と `src/entrypoints/popup/MainTabs/Settings/StorageSizes.tsx:15-16` で使用。Firefox 向けには `webext.ts:205` でポリフィルがあるが、Orion で未実装の場合は設定タブで例外が発生する可能性がある（推測）。
- **`contextMenus`（事実 + 推測）**:
  - `src/entrypoints/background/index.ts:156` で `webext.contextMenus.removeAll()` を存在チェックなしで実行している。Orion 表では `menus` が Full support だが、iPadOS 版で `chrome.contextMenus` が未定義の場合はここで例外になる可能性がある（推測）。
- **既知不具合 2「開いているページから内容を取得できないことがある」の仮説（推測）**:
  1. **タブ ID 取得**: `webext.getCurrentActiveTab()`（`webext.ts:92-110`）は `tabs.query({ active: true, currentWindow: true })` に依存している。iPad 版 Orion でポップアップがモーダルで開いた際に期待するタブが返らない場合、ポップアップが `state:${tabId}:*` を引けない。
  2. **Port 生存監視による `state` 消失**: `background/index.ts:67-127` は `runtime.connect({ name: 'instance' })` で 10 秒ごとに `ping` を送り、15 秒応答がないか切断されると `state:${ncoId}:*` を削除する。iPadOS の省電力・Service Worker 停止・バックグラウンド復帰で Port が切れると、再生中でも `state` が消えてしまう。
  3. **`world: 'MAIN'` / `document_start` の挙動**: Prime Video と dアニメストアは `world: 'MAIN'` (`document_start`) で `fetch` / `XHR` をフックし、`CustomEvent`（`@webext-core/messaging/page`）で isolated world に渡している。また `page-*.content` の起動時に `checkVodEnable(vod)` が `content/index.ts` 経由の `window.postMessage` で設定を取得しているため、実行タイミングや `world: 'MAIN'` の対応状況次第で取得に失敗する可能性がある。
  4. **動画検出の `checkVisibility()`**: `vod-primeVideo.content` / `vod-niconico.content` / `vod-dmmTv.content` の `MutationObserver` が `video.checkVisibility()` を使っている。Safari/WebKit のバージョンやレイアウト状態による差異がないか確認の余地がある。
- **WXT の `-b orion` ビルド挙動（推測・ステップ 2 で要確認）**:
  - WXT でカスタムブラウザ名 `-b orion` を指定した際、`import.meta.env.BROWSER` に `'orion'` が入るか、`import.meta.env.ORION` のようなフラグが生成されるか、および `wxt.config.ts` での Chrome マニフェスト基準の扱い（`side_panel` の自動生成有無含む）は、ステップ 2 の実装・ビルド出力で確認する必要がある。
