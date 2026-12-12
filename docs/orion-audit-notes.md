# Orion 対応 調査・レビュー・修正メモ

このドキュメントは、iPadOS Orion ブラウザ環境での実機ログ解析およびコードベース全体の監査で見つかった問題点・バグ・対策案を記録するための作業メモです。

---

## 第1回調査：DMM TV 実機デバッグログからの発見と対策案

対象ログ: Orion (iPadOS) + DMM TV (`tv.dmm.com`)、2026-12-12 17:37:20 〜 17:54:21  
対象ブランチ: `orion` (`1778fca`, `v3.40.9-orion.2`)

### 発見した問題点

1. **`storage.local.onChanged` のゾンビリスナー蓄積とメモリリーク（重大・主因）**
   - **現象**: `/vod/playback/on-demand/` → `/vod/detail/` の SPA 遷移ごとに `Call: storage.removeListener-...` の直後に `JSAPI: Error: Doesn't have permission for module action. (storage)` が **ちょうど 30 回連続** で発生。
   - **箇所**: `src/utils/storage/extension.ts:61-86`（`orion` ブランチのコミット `de61ff8`）、`src/utils/settings/index.ts:164-176`
   - **内訳（30個）**:
     - `src/ncoverlay/keyboard.ts:67-125`: `settings.watch('kbd:*')` × 11
     - `src/ncoverlay/index.ts:217-221`: `SLOTS_REFRESH_SETTINGS_KEYS` の `settings.onChange` × 12
     - `src/ncoverlay/index.ts:226-243`: `settings.watch` (`comment:scale`, `comment:opacity`, `comment:fps`) × 3
     - `src/ncoverlay/index.ts:246-309`: `this.state.onChange` (`status`, `offset`, `slots`, `slotDetails`) × 4
   - **原因**: `de61ff8` は `active = false` と `try { removeListener(...) } catch {}` で例外伝播とコールバック再発火を止めているが、Orion が `removeListener` を拒否するためネイティブ側のリスナー配列から 1 件も削除されない。SPA 遷移のたびに 30 → 60 → 90… と蓄積し、クロージャが `callback` 経由で破棄済みの `NCOverlay` / `NCORenderer` / `<canvas>` / `<video>` を強参照し続けて GC されない。
   - **併発バグ（非同期レース）**: `storage.watch()` と `WebExtSettings.watch()` は `this.get(key).then(...)` 内で `this.onChange()` を登録するため、`get()` 完了前に `dispose()` されると後から `active = true` のまま解除不能なリスナーが登録される。

2. **受信者不在の `bg:timeupdate` が再生中ずっと毎秒 3〜4 回送信されている（重大）**
   - **現象**: 再生中、`common.runtimeSendMessage` が毎秒 3〜4 回高頻度で走り続けている。
   - **箇所**: `src/ncoverlay/patcher.ts:213-228`
   - **原因**: `<video>` の `timeupdate` を 250ms スロットルで `bg:timeupdate` として送信しているが、唯一の受信者は `src/entrypoints/sidepanel/CommentList/index.tsx:65-78`。Orion ビルドにはサイドパネルが存在しないため、毎秒 3〜4 回の IPC 往復と受信者不在 reject（`src/utils/messaging.ts:38` の `.catch(() => {})` で握りつぶし）が無駄に発生し続けている。

3. **クリーンアップ中断・`rAF` 再起動リーク・`MutationObserver` 永久停止リスク（中〜高）**
   - **`NCOverlay.dispose()` (`src/ncoverlay/index.ts:85-98`)**: `try ... finally` がなく、先頭の `await this.state.dispose()` が例外で止まると `renderer.dispose()` / `keyboard.dispose()` / `#port.disconnect()` / `#unregisterEventListener()` が丸ごとスキップされる。また `#disposed` フラグがないため、`dispose()` 後に非同期の `#updateRendererThreads()` が解決すると `renderer.reload()` → `requestAnimationFrame` が再起動してリークする。
   - **DMM TV `MutationObserver` (`src/entrypoints/vod-dmmTv.content/index.ts:144-170`)**: `try ... finally` がないため、`dispose()` / `setVideo()` で例外が出ると末尾の `obs.observe()` に到達せず以降の SPA 遷移検知が永久停止する。さらに `document.body` 全体（`subtree: true`）の DOM 変更ごとに `video.checkVisibility()`（強制レイアウト計算）を実行している。

