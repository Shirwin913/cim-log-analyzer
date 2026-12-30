# CIM Log 分析

用瀏覽器分析 EAP 的 CMD、SML、Trace log。**不用安裝任何東西、不用伺服器**，所有解析都在自己的電腦上進行，log 不會上傳到任何地方。

## 怎麼用

1. 用 Chrome 或 Edge 打開 `index.html`（直接連點兩下即可）。
2. 把 log 資料夾（例如 `CIM_Log_Security_C`，裡面有 CMD / SML / Trace 子資料夾）拖進網頁，或按「選擇資料夾」。
3. 之後可以繼續拖入更多檔案，會一起合併分析；按「清除」重新開始。

**查批號或盒號**：載入後右上角會出現查詢框，輸入批號（LOT_ID）或盒號（CASSETTEID）後按 Enter，就會跳到「批次追蹤」頁。英文大小寫都可以。
- 輸入完整批號：直接展開這批貨的處理過程。
- 輸入盒號：列出這個盒子的紀錄數、失敗次數、裝過哪些批號，也可以一鍵到時間軸看這個盒號的所有紀錄（含 SML / Trace）。
- 只輸入一部分也可以，會列出所有符合的批號和盒號。
- 「在時間軸查看」用完整批號或盒號比對：查 44BWCZ 不會帶出子批 44BWCZB003。點處理過程裡的任一列則是看那個時間點前後 30 秒的所有紀錄（不限批號）。

檔案類型依檔名開頭（`CMD_`、`SML_`、`Trace_`）判斷，檔名不符時會看內容自動判斷。Big5 中文會自動處理。

## 分頁

| 分頁 | 用途 |
|---|---|
| **總覽** | 各類異常數量、異常隨時間分布圖（點長條可跳到明細）、三種 log 的涵蓋時段與重疊時段、檔案清單（可勾選排除某些檔案） |
| **異常彙整** | 右上角切換「依批號／依盒號／依異常內容」。預設依批號：每批一列（依時間排序），顯示盒號、機台、時間和各類異常數量，點開看這批的異常（相同內容合併計次），再點一項看每一次，點那一筆在右側面板看詳細。對不到批號的（機台閒置、背景作業）集中在最後一列。異常大多不帶批號，是依「紀錄帶批號 → 內容提到批號或盒號 → 同機台同時段只有一批 → 同時段多批時依 Port／時間推算」的順序對應，每一筆都會寫出對應方式。「依異常內容」是原本的合併計次表 |
| **批次追蹤** | 用批號或盒號查詢。依批號整理進站 → 作業開始/結束 → 出站與處理時間；每批自動對照標準流程，標出缺少或順序不對的步驟；點批號看完整過程（含 SML / Trace 中提到它的紀錄）；盒號會顯示裝過的批號與失敗次數 |
| **搬運與機台狀態** | EAP 向派工系統要求搬入／搬出盒子的每一筆指令：觸發事件、指令產生時間、TransferJobID、盒號與批號、盒子實際到達或移走的時間；產生失敗的會列出原因。下方是每台機台、每個 Port 的最後狀態，以及連線、Port 狀態、存取模式（天車／人工）的變化紀錄 |
| **參數查詢** | 查單一機台常數／狀態值的規格、每次查到的值、EAP 寫入紀錄（見下方「參數查詢」） |
| **FDC** | 開工前的 aFDC 管制界線檢查、每片作業開始／結束的上傳通知（見下方「FDC」） |
| **時間軸** | 三種 log 依時間合併。可篩選來源、分類、文字、時間區間；點一列看原始內容、同 TID 的對應訊息，或「前後 30 秒」看當時所有 log 發生了什麼 |
| **自動異常診斷** | 選一個批號站次，把這批的異常紀錄、流程缺漏、ECS 不符、可能原因和成功批比對整理在一頁，並產生 LINE 回報草稿（見下方「自動異常診斷」） |
| **取貨異常查證** | 每一次取貨失敗（`EAP_TAKEOUT_FOUP`／`LoadPortDemandTakeOutFOUP`）的 CMD → Trace → SML 證據時間軸（見下方「取貨異常查證」） |
| **SPC 異常查證** | 開工前 SPC DCOP 查詢失敗（例如 HTTP 403）的證據時間軸（見下方「SPC 異常查證」） |
| **劇本耗時** | 從 Trace 統計每個劇本的次數、平均、P95、最長耗時，以及逾時 / WARN / ERROR 次數 |

## 從 CMD 一路查到 Trace、SML

在「批次追蹤」和「搬運與機台狀態」頁點任一列、任一個時間或「劇本」按鈕，**不會跳頁**，會在右側面板打開詳細內容（劇本面板裡也列出這次執行的每一行 Trace，點一行看原文，可按「← 返回」，Esc 或「✕ 關閉」關掉）；要看當時所有 log，再按面板裡的「到時間軸看前後 30 秒」。

在時間軸或右側面板看一筆紀錄，會自動列出它對應的劇本執行：

- **CMD**：找 3 秒內同名、參數最吻合的那次劇本執行
- **SML**：用 TID 找送出或收到它的劇本；S6F11 會列出 EAP 收到這個事件後跑了哪些劇本
- **Trace**：整理出這一行屬於哪一次劇本執行

每次劇本執行會整理成一張卡片：

| 項目 | 內容 |
|---|---|
| 狀態 | ✓ 正常、✕ 失敗分支（「走失敗路徑」進到名稱含 Fail/Error/NG/Abort/Timeout 的元件，或劇本裡有服務回傳 False 時走到這種元件，或有 ERROR；成功路徑進去的不算，例如出站成功後組訊息的 `LG_GetTrackOutFail_Long_Msg`）、! 需注意（服務回傳 False 或有 WARN，但流程照常走完）。WARN 常只是條件判斷走另一條路，例如 Port A 不成立改走 Port B |
| 觸發來源 | 機台送來的 S6F11 CEID（附名稱）和對應的邏輯元件，或外部系統送來的 CMD REQUEST |
| 呼叫順序 | 例如 `PrimaryIn → GET_LOT_INFO#2 → MVIN#2` |
| 服務呼叫 | 呼叫的方法、回傳值，以及 out_ 開頭的回覆內容（Wafer ID、Slot Map 等 CMD 沒有的資訊多在這裡） |
| 走過的元件 | 依序列出，失敗分支的元件用 ✕ 標示 |
| SECS 訊息 | 這次執行送出和收到的 SML 訊息，點一下看原文 |
| 呼叫的劇本、對應的 CMD | 這次執行又呼叫了哪些劇本、產生了哪些 CMD 紀錄 |

「看這次執行的 N 行 Trace」會在時間軸只列出這次執行的 Trace。沒有 Trace 檔的時段會註明 Trace 涵蓋的時間。

## 搬運指令（TransferJob）

| 種類 | 觸發（機台事件） | EAP 劇本 → 呼叫的服務 | 帶入參數 |
|---|---|---|---|
| 搬入 | CEID 87501 料已移走（Port 空了） | DEMAND_PROD → `LoadPortDemandProd` | 機台、Port |
| 搬出 | CEID 87589 可以卸盒 | TAKE_OUT_FOUP → `LoadPortDemandTakeOutFOUP` | 機台、Port、盒號 |

- 成功時回傳 `TransferJobID`，格式是「盒號 8 碼 + 產生時間 yyyyMMddHHmmss + 2 碼」，CMD 也會送 `EAP_DEMAND_PROD TransferJobID_…` / `EAP_TAKEOUT_FOUP TransferJobID_…`。
- 搬入時派工系統會先送 PRE_RUN_CHECK 請 EAP 檢查，通過後才回傳指令，所以觸發到指令產生約 11–14 秒。
- 到達：機台回報的盒子到站（Trace／SML 的 MATERIAL_ARRIVED，各機台 CEID 不同），沒有的話依序用 CMD 的 `EAP_FOUP_INSTALL_EQP_CHECK`（到站當下報）、`EAP_FOUP_INSTALL_EQP`（讀到盒號、查完批號才報，比實際放上晚幾秒到十幾秒）；結果欄下方會寫是從哪個事件知道的。移走：SML CEID 87501 帶這個盒號，或機台回報的 MATERIAL_REMOVED。
- **沒有搬入指令的到站**另外列成「⇣ 到站」：RTD 手動派貨（SELECT 模式，EAP 沒有搬運單，也就沒有 TransferJobID）會在觸發欄列出 RTD 送來的 `PRE_RUN_CHECK`，並寫出派工檢查後多久到站；前 10 分鐘連派工檢查都沒有的，標「可能是人工放上」。同一次到站 Trace 和 SML 各報一次（例如 E0185179 的 87500 和 87532 相差 1 秒）會合併成一筆。E0194456 會先報夾住才報到站，所以另外列出夾住時間，比較接近實際放上的時間。
- 有 Trace 的時段資料最完整（觸發事件、帶入參數）；沒有 Trace 時改用 CMD 的回報，沒有觸發時間。
- 產生失敗的搬出指令沒有盒號，依「同機台、在這之前最後有紀錄的批號」對應批號。
- 批號詳細頁也會列出這個批號的搬運指令。

