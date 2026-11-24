# Paper notebooks

A marimo notebook per library paper, beside its PDF in the browser interface: try the paper's method in code, with your own model in marimo's chat, which gets the paper's method sections in the background.

| Part | What it is |
|---|---|
| Notebook | a [marimo](https://marimo.io) notebook (`.py`), one or more per paper |
| Python | each notebook's own environment, built by [uv](https://docs.astral.sh/uv/) from the dependency list in the file's header (PEP 723) |
| Chat | marimo's own AI chat, on the **Coding Notebook LLM** of the Settings, through this package's relay |
| Sandbox | Linux: bubblewrap; only the paper's notebook folder is writable |
| Terminal | a system terminal in the paper's notebook folder, for any agent you run yourself |

Requirements: `uv` on the PATH (the window shows the install command when it is missing); on Linux `bwrap` (bubblewrap) for the sandbox. marimo itself is fetched by `uvx` on the first start (a few minutes once, seconds afterwards).

## Open

- The notebook icon (a page with `</>`) in the switch above the chat or the notes, or on the paper's row in the library (on hover; a green dot once the paper has a notebook).
- The view takes the chat column's place; the PDF stays in the panel. Chat, Notes and Notebook switch without restarting marimo (its page stays loaded).
- A paper without a notebook opens the setup window first.

## Setup window

| Part | Behaviour |
|---|---|
| Method sections | Switch **Give the LLM the method sections** (on by default) over the paper's outline with page and word count per section. Tick the sections that describe the method; with the switch on, their text (with page numbers) goes into the system message of every chat request, never into the notebook. A ticked section ticks its subsections. The head shows words and about 1.35 tokens per word; above 3000 words it turns amber (a small local model has little room). The choice is saved per paper folder in `.llm-context.json` and preselected for further notebooks. |
| Proposed ticks | By title words only (method, methodology, approach, data and methods, processing, abstract ...), never results, discussion, references; you decide. |
| Packages | numpy, pandas, matplotlib ticked; scipy, scikit-learn, seaborn, geopandas offered. More can be installed later from inside marimo. |
| AGENTS.md | Off by default. On: building blocks Paper details, PDF path, Method sections, Your note (ticked), Working rules (not ticked); **Preview** shows the file. |
| Sandbox | on / off (tooltip says why). |

The outline comes from the PDF's bookmarks; without bookmarks from numbered heading lines in the text ("2.3. Shoreline detection"); when neither gives a credible structure (one section holding over 40 % of the words), one entry per page.

## The notebook

| Item | Content |
|---|---|
| File | `<store>/papers/<paper>/notebooks/<author>_<year>.py`, further ones `_2`, `_3` ...; the paper folder belongs to the paper (found by DOI), so a renamed PDF and every copy of the paper share it |
| Header | `requires-python = "==<minor>.*"` (the Python uv finds), `marimo` and the ticked packages |
| Setup cell | `import marimo as mo` and the packages' imports (`np`, `pd`, `plt`, ...), once for the whole notebook |
| Head cell | title, authors, year, DOI or arXiv (library record), journal and citations with the date (OpenAlex, when reachable) |
| `.llm-context.json` | the method-section switch and the ticked sections (outline id + title) for marimo's chat |
| AGENTS.md | as chosen in the setup window, next to the notebooks |

Head of the view: notebook list (when there are several), **LLM** with a status dot (tooltip names the model behind marimo's "LLM" entries; green = local server answers or online service, red = local server down or no model; click = Settings), **+** new notebook, **Insert paper details** (the same details as the notepad's button: title, authors, year, journal, DOI or arXiv, citations from OpenAlex with the date; a Markdown cell at the top; a marked one is refreshed, other cells stay; marimo reloads the file), **Method sections for the LLM** (switch and ticks as in the setup window; applies to the next chat message, no restart), **Show folder**, the terminal button. "no sandbox" in amber when the notebook runs without one.

## marimo's chat

marimo runs with its own configuration per process (`XDG_CONFIG_HOME` in `<store>/marimo/<key>/`, removed when it stops):

| Setting | Value |
|---|---|
| Chat mode | **Manual**: the model answers with code you add with **Add to Notebook**. Agent and Code mode can be picked in marimo's chat. |
| Address | `http://127.0.0.1:<port>/nb-llm/<key>/v1` (this package's relay), the key as API key |
| Model list | fixed names "LLM", "LLM (thinking on)", "LLM (thinking off)"; the relay sends each to the Coding Notebook LLM chosen at that moment |
| Rules | "The setup cell already imports mo, np, ...; never import them again" |
| Style | font of this interface (`display.custom_css`) |

The relay (`src/web/nbrelay.ts`):

- sends every request to the Coding Notebook LLM (Settings), whatever model name marimo sends;
- merges marimo's system messages into one at the start (some chat templates, e.g. Qwen 3.5 on llama.cpp, accept only one);
- appends the paper's ticked method sections to that system message when the switch is on (read from `.llm-context.json` and the PDF text on every request; a section whose outline entry changed is left out);
- leaves thinking as the model server has it; "thinking on" / "thinking off" set `chat_template_kwargs.enable_thinking` (local servers only);
- keeps an online service's key here; marimo never sees it;
- inside Pi: a Pi model on the OpenAI chat API is reached directly with Pi's credentials; any other API (e.g. Anthropic) goes through a text bridge that serves Manual mode, not marimo's agent mode.

Measured with local models (design log 2026-11-18): Manual mode gives a usable, paper-faithful draft in about 2 minutes that still needs your corrections; marimo's agent mode did not finish a notebook with a 9B or a quantised coder model. A local model drafts with you; it does not write a checked notebook on its own.

## Processes

| Item | Behaviour |
|---|---|
| Start | `uvx --with "pydantic-ai-slim[openai]>=2.34,<3" marimo==0.25.2 edit --sandbox --watch --headless --host 127.0.0.1 --port <free> --token-password <random> <file>` |
| Running | at most 3 notebooks; the least recently used stops first |
| Idle | stopped after 30 minutes without view or chat; opening it again starts it |
| Server end | every marimo process ends with the interface |
| `--watch` | a change to the file from outside (a terminal agent) reloads in marimo; save in marimo before switching |

## Sandbox (Linux)

bubblewrap with: the disk read-only; `/tmp` private; hidden: `~/.ssh`, `~/.gnupg`, `~/.config`, `~/.pi`, `~/.aws`, `~/.azure`, `~/.kube`, `~/.docker`, `~/.mozilla`, `~/.thunderbird`, `~/.local/share/keyrings`, `~/.password-store`, `~/.netrc`, `~/.git-credentials`, `~/.npmrc`, `~/.pypirc` (those present) and the whole store; shown read-only: the paper's (or collection's) own folder with its note; writable: the notebook folder in it, marimo's config folder, uv's cache, Python and tool folders; own process namespace (ending marimo ends everything). The network stays on (packages, data).

- Off: Settings, **Notebook sandbox**. Without bubblewrap, or on macOS and Windows, notebooks run without a sandbox: their code reaches your files like any program you start.
- The terminal button opens your own shell outside the sandbox.

## Several papers

Several selected papers share one notebook folder ([shared notes and notebooks](web.md#shared-notes-and-notebooks)): `<store>/collections/<name>/notebooks/`.

| Part | Behaviour |
|---|---|
| Open | **Open notebook** in the selection menu with these papers ticked. |
| Setup window | The sections of every paper, grouped under the paper's name. Nothing is ticked at first (several papers fill a small model fast); words and tokens are added up over all papers. The choice is saved per paper in `.llm-context.json` (`papers`). |
| Notebook | File name from the folder's title (`vos_et_al_2023_calvillo_et_al_2025.py`). The head cell: the title, then title, authors, year, journal, DOI and citations of each paper. |
| marimo's chat | The ticked sections of each paper, under "Paper 1 of n" with title, authors and DOI. |
| AGENTS.md | One block per paper (details, PDF path, ticked sections), the shared note, the rules when ticked. |
| Sandbox | Only the shared `notebook/` folder is writable; its notes beside it stay out of reach. |

## Terminal

Opens the system terminal in the paper's notebook folder (created when missing): GNOME Terminal, Konsole, Xfce Terminal, Tilix, kitty, Alacritty, WezTerm, foot, `x-terminal-emulator` or xterm on Linux; Terminal on macOS; Windows Terminal or `cmd` on Windows. Start any agent there (Claude Code, pi, Codex); it reads `AGENTS.md` when present. An online agent sends the paper's text and the code to its provider.

## Routes

| Route | Purpose |
|---|---|
| `GET /api/notebook?base=` | folder, notebooks (with running flag), uv / sandbox state, package list, saved method-section choice (`llm`); for a collection (`base=@<id>`) also `collection` { name, papers } |
| `GET /api/notebook/llm` | the model behind marimo's "LLM" entries: name, local, reachable (local servers probed), own Coding Notebook LLM or the Main LLM |
| `GET /api/notebook/outline?base=` | sections: id, title, level, page, words, proposed tick; `&paper=<base>` picks one paper of a collection |
| `POST /api/notebook/agents-preview` | AGENTS.md text for `{ base, sections, parts }` |
| `POST /api/notebook/create` | `{ base, sections, methods, packages, agents }` -> `{ folder, file }` |
| `POST /api/notebook/open` / `GET /api/notebook/status` / `POST /api/notebook/stop` | marimo process; `url` once ready |
| `POST /api/notebook/head` | insert (or refresh) the paper-details cell in `{ base, file }` |
| `POST /api/notebook/sections` | save `{ base, methods, sections }` for marimo's chat |
| `POST /api/notebook/terminal`, `POST /api/notebook/reveal` | terminal / file manager in the folder |
| `GET /api/notebook/entries` | the History list: every notebook folder (paper or collection) with key, label, newest change, number of notebooks, running flag; `open` is null when the paper left the library |
| `POST /api/notebook/delete` | `{ key }` (a folder name from the list or `@<id>`): stops the folder's marimo processes, deletes the folder |
| `POST /api/notebook/clear` | the same for every listed folder |
| `/nb-llm/<key>/v1/models`, `/nb-llm/<key>/v1/chat/completions` | the relay (the per-process key instead of the interface's token) |

Every route takes a paper's base or a collection's key `@<id>` as `base`. For a collection, `sections` is `{ "<base>": [ids] }` instead of a list.

Live demo: the notebook and terminal buttons open the installation window.
