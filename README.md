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

## 六個分頁

| 分頁 | 用途 |
|---|---|
| **總覽** | 各類異常數量、異常隨時間分布圖（點長條可跳到明細）、三種 log 的涵蓋時段與重疊時段、檔案清單（可勾選排除某些檔案） |
| **異常彙整** | 右上角切換「依批號／依盒號／依異常內容」。預設依批號：每批一列（依時間排序），顯示盒號、機台、時間和各類異常數量，點開看這批的異常（相同內容合併計次），再點一項看每一次，點那一筆在右側面板看詳細。對不到批號的（機台閒置、背景作業）集中在最後一列。異常大多不帶批號，是依「紀錄帶批號 → 內容提到批號或盒號 → 同機台同時段只有一批 → 同時段多批時依 Port／時間推算」的順序對應，每一筆都會寫出對應方式。「依異常內容」是原本的合併計次表 |
| **批次追蹤** | 用批號或盒號查詢。依批號整理進站 → 作業開始/結束 → 出站與處理時間；每批自動對照標準流程，標出缺少或順序不對的步驟；點批號看完整過程（含 SML / Trace 中提到它的紀錄）；盒號會顯示裝過的批號與失敗次數 |
| **搬運與機台狀態** | EAP 向派工系統要求搬入／搬出盒子的每一筆指令：觸發事件、指令產生時間、TransferJobID、盒號與批號、盒子實際到達或移走的時間；產生失敗的會列出原因。下方是每台機台、每個 Port 的最後狀態，以及連線、Port 狀態、存取模式（天車／人工）的變化紀錄 |
| **時間軸** | 三種 log 依時間合併。可篩選來源、分類、文字、時間區間；點一列看原始內容、同 TID 的對應訊息，或「前後 30 秒」看當時所有 log 發生了什麼 |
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
| 狀態 | ✓ 正常、✕ 失敗分支（走到名稱含 Fail/Error/NG/Abort/Timeout 的元件，或有 ERROR）、! 需注意（服務回傳 False 或有 WARN，但流程照常走完）。WARN 常只是條件判斷走另一條路，例如 Port A 不成立改走 Port B |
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
- 到達：之後第一次讀到這個盒號（SML CEID 87532 / 87561，或 CMD GET_LOT_INFO）；移走：SML CEID 87501 帶這個盒號。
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
- 批號的「上下貨」欄：有成功的搬入指令且盒子有到達 → 天車；否則看進站當時那個 Port 的存取模式。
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

1. `data/dictionary.js`：自己維護的名稱和說明，`source` 標示 `trace`（Trace 確認過）或 `guess`（推測，待確認）。也可以寫 ALID 的說明。
2. 字典沒有的，用 Trace 裡「CEID 對應的邏輯元件」自動產生，例如 `LG_ReadyToLoad_87588` → `ReadyToLoad`。

檔案內容就是 JSON（外面包一層 `window.CIM_DICT =`，這樣直接開 index.html 也讀得到），用記事本編輯、存檔後重新整理網頁即可。

## 異常的判斷方式

| 分類 | 來源與條件 |
|---|---|
| 警報 | CMD `ALARM_REPORT` 或 SML `S5F1`，ALCD 最高位元為 1（發生）；解除的警報不計入 |
| 失敗回報 | CMD 的 `ACTION_RESULT` 為 `False`、`RESULT` 不是 OK，或 `RUN_FAIL`；SML 的 ACK 碼不為 0；Trace 走到失敗分支的劇本（每次執行算一筆，標在第一個失敗元件那一行，內容是服務回傳值和回報訊息）。服務回傳 False 但劇本照常走完的不算 |
| ERROR | Trace 的 `[ERROR]` 行、SML 的 `S9Fx` |
| 逾時 | Trace 的 `[WARN]` 中含「逾時」 |
| WARN | 其他 Trace `[WARN]`（多半是條件判斷走了失敗路徑） |

## 流程檢查（批次追蹤頁）