## 機台與 Port 狀態（SET_PORT_INFO）、天車或人工

EAP 用 S1F3 問機台，再呼叫 `SetPortInfo` 回報給系統，每個 Port 一筆：

| 欄位 | 值 |
|---|---|
| 連線 connStatus | ONLINE_REMOTE / ONLINE_LOCAL / OFFLINE |
| Port 狀態 portIdStatus | IDLE（空）/ BUSY |
| 存取模式 portAccessMode | **AUTO = 天車上下貨**、**MANUAL = 人工上下貨** |

- 觸發：要貨（DEMAND_PROD）前、盒子放上或移走（CEID 87500 / 87501）、連線切換（CEID 1000 / 1001 / 1002）、存取模式切換（CEID 1064，推測）、每 10 分鐘定時更新。`SetPortInfo` 回傳 False 多半是「狀態沒變不用更新」，不是錯誤。
- HeartBeat 斷線時只回報 OFFLINE，Port 狀態和存取模式沿用前一筆。
- 沒有 Trace 的時段，用要貨失敗訊息裡的 `Conn_Status / Port_Status / Access_Mode` 補上。
- **派工模式（RTD Mode）**：只出現在要貨／退盒的回覆訊息裡（`RTD_Mode:SELECT | RTD_Port_Status:ACTIVE`）。`SELECT` = 人工指定派工，**不是異常**；EAP 自己要貨會被拒絕（「RTD Mode不是AUTO」），由人員選批後派工系統送派工檢查；空值 = 派工系統沒設定；要貨成功拿到 TransferJobID 推定是 `AUTO`；「Port 不存於系統中」= 派工系統沒登記這個 Port（另外寫成註記，不畫成模式）。
  - **從派工檢查推斷 SELECT**：要貨回覆要等盒子拿走、EAP 要下一批貨時才有，所以最早也在出站後才看得到，時間軸會變成「先上機才切 SELECT」。因此派工系統送 `PRE_RUN_CHECK` 後盒子到站、但 EAP 沒有要貨也沒有搬運單（搬運指令表的「⇣ 到站」列）時，也推斷當時是 `SELECT`，從派工檢查那一刻開始畫。例如 12/14 E0194456 53BWNA：14:06:25 派工檢查 → SELECT 從這裡開始，14:23:43 要貨失敗訊息確認。滑過色塊會寫「推斷」，以及之後有沒有要貨回覆訊息確認。AUTO 模式下派工系統也會送派工檢查，但那時 EAP 有搬入指令，不會被推斷成 SELECT（10/29 全自動資料驗證過）。批號頁「製造部手動派貨」寫的派工模式只引用實際回覆訊息，不引用推斷。
- **機台模式時間軸**（「搬運與機台狀態」頁最上方）：每台機台一張，依時間畫出連線（REMOTE／LOCAL／OFFLINE）、各 Port 存取模式（AUTO／MANUAL）、派工模式（AUTO／SELECT／未設定），最下面一列是同時間在機台上的批號（進站～出站，點了打開批號頁）。顏色分四類：天車可用（REMOTE、AUTO）、人工／本機（LOCAL、MANUAL）、派工系統選批（SELECT）、其他，每段都寫文字。一個狀態從這筆紀錄持續到下一筆不同的紀錄；**超過 30 分鐘沒有任何紀錄的時段畫成虛線「沒有紀錄」**（實線只畫到最後一筆後 10 分鐘），那段期間的狀態不確定，例如 12/14 E0194456 在 12:28～14:23 沒有任何狀態紀錄，所以看不出 53BWNA 14:08 到站時 Port 是不是 AUTO。滑過色塊看起訖時間和依據，點色塊看原始紀錄。
- 批號的「上下貨」欄：上貨和下貨分開判斷（常常不一樣，例如人工放上、天車搬走），兩邊相同時只顯示一個標記，不同時顯示「上 ○○ / 下 ○○」。Port 存取模式 AUTO 只代表 Port 接受天車，不代表盒子真的是天車送來的，所以不單獨拿來判定天車。
  - **上貨**：進站前 2 小時內有成功的搬入指令（DEMAND_PROD 產生 TransferJobID）→ 天車；沒有搬入指令，但**派工系統主動送派工檢查（`PRE_RUN_CHECK`，CMD 標 `[REQUEST]`）、通過後 5 分鐘內盒子就到站** → **天車（手動派貨）**（到站時間依序取機台回報到站、`FOUP_INSTALL_EQP`、`GET_LOT_INFO`，都沒有用進站時間）。這是派工模式 `SELECT` 的流程：製造部在派工系統手動選批派貨 → 派工系統送 `PRE_RUN_CHECK` → 天車把盒子夾過來；和全自動（EAP 用 `DEMAND_PROD` 叫車、拿到 TransferJobID）不同，不經 EAP 要貨，所以 EAP 沒有搬入指令，但一樣是天車上貨。說明會寫出當時的派工模式紀錄；到站前 30 分鐘內看到 Port 是 MANUAL 時不算。例：53BWNA 兩站（11:06 檢查通過、1 分 21 秒後到站；14:06 通過、2 分 19 秒後到站）、53BW9T 三站。其餘沒有成功的搬入指令而 Port 是 AUTO → **不確定**（會寫出要貨失敗幾次、原因，例如 RTD Mode 不是 AUTO；可能是人工放上或用其他方式派車，log 無法確定）；Port 是 MANUAL → 人工。沒有進站的批（例如只做派工檢查的測試批）不判斷。
  - **下貨**：出站後有成功的搬出指令（TAKE_OUT_FOUP 產生 TransferJobID）→ 天車；搬出指令產生失敗（例如 Access Mode 不是 AUTO）→ 人工；都沒有就看出站時的存取模式（AUTO 也只算不確定）。
  - **搬運指令有沒有成功 vs 盒子有沒有真的到／走**：CMD 只記指令有沒有產生（`DEMAND_PROD`／`TAKE_OUT_FOUP` 和 `EAP_*` 回報），盒子實際到站、被取走要看機台事件。系統會從 Trace 的 `CEID:x 對應的邏輯元件:"LG_MATERIAL_ARRIVED_…"` 依元件名稱抓（到站 ARRIVED、移走 REMOVED、可上貨 READY_TO_LOAD、可下貨 READY_TO_UNLOAD、夾住 CLAMP、鬆開 UNCLAMP、讀盒號 RFID），所以各機台 CEID 編號不同也抓得到（E0194458 到站是 8，E0194456 是 13020101）；Port 取自後面的 Check_Port 判斷或 SET_PORT_INFO 的 PORTID。沒有 Trace 的時段才用 SML S6F11。
  - 搬運指令的「已到達／已移走」和上下貨說明會用這些事件，例如「有搬出指令 …，盒子在指令產生後 27.5 秒被取走」、「機台 18:04:03 回報盒子到站，但前面沒有搬入指令」。
  - 例：12/14 的 E0194456、E0194458 整天要貨都因 `RTD Mode不是AUTO` 失敗，所以上貨是「不確定」，下貨有搬出指令是「天車」。
- 自動派工要同時符合：連線 ONLINE_REMOTE、Port IDLE、存取模式 AUTO、派工系統這台機台設成 AUTO 且有登記這個 Port、沒有進行中的搬運指令，派工選好批號後 PRE_RUN_CHECK 也要通過（派工系統那端的條件是依失敗訊息推論的）。

## GB 全域變數（EAP 記住的 Port 狀態）

Trace 的條件式裡 `XX[名稱]` 的前綴代表變數種類：**GB 全域（所有劇本共用、劇本結束還在）**、LI 劇本觸發帶入的參數、TV 劇本內暫存、TA 暫存表格、PD 元件產生的資料（例如 `PD[S1F3§SecsMsg§1.4]`）、TX 文字常數、EI 機台設定（推測）。

- `PortA_*` = P01、`PortB_*` = P02（C、D 依序）：MVIN 時把 MES 的批號資料（LOTID、CASSETTEID、RECIPE、WAFERSLOT、DEVICE、PID…約 40 個欄位）寫進去，機台事件（PrimaryIn）時讀出來判斷 Port 上是哪一批；`PortState` 記錄 MATERIAL_ARRIVED → Clamp → JobStart → JobEnd → ReadyToUnload → MATERIAL_REMOVED，盒子移走後全部清成 0。
- 其他：`ControlState` 連線狀態、`ALID / ALTX / ALST / ALCD` 最近一次警報、`Port_Flow_Check` MVIN 走哪個 Port、`RTHM_LightTower_*` 燈號。
- 「搬運與機台狀態」頁下方「EAP 記錄的 Port 狀態」：只列值有改變的時間點，同一次劇本執行合成一列，標出「寫入批號」「清掉批號」，並寫出是哪個劇本改的；燈號變化收在最下面。
- 批號頁「EAP 記錄的 Port 資料」：這批什麼時候被寫進哪個 Port、什麼時候清掉、記錄的盒號／Recipe／片數／站別／PID（和 CMD 不一致會標出），以及 Port 狀態的變化。
- 機台名稱依同一個 Trace 檔裡 SET_PORT_INFO 或 `*_MACH_NAME` 判斷。
- **GB 變數檢查（上一批沒清掉）**：機故或異常結束後 `PortX_*` 沒有清成 0，EAP 收到機台事件時會用錯批號，下一批可能因此失敗。自動檢查三件事：
  1. MVIN 寫入新批號時，Port 上還記著別批（上一批沒清掉）
  2. 盒子放上 Port（MATERIAL_ARRIVED）時，還記著上一批
  3. CMD 對某批做 JOB_START／JOB_END、出站、退盒、片數回報等動作時，EAP 記的 Port 批號是另一批

  結果顯示在「搬運與機台狀態」頁的「GB 變數檢查」、相關批號頁的「EAP 記錄的 Port 資料」，有問題時「異常彙整」最上方會出現提醒。只檢查有 Trace 的時段。目前這批 log 沒有發現問題；三種情況都用改過的 Trace 模擬驗證過。

