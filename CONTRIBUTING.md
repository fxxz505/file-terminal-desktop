# Contributing · 参与开发

## Context Pack / 离线工具

Use Node.js 22 and npm. No Rust toolchain or model is needed for the standalone page. Edit `src/pack.ts` and `src/pack.css`, then regenerate `docs/context-pack.html`:

```sh
npm ci
node build-pack.mjs
npm run build
npx playwright install chromium
npx playwright test tests/e2e/pack.spec.mjs
```

Open the generated HTML from disk. Test English and Chinese, remove a source, and check the preview before copying. Include the generated file in your change. Do not add network dependencies to the standalone page.

## Desktop / 桌面端

On Windows x64, install Rust stable (MSVC), Visual Studio C++ Build Tools, Windows SDK and WebView2. After the npm steps above:

```sh
npm run desktop:dev
```

Run checks relevant to your change:

```sh
npm test
npm run test:e2e
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo test --manifest-path src-tauri/Cargo.toml
```

Browser tests mock desktop IPC; identify native checks separately. Use synthetic fixtures. Never submit real paths, secrets, private documents or database files.

报告问题时请提供系统、版本、最短复现步骤和预期结果。请用虚构资料替代真实文件，截图前遮盖用户名和路径。提交界面修改时附上 980 × 680 的截图，并说明是否在原生窗口验证过。
