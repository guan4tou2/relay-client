# RelayClient Windows 視窗框架評估

本次只比較視窗和畫面。測試使用專案的 renderer 副本和相同的模擬資料，沒有讀取正式設定、啟動代理、變更系統設定或發布新版。測試工具放在 scripts 目錄，不會打入正式套件。

## 實測與決策

建議維持 Electron 正式版。若發行檔大小的優先度高於移植成本，才值得開發獨立 Windows 版本做下一階段測試。

- WebView2 視窗程式、三個必要的載入元件及畫面合計 **1.27 MiB**。依賴這台電腦已安裝的 .NET Framework 與 WebView2 Evergreen Runtime，未計入共享執行環境。依 [Microsoft 部署說明](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)，安裝時仍要處理 Runtime 不存在的情況。
- 現有 Electron 版解包為 304.34 MiB，包含完整功能。單是主程式約 235 MiB。WebView2 原型沒有 Node.js 後端、更新器和 35.27 MiB 的引擎，不能把 1.27 MiB 當成新安裝檔大小。
- [WebView2 程序模型](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/process-model) 會使用瀏覽器、渲染、GPU 等程序。下表包含各測試主程式及其框架回報的子程序。私人記憶體為程序合計。CPU 為全機 8 個邏輯處理器的百分比。

| 框架 | 輪數 | 程序數 | 平均私人記憶體 | 平均 CPU |
| --- | ---: | ---: | ---: | ---: |
| Electron | 4 | 4 | 199.83 MiB | 0.146% |
| WebView2 | 4 | 6 | 208.36 MiB | 0.728% |

[逐輪測試數據](webview2-results.csv)

## 測試方法

Windows x64，Intel Core i3-12100，Electron 44.4.5，WebView2 Runtime 158.0.4370.61，WebView2 SDK 1.0.4370.26。每個測試使用新的暫存資料夾，畫面大小為 1120 × 760。依序載入總覽、流量、伺服器、設定、紀錄、備份、通知、憑證、分流及路由頁。停留 1.5 秒後，每隔約 900 毫秒取樣一次，共八次。CPU 以首末累積處理器時間之差計算，記憶體取八次平均。短測未控制 GPU、作業系統快取、原生視窗遮擋或執行環境背景工作。Electron 測試關閉背景節流以免計時器延遲，兩邊都使用非互動啟動。數據只適合比較本機短時間的介面成本，不能推算實際代理負載或電池續航。

在已安裝專案依賴的 Windows 開發環境中，將 [Microsoft.Web.WebView2 1.0.4370.26](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4370.26) 套件解開，將下列參數指向含 lib 和 runtimes 的目錄。測試工具使用系統的 .NET Framework x64 C# 編譯器。各輪使用的獨立設定與輸出 CSV 位於腳本列出的暫存資料夾。

```powershell
.\scripts\webview2-bench\measure.ps1 -Sdk 'C:\dev\Microsoft.Web.WebView2.1.0.4370.26'
```

## 移植前需驗證的範圍

| 範圍 | 目前依賴 | 驗收重點 |
| --- | --- | --- |
| 畫面和原生程式通訊 | preload.js 有 61 個 invoke 呼叫點及 8 個事件訂閱點 | 回傳值、錯誤、訂閱解除與重啟後狀態 |
| 視窗與桌面整合 | BrowserWindow、Tray、Menu、dialog、screen、shell | 視窗拖曳、最小化、通知區、檔案選擇及多螢幕 |
| 本機資料 | electron-store、safeStorage、歷史備份 | 既有設定可讀、回復和降版不遺失資料 |
| 背景工作 | Node.js 主程序與現有依賴 | 宿主關閉及背景程序結束時的資源回收 |
| 發行與維護 | electron-updater、NSIS、可攜版、Linux 套件 | 新舊版升級、離線安裝、簽署及 Linux 維護成本 |

在同等功能的候選包通過真實安裝、還原、背景運作及更新測試前，保留目前正式版作為比較基準。
