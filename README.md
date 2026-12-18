# 金丝楠音乐 (Golden Nanmu Wood Music)

基于 **Tauri v2 + React 19 + TypeScript + Tailwind CSS v4 + Rust (`lofty`)** 构建的本地无损音乐播放器，融合「金丝楠木」温润黑金木韵美学与轻量原生性能。

## 核心特性

- **多目录持久化与递归扫描**：支持添加/管理多个本地音乐文件夹，自动递归扫描嵌套子目录（如 `歌手/专辑/曲目.flac`），支持 FLAC、WAV、MP3、M4A、AAC、OGG、OPUS。
- **封面本地磁盘缓存与懒加载**：Rust 后端通过 `spawn_blocking` 异步扫描，对内嵌封面做 SHA-256 去重后缓存至应用缓存目录（同时支持专辑目录 `cover.jpg` / `folder.png` 回退），前端经 `convertFileSrc` 按需懒加载，避免大曲库 Base64 IPC 内存飙升。
- **增强型歌词体验**：优先加载同目录 `.lrc` 文件（兼容 UTF-8 / UTF-8 BOM / UTF-16），回退音频内嵌标签；支持多时间戳合唱行、双语翻译行合并、纯文本歌词展示以及点击歌词实时跳转进度。
- **完整曲库与播控交互**：实时搜索（`Ctrl+F`）、多维度排序、网格/列表视图切换、歌手与专辑典藏分组、我喜欢的收藏列表、播放队列抽屉与「下一首播放」、音量/进度/播放模式断点记忆。
- **系统托盘与全局快捷键**：支持关闭隐藏至托盘、开机自启、自定义全局快捷键录制（兼容方向键与功能键）及冲突检测。

## 本地开发环境配置

### 1. 前端依赖

```bash
pnpm install
```

### 2. Rust 工具链

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
```

### 3. 系统依赖（Linux / Ubuntu）

在 Linux 上运行 `pnpm tauri dev` 或构建桌面包需安装 GTK / WebKitGTK 开发头文件：

```bash
sudo apt update && sudo apt install -y \
  libwebkit2gtk-4.1-dev \
  libgtk-3-dev \
  libayatana-appindicator3-dev \
  librsvg2-dev \
  libssl-dev \
  libxdo-dev \
  patchelf
```

### 4. 启动与构建

```bash
# 仅启动前端预览（浏览器模式支持一键载入示例曲库预览 UI）
pnpm dev

# 启动完整 Tauri 桌面客户端
pnpm tauri dev

# 构建前端产物
pnpm build

# 打包当前平台桌面安装包
pnpm tauri build
```