4. **その他の副次要因**
   - **Port ハートビート (`src/entrypoints/background/index.ts:67-127`)**: 10秒 ping / 15秒 timeout で切断判定すると再生中でも `state:${ncoId}:*` を全削除し、その際 `storage.get()`（全ストレージ読込）を実行する。
   - **Canvas の連続再生成 (`src/ncoverlay/renderer.ts:150-170`, `src/ncoverlay/searcher.ts:450-467`)**: `autoSearch()` がスロットごとに `slotDetails` を逐次更新し、毎回 `1920x1080` Canvas と `NiconiComments` を再生成している。
   - **`src/entrypoints/content/registerStorageMessage.ts:39-41, 57-59`**: 解除後に `removeListenerMap.delete(id)` が抜けており Map エントリがリークする。

---

## 第2回調査：10領域並列監査による問題点・バグ・修正案まとめ

対象コミット: `1778fca` (`orion` ブランチ)

### A. Storage / Settings / Messaging / Proxy-Service

| 重要度 | 箇所 | 問題点・原因 | 修正案 |
|---|---|---|---|
| **High** | `src/utils/storage/extension.ts:61-86` | `onChange` ごとに `addListener`/`removeListener` を個別呼び出し。Orion で `removeListener` が拒否されゾンビリスナーとクロージャ参照が永久蓄積 | 単一ネイティブリスナー＋`Map<StorageKey, Set<Callback>>` で JS 側ディスパッチ・解除を完結（`removeListener` 不要化） |
| **High** | `src/utils/storage/extension.ts:88-100`, `src/utils/settings/index.ts:164-176` | `watch()` の非同期レース（`get()` 解決前に解除すると後から登録されリーク、かつ `get()` 中の変更を取りこぼす・未処理 reject） | `disposed` + `hasChanged` フラグを導入し、`onChange` を同期先登録＋`.catch()` |
| **High** | `src/utils/storage/extension.ts:21-29` | 複数キー `storage.get(...keys)` がキー数分の N+1 IPC を発行 | `extensionStorage.get(keys as string[])` で 1 回の IPC に集約 |
| **High** | `src/utils/storage/page.ts:29-74`, `src/entrypoints/content/registerStorageMessage.ts:6, 25-60` | `page.ts` が `onStorageMessage` の解除関数を保持・実行せずリーク、非同期登録レース・初回通知ドロップあり。`registerStorageMessage.ts` で `removeListenerMap.delete(id)` 漏れ | `page.ts` 側もモジュール単一受信＋`Map<id, cb>` + `disposed` フラグ化。`registerStorageMessage.ts` で `delete(id)` を必ず実行 |
| **High** | `src/utils/proxy-service/create.ts:32-45` | `get` トラップが `then` / `toJSON` を除外しておらず、Proxy が `Promise.resolve` 等に渡されると Thenable 誤認で RPC 誤発火＋`DataCloneError` | `p === 'then' \|\| p === 'catch' \|\| p === 'finally' \|\| p === 'toJSON'` で `undefined` を返す |
| **High** | `src/utils/proxy-service/register.ts:17-26`, `src/utils/get.ts:10-19` | ネストメソッドでルート `service` に `this` バインド、非関数・危険キー未検証、`get.ts` が例外時に途中値を返す | 親オブジェクトへ `apply`、`typeof fn === 'function'` 検証、危険キー拒否、`get.ts` 例外時は `undefined` 返却 |
| **High** | `src/utils/messaging.ts:28-40` | `content:*` で `tabId === undefined` のまま `sendMessage` を実行 | `tabId == null` なら送信せず早期 `return undefined` |
| **Med** | `src/utils/storage/extension.ts:48-59`, `src/utils/webext.ts:203-216` | `storage.local.getBytesInUse` ポリフィルが Firefox 限定で Orion で未実装時に例外 | `typeof webext.storage.local.getBytesInUse !== 'function'` の機能検出でポリフィル適用 |

