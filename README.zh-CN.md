<p align="center">
  <img src="./assets/banner.svg" alt="DSH Auto Resume" width="100%" />
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <strong>简体中文</strong> ·
  <a href="README.ja.md">日本語</a> ·
  <a href="README.ko.md">한국어</a> ·
  <a href="https://muhib-karim.github.io/dsh-auto-resume/">官方主页 &amp; 一键安装</a>
</p>

<p align="center">
  <a href="https://github.com/muhib-karim/dsh-auto-resume/actions/workflows/ci.yml"><img src="https://github.com/muhib-karim/dsh-auto-resume/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/muhib-karim/dsh-auto-resume/releases/latest"><img src="https://img.shields.io/github/v/release/muhib-karim/dsh-auto-resume?color=10b981" alt="Release" /></a>
  <img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" />
  <img src="https://img.shields.io/badge/DSH-%3E%3D0.2.1--rc.2-teal.svg" alt="DSH" />
  <img src="https://img.shields.io/badge/DSH--Go-View%20v2%20Native-purple.svg" alt="DSH-Go 原生" />
  <img src="https://img.shields.io/badge/languages-8-amber.svg" alt="8 种语言" />
  <a href="https://github.com/muhib-karim/dsh-auto-resume/releases"><img src="https://img.shields.io/github/downloads/muhib-karim/dsh-auto-resume/total?style=for-the-badge&color=22C55E&label=Total%20Downloads" alt="Total Downloads" /></a>
  <a href="https://github.com/muhib-karim/dsh-auto-resume/stargazers"><img src="https://img.shields.io/github/stars/muhib-karim/dsh-auto-resume?style=for-the-badge&color=FBBF24&label=Stars" alt="GitHub Stars" /></a>
  <a href="https://github.com/muhib-karim/dsh-auto-resume/network/members"><img src="https://img.shields.io/github/forks/muhib-karim/dsh-auto-resume?style=for-the-badge&color=38BDF8&label=Forks" alt="GitHub Forks" /></a>
  <a href="https://buymeacoffee.com/muhib.karim"><img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-Support-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=071222&labelColor=0B192E" alt="Buy Me a Coffee" /></a>
</p>

**引擎重启后，再也不用逐个点开对话手动点“继续”了。**

**DSH Auto Resume（DSH 自动续跑）** 是运行在 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) 宿主机层的插件：无论是手机后台杀进程、内存回收、插件重载还是手动点“重启引擎”，重启恢复后都会**自动续跑被打断的对话**，并**原生重新激活运行中的 `/goal` 长期目标**。一次安装，**桌面端、Web、`dsh` CLI、SSH 远程主机与 DSH-Go 移动端全端生效**。

## 一键安装

访问 **[官方交互主页（一键复制安装）](https://muhib-karim.github.io/dsh-auto-resume/)**，或任选以下方式：

### 方式一：添加插件市场源（GUI 界面一键安装与更新）
在 **设置 → 插件 → 市场源（Market Indexes）** 中添加以下官方格式 1 索引 URL，即可在插件市场内一键安装：

```text
https://muhib-karim.github.io/dsh-auto-resume/market.json
```

### 方式二：直接让 DSH 帮你安装（免终端）
复制到任意 DSH 对话（桌面端、Web 或 DSH-Go）发送即可：

```text
请帮我安装 DSH Auto Resume 插件到 web 配置：dsh plugin --profile web add github:muhib-karim/dsh-auto-resume
```

### 方式三：终端命令安装
```sh
# 桌面端 / dsh web / SSH / DSH-Go 移动端
dsh plugin --profile web add github:muhib-karim/dsh-auto-resume

# CLI / Headless 模式
dsh plugin add github:muhib-karim/dsh-auto-resume
```

> 仓库已包含预构建的 `lib/` 产物，无需本地编译。安装后重启一次引擎即刻生效。

## 安装前后对比

| 场景 | DSH 默认行为 | 安装 **DSH Auto Resume** 后 |
|---|---|---|
| **手机后台强杀 / OOM / 崩溃** | 所有进行中对话停在“引擎重启过，本轮已中断” | 引擎恢复几秒后**自动续跑** |
| **手动重启引擎 / 重载插件** | 进行中回合被 `aborted/disposed` 打断并停止 | **自动接续完成**（支持开关控制） |
| **`/goal` 长期目标任务** | 重启后目标变为 `disarmed`，需手动点恢复 | 调用 `goals.resume()` **原生重新激活**，不发重复提示 |
| **收件箱中已排队的待发消息** | 重启后滞留不触发 | **直接唤醒原待发消息**，零冗余消息 |
| **等待审批或等待用户回答** | 中断在确认卡片前 | 默认**安全跳过**，绝不绕过人工确认 |
| **异常任务导致连续重启** | 盲目续跑可能死循环 | 内置**防重启循环熔断器**，超限自动暂停保护 |

## 内置 8 种语言

Web / 桌面端控制台、DSH-Go 原生面板、实时插件设置与斜杠命令全面支持：

`English (en)` · `简体中文 (zh)` · `日本語 (ja)` · `한국어 (ko)` · `Español (es)` · `Français (fr)` · `Deutsch (de)` · `Русский (ru)`

默认 `locale: "auto"` 自动跟随客户端语言。

## 斜杠命令

| 命令 | 说明 |
|---|---|
| `/auto-resume` 或 `/auto-resume status` | 查看状态、受保护的运行中对话与上次扫描摘要 |
| `/auto-resume on` / `/auto-resume off` | 立即开启或暂停自动续跑（免重启） |
| `/auto-resume now` | 立即扫描并恢复被打断的对话或活跃目标 |
| `/auto-resume resume <sessionId>` | 手动恢复指定会话 ID |
| `/auto-resume pause` / `/auto-resume allow` | 排除或重新允许当前对话自动续跑 |
| `/auto-resume reset` | 重置所有防循环熔断保护 |
| `/auto-resume history` / `/auto-resume clear-history` | 查看或清空恢复记录 |
| `/auto-resume help` | 查看命令帮助 |

## 隐私与状态

仅在本地 `$DSH_HOME/plugins/dsh-auto-resume/state.json` 保存轻量运行状态（活跃会话 ID/标题、排除列表、防循环计数与最近 50 条恢复摘要），不读取任何密钥或凭据，且**零外部网络请求**。

## Support

<p align="center">
  If <strong>dsh-auto-resume</strong> saves you time, consider supporting ongoing development:
</p>
<p align="center">
  <a href="https://buymeacoffee.com/muhib.karim" target="_blank" rel="noopener noreferrer">
    <img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="48">
  </a>
</p>

## 许可证

MIT © 2026 muhib-karim
