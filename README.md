<div align="center">

<img src="src/assets/logo.png" alt="金丝楠音乐 Logo" width="112" height="112" />

# 金丝楠音乐 · Golden Nanmu Wood Music

**温润黑金木韵 × 原生轻量性能 —— 基于 Tauri v2 与 Rust 构建的跨平台本地无损音乐播放器**

简体中文 · [English](README_EN.md) · [更新日志](CHANGELOG.md) · [立即下载](https://github.com/PGD618/Golden-Nanmu-Wood-Music/releases/latest)

[![Latest Release](https://img.shields.io/github/v/release/PGD618/Golden-Nanmu-Wood-Music?style=flat-square&color=d49b38&label=Release)](https://github.com/PGD618/Golden-Nanmu-Wood-Music/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/PGD618/Golden-Nanmu-Wood-Music/total?style=flat-square&color=b8862d&label=Downloads)](https://github.com/PGD618/Golden-Nanmu-Wood-Music/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/PGD618/Golden-Nanmu-Wood-Music/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/PGD618/Golden-Nanmu-Wood-Music/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/PGD618/Golden-Nanmu-Wood-Music?style=flat-square&color=2d6a4f&label=License)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-1f1812?style=flat-square)](#安装与下载)
[![Tech Stack](https://img.shields.io/badge/Tauri%20v2-Rust%20%2B%20React%2019-9c6b27?style=flat-square)](#技术栈与目录结构)

</div>

---

<div align="center">
  <img src="docs/screenshots/lyrics.png" alt="全屏逐字高光与双语歌词界面" width="96%" />
  <p><em>全屏歌词舞台 · 60fps 金丝流光逐字扫色 · 双语译文一键开关 · 全局毫秒级时钟校准</em></p>
</div>

## 界面预览

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/library.png" alt="金丝楠黑金曲库视图" />
      <p align="center"><sub>主曲库网格视图 · 实时搜索 / 排序 / 歌手与专辑典藏</sub></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/settings.png" alt="软件设置与快捷键弹窗" />
      <p align="center"><sub>软件设置 · 托盘行为 / 歌词延迟校准 / 多目录与全局快捷键</sub></p>
    </td>
  </tr>
</table>

---

## 核心特性

- **🪵 「金丝楠」双主题美学（「深檀黑金」↔「宣纸暖木」）与极低开销**
  - 支持在深邃沉稳的「深檀黑金」与温润柔和的「宣纸暖木」双主题间一键切换（Linux Wayland 下同步切换原生 GTK 标题栏配色），全屏歌词背景采用切歌时单次计算的 `48×48` 离屏 Canvas 预模糊氛围底图；
  - 可折叠侧边栏、全局顶栏搜索（`Ctrl+F`）、独立全宽「设置」页与极简「关于」页（内置一键检查更新），剔除重型 `backdrop-blur` 并启用 `content-visibility: auto`。
- **✨ 60fps 增强型逐字歌词（Enhanced LRC）引擎**
  - 完整解析 `<mm:ss.xx>` / `<mm:ss.xxx>` 毫秒级逐字锚点、行尾闭合结束时间 `<t_end>` 以及句中换气停顿空格；
  - 零 React 整页重渲染的直接 DOM 逐字金丝扫色，60fps 精确切行无首字跳字；制作人员行与普通逐行 LRC 自动柔和退化为整行高亮；
  - 支持同时间戳（`<= 50ms`）双语译文自动合并、全屏右上角 **「译」** 一键开关，以及 **全局 `±ms` 歌词时钟偏移校准**（轻松补偿蓝牙耳机、DAC 或 Linux PipeWire 音频延迟）。
- **🎵 本地无损流式播放、真音质规格与柔和淡入淡出**
  - Rust 后端内嵌仅监听本机 `127.0.0.1` 随机端口的流媒体服务（带随机 Token 鉴权与目录白名单校验），完整支持 `206 Partial Content` 分片流式读取；
  - 自动读取真实采样率、位深、码率、声道与文件体积，底栏展示 `Hi-Res` / `FLAC` 真音质徽章与规格详情卡（支持一键在文件管理器中定位），并提供可配置的柔和淡入淡出听感。
- **📂 多目录递归曲库与封面去重缓存**
  - 支持添加并持久化管理多个本地音乐文件夹，Rust `walkdir` + `spawn_blocking` 异步递归扫描嵌套子目录；
  - `lofty` 精准读取内嵌元数据与封面，内嵌封面按内容 SHA-256 去重缓存在本地缓存目录（同专辑共享单份封面），同时支持目录 `cover.jpg` / `folder.png` 回退。
- **⌨️ 跨平台桌面集成与 Linux Wayland 深度适配**
  - 支持系统托盘常驻、开机自启、MediaSession 系统媒体中心联动（键盘多媒体键 / 顶栏播控）；
  - 全平台自定义全局快捷键录制与冲突检测，并在 **Linux Wayland** 下通过 D-Bus 原生接入 `org.freedesktop.portal.GlobalShortcuts`，同时修复 Wayland 下托盘重开窗口标题栏卡死与多余边框问题。

---

## 安装与下载

前往 [**GitHub Releases（最新版）**](https://github.com/PGD618/Golden-Nanmu-Wood-Music/releases/latest) 下载对应平台的原生安装包：

| 平台 | 推荐安装包 | 说明 |
| :--- | :--- | :--- |
| **Windows (x64)** | `*-setup.exe` / `*_zh-CN.msi` | NSIS 简体中文安装向导或 MSI 安装包 |
| **Linux (x64)** | `*.deb` / `*.rpm` / `*.AppImage` | 基于 Ubuntu 22.04 构建，兼容主流发行版（支持 X11 与 Wayland） |
| **macOS (Apple Silicon)** | `*_aarch64.dmg` | 适用于 M1 / M2 / M3 / M4 系列芯片 |
| **macOS (Intel)** | `*_x64.dmg` | 适用于 Intel 处理器 Mac |

### 平台安装小贴士

- **Ubuntu / Debian（`.deb`）**：
  ```bash
  sudo apt install ./golden-nanmu-wood-music_*_amd64.deb
  ```
- **macOS 提示「已损坏」或「无法验证开发者」**：开源版本暂未购买 Apple 开发者公证签名，拖入 `/Applications` 后执行一次解除隔离即可：
  ```bash
  xattr -cr "/Applications/金丝楠音乐.app"
  ```
- **Windows SmartScreen 提示**：点击「更多信息」→「仍要运行」即可完成安装。
- **Linux Wayland 全局快捷键**：首次在「软件设置」点击授权系统全局快捷键后，可在桌面环境快捷键设置中自由修改绑定。

---

## 支持的音频与歌词格式

| 类别 | 支持格式与能力 |
| :--- | :--- |
| **音频格式** | `FLAC`、`WAV`、`MP3`、`M4A`、`AAC`、`OGG`、`OPUS` |
| **歌词来源** | 优先读取同目录同名 `.lrc` 文件（自动识别 UTF-8 / UTF-8 BOM / UTF-16 LE & BE），无外挂文件时自动回退读取音频内嵌歌词标签 |
| **增强型逐字 LRC** | 支持 `<mm:ss.xx>` / `<mm:ss.xxx>` 逐字时间戳、行尾 `<t_end>` 闭合时间、换气停顿空格、`[offset:ms]`、多时间戳合唱行与同时间戳双语翻译行 |

<details>
<summary>示例：增强型逐字双语 LRC 契约格式</summary>

```lrc
[00:03.20]<00:03.20>一<00:03.48>抹<00:03.76>金<00:04.06>丝<00:04.38>浮<00:04.70>光<00:05.05>，<00:05.22>落<00:05.50>入<00:05.78>弦<00:06.08>间<00:06.38>微<00:06.68>凉<00:06.95>
[00:03.20]A thread of golden silk glides across the cool strings
```

</details>

---

## 默认快捷键

所有全局快捷键均可在「软件设置 → 全局快捷键」中自定义录制与恢复默认：

| 操作 | 默认快捷键 | 生效范围 |
| :--- | :--- | :--- |
| 播放 / 暂停 | `Alt + P`（窗口聚焦时也支持 `Space`） | 全局 / 应用内 |
| 下一首 | `Alt + Right` | 全局 |
| 上一首 | `Alt + Left` | 全局 |
| 增大音量 | `Alt + Up` | 全局 |
| 减小音量 | `Alt + Down` | 全局 |
| 聚焦曲库搜索 | `Ctrl + F` / `Cmd + F` | 应用内 |
| 收起全屏歌词 / 弹窗 | `Esc` | 应用内 |

---

## 技术栈与目录结构

- **前端**：React 19 · TypeScript 5 · Vite 7 · Tailwind CSS v4 · Lucide Icons
- **后端**：Tauri v2 · Rust · `lofty`（音频标签）· `walkdir` · `sha2` · `zbus`（Linux Wayland GlobalShortcuts Portal）

```text
Golden-Nanmu-Wood-Music/
├── src/
│   ├── components/         # Sidebar, LibraryView, PlayerBar, LyricDetailView, QueueDrawer, SettingsModal
│   ├── hooks/              # useLibrary, useAudioPlayer, useSettings, useAmbientCover
│   ├── services/           # tauriBridge, demoData（浏览器预览模式示例曲库）
│   ├── utils/              # lrc（增强型 LRC 解析引擎）, shortcuts, format
│   └── types/              # music.ts
├── src-tauri/src/
│   ├── lib.rs              # Tauri 命令注册、系统托盘与 Linux GTK/Wayland 适配
│   ├── scanner.rs          # 异步递归目录扫描与 SHA-256 封面缓存
│   ├── lyrics.rs           # 外挂 .lrc 多编码探测与内嵌歌词读取
│   ├── media_server.rs     # 本机 HTTP/1.1 Range 无损流媒体服务
│   └── wayland_shortcuts.rs# Linux Wayland XDG Desktop Portal 全局快捷键
├── tests/                  # 前端解析与工具函数单元测试
├── scripts/                # Release Notes 自动生成脚本
└── .github/workflows/      # ci.yml（PR 质检）与 release.yml（三端四目标发布）
```

---

## 本地开发与构建

### 环境要求

- Node.js 22+ & `pnpm` 12+
- Rust stable 工具链（`rustup`）
- **Linux（Ubuntu / Debian）额外系统依赖**：
  ```bash
  sudo apt update && sudo apt install -y \
    libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev \
    librsvg2-dev libssl-dev libxdo-dev patchelf
  ```

### 常用命令

```bash
# 安装前端依赖
pnpm install

# 仅启动前端预览（浏览器模式可一键载入内置示例曲库体验界面与逐字歌词）
pnpm dev

# 启动完整 Tauri 桌面端热重载开发
pnpm tauri dev

# 运行前端与 Rust 单元测试
pnpm test
cd src-tauri && cargo test

# 构建前端并打包当前平台安装包
pnpm tauri build
```

---

## 路线图（Roadmap）

- [x] 多目录递归扫描、SHA-256 封面缓存与本地 HTTP/1.1 Range 无损流播放
- [x] 增强型逐字 LRC 60fps 金丝流光扫色、双语翻译一键开关与全局 `±ms` 延迟校准
- [x] Windows / Linux（X11 & Wayland）/ macOS 三端自动化打包与 Changelog 自动发布
- [x] 深浅双主题切换（「深檀黑金」↔「宣纸暖木」）、独立设置/关于页、真实无损规格详情卡与柔和淡入淡出
- [ ] 本地首页仪表盘、听歌统计与 NAS / 远程本地目录挂载体验优化
- [ ] 桌面悬浮歌词与音频频谱可视化
- [ ] 包管理器上架（AUR / Homebrew Cask / Scoop / Winget）

---

## 参与贡献

欢迎通过 [Issues](https://github.com/PGD618/Golden-Nanmu-Wood-Music/issues) 提交 Bug 或建议，在 [Discussions](https://github.com/PGD618/Golden-Nanmu-Wood-Music/discussions) 交流使用体验，或直接发起 Pull Request！提交前请阅读 [贡献指南 (CONTRIBUTING.md)](CONTRIBUTING.md)。

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