## CEID 對照表（data/dictionary.js）

CEID 名稱會顯示在時間軸、事件詳細和劇本卡片上，「劇本耗時」頁下方有完整對照表。名稱的來源：

1. `data/dictionary.js`：自己維護的名稱和說明，`source` 標示 `trace`（Trace 確認過）或 `guess`（推測，待確認）。也可以寫 ALID 的說明。選填 `conn`（`OFFLINE`／`ONLINE_LOCAL`／`ONLINE_REMOTE`）表示這個事件代表機台切到哪個連線狀態，SML 機台通訊分析會用它畫連線狀態。已加入 E0194467 的 100／101／102（連線）、4402／4403（Port 切 AUTO／MANUAL）、4009（鬆開盒子）、4510（EAP 沒處理）、4511（盒子移走），以及 E0194465 的 4502（盒子放上，Material Received）、4103（讀到盒號）、4114（Slot Map）、705／710（作業開始／結束）。
2. 字典沒有的，用 Trace 裡「CEID 對應的邏輯元件」自動產生，例如 `LG_ReadyToLoad_87588` → `ReadyToLoad`。

**各機台的 CEID 定義**（「搬運與機台狀態」頁）：同一個 CEID 在不同機台意思不一樣（到站：E0194458 是 8、E0194456 是 13020101、E0185179 是 87500），所以另外依機台整理。來源是 Trace 收到 S6F11 時寫的 `CEID:x 對應的邏輯元件:"LG_…"`（EAP 對這台機台的設定），分類（到站、移走、夾住、鬆開、讀盒號、可上貨／下貨、作業開始／結束、片數…）是從元件名稱判斷的，另外列出 Trace、SML 各出現幾次和第一次出現的時間。SML 只有數字，用和 Trace 重疊最多的機台當作那個 SML 檔的機台；Trace 沒出現過的 CEID 沒有名稱。只會列出這段 log 裡發生過的事件，完整定義要看機台原廠的 GEM／SECS 手冊或 EAP 的設定（Trace 的 Initialize 劇本只記有送 S2F33／S2F35／S2F37，沒有內容）。

檔案內容就是 JSON（外面包一層 `window.CIM_DICT =`，這樣直接開 index.html 也讀得到），用記事本編輯、存檔後重新整理網頁即可。

## 異常的判斷方式

| 分類 | 來源與條件 |
|---|---|
| 警報 | CMD `ALARM_REPORT` 或 SML `S5F1`，ALCD 最高位元為 1（發生）；解除的警報不計入 |
| 失敗回報 | CMD 的 `ACTION_RESULT` 為 `False`、`Status` 為 `False`（Event／StatusDesc 格式的回報，例如 EAP_EQP_AUTOSPC）、`RESULT` 不是 OK、`UpLoad_SPC_DATA` 的 `Out_Result` 為 false，或 `RUN_FAIL`；CMD 裡值是 `"0"` 的批號、盒號、Port 當成空值；SML 的 ACK 碼不為 0；Trace 走到失敗分支的劇本（每次執行算一筆，標在第一個失敗元件那一行，內容是服務回傳值和回報訊息）。服務回傳 False 但劇本照常走完的不算 |
| ERROR | Trace 的 `[ERROR]` 行、SML 的 `S9Fx` |
| 逾時 | Trace 的 `[WARN]` 中含「逾時」 |
| WARN | 其他 Trace `[WARN]`（多半是條件判斷走了失敗路徑） |

## 流程檢查（批次追蹤頁）

每個批號會自動對照標準流程，表格的「流程檢查」欄顯示結果，點開批號可看每一步的時間和間隔。流程依該批號的 CMD 紀錄（沒有 CMD 時用 Trace 帶入的同一筆指令）判斷是哪一種；看不到開頭（log 開始前就進站）的批，盒號相同的退盒也算自動派工的特徵：

| 流程 | 判斷依據 | 標準步驟 |
|---|---|---|
| 自動派工 | 有 `PRE_RUN_CHECK`、`ECS_COMPARE` 或 `TAKE_OUT_FOUP` | 派工檢查 → 檢查結果回覆 → 進站 → 情境比對 → 機台常數比對 → Recipe 比對 → 作業開始 → 作業結束 → 出站 → 退盒 |
| 人工上機 | 其他 | 進站 → 情境比對 → Recipe 比對 → 作業開始 → 作業結束 → 出站 → 換盒 → 片數回報 |

| 結果 | 意思 |
|---|---|
| ✓ 完整 | 每一步都有，而且順序正確 |
| ✕ 缺 N 步 | 中間有步驟沒出現，但後面的步驟有（真正的異常） |
| ↕ 順序不對 | 步驟有出現，但在前一步之前 |
| ! 有失敗 | 步驟出現了，但回報失敗 |
| – 只有後半段 | 批號在 log 開始前就上機了，前面的步驟看不到 |
| … 進行中或 log 結束 | 後面的步驟還沒出現 |