每個批號會自動對照標準流程，表格的「流程檢查」欄顯示結果，點開批號可看每一步的時間和間隔。流程依該批號的 CMD 紀錄判斷是哪一種：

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
- **每片詳細結果（片號、刻號）**：在開門掃片卡片下方點「展開每片詳細結果」，逐格列出：掃片狀態、EAP 指定的批號和片號（第 2 次 ProceedWithCarrier 的 CONTENTMAP）、機台回報片號（SML CEID 2 的 SubstrateID）、刻號（CEID 2 的 ScribeID，或 CMD `REMOTE_COMMAND_SEND` SubStrateReading 讀到的刻號）、時間，並和 MES 片號清單（Trace `out_WaferIDList`）比對，不一致的會標出來；有問題時會自動展開。最下面有開門掃片每一則原始訊息（S3F17、S3F18、CEID 87543、片數比對）的連結。人工上機、沒有 SML 的批號會列出讀到的刻號（不是每片都會讀）。
- **晶圓進度**：做完幾片、每片完成時間、和上一片隔多久、平均每片多久；作業中會顯示「正在做第幾片」。來源優先用 SML `CEID 10`（每做完一片送一次，帶片號和序號）；沒有 SML 時用 CMD `E142_OTHER_INFO_INSERT`（每片一筆，筆數和片數一致，依此推測，沒有片號）。CMD 的 `WAFER_COUNT` 是盒子移走時才一次送出全部 Slot，不是即時進度，所以只列在下方當作最後的片數回報。
- **處理紀錄（精簡步驟／原始紀錄）**：預設「精簡步驟」，依階段（派工與到站 → 進站與確認 → 生產 → 完工與退盒）分組，每個 CMD 步驟一列並顯示中文名稱；結果回報 `REPORT_MSG` 合併到對應步驟的「結果」欄，連續的 `WAFER_COUNT` 合成一列，Trace 劇本收成一個按鈕（狀態＋耗時，點了看劇本完整紀錄），另外列出帶這個盒號的機台重要事件（SML）。要看每一行原文可切到「原始紀錄」。
- **不帶批號的 CMD**：很多和批次有關的 CMD 沒有 `LOT_ID`（連動機台進站結果 `FUNCTION_EXECUTION MVIN_RESULT`、機台訊息 `EQP_MSG`、只帶盒號的 `GET_LOT_INFO`、`LIMITTABLE_CHECK`、`RMSII_COMPARE`、退盒、要貨、Map 上下傳…）。處理紀錄會依「同一個 CMD 檔（同一台機台）、Port 相同或沒帶 Port、時間在這批的範圍內」把它們歸進來，盒號相同的可往前多找 10 分鐘；列上會標「依時間推測」或「盒號相同」，同時段還有別批時標「⚠ 可能是另一批」。燈號、心跳、ADC、AHMS、警報、Port 狀態、讀刻號已在別的卡片處理，不放進來。`MVIN_RESULT` 回 False 會標失敗。
- **進站失敗 `Other_Mach_MVIN_Result_Fail`**：EAP 進站時會和連動機台（例如 E0174015、E0174790）交換資料並等它們回 `MVIN_RESULT`，任一台回 False 或沒回覆就判定失敗。「上機紀錄」的失敗原因下方會直接寫出是哪一台回 False、有沒有帶盒號，或哪一台沒有回覆。這個資訊只在 CMD 裡，Trace 只有在那個時段有記錄才看得到，SML 不會有（機台之間走 MQ，不走 SECS）。
- **CMD 沒記到的步驟用 Trace／SML 補**：各種 log 的涵蓋時間不一定一樣（例如 CMD_20261029 在 00:57 就結束，SML、Trace 還有）。作業結束、出站、退盒在 CMD 沒有時，會用 Trace 的 `JOB_STATUS`（JOB_END）、`MVOUT`、`TAKE_OUT_FOUP` 劇本（開頭的 LI 變數帶批號／盒號），或 SML 的 CEID 94510（作業結束）、87589（可以卸盒，帶 CJ-批號）補上；CMD 同一步驟 30 秒內已經有的不補。流程檢查、處理紀錄會標「來自 Trace／SML」，批號狀態、進站到出站耗時、警報範圍也跟著更新。例：63TZ8R 原本顯示「作業中」，補上 00:59:12 作業結束、00:59:17 出站、00:59:24 退盒後變成「已出站」。
- **重複上機**：同一個批號上機好幾次（例如進站失敗、退盒後再上）時，以每次 MVIN 切開（同一筆指令記兩行，2 秒內算同一次）。批號列表在批號旁標「重上 N 次」；批號頁最上方有「上機紀錄」，列出每次的進站時間、距上一次結束多久、機台／Port／盒號、結果和失敗原因。進站到出站的耗時、流程檢查、晶圓進度、警報都以成功那次（有作業開始的最後一次）為準；處理紀錄裡其他次收成可展開的區塊。目前 log 中 43BWAF、43BWBPB001、44BWCZ 都是第一次 `EQP_TRACKIN_CHECK` 回 `Other_Mach_MVIN_Result_Fail`，鬆開盒子、移走後約 4 分鐘重上。
- **作業期間的機台警報**：警報本身不帶批號，所以依「同一台機台、從進站到出站之間」對應到批號（沒有進站或出站紀錄時，改用該批號第一筆或最後一筆紀錄的時間）。表格的「警報」欄是次數，點開批號會依 ALID 列出每種警報的次數和發生時間。CMD 和 SML 重複記錄的同一個警報（同 ALID、5 秒內）只算一次。同一時間機台上有多批時，警報會同時算到每一批。
- 只比對帶批號的 CMD 紀錄。要貨（`DEMAND_PROD`）、盒子移走（`FOUP_REMOVE`）不帶批號，不在檢查範圍內。
- 標準流程寫在 `js/app.js` 的 `FLOWS`，機台流程不同時改這裡即可。

## 檔案結構

```
index.html          網頁
css/style.css       樣式（亮色 / 暗色自動跟隨系統）
js/parsers.js       三種 log 的解析器（瀏覽器與 Node 共用）
js/app.js           網頁畫面與互動
data/dictionary.js  CEID / ALID 對照表（可自行編輯）
test/parse_check.js 用 Node 跑解析器、印出統計，用來檢查解析是否正確
```

## 用 Node 檢查解析結果

在這個資料夾裡執行（Node 在 OneDrive 中文路徑下直接執行腳本會當掉，所以用下面這種寫法）：

```powershell
node -e "process.argv.splice(1,0,'x');const fs=require('fs'),path=require('path');const f=path.resolve('test/parse_check.js');new Function('require','__dirname','process',fs.readFileSync(f,'utf8'))(require,path.dirname(f),process)" "C:\Users\ZOU SONG YU\OneDrive\桌面\CIM_Log_Security_C"
```

## 已知限制

- 只認得目前這三種 log 格式；新格式需要在 `js/parsers.js` 加解析規則。
- 單次載入建議在數百 MB 以內，太大時瀏覽器會變慢。
