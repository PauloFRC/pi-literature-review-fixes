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

Visible: the Python packages. Everything else is under **More options**, each with a "recommended" mark where one applies.

| Part | Behaviour |
|---|---|
| Packages | numpy, pandas, matplotlib ticked; scipy, scikit-learn, seaborn, geopandas offered. More can be installed later from inside marimo. |
| The notebook's AI knows the paper's method | On by default (recommended). **Choose sections** opens the paper's outline with page and word count per section. With the switch on, the ticked sections' text (with page numbers) goes behind the system message of every chat request, never into the notebook; it is also written to `methods.md` in the notebook folder. A ticked section ticks its subsections. The line shows sections and words; the tooltip gives about 1.35 tokens per word and the share of the model's context. Amber above a tenth of the model's context (only when the window is known: a model with a large window is not warned). The choice is saved per paper folder in `.llm-context.json` and preselected for further notebooks. |
| Thinking | Off / Low (recommended) / Medium / High: the same setting as the Settings row Coding Notebook LLM, for every notebook. |
| Sandbox | The same setting as the Settings, for every notebook (recommended; Linux with bubblewrap). |
| Briefing file for terminal agents (AGENTS.md) | On by default with every part: Paper details, PDF path, Method sections, Your note, Working rules (**Choose parts**, **Preview**). |

Proposed ticks (you decide):

- by title words: method, methodology, approach, data and methods, processing, implementation ...; never results, discussion, references;
- never proposed, with their subsections: abstract, validation, uncertainty, in situ data, study area or test sites (they describe the place or the checking, not the method);
- nothing from the results heading on ("3 Results and discussion"), even a method-sounding section inside it;
- a section between two ticked siblings is proposed too, with its subsections (2.2 and 2.4 ticked: 2.3 as well).

Measured on six remote-sensing papers (design log 2026-11-26): the rules pick exactly the sections that gave full points in the method measurement for Vos 2019 and Calvillo 2025, drop only the abstract for Premier 2026, and leave Bergsma 2024, Bishop-Taylor 2019 and Frugier 2025 unchanged.

The outline comes from the PDF's bookmarks; without bookmarks from numbered heading lines in the text ("2.3. Shoreline detection"); when neither gives a credible structure (one section holding over 40 % of the words), one entry per page.

## The notebook

| Item | Content |
|---|---|
| File | `<store>/papers/<paper>/notebooks/<author>_<year>.py`, further ones `_2`, `_3` ...; the paper folder belongs to the paper (found by DOI), so a renamed PDF and every copy of the paper share it |
| Header | `requires-python = "==<minor>.*"` (the Python uv finds), `marimo` and the ticked packages |
| Setup cell | `import marimo as mo` and the packages' imports (`np`, `pd`, `plt`, ...), once for the whole notebook |
| Head cell | title, authors, year, DOI or arXiv (library record), journal and citations with the date (OpenAlex, when reachable) |
| `.llm-context.json` | the method-section switch and the ticked sections (outline id + title) for marimo's chat |
| `methods.md` | the ticked sections as the chat gets them (title, authors, DOI, then each section with its PDF page), rewritten when the ticks change; written for notebooks made earlier at their next start; removed when nothing is ticked |
| AGENTS.md | as chosen in the setup window, next to the notebooks; with Working rules ticked also `PROGRESS.md`, a template the agent fills |