- 重新上機（多次 MVIN）時，比對的是作業開始前的最後一次進站。
- **開門掃片**：依盒號從 SML 找出 SEMI E87 的確認過程：① 第 1 次 `S3F17 ProceedWithCarrier`（確認盒號）→ ② 機台掃片 `S6F11 CEID 87543`（每格狀態：1 空、3 有片；0、2、4 疊片、5 斜插會標成異常）→ ③ Trace 的 `SlotMapCompareService` 和 MES 比對片數 → ④ 第 2 次 `S3F17 ProceedWithCarrier`（帶 Slot Map、片數和每格片號）。兩次都要看機台回覆的 `S3F18` ACK=0。下方用格子顯示每一格有沒有片和片號。目前 EAP 設定只比對片數、不比對位置。沒有 SML 的時段會註明查不到。
- **每片詳細結果（片號、刻號）**：在開門掃片卡片下方點「展開每片詳細結果」，逐格列出：掃片狀態、EAP 指定的批號和片號（第 2 次 ProceedWithCarrier 的 CONTENTMAP）、機台回報片號（SML CEID 2 的 SubstrateID）、刻號（CEID 2 的 ScribeID，或 CMD `REMOTE_COMMAND_SEND` SubStrateReading 讀到的刻號）、時間，並和 MES 片號清單（Trace `out_WaferIDList`）比對，不一致的會標出來；有問題時會自動展開。Trace 只記這份清單的前 80 個字（大約 6 片），後面會截斷；看不到的片號標「log 的 MES 清單不完整，無法比對」，不算有問題，要到 MES 查。測試：`node test/wafer_check.js`。最下面有開門掃片每一則原始訊息（S3F17、S3F18、CEID 87543、片數比對）的連結。人工上機、沒有 SML 的批號會列出讀到的刻號（不是每片都會讀）。
- **晶圓進度**：做完幾片、每片完成時間、和上一片隔多久、平均每片多久；作業中會顯示「正在做第幾片」。來源優先用 SML `CEID 10`（每做完一片送一次，帶片號和序號）；沒有 SML 時用 CMD `E142_OTHER_INFO_INSERT`（每片一筆，筆數和片數一致，依此推測，沒有片號）。CMD 的 `WAFER_COUNT` 是盒子移走時才一次送出全部 Slot，不是即時進度，所以只列在下方當作最後的片數回報。
- **處理紀錄（精簡步驟／原始紀錄）**：預設「精簡步驟」，依階段（派工與到站 → 進站與確認 → 生產 → 完工與退盒）分組，每個 CMD 步驟一列並顯示中文名稱；結果回報 `REPORT_MSG` 合併到對應步驟的「結果」欄，連續的 `WAFER_COUNT` 合成一列，Trace 劇本收成一個按鈕（狀態＋耗時，點了看劇本完整紀錄），另外列出帶這個盒號的機台重要事件（SML）。要看每一行原文可切到「原始紀錄」。
- **不帶批號的 CMD**：很多和批次有關的 CMD 沒有 `LOT_ID`（連動機台進站結果 `FUNCTION_EXECUTION MVIN_RESULT`、機台訊息 `EQP_MSG`、只帶盒號的 `GET_LOT_INFO`、`LIMITTABLE_CHECK`、`RMSII_COMPARE`、退盒、要貨、Map 上下傳…）。處理紀錄會依「同一個 CMD 檔（同一台機台）、Port 相同或沒帶 Port、時間在這批的範圍內」把它們歸進來，盒號相同的可往前多找 10 分鐘；列上會標「依時間推測」或「盒號相同」，同時段還有別批時標「⚠ 可能是另一批」。燈號、心跳、ADC、AHMS、警報、Port 狀態、讀刻號已在別的卡片處理，不放進來。`MVIN_RESULT` 回 False 會標失敗。
- **進站失敗 `Other_Mach_MVIN_Result_Fail`**：EAP 進站時會和連動機台（例如 E0174015、E0174790）交換資料並等它們回 `MVIN_RESULT`，任一台回 False 或沒回覆就判定失敗。「上機紀錄」的失敗原因下方會直接寫出是哪一台回 False、有沒有帶盒號，或哪一台沒有回覆。這個資訊只在 CMD 裡，Trace 只有在那個時段有記錄才看得到，SML 不會有（機台之間走 MQ，不走 SECS）。
- **CMD 沒記到的步驟用 Trace／SML 補**：各種 log 的涵蓋時間不一定一樣（例如 CMD_20261029 在 00:57 就結束，SML、Trace 還有）。作業結束、出站、退盒在 CMD 沒有時，會用 Trace 的 `JOB_STATUS`（JOB_END）、`MVOUT`、`TAKE_OUT_FOUP` 劇本（開頭的 LI 變數帶批號／盒號），或 SML 的 CEID 94510（作業結束）、87589（可以卸盒，帶 CJ-批號）補上；CMD 同一步驟 30 秒內已經有的不補。流程檢查、處理紀錄會標「來自 Trace／SML」，批號狀態、進站到出站耗時、警報範圍也跟著更新。例：63TZ8R 原本顯示「作業中」，補上 00:59:12 作業結束、00:59:17 出站、00:59:24 退盒後變成「已出站」。
- **沒有 CMD 也能追批號（用 Trace）**：EAP 每收到一筆 CMD 指令就建立同名劇本，劇本開頭標「(劇本被觸發時帶入)」的 LI 變數就是 CMD 那筆 JSON（CMD、LOT_ID、CASSETTEID、PORTID、EVENT、ACTION_RESULT、MESSAGE…）。系統把它們轉成和 CMD 一樣的紀錄來整理批號、進出站、流程檢查、比對；CMD 已經有同一筆（同指令、3 秒內、批號／盒號相同）就不用，所以 CMD 和 Trace 都有時結果不變。只有 Trace 時，批號頁會註明「步驟是從 Trace 劇本整理的」，步驟標「來自 Trace」，點開看的是 Trace 原文；機台依 Trace 檔裡最多的機台編號。
  - 例外：EAP 回給派工系統的「檢查結果回覆」（`PRE_RUN_CHECK_RESULT`，CMD 的 REPLY）不是劇本，Trace 沒有，流程檢查標「只有 CMD 有記」，不算缺少。燈號、心跳、Port 狀態這類定時劇本不轉。
  - 只有 Trace 時，每台機台通常只看得到 1～2 批，「這台不做」需要至少 2 批進站才判斷，所以可能把機台本來就不做的步驟標成缺少（例如只載 12/14 的 Trace，E0194458 的 53BW9T 第 3 站會顯示缺「機台常數比對」）。
  - 只有 SML 時還是整理不出批號（SML 是機台和 EAP 之間的原始訊息，不帶 CMD 指令）。
  - 也因為這樣，舊資料多找到一筆：10/29 02:43～02:54 E0192061 對 44BWCZ 做了 4 次派工檢查（只在 Trace，CMD 沒有那台），所以 44BWCZ 現在分成「第 1／2 站」。
- **和成功批比對**（批號頁「流程檢查」下方）：自動挑一批成功的當參考（同機台、同流程、已出站且流程完整；同 Recipe、Trace／SML 涵蓋情況相同、時間最近的優先，可從下拉選單換），把這批和參考批的一次上機各整理成三串步驟逐步對齊：
  - **CMD**：每個指令一步（REPORT_MSG 依 EVENT、FUNCTION_EXECUTION 依類型和連動機台），比結果和關鍵值（SUCCESS／FAIL、MVIN_RESULT True／False、MESSAGE）
  - **SML**：帶這批批號／盒號的 S6F11 依 **CEID**、S3F17／S16F11／S14F9／S10F3 等指令，加上機台警報 S5F1（依 ALID）
  - **Trace**：開頭變數帶這批批號／盒號的劇本，比結果和**走過的元件路徑**（指出在哪個元件之後走了不同的路）

  - **SML 內容逐項比**：同一個 CEID／指令不只看有沒有，還會把訊息內容解析成樹逐層對照。`[名稱, 值]` 這種成對清單（ToolName、SerialNumber、Version…）用名稱對齊，其他用位置對齊。標成「內容不同」的有：**少報這一項**、**這批是空值**（成功批有值）、清單少報／多報幾項、型別不同、項目名稱不同。時間、片號這類本來就不同的值只算「值不同」，收在下一層不列為差異。重複的事件（每片一次）一筆對一筆比；這批比成功批多出來的那幾筆，拿成功批同一種事件的最後一筆來比。指令的回覆（S3F18、S16F12、S14F10…）比 ACK 和 True／False，沒有回覆也會標出來。每列可展開看位置、成功批和這批的值，並可打開兩邊原文。
  - **Trace 劇本細項比**：同一支劇本（REPORT_MSG 依 EVENT、FUNCTION_EXECUTION 依 FUNCTION_TYPE 分開對）除了路徑、結果、時間，還會比劇本內部：觸發時帶入的 LI、每個元件的條件判斷（成立／不成立）、設定的變數（TV、GB…）、WebService 的回傳（True／False）和 out_ 輸出、WARN／ERROR。標成「內容不同」的有：**判斷結果相反**、**回傳不同**、**這批是空值**（成功批有值）、訊息類變數（Error_Msg 等）這批多了內容、**這批才有的 WARN／ERROR**、少了某個 LI。
    - 判斷用到的輸入本來就不同時（例如 `LI[PORTID]`、`LI[LOT_OPER]`），結果相反是正常的，只放在「值不同」並註明原因；因此 Port 2 的批走 PortB 分支產生的 WARN 也不算差異。
    - 比路徑時先拿掉 Port 專屬的元件（PortA_…、…_PortB），不同 Port 走不同分支不算「劇本路徑不同」。
    - 路徑真的不同時，會寫出分岔點那個元件兩批各自成立的條件，例如「LG_CheckLotOper 成功批成立的是 LOT_OPER == 6905，這批成立的是 LOT_OPER == 7475」。
    - 展開每一列可以看到元件／項目、成功批的值、這批的值，每一處都能直接打開兩邊 Trace 那一行。

  批號、盒號、Port、TransferJobID、時間、TID 先統一再比；心跳、燈號、狀態查詢不列入；連續重複的步驟（每片一次的 CEID 10 等）合成一筆比次數。差異分成：結果不同、劇本路徑不同、缺少、多出來、次數不同、花比較久（間隔超過成功批 3 倍且多 1 分鐘）、沒有 log（這批那段時間沒有這種 log，無法確認）、還沒到（這批還在作業或 log 已結束）。最上面寫出「第一個不一樣的地方」，表格預設只列差異。重複上機的批號可選比對第幾次。

  限制：兩批等待時間、作業時間差很多時，機台警報、片數回報這類依時間出現的步驟會有不少差異，要搭配「第一個不一樣的地方」判斷；不帶批號的 CMD 是依時間歸批的，兩個 Port 同時作業時可能多出別批的紀錄。
- **同一批跑好幾站**：一批常會依序到不同機台、不同站作業（例如 53BW9T：E0194458 檢查站 6365 → E0194456 清洗站 6370 → 回到 E0194458 做站 6467）。系統先依機台分開（每個 CMD 檔是哪一台：看檔案裡最多的機台編號，沒有的話用同資料夾其他檔的機台），同一台機台出站（MVOUT）之後又出現 `PRE_RUN_CHECK`／`MVIN` 就算下一站。每一站各自算進出站、耗時、流程檢查、警報、搬運指令和比對；批號列表每站一列，標「第 N／M 站」，批號頁上方可切換各站。這不算重上。
  - 和成功批比對時，同一站（LOT_OPER）的批優先，不同站會標「（不同站）」；同一批的其他站不拿來當參考。
  - 流程檢查時，如果這台機台在 log 裡（至少有 2 批進站可參考）從來沒出現過某個步驟，就標「這台不做」，不算缺少（例如 E0194458 不做 `ECS_COMPARE`）。不帶批號但盒號相同的退盒（`TAKE_OUT_FOUP`）也算進這批的步驟。