### B. WebExt ラッパー / Background / Manifest / CI

| 重要度 | 箇所 | 問題点・原因 | 修正案 |
|---|---|---|---|
| **High** | `src/utils/webext.ts:329-342` | Orion background `fetch` ラッパーが `Request` インスタンス・`URL`-like・`URLSearchParams` body・`AbortSignal` 未対応 | `Request` 展開、`Headers`/`Record` 正規化、`URLSearchParams` 文字列化、`AbortSignal` 対応を追加 |
| **High** | `src/entrypoints/background/index.ts:156-185` | `webext.contextMenus.removeAll()` に存在チェック・`.catch()` がなく、Orion で `main()` 初期化が中断する恐れ | `import.meta.env.BROWSER !== 'orion'` かつ `webext.contextMenus` 存在確認＋`try/catch`・`.catch(() => {})` |
| **High** | `src/entrypoints/background/index.ts:67-127` | Port ハートビートで iPadOS サスペンド復帰時に 15 秒タイムアウトで再生中 `state` を誤削除。`dispose()` 二重実行・`postMessage` 未捕捉・`storage.get()` 全件読込 | `disposed` ガード、`postMessage` `try/catch`、タイムアウト時はタブ生存確認を実施、既知 state キー直接削除で全件読込回避 |
| **Med** | `src/utils/extension/setBadge.ts:25-44` | `setBadgeTextColor` 未実装環境で同期 `TypeError` により `setBadgeText` まで中断 | `webext.action?.setBadgeBackgroundColor?.(...)?.catch(...)` へオプショナルチェーン化 |
| **Med** | `src/entrypoints/background/clearTemporaryData.ts:10`, `migration.ts:49` | `storage.remove` に `await` 漏れ、`webext.runtime.reload()` が未ガード | `await` 追加、`typeof webext.runtime.reload === 'function'` + `try/catch` ガード |
| **Med** | `src/entrypoints/background/index.ts:143-153` | `tabs.onUpdated` が全イベントで無条件 `storage.get`（Orion では `sidePanel.setOptions` が no-op なので完全な無駄 IPC） | `import.meta.env.BROWSER !== 'orion'` でのみ登録 |
| **Med** | `src/utils/webext.ts:118-144, 310-326` | `action.openPopout` が Orion でも `windows.create` を呼ぶ。`sidePanel` no-op に一部メソッド不足 | `windows?.create` ガード＋`tabs.create` フォールバック、`sidePanel` 不足メソッド補完 |
| **Med** | `wxt.config.ts:51-53`, `package.json:10`, `.github/workflows/release-orion.yml` | Orion マニフェストの不要権限、`postversion` の全タグ push、CI の型チェック欠如 | CI に `compile` 追加等を必要に応じて検討（マニフェスト権限変更は実機影響を確認の上で慎重に対応） |

### C. NCOverlay コアエンジン (`src/ncoverlay/`)

