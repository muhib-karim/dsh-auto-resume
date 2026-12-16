<p align="center">
  <img src="./assets/banner.svg" alt="DSH Auto Resume" width="100%" />
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <strong>日本語</strong> ·
  <a href="README.ko.md">한국어</a> ·
  <a href="https://muhib-karim.github.io/dsh-auto-resume/">ホームページ &amp; ワンクリック導入</a>
</p>

<p align="center">
  <a href="https://github.com/muhib-karim/dsh-auto-resume/actions/workflows/ci.yml"><img src="https://github.com/muhib-karim/dsh-auto-resume/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/muhib-karim/dsh-auto-resume/releases/latest"><img src="https://img.shields.io/github/v/release/muhib-karim/dsh-auto-resume?style=for-the-badge&color=F6B13E&label=Release" alt="Latest Release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/muhib-karim/dsh-auto-resume?style=for-the-badge&color=A78BFA&label=License" alt="MIT License" /></a>
  <a href="https://github.com/muhib-karim/dsh-auto-resume/releases"><img src="https://img.shields.io/github/downloads/muhib-karim/dsh-auto-resume/total?style=for-the-badge&color=22C55E&label=Total%20Downloads" alt="Total Downloads" /></a>
  <a href="https://github.com/muhib-karim/dsh-auto-resume/stargazers"><img src="https://img.shields.io/github/stars/muhib-karim/dsh-auto-resume?style=for-the-badge&color=FBBF24&label=Stars" alt="GitHub Stars" /></a>
  <a href="https://github.com/muhib-karim/dsh-auto-resume/network/members"><img src="https://img.shields.io/github/forks/muhib-karim/dsh-auto-resume?style=for-the-badge&color=38BDF8&label=Forks" alt="GitHub Forks" /></a>
  <a href="https://buymeacoffee.com/muhib.karim"><img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-Support-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=071222&labelColor=0B192E" alt="Buy Me a Coffee" /></a>
</p>

**エンジン再起動後、中断された会話とアクティブな `/goal` 目標を自動的に再開します。**

**DSH Auto Resume** は [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) のホスト層プラグインです。クラッシュ・メモリ不足（OOM）・プラグイン再読み込み・手動再起動のいずれの後でも、中断された作業を自動で続行します。**Desktop・`dsh web`・CLI・SSH・DSH-Go モバイル** のすべてで動作します。

## ワンクリック導入

* **DSH プラグインマーケットソース URL**（設定 → プラグイン → マーケットソースに追加して UI からワンクリック導入）：
  ```text
  https://muhib-karim.github.io/dsh-auto-resume/market.json
  ```
* **CLI / ターミナル**：
  ```sh
  dsh plugin --profile web add github:muhib-karim/dsh-auto-resume
  ```
* **チャットから導入（ターミナル不要）**：任意の DSH チャットに貼り付けて送信するだけ：
  ```text
  Please install the DSH Auto Resume plugin into my web profile: dsh plugin --profile web add github:muhib-karim/dsh-auto-resume
  ```

## 主な機能

* **クラッシュと手動再起動の両方に対応**：`unclosed-turn` / `interrupted` と `aborted/disposed` を自動検出。
* **ネイティブ `/goal` 再有効化**：重複プロンプトを送らず `goals.resume()` で目標ドライバーを直接再開。
* **安全ガード**：連続再起動ループ防止サーキットブレーカー、承認・質問待ちのスキップ、アーカイブ/サブエージェント除外、チャット単位の除外設定。
* **8言語ネイティブ対応**：`en` / `zh` / `ja` / `ko` / `es` / `fr` / `de` / `ru`。
* **スラッシュコマンド**：`/auto-resume [status|on|off|now|resume <id>|pause|allow|reset|history|clear-history|help]`。

## Support

<p align="center">
  If <strong>dsh-auto-resume</strong> saves you time, consider supporting ongoing development:
</p>
<p align="center">
  <a href="https://buymeacoffee.com/muhib.karim" target="_blank" rel="noopener noreferrer">
    <img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="48">
  </a>
</p>

## ライセンス

MIT © 2026 muhib-karim