- **重複上機**：同一站沒出站又上機好幾次（例如進站失敗、退盒後再上）時，以每次 MVIN 切開（同一筆指令記兩行，2 秒內算同一次）。批號列表在批號旁標「重上 N 次」；批號頁最上方有「上機紀錄」，列出每次的進站時間、距上一次結束多久、機台／Port／盒號、結果和失敗原因。進站到出站的耗時、流程檢查、晶圓進度、警報都以成功那次（有作業開始的最後一次）為準；處理紀錄裡其他次收成可展開的區塊。目前 log 中 43BWAF、43BWBPB001、44BWCZ 都是第一次 `EQP_TRACKIN_CHECK` 回 `Other_Mach_MVIN_Result_Fail`，鬆開盒子、移走後約 4 分鐘重上。
- **上下貨期間的機台警報**（批號頁上方「上下貨方式」下面）：作業期間的警報只算進站～出站，天車放貨、取貨時的警報（例如 `LP-1_E84_Controller_Error`、`LP-1_E84_Access_Violation`、`Carrier_Sensor_Abnormal`）會落在外面，所以另外列。上貨是派工檢查（或搬入指令；都沒有就進站前 10 分鐘）到進站；下貨是出站到盒子被取走後 2 分鐘（沒看到取走就到搬出指令後 15 分鐘，再沒有就出站後 15 分鐘），不超過同機台下一批的第一筆紀錄，也不超過同機台別的盒子的搬運指令前 1 分鐘。每筆寫出距離進站或搬出指令多久。E84 是天車和 Load Port 的交握訊號，這段時間出現 E84 警報代表天車放貨／取貨的交握沒有正常完成。例：53BWNA 第 2 站下貨，搬出指令後 17 秒 Carrier_Sensor_Abnormal、1 分 24 秒 E84_Controller_Error + E84_Access_Violation；14:30 那次 E84 是在另一個盒子 12BE9731 退盒時，不算 53BWNA。
- **作業期間的機台警報**：警報本身不帶批號，所以依「同一台機台、從進站到出站之間」對應到批號（沒有進站或出站紀錄時，改用該批號第一筆或最後一筆紀錄的時間）。表格的「警報」欄是次數，點開批號會依 ALID 列出每種警報的次數和發生時間。CMD 和 SML 重複記錄的同一個警報（同 ALID、5 秒內）只算一次。同一時間機台上有多批時，警報會同時算到每一批。
- **自動出帳（Auto Track Out）**：出站（MVOUT）劇本裡 EAP 會看旗標決定要不要呼叫 MES 的 WebService 自動出帳，結果只寫在 Trace。批號列表有「自動出帳」欄（滑過看訊息），批號頁上方「上下貨方式」下面有一行「自動出帳」，同一批跑好幾站時站別按鈕會寫「已自動出帳／沒有自動出帳」；流程檢查的「出站」步驟下方也有標記，下方說明列出呼叫的服務、回傳、MES 回覆花多久、完整訊息，並可打開原始紀錄。不影響流程檢查的結果。

  | 標記 | 判斷 | 例子 |
  |---|---|---|
  | ✓ 自動出帳成功 | 服務回傳 True，訊息是成功 | E0194456 `WS_AutoTrackOut`「Track Out Success」（53BW9T 第 2 站，MES 20 秒才回）；E0185179 在 `WS_FOCoS_AOI_Check` 裡順便出帳「AutoTrackOut1stTrack out success.」（63TZRM、63TZ8R） |
  | ✕ 沒有自動出帳 | 服務有回 True，但訊息說不出帳 | E0194458 `WS_BSM_AutoTrackOut`「此廠別(ASEB8)沒有BSM Process Type. It will not auto track out.」（53BW9T 第 1、3 站），這台的貨要另外出帳 |
  | ! 自動出帳失敗 | 服務回傳 False | — |
  | – 沒有啟用自動出帳 | 旗標 `Auto_TrackOut_Flag` 是 False，沒有呼叫 | 10/27 E0174789 42BWYC |
  | – 看不到結果 | 那段時間沒有 Trace，只有 CMD 的 `DO_AUTO_TRACK_OUT` 旗標 | 53BWNA 第 1 站 |

  - 判斷方式：MVOUT 劇本裡名稱有 AutoTrackOut 的 `WS_` 元件，或回傳內容提到 Track Out 的 `WS_` 元件（只看內容，不看變數名稱，所以 `out_SPC_trackoutflag` 不算）。PD 輸出的訊息太長會被截成「……」，改用之後組的回報訊息（`MSG_TO_REPORT = 批號_AutoTrackOut_Result_…`）。
  - CMD 的 `DO_AUTO_TRACK_OUT`（E0194458 的 JOB_END、MVOUT 才有）只是旗標，**不代表結果**：同一台旗標是 False，Trace 裡一樣有呼叫自動出帳。
- **機台常數比對沒過（ECS_COMPARE）**：訊息像「`ECS_COMPARE_FAIL_InitControlState項目比對失敗! 系統設定值 ( 2 ) 機台實際值 ( 1 )`」時，批號頁上方會寫出參數名稱、系統標準值、機台實際值、發生時間和次數。ECID 從 Trace 的 ECS_COMPARE 劇本找（`row_Rn_PARAMETERNAME` 對到 `row_Rn_EAP_PROTOCOL_VALUE`），可以拿去 SML 對照：EAP 用 S2F13 問、機台用 S2F14 回。常見參數（InitControlState、InitCommState、OnlineSubState）附白話說明，寫在 `js/app.js` 的 `ECS_HINT`。
  - 12/17 E0194467：53BWNA、53BW9T 都被 InitControlState（ECID 85）擋下，系統要 2、機台是 1。批號列表的狀態會顯示「派工檢查沒過」（沒有進站、`EAP_PRE_RUN_CHECK` 都是 False）。
  - 比對步驟本身不帶結果，結果在 10 秒內的 `REPORT_MSG`（EVENT = `EAP_ECS_COMPARE` 等）：流程檢查會一起看，比對沒過的步驟標「有失敗」。
  - 有些機台在派工檢查裡（`PRE_RUN_CHECK` 和回覆之間）就做情境比對、機台常數比對，這種不算順序不對，步驟上標「在派工檢查裡」。
- **作業開始／結束記在 AFDC_UPLOAD 的機台**（例如 E0194467）：CMD 沒有 `JOB_STATUS`，作業開始／結束是 `{"CMD":"AFDC_UPLOAD","EVENT":"JOB_START", …}`，解析時當成 `JOB_STATUS` 處理（批號狀態會是「作業中／作業結束」）。
  - 這種批號是「盒號.序號」（例如 `12BEB132.01`），紀錄裡沒有盒號：前綴是這份 log 出現過的盒號就補上，批號頁會列出同一個盒子之前用哪個批號送過派工檢查（例如 12BEB132 之前是 53BWNA，派工檢查沒過），作業前沒有自己的派工檢查或進站時會提醒可能是在 Local 下手動跑的。
  - 派工、進站、片數回報不帶這個批號，流程檢查標「不帶這個批號」，結果寫「作業完成（只有作業紀錄）」或「作業中（只有作業開始）」。
  - 這台的 CMD 也不帶 `EQP_NAME`，機台編號從派工系統訊息裡的「EQP:E0194467」取得。
- 只比對帶批號的 CMD 紀錄。要貨（`DEMAND_PROD`）、盒子移走（`FOUP_REMOVE`）不帶批號，不在檢查範圍內。
- 標準流程寫在 `js/app.js` 的 `FLOWS`，機台流程不同時改這裡即可。

## SML 機台通訊分析（搬運與機台狀態頁）

SML 是 EAP 和機台之間的原始 SECS 訊息，CMD、Trace 看不到的細節在這裡。「搬運與機台狀態」頁的機台模式時間軸下面有一張「SML 機台通訊分析」，有 SML 檔才會出現：

- **機台時鐘**：S6F1 製程數值裡機台自己標的時間（`YYYYMMDDhhmmss(cc)`）和 EAP 收到的時間差，取中位數。差 5 秒以上會提醒校時。12/17 E0194467 機台快 1 分 41 秒。
- **連線與 Port 狀態（機台直接回的）**：EAP 用 S1F3 問、機台用 S1F4 回 `ControlState`（1 離線、2 嘗試連線、3 主機端離線、4 LOCAL、5 REMOTE）、`LPn AccessMode`（0 MANUAL、1 AUTO）、`LPn Placed`。另外字典檔裡標了 `conn` 的 S6F11 事件（例如 E0194467 的 CEID 100／101／102）也算，機台離線時 S1F3 會被拒絕，只能靠事件。只列有變化的時間點，也畫進機台模式時間軸（依據寫「SML」）。
- **機台沒有回覆（SxF0 中止交易）**：Function 0 會列進異常（失敗回報），標題寫出被拒絕的是哪一筆請求（用 TID 對）、當時機台是不是離線。如果 Trace 裡同一個 TID 之後還在等、最後逾時，代表 **EAP 沒有認出 F0**，會寫出逾時後 EAP 做了什麼。
  - 12/17 16:39:41 E0194467 離線 6 秒，S6F19、S1F3 都被回 F0。EAP 的 SET_PORT_INFO 劇本等到 16:40:27 逾時（45 秒），把 4 個 Port 都回報 OFFLINE（`WS_OFFLINE_PortX`），但機台 16:39:47 已經回到 REMOTE，派工系統以為機台離線到 16:46:34 才更正。時間軸上這段寫「EAP 查詢機台狀態逾時，直接回報 OFFLINE」。