| 重要度 | 箇所 | 問題点・原因 | 修正案 |
|---|---|---|---|
| **High** | `src/ncoverlay/index.ts:85-98`, `src/ncoverlay/patcher.ts:62-69` | `NCOverlay.dispose()` 先頭の `await state.dispose()` が失敗すると `renderer`/`keyboard`/`port`/リスナー解放が全スキップ。`NCOPatcher.dispose()` も失敗時に `#video`/`#nco` が残留 | 同期資源解放を先に実行し、非同期・外部処理は個別 `try/catch`。`NCOPatcher.dispose()` は `try ... finally` で確実に null 化 |
| **High** | `src/ncoverlay/index.ts`, `renderer.ts`, `keyboard.ts` | `#disposed` フラグ欠如により、`dispose()` 後の非同期 `#updateRendererThreads()` や `watch` で `renderer.reload()` → `rAF` が再起動してリーク。`setTimeout` も未キャンセル | `#disposed` ガードを全クラスへ導入し、各 `setTimeout` ID を保持して `dispose()` で `clearTimeout` |
| **High** | `src/ncoverlay/renderer.ts:66-85` | Canvas 破棄・置換時に `width = 0; height = 0` を設定しておらず、iPadOS WebKit の Canvas バッキングストアが即時解放されない | `#replaceCanvas` / `dispose` で旧 Canvas の `width = 0; height = 0` を設定 |
| **High** | `src/ncoverlay/searcher.ts:450-467`, `src/ncoverlay/index.ts:159-164` | `autoSearch()` がスロットごとに `slotDetails` を 1 件ずつ更新し、毎回 `1920x1080` Canvas と `NiconiComments` を連続再生成 | `#updateRendererThreads` の直列化/デバウンスまたは `slotDetails` のバッチ更新で再生成回数を集約 |
| **High** | `src/ncoverlay/index.ts:178-198`, `renderer.ts:172-223` | `waiting`/`stalled`/`ended`/`emptied` や `document.hidden` で `rAF` が止まらず空回り・コメント先行ズレ | `waiting`/`stalled`/`ended`/`emptied` で `renderer.stop()`、`!#niconicomments \|\| paused \|\| document.hidden` で停止 |
| **High** | `src/ncoverlay/patcher.ts:71-93, 187-228` | Orion で受信者不在の `bg:timeupdate` を 4Hz 送信。`setVideo()` / `loadedmetadata` の非排他・世代管理欠如、`tab?.id!` 非 null 断言 | Orion ビルドでは `bg:timeupdate` 登録スキップ。世代カウンタで競合防止、`tab?.id == null` 時は中断 |
| **High** | `src/ncoverlay/searcher.ts:132, 224-243, 275-322` | `addLoadedSlots` が除外前配列と除外後コメント配列を同一インデックスで結合し、既存スロット存在時にズレる。また `values().map(...)` が ES2025 Iterator Helpers 依存（iOS 18.3 以前でクラッシュ） | 取得対象と同一配列で `id` 紐付け、`[...values()].map(...)` に置換 |
| **High** | `src/ncoverlay/state.ts:503-513` | `NCOState.add()` が 1 件でも既存 ID があると新規分も含め配列全体をスキップ | 既存 ID を除外して未登録分のみ追加 |
| **Med** | `src/ncoverlay/keyboard.ts:15-40, 67, 127-133` | 引数なし `hotkeys.unbind()` による過剰解除、IME 変換中 (`isComposing` / `keyCode === 229`) 誤爆、不要な `async` | 自身のハンドラ参照のみ `unbind`、IME/入力要素ガード追加、不要 `async` 削除 |

### D. Prime Video フォールバック (`src/entrypoints/page-primeVideo.content/`, `vod-primeVideo.content/`)

