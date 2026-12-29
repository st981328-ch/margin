# Margin

讀 PDF、畫重點、寫筆記、加書籤的網頁 app，電腦和手機同步。

線上版：https://st981328-ch.github.io/margin/

這個 repo 只有程式，沒有任何書或筆記。書和筆記存在使用者自己的 private repo（預設 `st981328-ch/margin-library`），
金鑰只存在各裝置的瀏覽器裡。

## 架構

純靜態網頁，沒有框架，也沒有 build step，改完 push 就上線。入口是 `js/app.js`，不要替它加 modulepreload：
Safari 重新整理時會一直沿用記憶體裡的舊檔。

| 檔案 | 職責 |
| --- | --- |
| `js/library.js` | 書、筆記、同步與上傳 |
| `js/github.js` | GitHub REST API |
| `js/notesdoc.js` | 筆記資料格式與合併規則（純函式） |
| `js/textlayout.js` | 文字行分段、閱讀順序、選取、搜尋（純函式） |
| `js/pdfdoc.js` | pdf.js 包裝：分段讀取、算圖、擷取文字 |
| `js/viewer.js` | 翻頁、縮放、手勢 |
| `js/reader.js` `js/marks.js` | 閱讀畫面與標記 |
| `js/readers.js` | 選擇、新增與切換使用者 |
| `js/notesview.js` `js/exporter.js` | 重點整理與 Markdown 匯出 |
| `sw.js` | 離線快取。新增檔案時要加進 `SHELL` |

## 書庫 repo 的內容

```
books/<id>/meta.json      書名、頁數、封面、目錄
books/<id>/pdf/000 …      PDF 切成 2 MB 一塊
books/<id>/text.json      每頁的文字與位置
readers/<使用者>.json      名字與螢光筆分類名稱
notes/<id>.json           第一位使用者（main）的重點、筆記、書籤、閱讀進度
notes/<使用者>/<id>.json   其他使用者的
tools/ocr.py              掃描書的文字辨識，由 GitHub Actions 執行
```

## 使用者

同一個書庫可以給幾個人一起用：書單共用，進度、重點、筆記、書籤、閱讀日期和螢光筆分類各自分開。
每台裝置第一次連上書庫時選一次是誰，之後在設定裡切換。這是分開記錄，不是權限控管，拿到金鑰的人都能切換到別人。

## 授權

`vendor/pdfjs` 是 Mozilla pdf.js，採 Apache License 2.0。
