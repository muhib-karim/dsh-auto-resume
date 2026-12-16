<p align="center">
  <img src="./assets/banner.svg" alt="DSH Auto Resume" width="100%" />
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.ja.md">日本語</a> ·
  <strong>한국어</strong> ·
  <a href="https://muhib-karim.github.io/dsh-auto-resume/">홈페이지 &amp; 원클릭 설치</a>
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

**엔진이 재시작되어도 중단된 대화와 `/goal` 작업을 자동으로 이어갑니다.**

**DSH Auto Resume**는 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) 호스트 플러그인입니다. 백그라운드 종료(OOM), 플러그인 리로드, 수동 엔진 재시작 이후 모든 클라이언트(**Desktop · `dsh web` · CLI · SSH · DSH-Go 모바일**)에서 작업을 자동으로 복구합니다.

## 원클릭 설치

* **DSH 플러그인 마켓 소스 URL** (설정 → 플러그인 → 마켓 소스에 추가하여 UI에서 원클릭 설치):
  ```text
  https://muhib-karim.github.io/dsh-auto-resume/market.json
  ```
* **터미널 / CLI**:
  ```sh
  dsh plugin --profile web add github:muhib-karim/dsh-auto-resume
  ```
* **채팅으로 바로 설치 (터미널 불필요)**:
  ```text
  Please install the DSH Auto Resume plugin into my web profile: dsh plugin --profile web add github:muhib-karim/dsh-auto-resume
  ```

## 주요 기능

* **강제 종료 및 수동 재시작 모두 복구**: `unclosed-turn` / `interrupted` 및 `aborted/disposed` 자동 감지.
* **네이티브 `/goal` 재활성화**: 중복 프롬프트 없이 `goals.resume()`으로 목표 실행기를 바로 재개.
* **안전 가드레일**: 연속 재시작 무한 루프 방지 회로 차단기, 승인/질문 대기 대화 건너뛰기, 보관함 및 서브에이전트 제외, 채팅별 제외 토글.
* **8개 언어 기본 지원**: `en` / `zh` / `ja` / `ko` / `es` / `fr` / `de` / `ru`.
* **슬래시 명령어**: `/auto-resume [status|on|off|now|resume <id>|pause|allow|reset|history|clear-history|help]`.

## Support

<p align="center">
  If <strong>dsh-auto-resume</strong> saves you time, consider supporting ongoing development:
</p>
<p align="center">
  <a href="https://buymeacoffee.com/muhib.karim" target="_blank" rel="noopener noreferrer">
    <img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="48">
  </a>
</p>

## 라이선스

MIT © 2026 muhib-karim