| 重要度 | 箇所 | 問題点・原因 | 修正案 |
|---|---|---|---|
| **High** | `page-primeVideo.content/fallback.ts:455-457, 542` (`index.ts:138, 192`) | `Reflect.apply(...).catch(() => {})` が元 `fetch` のネットワークエラー・`AbortError` を握りつぶし `undefined` resolve に変質 | 呼び出し元には元の Promise をそのまま返し、フック分岐側のみ `.catch(() => {})` |
| **High** | `page-primeVideo.content/fallback.ts:587-654, 667-678` (`index.ts:200-249`) | `XHR.prototype.send` の `this.onload` 直接上書きによる副作用・多重ラップ、`responseType === 'json'` 時の `responseText` 例外 | `addEventListener('load', handler, { once: true })` に変更し、`responseType === 'json'` は `this.response` を読む |
| **High** | `page-primeVideo.content/fallback.ts:97-99` | `vodPlaylistedPlaybackUrls` が `{ error: ... }` を含むと `??` が短絡して HLS (`vodPlaybackUrls`) にフォールバックしない | `resources?.vodPlaylistedPlaybackUrls?.result?.playbackUrls ?? resources?.vodPlaybackUrls?.result?.playbackUrls` |
| **High** | `page-primeVideo.content/fallback.ts:353-363` | 予告編・次話プリフェッチ（`videoMaterialType !== 'Feature'`）でも `lastPlaybackRequest` が上書きされ `getPlaybackInfo()` が破綻 | `videoMaterialType !== null && videoMaterialType !== 'Feature'` や `!titleId` を除外 |
| **Med** | `page-primeVideo.content/fallback.ts:246-265, 139-152, 72-75, 445` | `mergeResourceEntry` の `durationMs: null` 混在による `ambiguous` 永続汚染、`getTrickplayKeys` 単一不正 URL で全体中断、`<video>` 強参照リーク、`installNetworkHooks` 再入ガード欠如 | 同一 `titleId` で片方 `null` なら非 `null` 採用、`convertURL` を要素単位 `try/catch`、`WeakRef` 化、`installed` ガード追加 |
| **High** | `vod-primeVideo.content/index.ts:98-124` | `MutationObserver` の `try/finally` 欠如、初回スキャン欠如、`dispose()` 後の新 `<video>` 取りこぼし | `try/finally` + 共通安全な監視パターンへ統一 |

### E. その他 VOD コンテンツスクリプト・Plugin

| 重要度 | 箇所 | 問題点・原因 | 修正案 |
|---|---|---|---|
| **High** | 全 12 VOD の `MutationObserver` (`vod-*.content/index.ts`) | `try/finally` 欠如により 1 回の例外で監視が永久停止。`document.body` 全監視での `checkVisibility()` 連発（強制レイアウト負荷＋iOS 17.3 以前で未実装例外） | 共通の安全可視性判定（`!video.isConnected` 先出し＋`typeof checkVisibility === 'function'` ガード）と `try/finally` 保護を導入 |
| **High** | `vod-niconico.content/index.ts:28, 32-46, 117-120` | `patcher.dispose()` 時に `onChangeRemoveListener?.()` 未呼び出し（リーク）、`NCOverlay` クラス再付与不整合 | `dispose()` 時に必ず解除し、`classList.toggle('NCOverlay', Boolean(newDetail?.length))` に統一 |
| **High** | `vod-nhkOne.content/index.ts:62-70, 73-127` | `tvEpisode` / `jikkyoKakologParams` が `getInfo` 冒頭でリセットされず SPA 遷移時に前番組の実況過去ログが汚染 | `getInfo` 先頭で `null` リセット |
| **High** | `plugin-{abema,tver,bandaiChannel}.content/windowSizeFullscreen.ts` | `requestFullscreen` Proxy が対象分岐で `Promise` を返さず `undefined` 返却。また `Element.prototype.requestFullscreen` 未定義時にクラッシュ | `return Promise.resolve()` を返し、`if (!_requestFullscreen) return` ガードを追加 |
| **High** | `page-dAnime.content/index.ts:54-83`, `page-unext.content/index.ts:78-203` | `dAnime` の `this.onload` 上書き＆`responseType` 未考慮、`U-NEXT` の `fetch` Proxy が全対象外リクエストで `throw new Error()` 生成＆応答ブロック | `dAnime` は `addEventListener('load', ..., { once: true })`、`U-NEXT` は同期 `apply` で元 Promise を即返却 |
| **Med** | `vod-{dmmTv,tver,bandaiChannel,fod,hulu,netflix,unext}.content` | `nco.video.duration ?? 0` が WebKit HLS の `NaN`/`Infinity` を通過させる | `Number.isFinite(...) ? ... : 0` で正規化 |

### F. Orion UI / Popup / Hooks / API

