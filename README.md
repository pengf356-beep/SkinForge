# VinciSkin Lite v1.0

![Version](https://img.shields.io/badge/version-1.0-c89b3c)
![Platform](https://img.shields.io/badge/platform-Windows-lightgrey)
![Stack](https://img.shields.io/badge/stack-Tauri%202%20%2B%20React%2019%20%2B%20Rust-orange)

面向国服《英雄联盟》的轻量级桌面换肤与对局辅助工具（Studio 版）。基于 **Tauri 2 + React 19 + Rust** 构建，集成了皮肤/炫彩库、出装符文一键同步、版本梯度榜与客户端状态联动。

## 核心特性

- **皮肤库与炫彩管理**：
  - 完整英雄与皮肤目录、原画沉浸浏览模式、炫彩切换、品质筛选、本地收藏及一键恢复默认。
  - 完整键盘操作支持：`/` 或 `Ctrl+K` 快速搜索英雄，左右方向键切换皮肤，上下方向键切换炫彩，`Enter` 应用，`Esc` 返回。
- **配装与符文同步**：
  - 按分路与区服（韩服 KR / 全球）拉取热门出装与符文方案（支持 OP.GG 与腾讯 101 数据回退）。
  - 符文与装备可分别同步至游戏客户端，内置请求序号防竞态与本地离线原子缓存。
- **版本梯度榜**：支持按位置与区服查看英雄梯度数据，内存缓存命中即开即看。
- **客户端联动与轻量化体验**：
  - 自动检测国服游戏目录，实时监听 LCU 状态。
  - 支持选人锁定英雄自动跟随、窗口置前、大窗口 / 迷你侧边窗自由切换、关闭最小化到托盘以及可调延时的自动接受对局。

## 目录结构

| 文件 / 目录 | 说明 |
| --- | --- |
| `src/studio/` | Studio 新版前端界面、状态模型（`model.mjs`）、视图渲染（`view.mjs`）、皮肤库/配装/梯度页与请求防竞态层 |
| `src-tauri/src/catalog.rs` | 英雄与皮肤目录解析及 `studio_cache.rs` 磁盘缓存管理 |
| `src-tauri/src/meta.rs` | 梯度榜与出装符文数据拉取（OP.GG / 腾讯 101） |
| `src-tauri/src/lcu.rs` / `watcher.rs` | LCU 本地客户端通信、选人监听、符文装备写入与自动接受 |
| `src-tauri/src/swap.rs` / `patcher.rs` | 皮肤资源映射、WAD 处理与外观覆盖服务管理 |
| `src-tauri/src/config.rs` | 本地用户设置持久化 |
| `tests/studio.test.mjs` | 前端状态机、并发竞态与异步逻辑自动化测试 |
| `preview/` | 独立离线界面模拟预览 |

## 快速开始

### 环境要求

- Windows 10 / 11（已安装 WebView2 Runtime）
- Node.js 20+
- Rust（MSVC 工具链，用于构建 Tauri 后端）

### 开发与构建

```powershell
# 安装前端依赖
npm install

# 前端开发预览
npm run dev

# 构建前端静态资源
npm run build

# 运行前端状态与并发逻辑测试（无需游戏客户端）
node tests/studio.test.mjs

# 运行 Rust 后端测试
cargo test --manifest-path src-tauri/Cargo.toml

# 构建桌面发行版（Tauri）
cargo build --manifest-path src-tauri/Cargo.toml --release
```

## 免责声明

本项目仅供个人技术学习与桌面客户端开发研究使用，请遵守游戏相关服务条款，使用者需自行承担使用风险。
