# 拍照疊白板

工地照片直接疊上「施工紀錄」白板。純前端網頁，照片和填寫內容都留在使用者的裝置，不會上傳。

網址：https://a0917-cell.github.io/photo-board/
貼到 LINE 時用 https://a0917-cell.github.io/photo-board/?openExternalBrowser=1 ，會直接用手機瀏覽器開啟。

## 檔案

- `core.js` EXIF 讀取、白板排版、位置、檔名（純函式）
- `app.js` 介面、拖曳、簽名、存檔
- `help.html` 使用說明手冊，截圖是 `help-*.jpg`
- `sw.js` 離線快取

## 修改後

```
node test/stamp.mjs --write
node --test test/core.test.mjs
node test/stamp.mjs
```

第一行一定要跑：它更新 `sw.js` 的版本號，沒更新的話用過的手機會停在舊版。

## 已知限制

- 白板輸出圖不含原照片的 EXIF（時間、GPS），需要時請保留原圖。
- 超過 1600 萬像素的照片，白板版會等比縮小；原圖不受影響。
- 簽名是畫在照片上的筆畫，只留在記憶體，不寫入 localStorage；它不是電子簽章，不能驗證簽名的人是誰。
- iPhone 要從分享選單按「儲存影像」；Android 與電腦是下載檔案。