- **製程數值收集**：EAP 用 S2F23 定義要收的數值（TRID + SVID 清單），機台用 S2F24 回 TIAACK（0 成功、1 SVID 太多、2 已達上限、3 週期不合法、4 不認得的 SVID、5 REPGSZ 不合法，其他是機台自訂代碼），之後用 S6F1 定時送。表格列出最近一次設定每組的結果和實際收到幾筆 S6F1。被拒絕的定義會列進異常（WARN），刪除不存在的組被拒絕不算。
  - 12/17 E0194467 每 14 分鐘重新設定 21 組，只有第 1～4、9、10 組成功；第 5～8 組回 0x50（機台自訂），第 11～21 組回 0x02（已達上限），那些數值根本沒收到。
- **機台常數對照**：S2F13（EAP 問 ECID）／S2F14（機台回值）逐項對照 Trace ECS_COMPARE 劇本列出的規格（`row_Rn_PARAMETERNAME`、`EAP_PROTOCOL_VALUE`、`TARGETVALUE`）。同一段 log 問了好幾次時，會寫出機台回的值有沒有變過。批號頁「機台常數比對沒過」那一行下面也可以展開同一次比對的完整對照表。
- **有上下限的狀態值**：規格裡 `EAP_PROTOCOL = S1F3`、有 MIN／MAX 的項目（例如杯溫 22～24、濕度 42～48），從 S6F1 製程數值裡找同一個 SVID 檢查整段時間的範圍；沒有被收集的寫「沒有收集這個值」。
- 製程數值收集被拒、中止交易是機台層級的問題，**不會算到同時段的批號**（異常彙整裡放在「對不到批號」）。
- SML 檔是哪台機台：同資料夾裡 CMD／Trace 檔的機台；整份資料只有一台時就是那台；都判斷不出來就寫「不確定哪台機台」（例如舊資料 SML 單獨放一個資料夾）。

## 原因分析（異常彙整頁「依原因」、總覽「異常原因」）

一個原因常常在 CMD、Trace、SML 各留下好幾筆異常。原因分析用規則把相關的異常收成一個「原因」，寫出：**原因**、**證據**（依時間排列，每一步標出來源是 CMD／Trace／SML，點時間看原始紀錄）、**影響**（擋住哪些批號、多久）、**建議**（要找誰、查什麼）。每一筆異常都會歸到一個原因；在任何頁面點開一筆異常，右側面板最上面也會顯示它的原因。

判斷分四級：**要處理**（要有人修正）、**要注意**（設定或系統行為造成）、**人員操作**（有人在機台端操作造成）、**正常**（Trace 記成 WARN，其實是正常流程）。

| 規則 | 收進來的異常 | 怎麼判斷、證據從哪裡來 |
|---|---|---|
| FDC 管制界線檢查沒過 | Trace LIMITTABLE_CHECK 失敗（CheckControlLimit 回 False）、同一次的 COMPARE_SCENARIO／PRE_RUN_CHECK 失敗 | aFDC 開關 → 呼叫 CheckControlLimit 帶的機台、chamber、配方 → 回傳值 → 派工檢查沒過；同機台同配方算一個原因 |
| 機台常數比對失敗 | CMD EAP_ECS_COMPARE、PRE_RUN_CHECK、Trace ECS_COMPARE／COMPARE_SCENARIO／PRE_RUN_CHECK 失敗分支 | Trace 規格第幾列 → SML S2F13 第幾項 → S2F14 機台回的值 → 比對失敗 → 派工檢查沒過；附上這段 log 查了幾次、值有沒有變、有沒有 S2F15 寫入 |
| 機台拒絕進貨／Slot Map 等待逾時 | CMD RUN_FAIL、REPORT_MSG（`SlotMapTimeOut`）、同一次的 Trace 進站劇本和 RUN_FAIL 劇本失敗分支 | 直接用「Slot Map 逾時查證」的結果：EAP 送 S3F17 → 機台回 S3F18（ACK 和訊息）→ EAP 等 Slot Map 事件 → 逾時 → 盒子移走。同機台、同 Port、同一種拒絕算一個原因；有被拒絕但沒等到逾時的次數分開寫。機台拒絕是「要處理」，其他是「要注意」 |
| 機台拒絕回覆（SxF0） | SML S1F0／S6F0、Trace 同 TID 的逾時 | SML CEID 100 離線 → EAP 送查詢 → 機台回 F0 → 機台恢復 → EAP 沒認出 F0 等到逾時 → 回報 OFFLINE → 派工系統多久後才收到正確狀態 |
| 量測資料異常、沒有出帳 | CMD UpLoad_SPC_DATA `Out_Result: false`、REPORT_MSG `EAP_EQP_AUTOSPC`（`Status: False`）、「Measurement Error – TrackOut Not Executed」 | 同機台同批號算一個原因，3 分鐘內算同一次作業：作業開始 → 每個量測項目上傳的值（`in_DataValue` 拆成「值@(x,y)」，值是 0 的標粗）→ AUTOSPC 檢查不過 → 沒有出帳；重做幾次都在同一點是 0，判斷成量測點本身量不到 |
| MES 查不到批號 | GET_LOT_INFO 失敗（REPORT_MSG、RUN_FAIL、同訊息的 EQP_MSG）、同盒號的退盒失敗 | 盒號、Port、MES 回覆、退盒時 Port 是不是 MANUAL、之後同盒號有沒有查到批號。訊息是 `DCOPList:Null_Value` 時改判成「這批在這站沒有設定 SPC 量測清單」：MES 有批號，是量測清單沒建；會列出之後進站時 `SPC_DCOPList` 補上的值 |
| 人員在機台端操作 | 機台 LOCAL 期間的光柵、等待盒子確認、Port MANUAL 退盒失敗 | SML 看到機台切 LOCAL → Port 切 MANUAL → 鬆開／移走盒子 → 切回 AUTO／REMOTE |
| 開工前 SPC DCOP 查詢失敗 | Trace SPC_Data_Upload 劇本裡 `GetDCOPbyLotCurrentStep` 失敗、後續 `out_Message` 取不到 | 同機台、同服務、同 HTTP 碼算一個原因：CMD 觸發 → 服務回什麼 → 後面有沒有 JOB_START。403 是服務拒絕請求，不代表 DCOP 沒設定 |
| 派工系統不是 AUTO | 「RTD Mode 不是 AUTO」要貨失敗。只有 SELECT 時等級是「正常」（人工指定派工），其他是「要注意」 | 每次的 RTD_Mode、機台連線狀態、Port 模式；機台是 REMOTE＋AUTO 也被擋，代表是派工系統的設定 |
| 派工系統沒有登記 Port | 「Port 不存於系統中」 | 哪個 Port、幾次 |
| EAP 呼叫外部服務沒帶必要參數 | Trace 裡「執行後回傳: False」而且對方回 `[參數] item is empty`（Trace 記成 INFO，不會標 WARN） | 同機台、同服務、同參數算一個原因：失敗幾次、是不是每次都失敗、同一台的 SetPortInfo 有沒有帶機台名稱、同時載入的其他機台有沒有帶。例如 12/19 E0194465 回報 RTD（`ReportRTDService_RecordDB`）94 次都沒帶 `in_EQPName`。是設定問題，不算到個別批號 |
| EAP 等機台回覆逾時 | Trace「等待 SxFy SecondaryIn 逾時」 | SML 有沒有送出請求、機台是不是太慢才回；S1F1 也逾時代表通訊中斷 |
| Port 是 MANUAL | 「Access Mode 不是 AUTO」退盒失敗 | 什麼時候、從哪裡（SML／Trace／CMD）看到切成 MANUAL |
| 製程數值收集被拒 | S2F24 TIAACK 不是 0 | 設定幾組、接受幾組、哪些 TRID 被拒、哪些 SVID 因此沒收集 |
| 機台送了 EAP 沒處理的事件 | Trace「收到未定義的事件」 | SML 的 S6F11、EAP 略過 |
| 劇本正常分支 | Trace「走失敗路徑」但劇本正常結束 | 把條件式翻成白話（例如 ALCD 07 是警報解除、S6F19 回覆裡 Port A 批號是空的） |
| 機台警報 | 警報（CMD ALARM_REPORT、SML S5F1） | 同機台 5 分鐘內算一群，每個警報依文字分類（保養／開門維修、人工放取盒子、溫度穩定、搬送暫停、晶圓遺失、流量超限、上料失敗、光源亮度不足…）再組合，列出每個 ALID 多久後解除、當時在機台上的批號 |

沒有規則的失敗回報，3 秒內同機台、同批號或盒號、訊息相容的 CMD RUN_FAIL、REPORT_MSG 和 Trace 劇本失敗算**同一次**，收成一列，標題用 log 寫的原因（例如「進站檢查失敗：EQP is not in Online Remote mode」）；30 分鐘內同樣的失敗併成一列並註明次數。合併只改呈現方式，異常筆數不變。