| 重要度 | 箇所 | 問題点・原因 | 修正案 |
|---|---|---|---|
| **High** | `src/entrypoints/popup/MainTabs/Settings/StorageSizes.tsx:15-25` | `webext.storage.local.onChanged.removeListener` 直接呼び出し（Orion で例外リスク）、`getBytesInUse` の `.catch()` 欠如 | `active` フラグ＋`try/catch`、`Promise.all` + `.catch(() => {})` + `Math.max(0, ...)` |
| **High** | `src/components/ExportSettingsModal.tsx:56-62`, `ImportSettingsModal.tsx:32-36` | `webext.downloads.download` 未ガード＆失敗時 `revokeObjectURL` 漏れ、`clipboard.readText()` 未 `try/catch` | `try/finally` revoke + `<a download>` フォールバック、`clipboard.readText()` を `try/catch`＋トースト通知 |
| **High** | `src/utils/extension/capture.ts:29-41` | `windows.create({ type: 'popup' })` が Orion iOS で非互換（デフォルト `'window'` モードで失敗） | Orion または `windows?.create` 不在時は `webext.tabs.create({ url })` へフォールバック |
| **High** | `src/components/SlotItem/AddButton.tsx:17-27`, `ButtonsOverlay.tsx:18`, `SlotItem/index.tsx:212` | ホバー依存 `opacity-0 hover:opacity-100` でタッチ環境でボタン不可視、`AddButton` 二重クリック発火、`min-w-0` 欠如 | `[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:hover:opacity-100`、二重発火防止、`min-w-0` 追加 |
| **High** | `src/components/SettingsInput/KbdShortcut.tsx:142-146`, `SettingsInput/index.tsx:73-75` | `KbdShortcut` の `useEffect` が `initConditional` 解除関数を返し忘れ。`SettingsInput` が ES2025 `values().every/some` 依存 | `return () => cleanup?.()` 追加、`[...conditionMap.values()].every/some` に置換 |
| **High** | `src/hooks/useStorage.ts:25-58`, `src/hooks/useNco.ts:22-56` | `get().then()` にキャンセル判定・`onChange` 優先・`.catch()`・依存配列 `[key]` が欠落 | `cancelled` + `updatedByListener` / 世代カウンタ + `.catch()` + `[key]` 依存配列へ修正 |
| **Med** | `src/entrypoints/popout/open.ts:12-16` | `shouldOpenPopout()` が `webext.isFirefox` 確認前に `getPlatformInfo()` を無防備呼び出し | 先頭で `if (!webext.isFirefox) return false` ＋ `try/catch` |
| **High** | `src/utils/api/` (`searchNiconico.ts`, `getNiconicoComment.ts`, `getJikkyoKakolog.ts`, `searchSyobocal.ts` 等) | `ncoApiProxy.*` 呼び出しに `try/catch` がなく、通信切断・タイムアウト時に UI の `isLoading` が固まる。`searchNiconicoByIds` の `Promise.all` 全滅 | 各 API ラッパーで `try/catch` → `null` 返却、`Promise.allSettled` 化、`Date` の UNIX 秒正規化 |

---

## 修正実施計画（ループ単位）

各バッチごとに「実装 → サブエージェント2体レビュー → 修正 → サブエージェント2体レビュー → 型チェック・Orionビルド検証 → コミット＆push (`origin/orion`)」を実施する。

1. **バッチ 1**: Storage 単一リスナー化・`watch` レース・`page.ts` / `registerStorageMessage.ts`・`bg:timeupdate` スキップ・`webext.ts` Orion 互換強化
2. **バッチ 2**: `NCOverlay` / `NCORenderer` / `NCOKeyboard` / `NCOPatcher` / `NCOSearcher` / `NCOState`・`background`・`proxy-service` / `messaging` の安定性・リーク修正
3. **バッチ 3**: Prime Video `fallback.ts` / `index.ts`・全 VOD `MutationObserver` 堅牢化・`vod-niconico` / `vod-nhkOne` / `plugin-*` 修正
4. **バッチ 4**: Orion UI (`StorageSizes`, `Export/ImportSettingsModal`, `capture.ts`, `SlotItem`, `KbdShortcut`, `SettingsInput`, `popout/open.ts`)・`hooks` (`useStorage`, `useNco`)・`api` エラー耐性・`docs/orion-changes.md` 同期

