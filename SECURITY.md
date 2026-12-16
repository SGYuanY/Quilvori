# Security Policy / 安全策略

## Supported Versions / 支持的版本

Security fixes are released on the latest minor version of Quilvori. Please update to the latest release before reporting an issue.

安全修复仅面向 Quilvori 最新正式版本发布，汇报前请先确认已在最新版本复现。

| Version | Supported |
| --- | --- |
| `1.11.x` (Latest) | ✅ Yes |
| `< 1.11.0` | ❌ No |

## Reporting a Vulnerability / 汇报安全漏洞

**Please do not report security vulnerabilities through public GitHub Issues.**  
**请勿通过公开的 GitHub Issue 提交安全漏洞。**

Use one of the following private channels instead:

1. **GitHub Security Advisories (Preferred / 推荐)**  
   Open a private report at <https://github.com/SGYuanY/Quilvori/security/advisories/new>.
2. **Maintainer Email / 维护者邮箱**  
   Email `SGYuanY@gmail.com` with `[Security]` in the subject line.

Please include:
- The Quilvori version and distribution (Windows `.exe`, macOS `.dmg`, Web, or `quilvori-story` SillyTavern companion).
- Clear reproduction steps or a minimal synthetic proof of concept.
- Potential impact and any suggested mitigation.

> **Privacy Reminder / 隐私提醒**：Never attach real API keys, Google Vertex AI Service Account JSON files, personal backups, or private SillyTavern user directories. Use disposable test data instead.

## Security Scope / 重点关注范围

Quilvori is a local-first application with no central cloud server. High-priority security areas include:
- Local model credential protection (`nijan-model`, Electron `safeStorage`, browser non-extractable keys, and Vertex AI service-account private keys).
- Electron main-process IPC boundaries, desktop model HTTP transport (SSRF, redirect credential leaks, header injection), and local SillyTavern filesystem sync/rollback path containment.
- Sandboxed HTML/CSS rendering in the status-bar preview and playtest sandbox (XSS, script execution, external network leaks).
- `.quilvori-st.json` pack decoding, PNG/image validation, and `quilvori-story` SillyTavern companion import safety.
- Secret redaction in the System Message Center and exported diagnostics.

## Response Process / 处理流程

We aim to acknowledge private security reports within 7 days, validate the issue, develop a regression-tested fix, and coordinate disclosure once a patched release is available.