排列順序：先看等級，同等級裡影響到批號的排前面，看不出原因的機台警報排最後，再依時間。

沒有規則能判斷的，會自動列出第一次發生時同 TID、同一個劇本、同機台前後 15 秒在其他來源的紀錄，方便自己判斷。原因是規則推出來的，要修改或新增規則改 `js/app.js` 的 `diagnose()`；警報分類在 `ALARM_CAT`。

## 參數查詢（參數查詢頁）

查單一參數用的。輸入參數名稱（例如 `InitControlState`、`humidity`）或 ECID／SVID 編號，列出：

- **規格**：Trace ECS_COMPARE 劇本第幾列（`row_Rn_*`）、用 S2F13（機台常數 ECID）還是 S1F3（狀態值 SVID）查、標準值或上下限、單位。不同劇本的列號可能不一樣，點「看規格原文」看是哪一次。
- **每一次查詢**：SML 的回覆**不會寫編號**，工具照順序對：S2F13 第 i 項 → S2F14 第 i 項（S1F3／S1F4 也一樣）。列出時間、機台、機台回的值、符不符合規格，值和上一次不同會標「變了」。查詢超過 40 次只列第一次、最後一次、值有變和不符的。
- **製程數值（S6F1）**：照機台接受的 S2F23 定義（TRID 的 SVID 順序）對出第幾個值是這個 SVID，列出筆數、範圍、超出規格的筆數。
- **EAP 寫入（S2F15／S2F16）**：EAP 有沒有改過這個機台常數、機台接不接受（EAC 0 成功、1 有不存在的 ECID、2 忙碌、3 超出範圍）。值變了又沒有寫入紀錄，可能是有人在機台面板改的。
- **用批號看**：搜尋框旁邊的「批號」選單選一批（同一批進站多次分開列 `#1`、`#2`），清單和詳細頁就只列那批期間查到的值、製程數值範圍、超出規格筆數和 EAP 寫入。不選批號時，詳細頁最上面的「各批比較」把同一個參數在每一批的值放在一起，點批號就只看那批。SML 沒有寫批號，是用「同一台機台＋時間落在這批的進出站期間」對的：不在任何批號期間的（例如定時狀態查詢）另外歸一類；SML 看不出是哪台機台、或同時有好幾批時標「可能」。
- 和規格不符的參數排在最前面。一次載入多天的 log，就能看出值是哪一天變的。

**機台事件（CEID）**：參數查詢頁上方切到「機台事件（CEID）」，自動整理 Trace 和 SML 裡的 CEID：

- **依機台分開**：同一個 CEID 在不同機台意思不一樣，所以以「機台＋CEID」為一項。名稱先看字典檔（名稱有註明機台的只用在那幾台），沒有就用 Trace 的邏輯元件名稱；都看不出來的寫「名稱不明」，可以從「收到後執行的劇本」判斷用途。
- **Trace＋SML 合成一次**：Trace 的 `S6F11 (TID:n)` 和 SML 同 TID、同 CEID 的算同一次。Trace 提供邏輯元件、執行的劇本、有沒有處理；SML 提供每個報告（RPTID）帶的值。log 裡有 S2F33（報告定義）時會標出每個值的 VID。
- **依批號**：選批號會照時間列出那批的所有事件。對應順序：報告帶批號（含 CJ／PJ 名稱、片號）→ 盒子放上後 2 分鐘內進站的批號 → 報告帶盒號 → 時間落在進出站期間；「怎麼對到批號」欄寫是哪一種。
- **SML 是哪台機台**：同資料夾看不出來時，用 TID 和 Trace 對得起來的那台（5 筆以上而且只對到一台）；都沒有就列「機台不明」。參數查詢也用同一個判斷。

**原始 SML 標註**：打開 S2F13／S2F14、S1F3／S1F4、S2F15／S2F16、S2F23、S6F1 的原始內容時，每個值右邊會標出它是第幾項、哪個 ECID／SVID、參數名稱、標準值和 ✓／✕，不用自己數順序。點名稱會跳到參數查詢。機台常數對照表的參數名稱也可以點。

例如 12/17 的「InitControlState 項目比對失敗」：InitControlState 是 ECID 85，EAP 的 S2F13 問 19 項，ECID 85 是第 5 項，機台在 S2F14 第 5 項回 1（標準 2）；3 次查詢都回 1，這段 log 裡沒有 S2F15 寫入紀錄。

## FDC（FDC 頁）

EAP 這邊和 FDC 有關的紀錄有三種，FDC 頁整理前兩種：

- **開工前檢查（Trace）**：開工前比對 COMPARE_SCENARIO 先看 `LG_aFDC_LFAG`（這台有沒有開 aFDC，`aFDC_FLAG`）。有開就呼叫 LIMITTABLE_CHECK 劇本，用 aFDC 服務的 `CheckControlLimit`（機台、chamber、配方）確認 aFDC 有這個配方的管制界線，回 False 開工前檢查就不過。表格列出每次檢查的時間、機台、配方、批號、開關和結果；aFDC 沒開、跳過檢查的也會列出來。檢查沒過會在原因分析歸成「FDC 管制界線檢查沒過」。
- **作業上傳（CMD `AFDC_UPLOAD`）**：每片（批號＝盒號.序號）作業開始 JOB_START、結束 JOB_END 時通知 aFDC。依機台＋批號把開始和結束配成一對，算每片耗時，依盒號彙整；有開始沒結束（或反過來）會標出來，開始後不到 1 小時 log 就結束的算「還在作業」。點一列看每片。
- **製程數值（SML S2F23／S6F1）**：機台定時回傳的數值，在參數查詢頁和 SML 卡片看。

超出管制界線（OOC／OOS）的判斷是 aFDC 系統自己做的，EAP 的 log 看不到。

## 自動異常診斷（自動異常診斷頁）

選批號／站次後，由上到下是：

- **結論**：這批最主要的原因、影響和建議，按「看證據」到異常彙整看完整證據鏈；其他原因列在下面。只有紀錄直接寫到這批（或當時機台上只有這批）的才當成這批的原因；寫的是別盒、或靠時間推算的，收在「同時段機台上的其他問題」，不寫成這批的原因。
- **LINE 回報草稿**：預設是**精簡**版，最多 7 行：批號盒號、機台、狀況、原因、影響、請協助、另有。按「完整」看全部查證內容（同樣的內容只寫一次並註明次數）。可以直接改，精簡和完整各自保留，切換批號、頁籤或執行比對也會保留；按「重新產生」才會用目前的分析重寫。重新整理網頁或按「清除」就沒有了。正常的 SML 回覆不放進草稿。
- **成功批比對**：只和同機台、同站、同 Recipe 的批比，找不到就不比。沒有 log、無法確認的步驟另外收合，不放進回報。
- **查證卡片**：Slot Map、取貨、SPC、Sorter、沒上機的 PPC。已經上機的 PPC 只供參考，收在最下面。
- **異常證據與待確認事項**：依時間列出這批的紀錄。「已確認紀錄」是 log 裡真的有的失敗、錯誤、警報、逾時；「待確認」是標準流程缺步驟或順序不同；「資料不足」是沒看到 MVOUT 或 SML 回覆。點時間看原文。也會列出 SML 裡寫到這批批號、CJ 或盒號的請求（S3F17、S16F15、S14F9…）有沒有收到回覆；有回覆不代表機台接受。

結論用的原因：原因分析裡和這批有關的，加上機台常數不符的項目。「要處理」的原因即使異常紀錄本身沒帶批號（例如 DCOPList 沒設定被退盒），只要原因分析對應到這批、同一台機台、時間重疊就會列。派工模式、一般警報這類不是針對這批的原因不列，請看異常彙整頁。

測試：`node test/summary_check.js`。

判斷寫在 `js/app.js` 的 `viewDiagnostic()` 和 `js/diagnostic.js`。

## 取貨異常查證（取貨異常查證頁）

- 每次取貨失敗一張卡片：作業結束、MVOUT、Auto Track Out、觸發劇本的機台事件（S6F11）、Unclamp 回報、取貨服務的回傳值、TransferJobID、錯誤訊息、回覆耗時。可以用盒號、批號、機台、Port 搜尋。
- CMD、Trace 要同機台、同 Port、同盒號而且唯一才會配對；配對不唯一就寫「待確認」。SML 用觸發這次劇本的 TID＋CEID＋盒號核對，不看元件名稱。
- 錯誤訊息被 Trace 截成「......」時，用同一個劇本後面的完整訊息補回來。
- MVOUT 不等於出帳成功；沒有 Job ID 不等於天車故障。判斷寫在 `js/takeout.js`。

## SPC 異常查證（SPC 異常查證頁）

- 只查**開工前**的 DCOP 查詢（SPC_Data_Upload 劇本）。量測完成後的 SPC 上傳失敗（`UpLoad_SPC_DATA`）在「異常彙整」，這一頁上方會有連結。
- 每次失敗一張卡片：派工檢查、上機、查批號、CMD 觸發、服務回什麼、後續錯誤、有沒有 JOB_START、盒子移走；同機台的通訊逾時只當參考。
- 勾「顯示未確認結果的 CMD 觸發」會列出只有 CMD、沒有 Trace 可以確認結果的。
- 判斷寫在 `js/spc.js`。**目前只用合成資料驗證過 HTTP 403**，還沒有真實 log。

