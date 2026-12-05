# Pinote

[English](./README.md) | [简体中文](./README.zh-CN.md)

[![Tauri](https://img.shields.io/badge/Tauri-2-24c8db?logo=tauri&logoColor=white)](https://github.com/tauri-apps/tauri)
[![Release](https://img.shields.io/github/v/release/imfeh2/pinote?display_name=tag&sort=semver)](https://github.com/imfeh2/pinote/releases/latest)
[![CI](https://github.com/imfeh2/pinote/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/imfeh2/pinote/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/imfeh2/pinote)](./LICENSE)
[![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-24292f)](#安装)

Pinote 是一款轻量的桌面悬浮 Markdown 便签，适合随手记录待办、代码片段和临时想法。每个便签都对应一个独立文件，可以自由摆放，并单独设置置顶、只读和透明度。

https://github.com/user-attachments/assets/69cefbd0-77a1-4144-973d-2c21055058da

## 安装

从 [GitHub Releases](https://github.com/imfeh2/pinote/releases/latest) 下载最新版。

| 平台    | 推荐安装包                       |
| ------- | -------------------------------- |
| Windows | WinGet、`.msi` 或 `.exe`         |
| macOS   | Apple 芯片或 Intel 版本的 `.dmg` |
| Linux   | `.AppImage`、`.deb` 或 `.rpm`    |

Windows 可以通过 WinGet 安装：

```powershell
winget install ImFeH2.Pinote
```

Pinote 启动时会自动检查更新。

## 功能

- **Markdown 便签**：使用轻量且功能丰富的所见即所得编辑器，可以同时打开多个便签。
- **安全保存**：退出前保存每一个便签，保存失败也不会丢掉改动，其他程序里的修改会在合适的时机载入。
- **独立窗口状态**：每个便签单独保存置顶、只读、透明度、位置、大小和显示状态。
- **窗口快捷操作**：通过快捷键新建、收起、找回便签，或一次显示所有已收起的便签。
- **自定义操作**：修改键盘快捷键、滚轮组合键、移动窗口所用的鼠标按键，以及便签菜单里显示哪些项目和它们的顺序。
- **会话恢复**：重新启动后恢复窗口状态、滚动位置和上次显示的便签。
- **历史记录搜索**：按路径或内容查找并重新打开以前的便签。
- **外观设置**：选择主题、界面语言和任意已安装的字体，并细调字重、字号、行高、边距和玻璃效果。
- **桌面集成**：支持托盘、开机启动和命令行操作。Windows 还支持资源管理器右键菜单和 Markdown 文件关联。
- **数据备份**：把所有便签、设置和历史记录备份到一个 ZIP 文件。
- **应用更新**：启动时自动检查更新，也可以在设置中手动检查。

## 键盘快捷键

| 默认快捷键                   | 操作                 |
| ---------------------------- | -------------------- |
| `Alt / Option + S`           | 找回已收起的便签     |
| `Alt / Option + Shift + H`   | 显示所有已收起的便签 |
| `Alt / Option + D`           | 显示或收起便签       |
| `Alt / Option + C`           | 新建便签             |
| `Alt / Option + A`           | 切换置顶             |
| `Alt / Option + R`           | 切换只读             |
| `Ctrl / Control + Shift + D` | 切换主题             |
| `Esc`                        | 收起便签             |
| `Ctrl / Control + Shift + W` | 关闭便签             |

快捷键可以在设置中修改。新建便签、找回便签、显示所有已收起的便签以及显示或收起便签是全局快捷键，可以在其他应用中使用。

## 鼠标操作

| 默认操作                           | 功能                     |
| ---------------------------------- | ------------------------ |
| `Alt / Option + 滚轮`              | 围绕鼠标指针调整窗口大小 |
| `Ctrl / Control + 滚轮`            | 调整便签透明度           |
| 单击鼠标中键                       | 切换置顶                 |
| 按住鼠标中键拖动                   | 移动便签窗口             |
| 按住 `Alt / Option` 和鼠标左键拖动 | 移动便签窗口             |
| 单击鼠标右键                       | 打开便签菜单             |

这些操作可以在设置中修改：两个滚轮操作可以更换修饰键或关闭；中键拖动和右键拖动可以分别打开或关闭；左键拖动的修饰键可以选择 Alt / Option、Ctrl / Control 或 Meta / Command，也可以关闭。打开右键拖动后，单击右键仍会打开便签菜单。

## 命令行

运行 `pinote help` 可以查看所有命令和选项。

| 命令               | 操作                                                 |
| ------------------ | ---------------------------------------------------- |
| `pinote <文件>...` | 打开 `.md` 或 `.markdown` 文件，每个文件一个便签窗口 |
| `pinote new`       | 新建便签                                             |
| `pinote restore`   | 找回已收起的便签                                     |
| `pinote show-all`  | 显示所有已收起的便签                                 |
| `pinote toggle`    | 显示或收起便签                                       |

文件已经打开时，Pinote 会切换到现有窗口。`new`、`restore`、`show-all` 和 `toggle` 与全局快捷键的作用相同，Pinote 未运行时会先启动。在全局快捷键无法使用的环境中（例如 Wayland），可以在桌面环境中将它们绑定为快捷键。

## 开发

```bash
pnpm install
pnpm tauri dev
pnpm tauri build
```