---

## 修正実施結果（全 4 バッチ完了）

すべてのバッチについて「実装 → サブエージェント 2 体レビュー → 修正 → サブエージェント 2 体再レビュー（LGTM） → 型チェック・Orion ビルド検証 → コミット」を完了しました。

| バッチ | コミット | 主な内容 |
|---|---|---|
| **監査メモ** | `63ea175` | 実機ログ解析と 10 領域並列監査の結果・修正計画を記録 |
| **バッチ 1** | `3c6acb9` | `storage.onChange` を単一ネイティブリスナー＋`Map<key, Set<cb>>` 化し Orion の `removeListener` 権限エラー・ゾンビリスナーを解消、`watch()` 非同期レース修正、`storage/page.ts` と `registerStorageMessage.ts` のリーク修正 |
| **バッチ 1** | `7e0c314` | Orion で受信者不在の `bg:timeupdate` 4Hz 送信を停止、`NCOPatcher` の世代管理・`dispose` 堅牢化、`webext.ts` の `fetch` / `getBytesInUse` / `sidePanel` / `openPopout` 互換性強化 |
| **バッチ 2** | `a67f2f7` | `NCOverlay.dispose()` の同期資源先行解放・`#disposed` ガード、`NCORenderer` の旧 Canvas `width = height = 0` 解放・`rAF` 停止制御、`NCOKeyboard` の安全解除・IME ガード、`NCOSearcher` / `NCOState` のバッチ更新・ES2025 回避・既存 ID 除外 |
| **バッチ 2** | `1a0b3d5` | `background` の Port 監視（タブ生存確認・既知 state キー直接削除）・`contextMenus` / `tabs.onUpdated` の Orion ガード、`setBadge`・`clearTemporaryData`・`migration`・`proxy-service`・`get`・`messaging` の安全性強化 |
| **バッチ 3** | `3cbf53d` | `page-primeVideo` フォールバック（`fetch` reject 透過、`XHR` `addEventListener('load', ..., { once: true })`、`vodPlaybackUrls` フォールバック、予告編除外、`WeakRef`、再入ガード）および `page-dAnime` / `page-unext` のフック修正 |
| **バッチ 3** | `d5cfcb4` | 共通可視性判定 `isElementVisible` 導入、全 13 VOD スクリプトの `MutationObserver` `try/finally` 保護・`duration` 有限値正規化、`vod-niconico` / `vod-nhkOne` リーク・汚染修正、`plugin-*` フルスクリーン Proxy 修正 |
| **バッチ 4** | `84e82be` | `StorageSizes` の `try/catch` + `seq` ガード、`ExportSettingsModal` の `<a download>` フォールバック・キャンセル除外・Blob URL 解放、`ImportSettingsModal` のクリップボード例外処理、`capture.ts` の `tabs.create` フォールバック、`SlotItem` のタッチ環境対応、`SettingsInput` の ES2025 回避・`KbdShortcut` cleanup、`popout/open.ts` ガード、`Directories.tsx` の ref / アンマウント修正 |
| **バッチ 4** | `4ddc8e2` | `useStorage` / `useNcoState` の `key` 追従・状態リセット・非同期レース・アンマウント保護、`searchNiconico` / `getNiconicoComment` / `getJikkyoKakolog` / `searchSyobocal` / `getNicologComment` のエラー耐性・パラメータ検証強化 |

### 最終検証結果

- 型チェック (`bun --bun x tsc -p tsconfig.json --noEmit --skipLibCheck`): **エラー 0 件**（既存の型エラー 3 件も含めすべて解消）
- Orion ビルド (`bun --bun x wxt build -b orion .`): **成功**