測試：`node test/jobs_check.js`、`node test/takeout_check.js`、`node test/spc_check.js`。

**機台常數的標準值怎麼套用**：只用同一台機台、查詢當下已經出現過的 ECS_COMPARE 規格，不會拿別台的標準來比。SML 檔認不出是哪一台時，只有一台機台有這個規格才採用。標準值第一次出現之前的製程數值不判定，SML 卡片會寫有幾筆（例如 12/17 溫濕度 1,729 筆裡有 814 筆）。

## 檔案結構

```
index.html          網頁
css/style.css       樣式（亮色 / 暗色自動跟隨系統）
js/parsers.js       三種 log 的解析器（瀏覽器與 Node 共用）
js/app.js           網頁畫面與互動
js/parser-worker.js 在背景解析 log，畫面不會卡住（用 http 開啟時才有；直接點開 index.html 會在前景解析，結果一樣）
js/diagnostic.js    自動異常診斷的紀錄分類
js/takeout.js       取貨異常的證據配對
js/spc.js           開工前 SPC DCOP 查詢的證據配對
js/sorter.js        B8_SORT_01 上貨順序查證
js/flowcheck.js     PPC／派工與 Slot Map 逾時的證據配對
data/dictionary.js  CEID / ALID 對照表（可自行編輯）
test/parse_check.js 用 Node 跑解析器、印出統計，用來檢查解析是否正確
test/analysis_check.js、test/diagnostic_check.js 跑整套分析和診斷頁，檢查 TID 配對、標準值套用、原因有沒有漏列
V4.md、OPTIMIZATION.md 改版紀錄
```

## 用 Node 檢查解析結果

在這個資料夾裡執行（Node 在 OneDrive 中文路徑下直接執行腳本會當掉，所以用下面這種寫法）：

```powershell
node -e "process.argv.splice(1,0,'x');const fs=require('fs'),path=require('path');const f=path.resolve('test/parse_check.js');new Function('require','__dirname','process',fs.readFileSync(f,'utf8'))(require,path.dirname(f),process)" "C:\Users\ZOU SONG YU\OneDrive\桌面\CIM_Log_Security_C"
```

另外兩支測試把 `test/parse_check.js` 換成檔名即可，最後的資料夾要直接放 log 檔（不會往子資料夾找），例如 `CIM_Log_Security_C\LOG_20261217_20C%29`。

## 已知限制

- 只認得目前這三種 log 格式；新格式需要在 `js/parsers.js` 加解析規則。
- 單次載入建議在數百 MB 以內，太大時瀏覽器會變慢。

## B8_SORT_01 上貨順序查證（V4.3）

新分頁「Sorter 上貨查證」，保留 V4.1 取貨與 V4.2 SPC 功能。

- FOSB 換 FOUP（6360）：P3／P4 放 FOSB，由 OP 刷 Barcode、操作機台；待螢幕顯示 Slot Map 成功後，P2 放空 FOUP。
- FOUP 換 FOUP：P1 放產品 FOUP，待螢幕顯示 Slot Map 成功後，P2 放空 FOUP。
- Port 作業模式：Auto 由系統派工、天車搬運；Manual 由人員手動放置。**P1～P4 均須等前一盒 Slot Map 成功後才可放下一盒**。
- 載入 CMD、Trace、SML 後，依明確的機台名稱／機台 ID 將事件分組。不明機台名稱時，請先確認 Log 確為 B8_SORT_01，再於分頁手動選擇。已知其他機台不適用此規則。
- 依成功的 `EAP_FOUP_INSTALL_EQP_CHECK`、`EAP_FOUP_INSTALL_EQP` 上貨回報及 `EAP_SLOTMAP_COMPARE` 成敗回報，按時間比對前盒與下一盒。相同 Port 的 Check 與後續相符 Install 合併；不同盒號不配對。明確的 Trace 重建 CMD 也可作為來源。
- 「疑似順序異常」：先見下一盒上貨回報，才見前盒比對成功回報，或上貨前最近一次比對回報失敗。「Log 順序符合」：已見前盒成功回報再見後盒上貨。無前盒、回報缺漏／同時或重複上貨邊界不明等狀況列「待確認」。
- **P2 空 FOUP** 除了前一盒，還要對到當時在機台上的產品 FOUP（P1）或 FOSB（P3、P4），它的 Slot Map 成功才算「Log 順序符合」。空 FOUP 比產品盒先放標「疑似順序異常」；Log 裡找不到產品盒、產品盒在 Log 開始前就放了、或只有較晚的 Install 回報而且時間太接近時，標「待確認」。
- 可依批號、盒號、Port、時間與結果篩選，點擊檔名／行號看原始紀錄。自動辨識機台且批號、盒號、站次均吻合的疑似事件也會列入批次異常診斷與 LINE 草稿。
- Slot Map 比對回報不一定等同於螢幕顯示成功時間，Install 回報也可能較實際放盒時間晚。本版不直接控制機台或派工；無 Log 紀錄不等於違規。FOSB、產品 FOUP、空 FOUP 的名稱為 Port 規則用途，非實物辨識。
- 本版使用合成 Sorter 順序案例測試；待實際 B8_SORT_01 的 CMD／Trace／SML 確認此機台的 Slot Map 上報名稱及畫面時間關係。

## PPC／派工與 Slot Map 逾時查證（V4.4）

本版延續 V4.3，保留既有的自動診斷、取貨、SPC、Sorter 等功能。直接開啟根目錄 `index.html`，無須安裝 Node.js 或 Python。所有 Log 均在瀏覽器本機解析，ZIP Log（包括內層 ZIP）請先解壓縮；不同機台的 SML、Trace、CMD 建議分別保留在同一台機台的資料夾，再使用「選擇資料夾」一次載入。

### PPC／派工查證
- 查詢批號、盒號、機台、Recipe、實際 Port，區分 PPC 失敗（附 log 寫的原因）、PPC 成功待查派工、已見上機、重做後已上機四種結果。
- 合併相鄰的同批、盒、機台 PPC_RESULT 與 REPORT_MSG，逐次顯示請求、成功／失敗、耗時與 ReportRTDService_RecordDB 的回傳。
- 統計 P0NA 上報失敗、最後 PPC RTD 上報及同機台有相同錯誤但後續上機的其他批號數。P0NA 不能直接推定為派工失敗原因。
- 核對該次檢查附近 EAP SetPortInfo 的連線、Port 狀態、Auto/Manual、當時其他批號最近一次 JOB_START 與當前載入範圍內各 Port 上貨紀錄。狀態與原始時間一併列出；未見 JOB_END 不等於實際仍在製程。
- FOUP Install Check、Install、Get Lot Info、JOB_START、Remove 分開呈現；同盒實際 Port 不是 RTD 目的 Port 選擇邏輯。僅顯示有明確批號、盒號關聯的 EAP 搬運需求與回傳，不會把無 TransferJobID 記錄解釋為未建立指令。
- 同批／盒相鄰同結果 PPC 以 30 分鐘及實際裝卸劃分查證群組；搜尋後續紀錄最多 60 分鐘，受下一檢查群組及已載入的時間窗限制。結果留待補 RTD/MCS，不假定 P02 故障或機台離線。

### Slot Map 逾時查證
- 依同次 Trace 劇本 LI 的機台／批號／盒號／Port、WaitEvent 開始與實際逾時，顯示 Monitor CEID 及實測等待時間；不把回報文字裡的編號當成 CEID。
- 以 Trace S3F17/S3F18 的 TID、時間和 SML 的 ProceedWithCarrier、同盒／PTN、同檔案回覆核對 ACK、錯誤碼與原文。不同機台、同 TID 重用或多個候選不強制配對；若 SML 機台來源未確認，明確標為候選。
- S3F18 拒絕後仍等待 Slot Map 事件的情況，明確區分 EAP 等待事件逾時與 SECS T3 Timeout。ACK 依 SEMI E87 判讀：1、2、3、5 為拒絕，4 為已接受稍後執行，6 為已執行但有錯誤，其他值需依機台定義判斷。機台已拒絕但還沒看到逾時（例如 log 提早結束）的也會列出。僅有 CMD 回報時列待補 Trace/SML，不斷言前置原因。
- 依相同機台、盒號及作業邊界補上 PPC、上機、MVIN、TrackIn Check 失敗、取貨與移走的證據。可依批號、盒號、機台、Port、CEID 搜尋。
- 兩個新頁籤皆可點擊原始檔名／行號，符合批號與機台的事件自動帶入「自動異常診斷」與 LINE 草稿。
- 新增合成測試 `node test/flowcheck_check.js`。已使用近期實際 SCOP 與 OVEN Log 做解析、配對及卡片/LINE 文字整合驗證，舊功能迴歸測試亦通過。沒有附上實際 Log。
