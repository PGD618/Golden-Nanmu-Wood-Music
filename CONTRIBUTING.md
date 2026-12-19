# 参与贡献 (Contributing to Golden Nanmu Wood Music)

欢迎为「金丝楠音乐 (Golden Nanmu Wood Music)」提交 Bug 反馈、文档改进与代码 Pull Request！

## 快速开始

1. Fork 本仓库并在本地从 `main` 拉取新分支：
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. 安装依赖并启动开发环境：
   ```bash
   pnpm install
   pnpm dev        # 浏览器 UI 预览（内置示例曲库）
   pnpm tauri dev  # 完整 Tauri 桌面客户端热重载
   ```
   > Linux（Ubuntu / Debian）环境依赖请参考 [README.md](README.md#本地开发与构建)。

## 代码结构速览

- `src/components/`：UI 视图与交互组件（保持与「金丝楠」深檀黑金主题一致，避免在大列表上引入高开销 `backdrop-blur`）
- `src/hooks/`：状态管理与音频/曲库/设置生命周期
- `src/utils/`：纯函数工具（`lrc.ts` 增强型歌词解析、`shortcuts.ts`、`format.ts`），建议配套单测
- `src-tauri/src/`：Rust 原生模块（目录扫描、封面缓存、歌词读取、本机 HTTP Range 流媒体服务、Linux Wayland 适配）
- `tests/`：前端单元测试（`pnpm test`）

## 提交与校验规范

提交 PR 前请在本地确认以下检查全部通过：

```bash
pnpm test
pnpm build
cd src-tauri && cargo test
```

Commit Message 建议遵循 [Conventional Commits](https://www.conventionalcommits.org/)：
- `feat:` 新增功能
- `fix:` 问题修复
- `perf:` 性能优化
- `docs:` 文档与 README 更新
- `chore:` 构建脚本、CI 与依赖维护

## 发版约定

版本号与变更记录维护在 `CHANGELOG.md` 中；正式版本推送 `vX.Y.Z` 标签后由 `.github/workflows/release.yml` 自动完成三端构建并提取对应的 Changelog 生成 Release 说明。
