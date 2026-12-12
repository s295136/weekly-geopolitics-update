# 全球地緣政治熱點與美軍部署情報儀表板

一套資料與介面完全分離的純靜態情報儀表板網站，整合全球 **19 大地緣政治與衝突熱點**、**美軍六大地理作戰司令部（GCCs）**、**18 座主要海外軍事基地**、**五大間接制衡策略**，以及**每週自動追蹤歸檔時間軸**。

## 專案結構

```text
global-geopolitics-tracker/
├── index.html                  # 主網頁入口（可直接以瀏覽器開啟，免建置步驟）
├── styles.css                  # 深色戰情室風格樣式系統
├── app.js                      # 互動 Natural Earth 地圖、篩選、詳情抽屜與歸檔檢視
├── data/
│   ├── geopolitics.json        # 核心結構化資料（每週排程更新此檔）
│   ├── geopolitics-data.js     # 由 sync_data.py 自動產生（支援 file:// 與靜態託管）
│   ├── world-geo.js            # 內嵌 Natural Earth 110m 世界地圖幾何資料
│   └── archive/                # 歷週快照歸檔（如 2026-W50.json）
├── scripts/
│   └── sync_data.py            # 驗證 JSON 結構、寫入歷史快照並重建 geopolitics-data.js
└── assets/
    └── reference-map-2024.jpg  # 原始參考圖資
```

## 本機檢視與部署

- **直接開啟**：雙擊 `index.html` 即可在瀏覽器離線檢視（已內嵌地圖與資料套件，無 CORS 限制）。
- **本機伺服器預覽**：
  ```bash
  cd /Users/vincentyi/.gemini/antigravity/scratch/global-geopolitics-tracker
  python3 -m http.server 8765
  ```
  接著開啟 `http://localhost:8765`。
- **GitHub Pages 線上部署**：已內建 `.github/workflows/deploy-pages.yml` 與 `.nojekyll`，推送至 `main` 分支即可自動發佈至 `https://s295136.github.io/weekly-geopolitics-update/`。

## 每週自動更新流程（每週日 21:50 Asia/Taipei）

1. 蒐集過去 7 天全球 19 大地緣熱點升溫／降溫事件與美軍六大司令部／18 座海外基地之部署異動。
2. 更新 `data/geopolitics.json`：
   - 更新 `meta.lastUpdated`、`meta.currentWeek`、`meta.executiveSummary`
   - 更新相關熱點的 `riskLevel`、`riskScore`、`trend`、`latestStatus`、`lastChangedWeek`
   - 更新相關基地的 `recentActivity`
   - 在 `weeklyReports` 陣列最前方插入本週新報告
3. 執行同步驗證腳本：
   ```bash
   python3 scripts/sync_data.py
   ```
   腳本會自動驗證資料完整性、建立 `data/archive/<weekId>.json` 歷史快照，並更新 `data/geopolitics-data.js`。
