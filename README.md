<div align="center">

![RelayClient](docs/banner.png)

**繁體中文** · [English](README.en.md)

把手上的 SOCKS / HTTP 代理，變成 **多個本地端口 · 多層串接 · 指定程式走代理**；斷線時受保護的程式一律封鎖，不會外洩真實 IP。

[![CI](https://github.com/guan4tou2/relay-client/actions/workflows/ci.yml/badge.svg)](https://github.com/guan4tou2/relay-client/actions/workflows/ci.yml)
![Platform](https://img.shields.io/badge/platform-Windows%2010%20%2F%2011-0078D6)
![Electron](https://img.shields.io/badge/Electron-44-47848F)
![Engine](https://img.shields.io/badge/TUN-sing--box-4470c4)
![Tests](https://img.shields.io/badge/tests-571%20passing-2f9e78)
[![Release](https://img.shields.io/github/v/release/guan4tou2/relay-client?color=8cb0ef)](https://github.com/guan4tou2/relay-client/releases)
![License](https://img.shields.io/badge/license-MIT-blue)

</div>

---

## 為什麼用 RelayClient？

如果你在 Linux 上用 proxychains 串過代理，RelayClient 可以想成它的 Windows 圖形版。差別是它不只做串鏈，還能同時開好幾個本地端口、各綁不同的代理或整條鏈，也能直接指定某支程式走哪一條路。

一般代理工具通常只做一件事：要嘛**攔截個別程式的連線**幫你轉走（Proxifier、ProxyCap、WideCap），要嘛做一個**靠規則自動分流的隧道**（Clash / Mihomo，要寫 YAML 設定，主打 Shadowsocks / VMess / Trojan 那類協定）。

**RelayClient 兩種都做**，但刻意只支援最單純的 **SOCKS5 / SOCKS4 / HTTP / HTTPS** 代理：不用寫 YAML，也不碰 Shadowsocks / VMess 那類協定。開源、免費。「多個本地端口」和「用虛擬網卡攔截指定程式」可以同時用，全在一支原生 app 裡。

## 功能

- **多端口路由**：每個本地端口綁定各自的代理（或一整串代理），彼此獨立、可同時開。例如 Chrome 指到 `127.0.0.1:10810`、爬蟲指到 `:10811`，各自從不同節點出網。
- **多層串接（串鏈）**：連線依序繞過好幾台代理再出網，`你的程式 → A → B → C → 目標`，等同 proxychains，每條路由分開設定。
- **指定程式走代理**：依程式名稱或完整路徑，把某些程式的連線導去代理、其餘直連，效果類似 Proxifier。底層是 [sing-box](https://github.com/SagerNet/sing-box) 的虛擬網卡（TUN）引擎，連本身沒有 proxy 設定的程式也管得到。
- **可組合的分流規則**：一條規則能同時吃 **程式 × 目的地 × 埠 × 協定**（全部條件都成立才命中），例如「`chrome.exe` 連 `*.netflix.com:443` 走日本節點」。目的地可以是網域、IP 網段、關鍵字，或用規則庫比對的**地區（GeoIP）與網站分類（GeoSite）**；走向可以是直連、某條路由，或直接**封鎖**。規則由上往下比對，第一條命中即生效，可拖曳排序。
- **三種模式**：`規則` 依規則表分流、`全域` 所有流量走同一條路由、`直連` 全部不經代理。切換不需重新提權，虛擬網卡與斷線保護維持運作。
- **內建「本機與內網 → 直連」**：釘在規則表最前面，可停用不可刪。避免印表機／NAS／路由器管理頁被送進代理（Proxifier 與 ProxyBridge 也都內建同樣的保護）。
- **規則模擬器**：輸入網域或 IP，直接看出會命中第幾條規則、走哪條路——用的是和引擎完全相同的比對順序。
- **斷線保護（Kill-switch）**：分流引擎萬一意外掛掉，會自動以封鎖模式重建虛擬網卡，把受保護的程式擋下來，網域與地區規則同樣受保護。**依程式**指定的保護另有一道 Windows 防火牆規則，引擎中止的當下就擋，不必等封鎖模式重建。⚠️ 純網域／IP 規則與全域模式沒有程式可比對，從引擎中止到封鎖生效之間仍有約 5 秒空窗（[#3](https://github.com/guan4tou2/relay-client/issues/3)）。
- **其他日常功能**：一鍵開關系統代理、測連線延遲、每條路由的流量統計、串接路徑即時狀態、深色／淺色／跟隨系統主題、縮到系統匣、開機自動啟動、設定匯入匯出、自動更新。
- **安全設計**：畫面與系統權限隔離、內容安全政策（CSP）鎖死、完全離線，不連任何遠端字型或 CDN。

## 唯讀 MCP

在「設定 → MCP」開啟「啟用唯讀 MCP」（預設關閉），選擇格式後按「複製 MCP 設定」。

- Codex 選「Codex · TOML」，將複製的區段加入 `~/.codex/config.toml`。若已存在 `[mcp_servers.relayclient]` 和對應的環境變數區段，請取代舊區段，保留其他設定。
- 使用 JSON 的用戶端可將 `mcpServers.relayclient` 合併到現有設定。

儲存後讓用戶端重新連線。使用期間須保持 RelayClient 執行，可縮到系統匣。Windows 可攜版與 Linux AppImage 另需 PATH 中可用的 Node.js 22 或更新版。

設定含本機存取金鑰，請勿公開或提交到版本庫。關閉開關會中斷連線並撤銷金鑰，下次開啟需重新複製。單純重開程式會沿用原授權。傳輸使用 stdio 與本機 IPC，不開 TCP 監聽埠。

- `get_status`、`get_diagnostics` 查詢引擎、系統代理、斷線保護及未執行的已啟用路由。
- `list_routes`、`get_traffic_stats` 列出路由及各執行中路由本次啟動以來的流量。路由代號依目前排序產生，重排後請重新查詢。
- `list_rules` 列出規則順序、條件類型與走向。`simulate_rule` 以 `host` 和選填的 `exe`、`port`、`network` 模擬設定，不連線到目標。`validate_config` 與介面共用相同的設定檢查。MCP 不提供修復或復原操作。

工具不提供修改操作，也不回傳代理帳密、完整程式路徑、規則目的地清單或原始紀錄。模擬結果可透露指定條件是否命中規則，請只授權可信任的用戶端。

## 1.9.2 操作指南

「設定檢查通過」只代表路由、串鏈和規則參照有效。到「管理 → 健康檢查」分別查看本機埠是否監聽，以及上次代理請求、上游測試失敗或手動串鏈測試的結果。無紀錄時不推定可用。預設走向最近失敗時，手動啟動分流前會顯示警告，取消後可先檢查上游。程式不會自行換站。

Codex 可用 `validate_config` 核對設定，再用 `get_diagnostics` 的 `routeHealth` 查看每條路由的最近結果、來源、時間與失敗類別。此查詢不會主動連網。`get_traffic_stats` 中的 `connections` 包含等待握手或上游的 `pending` 及通道已建立的 `established`。通道建立不保證網站回應成功。

- **總覽與健康檢查**　按總覽的服務狀態，分開查看設定、分流引擎、MCP 服務、本機監聽和上次串鏈測試。檢查會嘗試短暫綁定未執行的本機埠，不會自動啟用路由。選「設定測試目標」後才能手動建立通往該目標的代理串鏈。成功表示當次代理握手及 TCP 通道建立成功，不保證網站或 TUN 可用。
- **伺服器**　卡片或表格共用搜尋、收藏、群組與排序。趨勢保留最近 20 次測試，紅色代表失敗，滑鼠移至圖表可查看時間和延遲。
- **監控 → 即時連線**　每 1.5 秒讀取本機 SOCKS5 與 HTTP 代理的握手、等待上游及已建立連線，最多 2,000 筆。視窗隱藏時停止定時查詢，收到路由連線歸零或停止通知時只移除該路由的即時項目。回到前景會立即重新查詢。手動暫停時保留原畫面，按「繼續更新」才刷新。Windows 會嘗試以本機端口配對程式，找不到時顯示未知。右鍵複製欄位，或按「建立規則」檢閱草稿。遮蔽模式隱藏程式、目的地和走向，停用複製與新增。此模式不修改原有的活動紀錄設定。
- **引擎命中**　獨立顯示最近 5 分鐘內最多 300 筆可解析的引擎決策，包含直連。即時表中的「可能」僅在目的地、走向與時間相符且候選唯一時提示。命中序號依事件發生時的規則順序顯示。
- **設定 → MCP**　可測試 stdio 連線、查看已通過驗證的連線數與工具，並在確認後換鑰。金鑰更新會中斷既有用戶端，需重新複製設定。最近 30 筆呼叫僅在服務記憶體保留名稱、時間及結果狀態。
- 啟用內網直連時，localhost 與本機迴圈 IP 都走直連。快捷鍵與自訂排列沿用既有設定。

## 總覽

### 健康檢查與修復

在總覽按設定檢查結果，或在其他頁面按頂端的「健康檢查」。檢查會找出無效或重複的本機埠、空串鏈、遺失的上游伺服器，以及指向已刪除或停用路由的規則、預設走向和全域走向。此設定檢查不會測試外部連線。實際本機埠狀態可在「管理 → 健康檢查」查看。

1. 埠號或串鏈異常時，按「編輯路由」修正。若有多條路由使用同一埠，先解決衝突。
2. 失效走向可逐項勾選或全選，指定一條可用路由後按「預覽修復」。若各項需要不同路由，請分批套用。
3. 確認影響範圍後按「套用修復」。正在執行的引擎會重新載入，停止中的引擎維持停止。本次執行期間，相關設定未變動時可「復原上次修復」。舊的失效走向也會隨之還原。

總覽可切換近七天用量與所有執行中路由最近 60 秒的合計速率。路由列的「首跳」顯示第一台伺服器上次測試結果，滑鼠移上去可看時間，並不代表整條鏈的即時狀態。

### 1.5.0 Windows 診斷與復原

在設定搜尋「診斷」，按「啟動診斷」後重現問題，再匯出 JSON。診斷預設關閉，最多記錄 10 分鐘。報告含版本、時間、用量與類別統計，不含原始訊息、規則內容、地址或帳密。匯出檔由你自行保管。重開程式後記憶體內的診斷紀錄會消失。

- 草稿只保留變更的名稱與群組，停止輸入約 0.6 秒後加密寫入。異常重開時可選擇回填，超過 24 小時在讀取時清除。全新使用者資料夾首次初始化時，立即斷電可能使草稿無法解密。
- 系統匣消失可從設定手動重建。若設定損毀，會保留原檔，從「設定備份」選擇可用版本還原。
- 安裝版透過程式下載更新前，若有本機安裝快取，會保留一份供手動回復，約需 100 MiB。可按「顯示先前安裝檔」定位。請先備份設定並確認原始來源、簽章或可信校驗值，結束程式後再執行。若程式無法開啟，可在使用者資料目錄下的 `rollback` 找到檔案。沒有快取時請保留原安裝檔。

### 1.4.0 工作區

- 用 `Ctrl+K` 搜尋或回到最近操作的項目。搜尋字詞只保留在本次工作階段，可在設定清除。
- 用 `Ctrl+S` 儲存正在編輯的表單。尚未儲存的修改會在離開前提示。
- 用 `Ctrl+Shift+P` 顯示只有彙總數字的隱私畫面。右上角的迷你視窗按鈕可切換至置頂模式，按 `Esc` 返回。畫面隱藏不會清除原始資料。
- 可拖曳總覽卡片調整順序，或使用「自訂卡片」。在每日趨勢圖上拖曳選取日期範圍。
- 在設定搜尋「快捷鍵」、「側欄」或「資源監視器」。監視器只在展開且設定頁可見時每五秒更新。

![RelayClient 1.4.0](docs/workspace-1.4.png)

| 總覽（多條路由）| 指定程式走代理 |
|---|---|
| ![dashboard](docs/screenshot-dashboard.png) | ![split](docs/screenshot-split.png) |
| **伺服器（上游代理清單）** | **設定** |
| ![servers](docs/screenshot-servers.png) | ![settings](docs/screenshot-settings.png) |

## 運作原理

RelayClient 有**兩種可以同時使用的路由方式**：自建本地端口（方式 A），以及虛擬網卡分流（方式 B／C——同一張網卡，一個看「誰在連」、一個看「連去哪」）。

### 方式 A — 自建本地端口

每條*路由*會開一個本地端口（`127.0.0.1:<port>`），對你的程式提供 SOCKS5 或 HTTP，再把連線轉發到上游代理（單跳或多層串接）。各路由彼此獨立，可以多條同時開、各自從不同節點出網。支援 proxy 設定的程式（瀏覽器、curl、git）指過來就好，不用裝驅動、不攔截系統。

```mermaid
flowchart LR
  B[瀏覽器] -->|"127.0.0.1:10810"| R1["路由 1 · SOCKS5"]
  C[爬蟲] -->|"127.0.0.1:10811"| R2["路由 2 · 串接"]
  R1 --> U1[上游 A]
  R2 --> H1[中繼 B] --> H2[中繼 C] --> T((網際網路))
  U1 --> T
```

### 方式 B — 指定程式走代理（虛擬網卡 / TUN）

有些程式不能自己設定 proxy。這時引擎會建立一張**虛擬網卡（TUN）**，依「程式」來分流：一條規則把 `chrome.exe` 送進某條路由，沒被規則命中的就走直連。app 和引擎**永遠略過自己的流量**（不攔自己），這樣「本地中繼 → 上游代理」的連線才不會被虛擬網卡再抓回去繞圈，從設計上就避免了無限迴圈。

```mermaid
flowchart LR
  A1["chrome.exe（規則 → 路由 1）"] --> TUN{{虛擬網卡引擎}}
  A2["其他程式（預設）"] --> TUN
  TUN -->|命中規則| RP["127.0.0.1:10810 → 上游代理"]
  TUN -->|預設直連| D[直連]
  RP --> Net((網際網路))
  D --> Net
```

### 方式 C — 依網域 / 地區(GeoIP) 分流（同一張虛擬網卡）

同一張虛擬網卡上，除了「這支程式是誰」，也能問「這條連線要去哪」。**兩者可以寫在同一條規則裡**——條件全部成立才命中，例如「`chrome.exe` 連 `*.netflix.com` 的 443 埠」。目的地條件可以是網域（預設含子網域，加 `=` 表示完全相符）、IP 網段、關鍵字，或用**規則庫**比對的地區（GeoIP）與網站分類（GeoSite）；走向是直連、某條路由，或直接封鎖。

規則由上往下比對，第一條命中即生效，可拖曳調整優先序。最前面固定一條內建的「本機與內網 → 直連」（可停用不可刪），避免內網流量被送進代理。

網域條件需要嗅探（sniff）TLS 的 SNI 或 HTTP 的 Host 才拿得到網域——**只有真的存在網域條件時才會開啟嗅探**，純 IP／地區／埠／協定條件不需要，效能不受影響。

```mermaid
flowchart LR
  A["任何程式"] --> TUN{{虛擬網卡引擎}}
  TUN -->|"*.netflix.com"| RP1["路由：日本節點"]
  TUN -->|"geoip-tw（台灣 IP）"| D[直連]
  TUN -->|"geosite-category-ads-all"| B[["封鎖"]]
  TUN -->|"其餘"| DEF["預設走向"]
```

規則庫是 sing-box 的 `.srs` 檔，**預設不會下載任何東西**；使用者按下下載才連網（來源限定 GitHub 的官方 rule-set 倉庫），也可以完全離線匯入自己的 `.srs` / `.json`。格式與手動設定方式見 **[RULES.md](RULES.md)**。

### 斷線保護（Kill-switch）

引擎意外中止時（是它自己掛掉，不是你按停止），RelayClient 會立刻用封鎖模式重建虛擬網卡：受保護的程式流量直接丟棄，其他程式照常，同時跳出紅色提示讓你選「重新連線 / 停用」。整個過程完全不動 Windows 防火牆，用的是跟平常分流同一套機制，所以不會多出防毒或監控軟體會特別留意的新行為。

## 與 ProxyBridge · Proxifier · WideCap · Clash · ProxyCap 的差異

> ✅ 有 · ➖ 部分／受限 · ❌ 無。力求公允，不是為了贏。

| | **RelayClient** | [ProxyBridge](https://github.com/InterceptSuite/ProxyBridge) | Proxifier | WideCap | Clash / Mihomo | ProxyCap |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| 授權 / 價格 | **MIT · 免費** | MIT · 免費 | 商業付費 | 免費、閉源 | 開源 | 商業付費 |
| 開源 | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ |
| 上游代理類型 | SOCKS5/4 · HTTP(S) | SOCKS5 · HTTP | SOCKS4/5 · HTTP(S) | SOCKS · HTTP | SS · VMess · Trojan · SOCKS · HTTP … | SOCKS4/5 · HTTP(S) · SSH |
| 攔截方式 | 虛擬網卡（TUN，sing-box） | WinDivert 驅動 | 系統掛鉤 | 系統掛鉤 | 虛擬網卡（TUN） | 自家驅動 |
| 指定程式走代理 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **多個本地端口、各綁不同代理／串接** | ✅ **核心特色** | ❌ | ➖ 只有單一規則集 | ➖ | ➖ 單一綜合端口 | ➖ |
| 多層串接 | ✅ 每條路由都能 | ❌ | ✅ | ➖ | ✅ 代理群組 | ✅ |
| 指定程式的**斷線保護** | ✅ 依程式：防火牆當下就擋；➖ 純網域規則：約 5 秒後才封鎖（[#3](https://github.com/guan4tou2/relay-client/issues/3)） | ➖ 有封鎖規則，非 fail-closed | ➖ | ❌ | ➖ 只有全域 | ➖ |
| 依網域自動分流 | ✅ | ✅ 主機名稱＋萬用字元 | ✅ | ❌ 只能依程式 | ✅ **強** | ✅ |
| 依地區(GeoIP) 自動分流 | ✅ | ❌ | ✅ | ❌ | ✅ **強** | ✅ |
| 同一條規則組合「程式 × 目的地 × 埠 × 協定」 | ✅ | ✅ | ✅ | ❌ | ➖ 要寫 YAML | ✅ |
| UDP | ➖ 看上游支不支援 | ✅ 完整 | ✅ | ➖ | ✅ | ✅ |
| 設定方式 | 圖形介面 | 圖形介面 ＋ 命令列 | 圖形介面 | 圖形介面 | YAML（另有圖形介面） | 圖形介面 |
| 平台 | Windows 10/11 | Win · macOS · Linux | Win · macOS | Windows | 跨平台 | Win · macOS |

**白話說**

- **對比 [ProxyBridge](https://github.com/InterceptSuite/ProxyBridge)**：兩邊都是 MIT、都做「指定程式走代理」，但走的路不一樣。ProxyBridge 用 **WinDivert 驅動**在封包層攔截，跨 Windows / macOS / Linux，**UDP 支援最完整**，還有命令列可以腳本化；規則能依程式、IP、端口、通訊協定與主機名稱（支援萬用字元）。RelayClient 用 **虛擬網卡（TUN）**，只做 Windows，但多了 ProxyBridge 沒有的三件事：**多個本地端口各綁不同代理／串接**、**多層串接（proxychains）**、以及**指定程式的斷線保護**（依程式的保護由防火牆當下擋住；純網域規則仍有約 5 秒空窗，見 [#3](https://github.com/guan4tou2/relay-client/issues/3)）；地區(GeoIP) 分流也是 ProxyBridge 沒有的。規則模型（單一規則表、`程式 × 目的地 × 埠 × 協定` 可組合、動作分 直連/代理/封鎖）則是直接參考 ProxyBridge 的設計。反過來，如果你要的是跨平台、完整 UDP、或不想要虛擬網卡，ProxyBridge 更合適。
- **對比 Proxifier / ProxyCap**：它們是成熟的**商業**軟體，可以依「主機 / 端口 / 程式」設很細的規則，規則引擎與圖形介面都比較完整。RelayClient 免費開源，多了「多個本地端口各綁一串代理」和「指定程式的斷線保護」；網域／地區規則引擎與圖形介面都已完成。
- **對比 Clash / Mihomo**：Clash 支援 Shadowsocks/VMess/Trojan 一堆協定、能依網域和地區自動分流，但要寫 YAML。RelayClient 刻意簡單：只吃單純的 SOCKS/HTTP 代理、依「程式」或「端口」分流、完全不用寫設定檔。想要協定多樣＋規則引擎就用 Clash；只有幾台 SOCKS5 想要指定程式＋多端口＋串接的圖形介面就用 RelayClient。
- **對比 WideCap**：老牌 Windows 代理工具、幾乎停止維護；RelayClient 是現代、開源、還多了串接與斷線保護的替代品。
- **對比 proxychains**：proxychains 是 Linux 終端機工具，用 `LD_PRELOAD` 掛住你啟動的那支指令來串代理鏈；RelayClient 等於把它搬上 Windows GUI，改用虛擬網卡從網路層攔，因此連沒設 proxy、靜態編譯或走 UDP 的程式都管得到，也能對已經在跑的程式按名字套規則。反過來，proxychains 更輕、可腳本化、不用管理員權限。

### 什麼情況選誰

| 你的情況 | 最適合 |
|---|---|
| 「有幾台 SOCKS5/HTTP 代理，想要指定程式走代理＋多個本地端口＋串接，而且免費」 | **RelayClient** |
| 「要跨平台（Win/mac/Linux）、要完整 UDP、或想用命令列自動化，開源免費」 | ProxyBridge |
| 「需要依網域／地區自動分流的成熟圖形介面，或要用 Shadowsocks/VMess/Trojan」 | Clash / Mihomo |
| 「想要打磨成熟的商業軟體、依主機／端口設很細的規則」 | Proxifier / ProxyCap |

## 平台支援

| | 方式 A（本地端口 · 串接） | 方式 B/C（指定程式 · 網域/地區分流） |
|---|:---:|:---:|
| **Windows 10/11** | ✅ 已發行 | ✅ 已發行 |
| Linux | ➖ 已加打包（AppImage / deb），尚未實機驗證 | ➖ 程式碼已就緒（`setcap cap_net_admin` 一次授權即可），尚未實機驗證 |
| macOS | ➖ adapter 已寫、有測試 | ❌ 暫不開發（TUN 必須 root，且需要一支經簽章的特權助手） |

核心邏輯（本地端口、串接、規則生成、規則庫）本來就與 OS 無關；平台差異全部收斂在
`src/platform/` 的 adapter 裡，CI 在 Windows 與 Linux 兩個 runner 上跑同一套測試。
adapter 的邏輯刻意與執行主機無關（固定用 `path.win32` / `path.posix`），
所以 darwin adapter 即使沒有 macOS runner 也照樣被測到。

## 安裝

到 **[Releases](../../releases)** 下載最新版：

| 檔案 | 說明 |
|---|---|
| `RelayClient-Setup-x.y.z.exe` | 安裝版 —— 會**自動更新** |
| `RelayClient-Portable-x.y.z.exe` | 免安裝，手動更新 |

日常使用建議選安裝版。免安裝版可直接執行，每次啟動時會解壓到暫存目錄。兩版預設都使用目前 Windows 使用者的 `%APPDATA%\RelayClient` 設定資料夾。只複製 EXE 到另一台電腦不會帶走設定。更新免安裝版前請先從系統匣完整結束程式，再替換 EXE。

> 目前未做程式碼簽章，首次執行時 Windows SmartScreen 可能跳警告：按**更多資訊 → 仍要執行**即可。指定程式走代理的功能需要一次 UAC（系統管理員授權）來建立虛擬網卡，其他功能都不需要特別權限。

## 從原始碼建置

```bash
npm install
# 放入虛擬網卡引擎執行檔（需以 with_gvisor tag 編譯，才有 TUN 功能）：
#   engine/sing-box.exe        ← 基於授權與檔案大小，本 repo 不含此檔
npm test          # 277 個單元測試
npm run dist      # → dist/RelayClient-Setup-*.exe 與免安裝版
```

引擎使用 [sing-box](https://github.com/SagerNet/sing-box)；打包前請把以 `with_gvisor` 標籤編譯的 `sing-box.exe` 放到 `engine/sing-box.exe`。路由設定檔格式見 **[ROUTES.md](ROUTES.md)**，網域／地區規則見 **[RULES.md](RULES.md)**。

## 自動更新與發佈新版

安裝版會自動向 GitHub Releases 檢查更新（比對版本號）。要**發佈新版**只要：

```bash
# 1) 改 package.json 的 version（例如 1.1.1）
# 2) 打一個版本 tag 推上去 —— GitHub Actions 會自動跑測試、抓引擎、打包、發佈 Release
git tag v1.1.1 && git push origin v1.1.1
```

`.github/workflows/release.yml` 會依序：跑測試 → 下載 sing-box 引擎 → 打包 → 發佈到 Releases（含自動更新所需的 `latest.yml`）。

## 安全性

（以下較技術，給想了解實作的人看）

- **畫面與系統隔離**：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`——網頁畫面碰不到 Node/系統。
- **內容安全政策（CSP）**：`default-src 'self'`，禁止載入任何遠端資源，完全離線運作。
- **導覽防護**：禁止開啟外部視窗、禁止跳轉到外部網頁。
- **防迴圈**：app 與 `sing-box` 一律略過自己的流量。
- **密碼保護**：伺服器密碼與憑證庫以作業系統的加密儲存（Windows DPAPI／macOS 鑰匙圈／Linux libsecret，經由 Electron `safeStorage`）加密後再寫進設定檔；這台機器不支援加密時會在紀錄裡明講。
- **HTTPS 代理憑證驗證**：預設驗證代理伺服器的 TLS 憑證。使用自簽憑證的代理可在該伺服器設定開啟「略過憑證驗證」（列表會以琥珀色標示）。升級前就存在的 HTTPS 伺服器會先沿用舊的不驗證行為。
- **外部輸入檢查**：匯入檔裡的路由 id／埠號、送進系統設定的埠號、要啟動的程式路徑都會先驗證。

## 架構

```
main.js            Electron 主程式進入點 — 只管啟動順序、單一實例、結束清理
src/main/          主程式各功能：視窗/系統匣 · 系統代理 · 伺服器 · 路由 · 實例分流 · 分流引擎 ·
                   斷線保護 · 規則庫 · 開機自啟 · 自動更新 · 紀錄（共用狀態在 state.js）
preload.js         安全橋接層（網頁端拿不到 Node）
renderer/          使用者介面（原生 JS、無障礙標籤）；js/ 依功能分檔、依序載入，純邏輯在 js/lib.js
src/proxy/         connect（串接）· socks-relay · http-bridge · route-manager（路由管理）── 與 OS 無關
                   relay-host — 中繼跑在獨立的 utilityProcess，不跟介面搶主行程
src/engine/        singbox — 產生虛擬網卡設定 + 生命週期 + 斷線保護的封鎖模式 + 規則模擬器
                   ruleset — 依網域/地區分流的規則庫：內建目錄、下載/匯入/更新、交給引擎
                   ks-firewall — 斷線保護的防火牆層
src/platform/      平台適配層 — windows / darwin / linux 各一份，收斂所有 OS 差異
                   （引擎執行檔名、TUN 命名、提權方式、行程列舉、系統代理、開機自啟）
test/              單元測試（jest）；npm run lint / npm run typecheck（JSDoc + TypeScript 檢查）
```

## 授權

MIT © guantou