Head of the view: notebook list (when there are several), **LLM** with a status dot (tooltip names the model behind marimo's "LLM" entries; green = local server answers or online service, red = local server down or no model; click = Settings) and, after the first chat message, the context line "31k / 64k" (prompt of the last message / the model's context; only "31k" when the context size is unknown), amber with "trimmed" once the relay shortens the chat, red when the last answer stopped at the length limit (tooltip says which stage applies), **+** new notebook, **Insert paper details** (the same details as the notepad's button: title, authors, year, journal, DOI or arXiv, citations from OpenAlex with the date; a Markdown cell at the top; a marked one is refreshed, other cells stay; marimo reloads the file), **Method sections for the LLM** (switch and ticks as in the setup window; applies to the next chat message, no restart), **Show folder**, the terminal button. "no sandbox" in amber when the notebook runs without one.

## marimo's chat

marimo runs with its own configuration per process (`XDG_CONFIG_HOME` in `<store>/marimo/<key>/`, removed when it stops):

| Setting | Value |
|---|---|
| Chat mode | **Manual**: the model answers with code you add with **Add to Notebook**. Agent and Code mode can be picked in marimo's chat. |
| Address | `http://127.0.0.1:<port>/nb-llm/<key>/v1` (this package's relay), the key as API key |
| Model list | fixed names "LLM", "LLM (thinking on)", "LLM (thinking off)"; the relay sends each to the Coding Notebook LLM chosen at that moment. "LLM" uses the notebook's thinking setting, "thinking off" switches it off for that message, "thinking on" uses the setting (Low when the setting is Off) |
| Rules | "The setup cell already imports mo, np, ...; never import them again" |
| Style | font of this interface (`display.custom_css`) |

The relay (`src/web/nbrelay.ts`):

- sends every request to the Coding Notebook LLM (Settings), whatever model name marimo sends;
- merges marimo's system messages into one at the start (some chat templates, e.g. Qwen 3.5 on llama.cpp, accept only one);
- appends the paper's ticked method sections to that system message when the switch is on (read from `.llm-context.json` and the PDF text on every request; a section whose outline entry changed is left out);
- moves the notebook's cells (`<code_from_other_cells>`, which marimo 0.25 writes into the system message) to the start of the last user message, unless **Notebook cells last** is off in the Settings. A model server reuses the unchanged start of a request from its cache; with the cells in front every changed cell made it read the whole chat again. Measured on a laptop GPU (8 GB, 64k context): after a new cell 6-13 minutes to the first word with the cells in front, 20 seconds with the cells last; the final task was fully solved 7 of 7 times in front and 5 of 7 last (two answers reused test variables instead of reading the file; few runs, may be chance). Left as marimo sent it when the tag is not there exactly once or the last message is not the user's;
- sets the thinking level (Settings → Coding Notebook LLM → Thinking, default Low): a local server gets `chat_template_kwargs.enable_thinking` plus `reasoning_budget_tokens` 1024 / 4096 / 16384 for Low / Medium / High (and the same amount added to `max_tokens` when marimo sets one); an online model gets `reasoning_effort` only when Pi knows it as a thinking model; the text bridge passes the level to Pi. Measured with a quantised coder model on three papers: Low gave full points in 9 of 9 runs and stopped the loops one paper showed without thinking, at about twice the time; Medium added nothing; unlimited thinking ran for over 15 minutes without usable code. A llama.cpp server older than the per-request budget (b9982) thinks without a limit;
- shortens a chat that no longer fits the model's context, in stages (`src/web/nbcontext.ts`, see below);
- keeps an online service's key here; marimo never sees it;
- watches a streamed answer for loops: when one line comes 40 times (lines without words, code fences and marimo's per-cell lines do not count), it stops the model and ends the answer with a note "[Stopped: the model repeated the line ... 40 times. Ask again.]" (measured on 82 answers of a local coder model: good answers repeat a line at most 19 times, loops 82 times and more);
- inside Pi: a Pi model on the OpenAI chat API is reached directly with Pi's credentials; any other API (e.g. Anthropic) goes through a text bridge that serves Manual mode, not marimo's agent mode.

### Context and trimming

The context window comes from the model: Pi's model data, else the local server (`/props`, `/slots`, `/v1/models` meta `n_ctx`, Ollama `/api/ps`), asked again after 5 minutes. When it is unknown (an online API outside Pi) nothing is shortened. Tokens are estimated at 3.5 characters each until the server reports the real prompt length (`stream_options.include_usage`, added by the relay), then by the measured ratio.

Room is kept for the answer: a fifth of the window, at least 4096 and at most 16384 tokens, never more than half. Only when the estimated prompt passes window minus that room does the relay shorten, and then down to 65 % of it:

| Stage | What changes |
|---|---|
| always kept | the system message (with the method sections), the first question, the last three questions with everything after them |
| 1 | code blocks in older answers become "[code omitted - the current version is in the notebook cells]"; older tool results become "[tool result omitted]" (the call id stays) |
| 2 | older answers shrink to their first paragraph; questions stay whole |
| 3 | the oldest turns are left out, one by one (never the first question) |

A stage once reached stays for that chat (marimo's chat and its cell generator count apart; a new chat in marimo starts fresh), so the start of the request stays the same from turn to turn and the server's cache keeps working. If even the kept part does not fit, the relay answers with a message to start a new chat. Measured (design log 2026-11-26): ten turns of a Vos 2019 session filled 34k of 64k tokens; a final question asked with stage 1, stage 2 or only the last three turns still used the values agreed in the second question, because they were in the cells by then.

### marimo versions

marimo is pinned (`MARIMO_VERSION`). `node src/web/marimo-probe.ts [version]` checks a candidate against what this package relies on: the `edit` flags, our `marimo.toml` read back by `marimo config show`, the cells at the end of the chat's system prompt (exactly once), the chat endpoint passing them, and `marimo check`. 0.25.2 passes all. 0.26.0 fails the prompt check: its chat no longer puts the cells into the system prompt but sends them as JSON updates in the user messages, so the relay would leave its requests unchanged (no harm, no cache gain) and trimming would need to keep those updates.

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
| AGENTS.md | One block per paper (details, PDF path, the ticked section titles), the shared note, the working rules when ticked. |
| Sandbox | Only the shared `notebook/` folder is writable; its notes beside it stay out of reach. |

## Terminal

Opens the system terminal in the paper's notebook folder (created when missing): GNOME Terminal, Konsole, Xfce Terminal, Tilix, kitty, Alacritty, WezTerm, foot, `x-terminal-emulator` or xterm on Linux; Terminal on macOS; Windows Terminal or `cmd` on Windows. Start any agent there (Claude Code, pi, Codex); it reads `AGENTS.md` when present. The agent talks to its own model directly, not through the relay: loop stop, thinking level, trimming and cells last do not apply there.

AGENTS.md with Working rules follows a pattern for small local models (numbered steps, a progress file as memory across context compaction): read `PROGRESS.md` first and continue at its next step; read `methods.md` once (the PDF only for details); read the notebook once; write the plan into `PROGRESS.md`, one step per method step with values and pages; one function at a time, each checked with `uvx marimo@<version> check <notebook>`; stop and report with numbers. Rules: no invented values or pages, marimo's one-definition rule, read long files in parts, never repeat a failed command unchanged, numbers not adjectives. The method text itself stays in `methods.md` (AGENTS.md lists the section titles), so an agent reads it once. An online agent sends the paper's text and the code to its provider.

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
