# 应用截图工坊（AppGallery Screenshot Studio）

纯静态、零构建、零外部依赖的 **9:16 应用商店截图转换工具**，所有图片处理均在浏览器本地 Canvas 完成，图片不会上传到任何服务器，可直接部署到 **GitHub Pages**。

## 严格遵循的截图规范

- **数量要求**：3 ~ 10 张截图（实时数量校验与排序管理）
- **尺寸要求**：最低 `1080×1920px`，严格 `9:16` 宽高比（内置 `1080×1920`、`1260×2240`、`1440×2560` 三档预设）
- **格式与体积限制**：
  - `PNG` / `JPG` / `JPEG`：均严格控制在 **5 MB 以内**
  - `WEBP`：严格控制在 **200 KB 以内**（内置二分查找自动质量压缩引擎）

## 核心功能

1. **批量导入与槽位管理**：支持拖拽上传、点击选择、剪贴板粘贴（`Ctrl+V` / `Cmd+V`）；最多 10 张，支持左右调整顺序、单张删除与一键清空。
2. **智能适配模式**：
   - **居中留白（Contain）**：多组预设纯色背景与自定义取色器、边距调节、圆角调节、柔和阴影开关
   - **高斯模糊背景（Blur）**：原图铺满柔和模糊背景 + 居中高清圆角前景截图
   - **铺满裁切（Cover）**：全屏 9:16 填满，支持 X/Y 焦点微调
3. **可选顶部宣传文案**：一键开启应用市场海报风，支持主标题与副标题，自动根据背景明暗切换高对比度文字颜色。
4. **自动合规压缩与打包导出**：
   - JPG / JPEG / WEBP 自动二分查找最优画质，确保体积合规
   - PNG 超过 5 MB 时主动提醒并提供一键切换 JPG / WEBP
   - 内置零依赖纯 JS ZIP 打包器，一键导出 `appgallery-screenshots-9x16.zip`，同时支持单张下载与逐张导出。

## 三步上传并发布到 GitHub Pages

1. **创建仓库**：在 GitHub 新建一个公开仓库（例如 `appgallery-screenshot-studio`），默认分支设为 `main`。
2. **上传文件**：将本目录下的全部文件（包括 `index.html`、`styles.css`、`app.js`、`assets/`、`404.html`、`.nojekyll`、`.github/workflows/pages.yml`）上传或 `git push` 到仓库根目录。
3. **开启 GitHub Pages**：
   - 打开仓库 **Settings → Pages**
   - 在 **Build and deployment → Source** 中选择 **GitHub Actions**（或选择 **Deploy from a branch** → `main` → `/(root)`）
   - 等待约 30 秒部署完成，访问 `https://<你的用户名>.github.io/<仓库名>/` 即可使用。

## 本地预览

无需安装 Node 依赖，直接在目录中启动任意静态服务器即可预览：

```bash
python3 -m http.server 8080
```

然后在浏览器打开 `http://localhost:8080`。
