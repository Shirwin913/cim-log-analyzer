/* 代碼對照表：網頁會用這裡的名稱顯示 CEID，並在說明欄顯示 note。
   用記事本或 VS Code 直接編輯，存檔後重新整理網頁即可（內容就是 JSON，外面包一層 window.CIM_DICT =）。
   這裡沒有的 CEID，網頁會改用 Trace 裡「CEID:x 對應的邏輯元件」自動產生名稱。

   欄位：
     name   顯示名稱
     note   補充說明（觸發什麼流程、要注意什麼）
     source 依據：trace = Trace 的邏輯元件名稱確認過；guess = 從時間和內容推測，待確認
     conn   （選填）這個事件代表機台切到哪個連線狀態：OFFLINE／ONLINE_LOCAL／ONLINE_REMOTE。
            SML 機台通訊分析會用它畫連線狀態（S1F3 查不到時，例如機台離線時拒絕回應，靠這個補）
*/
window.CIM_DICT = {
  "ceid": {
    "1000": { "name": "機台切到 OFFLINE", "note": "Trace 中觸發 SET_PORT_INFO，回報 connStatus=OFFLINE", "source": "trace", "conn": "OFFLINE" },
    "1001": { "name": "機台切到 ONLINE_LOCAL", "note": "Trace 中觸發 SET_PORT_INFO，回報 connStatus=ONLINE_LOCAL", "source": "trace", "conn": "ONLINE_LOCAL" },
    "1002": { "name": "機台切到 ONLINE_REMOTE", "note": "Trace 中觸發 SET_PORT_INFO，回報 connStatus=ONLINE_REMOTE", "source": "trace", "conn": "ONLINE_REMOTE" },
    "102004": { "name": "控制模式切換 ControlModeChange（E0194332）", "note": "報告最後一個值是 ControlState：1 OFFLINE、4 ONLINE_LOCAL、5 ONLINE_REMOTE（12/18 B8_THKZ_05）", "source": "sml", "conn": "FROM_VALUE" },
    "100": { "name": "機台切到 OFFLINE（E0194467）", "note": "Trace 邏輯元件 LG_100_101_102；12/17 16:39:41 報告內 ControlState=0x01，之後 S6F19、S1F3 都被機台回 F0 拒絕", "source": "trace", "conn": "OFFLINE" },
    "101": { "name": "機台切到 ONLINE_LOCAL（E0194467）", "note": "Trace 邏輯元件 LG_100_101_102；報告內 ControlState=0x04，之後 S1F4 也是 0x04", "source": "trace", "conn": "ONLINE_LOCAL" },
    "102": { "name": "機台切到 ONLINE_REMOTE（E0194467）", "note": "Trace 邏輯元件 LG_100_101_102；報告內 ControlState=0x05", "source": "trace", "conn": "ONLINE_REMOTE" },
    "4402": { "name": "Port 切到 AUTO（E0194467）", "note": "Trace 邏輯元件 LG_4402_4403；報告帶 Port 編號，之後 S1F4 的 LP 存取模式變 1", "source": "trace" },
    "4403": { "name": "Port 切到 MANUAL（E0194467）", "note": "Trace 邏輯元件 LG_4402_4403；報告帶 Port 編號，之後 S1F4 的 LP 存取模式變 0", "source": "trace" },
    "4009": { "name": "鬆開盒子（E0194467）", "note": "Trace 邏輯元件 LG_4009；同時 CMD 出現 EAP_EQP_UN_CLAMP、TAKE_OUT_FOUP（依時間推測）", "source": "guess" },
    "4510": { "name": "（EAP 沒有對應處理，E0194467）", "note": "Trace：沒有對應的邏輯元件；出現在鬆開盒子和盒子移走之間，報告帶盒號", "source": "guess" },
    "4511": { "name": "盒子移走（E0194467）", "note": "Trace 邏輯元件 LG_4511；同時 CMD 出現 EAP_FOUP_REMOVE、DEMAND_PROD（依時間推測）", "source": "guess" },
    "1064": { "name": "Port 存取模式切換", "note": "E0192061 在 02:40 送出後，Port 由 MANUAL 變成 AUTO（依前後狀態推測）", "source": "guess" },
    "87500": { "name": "料已放上 Port", "note": "MATERIAL_ARRIVED", "source": "trace" },
    "87501": { "name": "料已移走", "note": "MATERIAL_REMOVED。Trace 確認由它的邏輯元件呼叫 DEMAND_PROD 要下一批（建立搬入指令）", "source": "trace" },
    "87504": { "name": "夾住盒子（Clamp）", "note": "", "source": "trace" },
    "87543": { "name": "Slot Map 讀取完成", "note": "之後做 SLOTMAP_COMPARE", "source": "guess" },
    "87561": { "name": "RFID 讀到盒號", "note": "觸發 GET_LOT_INFO 查批號", "source": "trace" },
    "87588": { "name": "可以上料（ReadyToLoad）", "note": "和 87501 同時送出；要貨（DEMAND_PROD）是由 87501 觸發的", "source": "trace" },
    "87589": { "name": "可以卸盒（ReadyToUnload）", "note": "觸發 TAKE_OUT_FOUP 建立搬出指令", "source": "trace" },
    "94503": { "name": "作業開始相關", "note": "和 94505、40531 一起出現在 JOB_START 前後", "source": "guess" },
    "94505": { "name": "作業開始（JobStart）", "note": "觸發 JOB_STATUS JOB_START", "source": "trace" },
    "94510": { "name": "作業結束（JobEnd）", "note": "觸發 JOB_STATUS JOB_END", "source": "trace" },
    "2": { "name": "片數回報（WaferCount）", "note": "", "source": "trace" },
    "4": { "name": "作業結果", "note": "JOB_END 時出現，內容帶 PASSED", "source": "guess" },
    "10": { "name": "SPC 報表資料", "note": "GetSPC_ReportData", "source": "trace" },
    "50": { "name": "（EAP 沒有對應處理）", "note": "作業期間持續出現，Trace 報 ERROR：沒有定義的 CEID", "source": "guess" },
    "51": { "name": "（EAP 沒有對應處理）", "note": "同 50", "source": "guess" },
    "4006": { "name": "作業結束（E0174789）", "note": "LG_JobEnd_Event_4006_4008_4009", "source": "trace" },
    "5042": { "name": "可以上料（E0174789）", "note": "Trace 對應到 LG_ReadToLoad_5034", "source": "trace" },
    "5035": { "name": "可以卸盒（E0174789）", "note": "LG_ReadToUnload_5035", "source": "trace" },
    "6018": { "name": "Wafer 作業完成", "note": "Wafer_Process_Complete_Event", "source": "trace" }
  },
  "alid": {
    "1315": { "name": "Load Bond Boat Fail", "note": "E0174789 幾乎每批都有 2~4 次，會自動解除" }
  }
};
