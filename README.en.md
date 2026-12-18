# File Terminal

Turn a handful of local documents into one reviewable Markdown prompt with numbered sources.

[中文](README.md) · [Download Context Pack](https://github.com/fxxz505/file-terminal-desktop/raw/refs/heads/main/docs/context-pack.html) · [Build the desktop app](CONTRIBUTING.md)

![Offline Context Pack reviewing two conflicting launch documents](docs/pack-en.png)

## Try it offline

Download [context-pack.html](docs/context-pack.html) using **Download raw file**. Open it in your browser. No installation, account, model or server required.

The sample brief includes mobile at launch. The review postpones it. Remove one source and watch the output change. Add your own text files, describe the task, review the full Markdown and copy it to the assistant of your choice. The page does not run inference or send the prompt.

- UTF-8 text including Markdown, CSV, JSON and selected code formats. Up to 20 files, 1 MiB each. Output limit: 100,000 UTF-16 units including Markdown.
- Rules mask common email addresses, mainland Chinese mobile numbers and some key formats. Check names, text and instructions yourself. Clipboard history and sync follow your OS settings.
- The standalone file reads only your selections. It has no access to the desktop library or its permissions.

## Windows desktop

![Desktop file navigation and preview using sample data](docs/desktop.png)

The Chinese-language desktop app indexes folders in place. Browse, preview and search offline. Optional local models and cloud providers support reviewed handoffs and file proposals. In a folder, check indexed text files explicitly allowed for cloud use to prepare a pack. Local-only and ask-every-time files are excluded. Preparing a pack does not submit a model request.

Click **交给本机助手** to draft a local question. Preview each tab before pressing Ctrl+Enter. The assistant receives only the question and the first 500 characters of each masked document (up to six), without history or library search. With no local model, the app lists excerpts instead. Changed files or permissions require a new review. Attachments expire on restart; questions and answers, including fallback excerpts, remain in local history.

The desktop changes described here are on `main`. [Earlier releases](https://github.com/fxxz505/file-terminal-desktop/releases) predate Context Pack. See [development instructions](CONTRIBUTING.md) for the current build.
