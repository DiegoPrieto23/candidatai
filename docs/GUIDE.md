# User guide

**English** · [Español](GUIA.md)

How to install CandidatAI, try it with the demo and use it every day with your own data and your
AI agent. To learn what it is and why it works this way, start with the [README](../README.md).
New to all this? [Start here](START_HERE.md) first: what you need, in plain words, and your first
steps.

> The user interface is in English and Spanish: switch with the globe button at the bottom of the
> sidebar (see [Language](#language)). This guide quotes the English names.

## Contents

1. [Requirements](#1-requirements)
2. [Installation](#2-installation)
3. [Try the demo](#3-try-the-demo)
4. [Your data and your profile](#4-your-data-and-your-profile)
5. [Connect your agent](#5-connect-your-agent)
6. [Start the app every day](#6-start-the-app-every-day)
7. [Set up job sources](#7-set-up-job-sources)
8. [From job to application](#8-from-job-to-application)
9. [Tracking, replies and results](#9-tracking-replies-and-results)
10. [Interviews and received offers](#10-interviews-and-received-offers)
11. [The agent from the UI](#11-the-agent-from-the-ui)
12. [Configuration](#12-configuration)
13. [Updating](#13-updating)
14. [Troubleshooting](#14-troubleshooting)
15. [Development](#15-development)

## 1. Requirements

CandidatAI is built and tested on **Windows 11**. On macOS and Linux it has an installer and the
buttons that open your agent work, but they are still being tested: Linux on WSL2 and
macOS in CI.

**To use it** you only need Windows, macOS or Linux and, if you want the Word templates ("Simple
ATS", "Classic with photo" or a design of yours imported from Word), LibreOffice. Without it, CVs
and cover letters still come out as PDFs with the "Modern two-column" template, and the app tells
you so. The installer takes care of the rest (uv, Python and the Chromium that renders PDFs). For the agent's
part you also need **an AI agent** (Claude Code, Codex, Antigravity CLI…; see section 5).

**To develop it** (clone the repository and change the code):

| What | For | How |
|---|---|---|
| [uv](https://docs.astral.sh/uv/) | Python 3.12 and backend dependencies (no separate Python install needed) | `powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 \| iex"` |
| Node LTS + pnpm | Building and developing the UI | Node from nodejs.org; `npm install -g pnpm` (Node 25+ no longer ships `corepack`) |
| LibreOffice **or** Playwright's Chromium | CV and cover-letter PDFs | LibreOffice from libreoffice.org (if it is not in `C:\Program Files\LibreOffice` or on the `PATH`, set `SOFFICE_PATH` in `.env`); Chromium with `uv run playwright install chromium` |
| Git | Cloning and updating | git-scm.com |

Open a new terminal after installing so the `PATH` is refreshed.

## 2. Installation

### To use it: the installer

Press Windows+R, paste this line and press Enter; pasting it in PowerShell or `cmd` works too (no
administrator rights needed):

```powershell
powershell -ExecutionPolicy Bypass -NoExit -Command "cd ([IO.Path]::GetTempPath()); iwr -useb https://raw.githubusercontent.com/DiegoPrieto23/candidatai/main/install.ps1 -OutFile cai-install.ps1; .\cai-install.ps1 -Lang en"
```

The installer:

1. installs [uv](https://docs.astral.sh/uv/) if it is missing (it brings Python 3.12);
2. downloads the latest CandidatAI release, with the UI already built (no Node needed), and
   checks its SHA-256 checksum before opening it: if it does not match the published one, nothing
   is installed;
3. puts it in `%LOCALAPPDATA%\CandidatAI\app`, and your data in `%LOCALAPPDATA%\CandidatAI\data`;
4. prepares the environment, the PDF Chromium and the database;
5. creates a **"CandidatAI"** shortcut on the desktop and in the Start menu;
6. opens the app with that shortcut.

It speaks the language of ` -Lang` (` -Lang es`, Spanish); without it, your Windows language.

Opening the shortcut (also when the installation finishes) opens your browser straight away with the CandidatAI logo loading, and as soon as
the app answers it moves on to `http://127.0.0.1:8000` by itself. If it takes more than 30
seconds, a note under the logo says what is going on (still starting, stopped while starting…). Keep the window that appears open
while you use it; to close CandidatAI, close that window. If another program already uses port 8000,
CandidatAI starts on the next free one (8001, 8002… up to 8009), says so in that window and uses the
same one next time.

- **Before installing**, `-WhatIf` (right after `.\cai-install.ps1`) explains what it would do
  without changing anything. In the examples below, if PowerShell refuses to run scripts, use
  `powershell -ExecutionPolicy Bypass -File .\install.ps1 …` instead of `.\install.ps1 …`.
- **Updating:** with the **"Update now"** button of the notice on Home, when a new version is out,
  or by running the installer again (with CandidatAI closed). Your data is not touched, and the
  app's `.env` (`…\CandidatAI\app\.env`) is kept. See [Updating](#13-updating).
- **Uninstalling:** `.\install.ps1 -Uninstall` removes the app and the shortcuts, not your data
  (with `-RemoveData`, your data too, after confirming).
- **From your copy of the repository:** `.\install.ps1 -Source <repository folder>`, after
  building the UI (`pnpm build`). With a local zip, `-Source .\candidatai.zip` checks the checksum
  if its `candidatai.zip.sha256` sits next to it. `-SkipChecksum` does not check it: use it only
  with a URL of your own that does not publish one.

### On macOS and Linux: `install.sh`

In a terminal (no `sudo` needed):

```bash
curl -fsSL https://raw.githubusercontent.com/DiegoPrieto23/candidatai/main/install.sh | bash
```

It does the same as the Windows one:

1. installs uv if it is missing;
2. downloads the latest release, with the UI already built, and checks its SHA-256 checksum;
3. puts it in `~/Library/Application Support/CandidatAI/app` (macOS) or
   `~/.local/share/candidatai/app` (Linux, or `$XDG_DATA_HOME/candidatai/app`), and your data next
   to it, in `…/data` (`uv run cai paths` tells you where);
4. prepares the environment, the PDF Chromium and the database. On Linux, if Chromium is missing
   system libraries, it tells you your distribution's command (it needs `sudo`: you run it);
5. creates the **"CandidatAI"** shortcut: on macOS, `~/Applications/CandidatAI.app`, which opens
   Terminal (it is built on your Mac and runs natively on Apple chips, without Rosetta); on Linux, in the applications menu, which opens your terminal. Keep that window open
   while you use it; to close CandidatAI, close it.

- **Before installing:** `curl -fsSL …/install.sh | bash -s -- --dry-run` explains what it would do.
- **Updating:** run it again with CandidatAI closed; your data and your `.env` are kept.
- **Uninstalling:** `bash install.sh --uninstall` removes the app and the shortcut, not your data
  (with `--remove-data`, your data too, if you confirm by typing «borrar»). It only touches folders
  it created (they hold a `.candidatai` file).
- **From your copy of the repository**, with the UI built: `bash install.sh --source <folder>`.
  `--skip-checksum` does not check the zip's checksum: only with a URL of your own that does not
  publish one.
- On macOS, the first time it may ask for permission for the app to control Terminal: allow it.

### With Docker (optional)

If you would rather not install Python or Chromium on your computer, CandidatAI runs in a container.
It is an alternative with limits: **the installer is still the recommended way**. Your AI agent
does not go inside the container, so whatever needs to open a window for it does not work the same.

You need Docker (on Windows, Docker Desktop) and a copy of the repository. From its folder:

```bash
docker compose up -d --build        # the first time takes a few minutes (it builds the image)
```

The app is at `http://127.0.0.1:8000`, on your computer only. Your data goes in the
`candidatai-data` volume, which survives stopping, updating or removing the container. If there is
a `.env` in the folder, the container reads it (job board keys, IMAP…): with IMAP set up, its
worker reads your email alerts just like the native install, but stores them in the volume. When
you add a mailbox from the UI, the container has no keychain: its password goes in as a Docker
secret or an environment variable ([`CONFIGURAR_CORREO.md`](CONFIGURAR_CORREO.md#docker), Spanish),
then you recreate the container (`docker compose up -d`).

- **Stop and start:** `docker compose stop` and `docker compose start`.
- **Update:** `git pull` and `docker compose up -d --build`.
- **Check:** `docker compose exec candidatai cai doctor`. Its «Docker» section says where your data
  is and what does not work inside.
- **The demo:** `docker compose exec candidatai cai demo seed` creates it in another volume. To open
  it, `docker compose -f docker-compose.yml -f docker-compose.demo.yml up -d`. To go back to your
  data, `docker compose up -d`.

**What works and what does not inside Docker:**

| | With Docker |
|---|---|
| UI, jobs, review, tracking and results | Yes |
| Job sources and email alerts (the worker) | Yes |
| CVs and cover letters in PDF | Yes, with the html templates (`moderna-2col`…). Not the docx ones, because there is no LibreOffice: if one would be used, `moderna-2col` takes its place and the app tells you |
| Your agent through MCP or `cai … --json` | Yes, from outside the container (below) |
| "In your agent" buttons | They copy the instruction for you to paste into your agent |
| **In the background** | No: the agent is not in the container |
| Assisted application | The job opens in your browser, you send it and click **Mark as sent** |
| Semantic similarity in the score | No (the image does not ship torch); the score works the same |
| Mailbox passwords | The container has no keychain: they go in as a Docker secret or an environment variable ([`CONFIGURAR_CORREO.md`](CONFIGURAR_CORREO.md#docker), Spanish) |

**Your agent, from outside.** The agent runs on your computer, in the repository folder (it reads
the skills and `AGENTS.md` from there), and talks to the app in the container:

- **Through MCP**, with the command `docker exec -i candidatai cai-mcp`. It works from any folder.
  - **Claude Code:** `claude mcp add --scope local candidatai -- docker exec -i candidatai cai-mcp`.
    The local configuration takes precedence over the project one (`.mcp.json`, which is the native
    install's); `claude mcp remove --scope local candidatai` removes it.
  - **Codex**, in `.codex/config.toml`:
    ```toml
    [mcp_servers.candidatai]
    command = "docker"
    args = ["exec", "-i", "candidatai", "cai-mcp"]
    ```
  - **OpenCode**, in `opencode.json`:
    `"candidatai": {"type": "local", "command": ["docker", "exec", "-i", "candidatai", "cai-mcp"], "enabled": true}`.
  - In Codex and OpenCode you change a generated file: `uv run scripts/sync_agents.py` would put
    the native command back.
- **Without MCP**, the `cai … --json` commands go through `docker exec -i candidatai cai …`. For
  example: `docker exec -i candidatai cai status --json`. Long inputs go with `--file`, in a file
  inside the container: `docker cp input.json candidatai:/data/tmp/`.

**Backup.** Your data lives in the volume, not in a folder on your computer. To copy it (with the
app stopped, so the database is idle):

```bash
docker compose stop
docker run --rm -v candidatai-data:/data -v "$PWD":/backup alpine tar czf /backup/candidatai-data.tgz -C /data .
docker compose start
```

It works the same in PowerShell. To restore it into an empty volume:
`docker run --rm -v candidatai-data:/data -v "$PWD":/backup alpine tar xzf /backup/candidatai-data.tgz -C /data`.
If you would rather keep your data in a folder on your computer, swap the volume in
`docker-compose.yml` for that folder (the commented line); on Linux, uid 1000 must be able to
write to it.

### To develop it: clone the repository

```powershell
git clone https://github.com/DiegoPrieto23/candidatai.git candidatai
cd candidatai\backend
uv sync                                # backend dependencies (creates .venv)
uv run playwright install chromium     # html templates and PDFs without LibreOffice
uv run cai doctor                      # checks the environment and tells you what is missing
uv run cai agents doctor               # which AI agents you have, which one is used and what is missing
cd ..\frontend
pnpm install
pnpm build                             # the built UI that `cai start` serves
```

Optional: local semantic similarity ("meaning-based comparison": brings torch, 1-2 GB). Install it
from the UI: on the **Agent** page, "Meaning-based comparison" section (or next to the fit
of any job, which warns when it is missing), "What it adds and how to turn it on" → "Install". While it installs, it says so right
there and, when it finishes, it updates by itself and shows a notice at the bottom right ("Meaning-based comparison installed: fit recalculated"), without reloading the page. The choice is saved in your data: it is used for every job from then on and, if you update the app
(or run `uv sync` without the extra), the worker reinstalls it on start. By hand:
`uv sync --extra matching`. Without it the fit is calculated the same, minus that component.

## 3. Try the demo

The demo is a fictional candidate with 65 jobs (5 of them from two job-alert mailboxes), 8 weeks
of history and 2 CVs. It lives in its own folder and never touches your data. There are two: in
English (a candidate in Dublin) and in Spanish (a candidate in Galicia).

It also brings what she and her agent would have left, so no screen is empty: fit assessments, a
cover letter and screening answers for one job, a LinkedIn message and a follow-up, two
company briefs (one with a red flag), the prep plan of one interview and the debrief of two, the details
of the received offer, three company emails in "Replies" (two with a proposal and one
unclassified, with text hidden for an AI), two gaps in "Skills to build" with two project ideas, a pending request, the context, a
style sample and a salary table.

```powershell
cd backend          # installed: cd $env:LOCALAPPDATA\CandidatAI\app\backend
uv run cai demo seed --lang en --dir data-demo-en      # --force to recreate it
$env:CAI_DATA_DIR = "data-demo-en"; uv run cai start
```

With the installed app, close CandidatAI first. The demo is saved next to your data (for example,
`%LOCALAPPDATA%\CandidatAI\data-demo-en`), so updating does not delete it. To go back to your data,
close the window and open CandidatAI as usual.

Without `--lang en` you get the Spanish demo in `data-demo/`. Your browser opens at
`http://127.0.0.1:8000` with a "Demo mode" banner. The "in your agent" buttons open your agent
already pointing at the demo. If you open it yourself, start it with `CAI_DATA_DIR` pointing at the
demo folder so its MCP server uses it and not your data.

If you cloned the repository, build the UI first (`cd frontend; pnpm install; pnpm build`) and
again whenever you switch branches or update: `cai start` serves the built UI, and with an old one
you will not see what was added later.

## 4. Your data and your profile

Everything of yours lives in `data/`, which is outside git: database, profile, CVs, templates,
photo, documents and emails. Keys go in `.env`, also outside git.

| What | Where | How |
|---|---|---|
| **Profile** (the source of truth for anything written about you) | `data/profile.yaml` | To start, upload your CV in **My profile** and click **Create my profile from my CV** (or ask your agent): the `update-profile` skill reads it, asks for what is missing and validates it. With no window (Claude Code), it all happens in your agent's panel: its questions, in cards, and each part of your profile with its before and after, which you save with **Save**, fix with **Ask for changes** or discard. With no agent, **Start by hand** creates a minimal profile (name, headline, role and levels) and opens the editor. Then **fill it in and refine it in My profile**, where a meter shows how complete it is and what to improve first (weighted for your sector, with **Ask for help** for your agent and **Does not apply** for what makes no sense for you): experience and achievements, projects, education, skills and languages, STAR stories, what you are looking for and your CV and letter preferences, block by block. Each education and certification title is written in Spanish and in English: each CV uses its own language and, if one is missing, uses the other with a warning, since the app does not translate. Each block saves on its own, with no extra steps, keeps your file's formatting and comments, warns you if you changed it outside the app, and can be undone. In **Experience and education** each section takes the full width, and **Add skill** opens a pop-up with the name, the level and the category that saves the skill when you accept it. Every change shows in the **History** tab, with one row per action (an import from a CV, a run of your agent or a few saves in **My profile** less than 5 minutes apart): when it happened, what it was and which sections changed, and when you open it, each section as “Before → Now”, with no YAML. **Restore all** takes your profile back to how it was after that action and **Restore only this section**, just one; you can undo both, and **Undo the last change** undoes the whole last action. When your agent proposes changes to a profile that already exists, each one shows with the name of its item (“Experience › Company · Role”) and its before and after, with the changed words highlighted and every value in words, never as JSON (a text in two languages, in the portal's language with the other one below; an entry of “Other sections”, as a title and a list with dates); you accept, edit or discard each one, and once the last one is answered only the accepted ones are saved (“Accept the remaining” answers them all at once; the full file stays under **View in detail**). With a profile already made, **Import information from a CV** adds what is missing from another CV and shows you the differences before writing. You can still edit the YAML if you prefer: if the file changes outside the app, **My profile** says so and imports it with **Import it** (and your agent imports it by itself when it reads it). If the profile is the example one (the fictional candidate), **My profile** says so and replaces it with a new one in one click; if your own profile still has some of her data, it tells you in which sections. **Delete profile** removes the profile, the photo and their copies to start from scratch, after two warnings and typing the profile name; it saves a copy in `data/backups/` first, and your documents, context and the CVs already generated stay |
| **Your CV as a design** | `data/templates/<id>/` | Upload a CV with the design you like in **My profile → CV templates → Upload new template** and click **Turn into a template** (it uses the `import-cv-template` skill). Word, PDF, image or HTML (Canva, Google Docs…) To tweak one of the app's templates without losing it, "Duplicate" in its "···" menu makes your own copy. "Export to a file" saves it as a `.cai-template` (with no personal data: the app checks and refuses to export if it finds any) and "Import a template" adds one someone else gives you, after checking it and showing its preview. To change the colour, font, size, margins, photo or sections without touching the design, use "Adjust design" in the same menu, with an instant preview |
| **Sector** | `data/profile.yaml` (`preferences.sector`) | Pick it from a set of cards in **Getting started** (even before you have a profile) or in **My profile → About you → Sector**; your agent proposes it when it creates your profile from your CV. There are ten: technology and data; health and psychology; architecture, engineering and construction; education and social services; administration, finance and legal; sales, marketing and communication; design and creative; industry, logistics and trades; hospitality, tourism and customer service; and **Other**, with your own text. With it, the app shows only what helps you: the search settings, the examples, the skill categories, the suggested job boards and the synonyms for job titles and skills of that sector. It is optional: with no sector, everything works as before |
| **Where to search** | `data/profile.yaml` (`preferences.search_country`, `search_region`, `remote_international`) | The country you look for work in, in the same sector step of **Getting started** or in **My profile → About you → Where to search**: the most common ones as buttons and the rest under **Another country…**, where you can also type one that is not listed. Then, if you want, the city or region and **Also remote jobs from any country**. It decides which job boards are suggested, the currency of a new minimum salary, the terms your agent searches those job boards with (in English in the UK; «Contador» in Mexico) and the format of dates and numbers (es-MX, en-US). If you choose none, the search is in Spain. When you change it, **Platforms** shows the job boards for the new country and your platforms from before stay |
| **Links, registrations and licences** | `data/profile.yaml` (`personal.links`, `certifications`) | In **My profile → About you → Details and summary**, **Other links** keeps up to 8 (portfolio, website, Behance, Dribbble, Google Scholar, ORCID, Kaggle, your professional body profile or other), which go in the CV contact details with their link unless you untick **On the CV**; the GitHub field shows in technology, in **Other** or with no sector. In **Certifications, registrations and licences**, each one has its type: certification, professional registration or authorisation (with number and country) or licence or permit (with number). The number goes on the CV next to whoever issues it ("COAG · No. 4567") and, with any of them, the section is called "Licences and certifications". Degrees go under education |
| **Photo** | `data/photo.jpg` (or png), and the original in `data/photo-original.*` | Upload it, frame it (zoom and drag, in your browser), reframe it or remove it in **My profile → About you**. Each template crops it to its shape; it is included or not depending on the job's country |
| **Context** (style, narrative, criteria) | `data/contexto/*.md` | Edited in **My profile → Documents**, under **Notes for your agent** (with a preview), or in your editor. Guides the agent, but never backs a CV claim |
| **Writing samples** (letters, emails or posts of yours) | `data/documentos/estilo/` | Upload them in **My profile → Documents**, under **Notes for your agent** (.txt, .md, .docx, .pdf). Your agent takes your tone from them, never facts, and reads them as data: if they contain someone else's text with instructions, it does not follow them |
| **Source documents** (old CVs, degrees, references) | `data/documentos/` | Your CV and your LinkedIn export are uploaded in **My profile → Documents**, under **Your files**; the rest, in their folder. `update-profile` can read them, confirming before writing |
| **What you have done in public** (portfolio, website, publications, your professional body profile, verifiable certifications and, in technology, GitHub or Kaggle) | `data/profile.yaml` | The `expand` skill, or "Improve my profile content" in "My profile". Use it **right after creating your profile** and whenever you want to polish it: it reviews the whole profile (achievements without numbers, filler text, gaps) and proposes projects, skills (with no level: you set it), achievements with the numbers the source gives and certifications, each with its link in `source`, and writes only what you accept. Public web only: no LinkedIn, nothing behind a login. Reading the links needs an agent with web search; reviewing the profile does not |

Your salary minimum goes in Search jobs → More settings (or in the profile's `private.salary_floor_eur`):
the app discards postings that publish a salary below it and uses it to compare the offers you
receive, but your agent never sees the figure; it only learns that a posting fell "below your
salary minimum". It has its currency (`private.salary_floor_currency`; without it, euros), the one of the
country you search in for a new one, and it is only compared with salaries in that currency: it is never
converted. If the country changes and the minimum is in another currency, More settings tells you, with
**Enter it in MXN**. In More settings you also set minimum and maximum years, languages, words that discard a
posting (with suggestions for your sector), contract and working-time types, and whether to exclude
recruiters or consultancies that place their staff with a client (the latter only in technology,
engineering, administration, **Other** or with no sector; if it was already on in another sector, a
note says so and lets you turn it off). Outside technology, you can also discard jobs that require a
professional registration or a licence that is not in your profile.

In My profile, every achievement and story has **Improve with my agent**: your agent proposes a
clearer version, asks you for any missing numbers (it never makes them up) and only writes with
your OK. Under STAR stories, **Propose stories from my experience** suggests stories from the
achievements that do not have one yet. Your email and phone are edited there, but your agent still
never sees them. The same goes for your salary minimum (`private`), under **Search jobs → More settings**.

**Where your data is and how to back it up.** `uv run cai paths` (or `cai paths` in the app
folder) tells you which folder you are using. With the installer:

| System | Data folder |
|---|---|
| Windows | `%LOCALAPPDATA%\CandidatAI\data` |
| macOS | `~/Library/Application Support/CandidatAI/data` |
| Linux | `~/.local/share/candidatai/data` (or `$XDG_DATA_HOME/candidatai/data`) |
| Docker | the `candidatai-data` volume (see "With Docker") |
| Cloned repository | `data/` at the root |

To back it up, **close CandidatAI** (the database has to be idle) and copy that whole folder
wherever you like: a zip, another disk or your cloud. To restore it, with the app closed, put the
copy back in place. Keep the app's `.env` too if it holds your keys. Passwords in the system
keychain are not in the copy: on another computer, type them again in each mailbox's **Set up**.

## 5. Connect your agent

Open your agent **at the repository root**: that is where it finds the instructions
(`AGENTS.md`), the skills and the MCP server, already configured.

- **Claude Code:** `claude` at the root. Check with `/mcp` that the `candidatai` server is
  connected. Skills are invoked as `/generate-cv 42`.
- **Codex:** uses `.codex/` (generated). Skills are invoked as `$generate-cv 42`.
- **Antigravity CLI:** `agy` at the root. It reads `AGENTS.md`, the skills in `.agents/skills/` and
  the MCP server in `.agents/mcp_config.json` (generated). Skills are invoked as `/generate-cv 42`.
  It works with Google AI Pro or Ultra and with the free plan, which has a weekly quota.
- **Other agents:** if they read `AGENTS.md` and speak MCP, register the `candidatai` server with the
  command in `.mcp.json`. If they do not speak MCP, every tool has its
  `uv run --directory backend cai … --json` command (table in
  [`AGENT_INTERFACE.md`](AGENT_INTERFACE.md), Spanish).

More detail, and how to add an agent: [`AGENTS_COMPAT.md`](AGENTS_COMPAT.md) (Spanish).

### Without paying for tokens: free and local models

Besides your subscription (Claude, ChatGPT), you can use open-source agents with a **local model**
(Ollama or LM Studio: free, and nothing leaves your computer) or a **free cloud model** (OpenRouter
`:free`, Antigravity's free plan: free, with daily limits, and the postings and your profile go to
the provider). With Ollama, set `OLLAMA_CONTEXT_LENGTH=32768` or more: with its default 4,096,
agents do not work. `cai agents doctor` and each agent's card tell you which models you have and
whether the context is enough. Models of about 8B or less tend to fail on the CV. Full guide, with
recommended models by memory and what leaves your computer in each case:
[`MODELOS_GRATIS.md`](MODELOS_GRATIS.md) (Spanish).

## 6. Start the app every day

- **With the installer:** open the "CandidatAI" shortcut. To close it, close its window.
- **From the repository:** `cd backend; uv run cai start`. It starts the API (which also serves
  the UI) and the worker in one command, applies pending migrations and opens your browser.
  Ctrl+C to close. Its logs go to `data/logs/start-*.log`.
- **To develop the UI** with hot reload: `uv run cai start --dev` also starts Vite and opens
  `http://127.0.0.1:5173`. You can also run `cai serve`, `cai worker` and `pnpm dev` separately,
  each in its own window.

Start CandidatAI **outside your agent** (its own window or the shortcut): if the agent runs out of
memory it may close what it started.

If it is your first time, **How it works**, at the bottom of the menu, covers the whole journey and
who does what.

For a specific question, the **Help** button (the `?` at the bottom right, on every page; it also
opens with the `?` key and closes with `Esc`) searches the [frequent questions](FAQ.md) and this
guide, and each answer takes you to the screen where it is done. It works offline and without an
agent.

Next to it, the **Assistant** button (the one with the sparkle, also on every page) opens the
same panel on its other tab, which works like a chat: at the bottom you write what you want to ask
your agent in your own words (“what do I have pending this week?”, “assess the Acme job”) and press
Enter or the arrow (Shift+Enter adds a new line). Your question sits on the right and the answer on
the left, grouped by day. The first time it suggests a few examples; clicking one writes it in the
box, and you send it. The app calls no model: it hands the request to the agent you already use.

- **If your agent runs in the background from the app,** the request starts right away. The panel
  shows the progress and the answer, with links to the job or the screen it refers to. If your agent
  needs something from you, it asks in an app notice.
- **If not,** it is saved as a request for your next session (`handle-requests`) and the thread
  says so.
- **Conversations:** every time you open the panel you start a new conversation (unless your agent
  is working on one, which opens instead). Within a conversation, your agent receives what you
  already asked and what it answered, so you can follow up (“what about the Acme one?”). The
  sidebar button in the header opens your previous conversations by date (Today, Yesterday, Last 7
  days, Earlier); the pencil starts a new one. Each one can be deleted with the bin, after you
  confirm.
- **What it can do:** look up your jobs, processes, interviews, profile and results, assess a job
  that has already been read, and save the instructions for a cover letter. For anything that has
  its own button (a CV, a letter, an interview guide) it tells you where that is. It does not read
  the original text of job postings or emails, only what the app already extracted from them.
- **What you always confirm:** submitting an application, approving or discarding a job, accepting
  a company's reply, and deleting. Your agent prepares it; it never confirms it.

With no agent installed, the tab says so and the help keeps working. The panel keeps your last 20
requests on your computer.

The menu has nine entries: **Home** and **My profile**; under Search, **Search jobs** and **Job
inbox**; under Processes, **Board**, **Calendar**, **Replies** and **Results**; and **Agent**. The
rest are tabs inside them: the Inbox has **Quick review** and **To complete**, and My profile,
**Skills to build** and **CV templates**. Search jobs has two tabs, each with its own
address: **Search** (what you are after, with **More settings**, and your job boards) and **Where to
search** (job boards, companies, email and the browser button).

A typical day:

1. Open **Home**: it tells you what is waiting (jobs to review, CVs ready, overdue follow-ups)
   and, next to the date, a different encouraging note each day. "Another" changes it up to three
   times a day and "···" hides it for today or turns it off; it can be turned back on at the
   bottom of the sidebar.
2. Ask your agent for `process-jobs` (it reads and assesses the new ones), or press "Assess new jobs" in the UI.
3. Approve or discard in **Quick review**, in the Job inbox.
4. `generate-cv` for the approved ones and, when you are ready, apply from the job page.
5. `daily-summary` sums all of that up in one answer.

## 7. Set up job sources

| Source | How to set it up |
|---|---|
| **Manual** | **New job** in the UI: a URL or pasted text (with text, the role and company are required because they are how duplicates are spotted, and the button says what is missing). With a LinkedIn URL, the app guides you: "Open the job" to click the browser button there, or "Paste text" with the link already filled in |
| **Company career sites** (Greenhouse, Lever, Ashby, Personio, Teamtailor, Workable, SmartRecruiters, Recruitee) | In **Search jobs**, the **Where to search → Company career sites** tab: **Add company**, its name and the address of its careers site as you see it (`https://careers.acme.com/madrid/`). The app works out which system it uses and the places in the address ("Only Madrid"), and only shows you the jobs that fit you. On each company, the switch pauses or resumes it, and its ⋯ menu has **Search now**, its website and its places. If it does not recognize the site, it adds it to your job sites for your agent to browse. From the terminal, `cai sources add --name "Acme" --url https://careers.acme.com/`; `cai sources discover --file companies.txt` finds the board of each company in a list. If detection fails, **More options** lets you set the system and its name in the address: [`FUENTES_OFERTAS.md`](FUENTES_OFERTAS.md#cómo-encontrar-el-slug) (Spanish) |
| **InfoJobs and Adzuna** | Their keys in `.env` (`CAI_INFOJOBS_CLIENT_ID`/`_SECRET`, `CAI_ADZUNA_APP_ID`/`_KEY`) and a search with `cai sources add` |
| **Manfred and freehire.me** | No keys: a search on the same page or with `cai sources add --kind manfred --name Manfred --query "data engineer"` (for freehire, also `--country` and `--remote-only`) |
| **Email alerts** | Create job alerts on LinkedIn, InfoJobs, Indeed… and have them land in a label of your mailbox. In **Where to search → Email alerts → Add mailbox**, connect one or more mailboxes (Gmail, Outlook, Yahoo, iCloud or other IMAP, always read-only) or a folder of `.eml` files; the wizard explains each provider and tests the connection before saving. The password is stored encrypted in the system keychain (Credential Manager on Windows, Keychain on macOS) and never comes out again. Step by step in [`CONFIGURAR_CORREO.md`](CONFIGURAR_CORREO.md) (Spanish). What comes in shows up in the **Job inbox**; the ones that only bring a title and a link wait in its **To complete** tab |
| **"Send to CandidatAI" button** | In **Where to search → Browser button**: the app guides you through loading `extension/` in Chrome, Edge or Brave and connects it in one click. Instructions: [`extension/README.md`](../extension/README.md) (Spanish) |
| **Job boards suggested for your sector** | While you have no job board, **Where to search → Job boards** suggests (and your agent recommends with “Set up with your agent”, also in **Getting started**) the ones that suit your profile's sector, in the country you search in (Spain if you choose none) and in the countries of your locations, plus remote ones if you ask for them (there is a catalog for Spain, Mexico, Argentina, Colombia, Chile, Peru, Ecuador, Uruguay, Costa Rica, the Dominican Republic, Venezuela, the US, the UK, Ireland, Portugal, Germany and France): general ones (Infoempleo, Trabajos.com, Talent.com) and those of the sector (PortalesMedicos, Colejobs, Edutalent, Turijobs, Hosteleo, Manfred…). **Add** opens **Add job board** already filled in with the searches for your job titles and locations. Those that do not allow an agent to browse them (InfoJobs, Indeed, LinkedIn, Tecnoempleo, Domestika…) are listed apart, with **How**, which takes you to the way that does work: email alerts, the browser button or their API |
| **Your agent with your browser** | In **Where to search → Job boards**, **Set up with my agent** (`search-jobs configurar`, which starts from the same suggestions) picks job boards and searches (without a window, it talks in the panel and each job board is saved with **Save** on its card); or add them yourself with **Add job board**, typing just the name and the addresses of its searches (one per line; the app recognises the board and sets its id): on InfoJobs, Tecnoempleo, Indeed and LinkedIn the searches come from the roles and locations in your profile, and each job board is edited with its pencil; `search-jobs` browses them. LinkedIn stays off until you turn it on. In the strip at the top of **Search**, you remove your roles and places with their ✕ and add them with **+ Add role** or **+ Add place**; clicking a place lets you choose what you accept there (any work mode, hybrid or remote only, or rule it out), and work mode and level are ticked as chips. Each change is saved to your profile right away, with **Undo**, and adding a role suggests the titles of jobs you approve that your roles do not cover yet. In the same strip, **Up to N jobs per job board** changes the limit of all the chosen job boards at once, and of the ones you add (a single one's, in **Where to search**). **More settings** (with the number of groups that have something set) opens below with years of experience, minimum salary, languages, contract and hours, and what you rule out; those are saved together with **Save changes**, with **Undo** afterwards. `/buscar/ajustes` opens the page with **More settings** open. When you press **Search now**, the app also checks your companies' careers sites at the same time (without your agent and without spending tokens; the ones checked recently are skipped), and a notice says “Searching…” on every page until your agent and the companies finish. With no job boards chosen, the button only checks the companies, which show as cards below the job boards (Active or Paused and their last check). On each job board, **problems** are what stopped it being read (a captcha, a login, a changed page) and **notes** are what your agent wrote down without anything failing, like the searches it did not get to. Each card says what the last search brought, with the same numbers as its legend (**Seen · Pass your filters · Already had · New**, and of the new ones, the **Reopened**), and why it stopped: “Reached what the previous search saw” (it does not open again what it already saw), “Reached the limit: 5 left unopened” (if there are many, raise that job board's jobs per run) and so on. The “Searching…” notice adds them up when it finishes |
| **LinkedIn's public search** | The **Public search without signing in** switch on the LinkedIn card in **Where to search → Job boards**. Off by default: it goes against LinkedIn's terms and may get your IP blocked for a while |

The worker runs the automatic sources every day at `connectors.daily_at`
(`config/policies.yaml`), and on start-up if one was missed. Detail of each source:
[`FUENTES_OFERTAS.md`](FUENTES_OFERTAS.md) (Spanish).

## 8. From job to application

1. **Extract:** first, if a title or company does not interest you, remove it from the Inbox
   (**To complete** or **To read**) with **Discard**, one by one or selecting several: it costs
   no agent time and can be undone. `process-jobs` turns each posting's text into structured data (it is the first phase of "Assess new jobs", which continues with step 2). Posting text is
   untrusted content: if it carries hidden text or phrases aimed at an AI, the job page warns you.
2. **Assess:** the app computes the fit (0 to 100: "good fit", "possible fit" or "low fit", and on
   hover, where it comes from) and applies your hard filters. The fit does not look only at skills:
   it also counts the credentials the job asks for (degree, professional registration, licence,
   language certificate), shown on the job page and in the breakdown with what your profile has and
   what it lacks, and, for jobs that ask for few skills, how close the job title is to the ones you
   are after. So a psychology or hospitality job is assessed as well as a data one. `assess-fit`
   adds a reasoned verdict: "Assess new jobs" does it right after reading them,
   only for those; "Assess the missing ones", in "To review", does it for the ones without an assessment or with an
   outdated one (for example, after changing your profile), and "Assess this job" on its page, for a single one. If a job has
   no fit, its page says what is missing: your profile, your agent reading it, or both. When "Assess new jobs"
   finishes, a summary appears (and later, with "View summary" in the notice or the conversation): how many fit,
   how many are unsure or a poor fit, how many were left unassessed by the threshold, how many the filters closed
   and how many could not be read, with a chart and a table; each row opens the inbox with only those jobs.
3. **Review:** in the Inbox, **Quick review** tab, the `↑`/`↓` arrows to move, `A` to approve, `D` to discard (with a reason)
   and `O` to open the job page. A discard can be undone from the notice; an approval, with
   **Reopen** on the job page. If you already have applications in progress at the same company,
   a line under the header links them with their stage (and the closed ones, under "and N closed").
4. **CV:** `generate-cv 42` writes the content, the code validates and renders it, and the
   `verifier` role reviews it. Before writing, it asks at once about what the job asks for and your
   profile does not back. The CV covers every requirement your profile proves (the CV section says
   “Covers 9 of 11 requirements” and which ones are missing), fills the page without filler and is
   entirely in the job's language. On the job page, the **Application** tab shows the CV at reading size
   with a panel beside it:
   - **Ask for changes:** write what to change ("a shorter summary", "drop project X"), or press
     suggestions such as **Shorter** or **Fit on 1 page**, which you can combine and edit, and your
     agent (`correct-cv`) changes only that, without inventing anything, and verifies it. If you
     ask for one page, a version that does not fit is not saved.
   - **Edit text:** change the summary, the job title of each experience (only in that CV) and
     the bullets yourself, remove or reorder achievements with
     their arrows and organise the skills in groups: each group with its name and its skills as tags
     (× to remove, Enter to add), plus **Add group** and moving or removing groups. All with no agent.
     To add an achievement, ask for changes. The app warns you about anything your profile does not
     back, and that version stays unverified until you press **Verify this version** (`verify-cv`).
   - **Design:** template, photo, colour, hidden sections and whether project links show the address
     or go on the project name, without spending agent time.

   Every correction or edit is a new version: the job page shows what changed, section by
   section, and **Go back to this version** deletes none. When downloaded, the PDF is named
   `First_Last_Resume_Company.pdf` (and the letter, `…_Cover_Letter_…`); change the pattern in
   **My profile › Documents › CV**.
5. **Cover letter:** **Write letter** on the job page (or `generate-cover-letter 42`), with the same
   drop-down as **Generate CV**. It follows your general instructions (profile) and the job's (job
   page); in the background, if there are none, it uses the defaults. It matches the CV. To adjust
   it, use **What to change in the letter**, with suggestions such as **Shorter** or **More
   formal**: your agent (`correct-cover-letter`) changes only what you ask and verifies the new
   version.
6. **Application:** `prepare-application 42` prepares the screening answers. On the job page,
   **Prepare application** opens a dedicated browser (profile in
   `data/browser-profile/`), fills in the form and stops. You review it, and it only submits if you
   type the company name. At a captcha or a login it stops and hands you the tab. If you apply
   some other way, mark it as applied manually.

**Change the stage by hand, without the agent.** You do not need the steps above if you already
applied some other way or you already know what to do with a job: the stage label on each Inbox row
(and the one at the top of the job page) is a menu that moves it straight away to **Approved**,
**Applied** or **In process**, skipping the steps in between, or closes it (discarded, rejected by
the company or withdrawn). It costs no agent. When you move it to **Applied** or **In process** it
asks for the day you applied (today by default) and, optionally, where; it is recorded as applied on
your own, without a CV from the app. Use the checkboxes to move many at once: **Select all** ticks
the ones on the page and then **Select all N that match the filter** picks every job in the current
view; the bar at the bottom has **Move to…** and **Discard**. After each change a notice offers
**Undo** and, if some could not be moved (for example, they were already further along), why. The
job's history marks it as a **Manual change**, and Results count it like any other application. A
job moved by hand does not go back to **To complete** when it turns up in another search. **To
read** and **To review** cannot be picked by hand: they mean the agent has already read the job. You
can still ask the agent to read and assess it later; for a tailored CV, move it to **Approved**
instead.

**Where each job comes from and when it was posted.** The Inbox **Source** column shows the job
board (LinkedIn, InfoJobs, **Company website** when it is on the company's own site or ATS…) and,
with an icon, how it reached the app: agent search, email alert, added by hand, company job board
or automatic search (the text shows on hover). The funnel in its header filters by job board and
by how it arrived, several at once. The **Posted** column gives the posting date in relative terms
(“3 days ago”); with “~” it is approximate (the board only said “3 days ago”), and in italics
(“seen 2 days ago”) it means the posting date is unknown and it shows when the app detected the
job. To hide old ones, the **Hide jobs older than N days** switch (7, 14, 30, 60 or 90; remembered)
leaves out those posted, or seen, earlier, and below the list it says how many are left out, with
**Show all**.

## 9. Tracking, replies and results

- **Board:** a kanban by stage. A card only changes column by recording what
  happened (reply, interview, test, offer, rejection), and cards only move to a later stage: while you
  drag one, the columns where it can go are highlighted. Reopening a closed job is in **Update
  status**. Interviews and tests create a dated
  milestone you can export to your calendar (`.ics`). On the job page, **What happened?** also
  records what does not change the stage (another reply, another interview, a test, the offer) and
  links to **Log offer** and **Milestones** for the details; **Accept the offer** shows up once
  there is an offer.
  With **Customize columns** you pick 3 to 5 columns: each stage goes to the column you choose in its
  selector (e.g. **Approved** and **CV ready** together), each column shows its stages as tags and a
  name, and you order them by dragging or with their arrows. A preview shows how the board will look.
  It only changes the view: your jobs' stages stay as they are and cards still only move to a later
  stage. **Reset** brings back the usual ones when you save. It is saved in your browser.
- **Calendar:** all your milestones (interviews, tests, deadlines and others, past ones included) by
  month, week, day or agenda. Click one to see its details and open the job. To add one, use **Add
  milestone**, a day's **+** or a free hour in the week view: pick the job (with many, search it by
  company or title) and it is saved on its page. Today, weekends and days from other months stand out
  at a glance, and each milestone type has its color and icon.
- **Reminders:** the `.ics` and the feed carry alarms, so your calendar reminds you without the app
  sending any email: a day and an hour before each timed milestone, and at 9:00 the day before each
  deadline. Outlook and Apple Calendar use them; Google Calendar applies its own notifications.
  Also, with **Browser reminders** (in the Calendar) and the app open, your browser reminds you an
  hour before each interview or test, the day before each deadline, and once a day about pending
  follow-ups.
- **Follow-ups:** it reminds you of applications without a reply; `draft-follow-up` leaves
  the drafts (max. 2 per application) and the thank-you note after an interview. You send them.
- **Replies:** if you turn it on in a mailbox, the app reads emails from the companies in your
  processes; `review-replies` proposes what happened and you accept it in **Replies**. When you
  accept or ignore one, a notice says which job it ended up on, with its link; **Ignore** can be undone
  from there. With the keyboard: `J`/`K` to move between emails, `A` to accept, `I` to ignore. If you
  leave it off, note it on the job page or on the board with **Update status**. Replies are read
  from their own folders, separate from the alerts folder: the inbox by default, and you choose them
  in the mailbox with **Choose from the mailbox** (a “Procesos” Gmail label as well, say). At the
  top of **Replies** you see which mailboxes and folders are read, with **Change**.
- **Results:** what works for you. At the top, sentences drawn from your data: which channel gets
  you more replies (referral, company careers site, job boards or the jobs you add yourself), how long
  companies take to reply, where they reply sooner and your best source. Each sentence appears once
  there is enough data (about 10 sent applications per group; 5 replies for the times) and a clear difference. Below,
  grouped by question: "Where do I get more replies, and sooner?" (by channel, with the rate and the
  median days, by source and by referral); "Where do my applications stall?" (**How are my applications going?**, also
  on Home, with a branch for each group that stopped, the first reply and the weekly chart); "Which
  roles reply to me?" and "Why do I discard jobs?". Under **More analysis**, folded at the end: "Is
  the fit right?" (by fit, verdict, template, cover letter…), the agent's cost and **Your search in
  numbers** (or `cai stats story`): your figures since the start, with no company names, with a
  line to share if you want to. `review-search` runs the weekly retrospective.
- **Network:** import your LinkedIn connections (CSV export) with `cai contacts import-linkedin` and
  you will see “You know N” on jobs at their companies; `draft-message` drafts the
  message.

## 10. Interviews and received offers

- **Several rounds:** each interview is its own milestone on the job page (**Process** section),
  with its **type** (HR or culture fit, technical or practical, case study, final or other), its
  guide, its plan and its debrief. The guide and the mock interview adapt to the type and to the
  profession (competency-based, a clinical case, a trial lesson, a portfolio review, a sales role
  play, a practical test in a kitchen…; coding exercises only for software or data roles) and take
  the debriefs of earlier rounds into account.
- **Instructions for preparing it:** on a scheduled interview, the **Instructions for prep and
  practice** box keeps what you want **Prepare** and **Mock interview** to take into account
  ("they said there will be a case study", "more weight on leading teams", "tougher feedback"…). They
  belong to that interview and stay saved until you change them.
- **Fixing an interview:** the pencil edits it while it is scheduled; the X cancels it (it stays
  on the job page). If you added it by mistake, the bin **deletes** it completely, also from
  the history and Results, and the job's stage is recalculated. It works for any milestone.
- `prepare-interview 42`: reads everything about the job, your profile, what you already sent and
  the web, asks you what is missing and leaves a **PDF guide** on the job page (the role, the
  responsibilities broken down, your fit, what you already answered, the company and the sector,
  concepts to review, likely questions with an answer outline, questions to ask, your pitch and the
  plan), in the company's colour and the interview's language, plus the day-by-day plan. Under the
  guide, **Ask for changes to the guide** (`correct-interview-guide`) changes only what you ask,
  keeps the previous version and shows what changed; **Go back to the previous version** rebuilds
  the PDF with no agent.
- `mock-interview 42`: one question at a time, with feedback and a better version based on
  your profile.
- `debrief-interview 42`: you tell it how it went; it saves notes and next steps and proposes new
  STAR stories for your profile (with your OK).
- **Received offers:** you record them on the job page and compare them in **Offers received**, at
  the bottom of the **Board** (shown once you have two or more) against your minimum and the advertised range. `prepare-negotiation 42` prepares
  arguments and a script without proposing figures.

## 11. The agent from the UI

Many pages have buttons that launch your agent with the instruction already written:

- **No window, in the portal (the default):** if the action can run in the background with the
  chosen agent (see below), the main button starts it without opening any window. The notice at
  the bottom right says which step it is on ("3/6 · Write" in **Generate CV**) or which tool it is
  using, and how long it has taken; **View conversation** opens a side panel with what your agent
  does, in plain words ("Reading the profile", "Writing the CV") and what it writes, with its
  formatting (lists, bold, code, tables). Several tools in a row that have finished fold into one
  line; what a subagent does goes in its own line, which expands; a failure your agent retries
  successfully is not shown, and **Show details** shows everything technical
  (`Read(docs/POLICIES.md)`, the retries). While it works, a spinner at the end says so; if you have
  scrolled up to read, **Go to latest** takes you down and says how much has arrived. If your agent
  keeps a task list, you see it up to date (on wide screens the page moves aside to make room for
  it). If it
  fails, the notice offers **Open in a window**, which continues the same session. With **Open in a
  window** turned on in the **Agent** page, the main button opens your agent's window again.
  You can **write** to your agent in the panel: while it works, it gets your message at its next
  step; once it has finished, it continues the same conversation ("make the summary shorter"
  produces another CV version and verifies it), with Claude Code or OpenCode; with Codex, it
  continues in a window. The **Terminal** tab shows the same as a console. Each job's
  conversations can be opened again from its page, under **History**.
- **In a separate window:** opens a window with your agent; you see and approve what it does. It
  is what the main button does for actions that use the browser (searching for jobs, choosing your
  platforms) and for **Turn into a template**, and an option in the menu for the rest. Those
  buttons say so before you click them, in their tooltip, with the reason. Since phase 51, everything else runs with no window with Claude Code: the mock
  interview too (you answer each question in a card in the panel), the debrief, the negotiation,
  the training plan, message drafts and whatever changes your profile. If a button cannot open your agent, it shows the whole command
  in a box with **Copy** and says where to paste it.
- **Notices of what your agent is doing:** what you launch with a button (reading and assessing
  jobs, reviewing replies, generating or correcting a CV, the cover letter, company research,
  preparing an interview…) shows up in a notice on every page, with what it has done so far, and
  changes when it finishes or if it could not. You can minimise or close it; closing it does not
  stop your agent. When a CV or an interview guide is ready, the notice offers **Open PDF**; if you
  allowed notifications and are in another window, a system notification too. The CV is also
  saved in `data/cvs/` and the guide in `data/entrevistas/`.
- **Your agent asks you in the app:** if it needs to know something to write a CV, a cover letter
  or a guide, a notice lets you answer right there. With no window, the notice turns amber with
  **Respond** and the question shows in its conversation panel. It can ask several things at once in
  a single card: each option with a line explaining what it means, the recommended one marked, some
  with several answers and always a field to write something else; you send it all with **Send**. If
  Claude Code needs **permission** for something the action does not allow beforehand, it asks in
  the same panel: "Allow once", "Always allow in this project" or "Deny"; with no answer in 5
  minutes, it is denied. What is always allowed is listed, and can be removed, on the **Agent** page.
  A permission never replaces confirming an application. With Codex or OpenCode it is not asked:
  whatever the action does not allow is denied. In a mock interview, each question shows in a card with a large field (send it with Ctrl+Enter) and your agent comments on your answer in the panel.
- **In the background** (Claude Code and OpenCode; Codex, for all except `process-jobs`): for
  skills that do not ask questions (`process-jobs`, `assess-fit`, `generate-cv`,
  `correct-cv`, `verify-cv`, `generate-cover-letter` and the English summary). It runs without a
  window, only with the app tools it needs, and the notice shows how it is going. If your agent
  cannot, the menu suggests one that can. Requires `cai worker` (started by `cai start`).
  - **Cost:** the **Cost** section of the **Agent** page adds up tokens, time and, if the agent
    reports it, money, by action, agent and model (7 and 30 days), with how much each skill
    weighs; the job page shows what was spent on that job and **Results**, per sent application and
    per interview. What you do in a terminal does not count: there the agent does not report usage.
  - **Threshold before spending:** in the background, "Assess new jobs" and `assess-fit` only
    assess jobs with a minimum fit (by default, the “To review” minimum minus 10; change it under **Cost**). **To review**
    says why a job below it stays unassessed.
  - **Several at once:** one at a time by default. With `background_runs.max_parallel` (up to 4)
    in `config/policies.yaml` several run at once, never two for the same job; with
    `per_agent: {opencode: 1}` you cap a local model.
- **Leave for my next session**: stores the request. On the Agent page, **Handle with no window**
  starts each request as its own task, with its notice and panel, and closes it by itself when it
  is done; those that need a window (searching for jobs, templates) stay pending and it says so.
  **In a window** opens your agent with `handle-requests`, which does them all in a row.

**Which agent opens.** The **Agent** page starts with your agent and whether it is ready (or how to
install one). **Configure agents** opens the agents you have, what each one can do and how to
install the missing ones. There you pick the default agent, each
agent's model and, in the “By action” table, a different agent or model for a specific action (e.g.
OpenCode with a local model to process postings and Claude Code for the CV). Each button's dropdown
(the ▾ arrow) says which agent it opens with and lets you use another one just this once.
If an agent is not suited to an action (it has no browser to search for postings, say), the button
says so and does not launch it. With nothing chosen, `CAI_AGENT` from `.env` or the first installed
agent is used.
What can only be done in a window (e.g. **Search jobs**, **Handle requests** or **Turn into a template**)
opens in front, with the focus. Anything else that goes in a window opens behind your browser, which
stays in view: on Windows, a PowerShell window
minimized on the taskbar, named after the action (approve the permissions it asks for there). On the
“Agent” page, **How the window opens** lets you pick another way: **visible, behind the browser**, or
**in Windows Terminal**, which does come to the front (the same as `CAI_TERMINAL=wt` in `.env`, as
long as you have not chosen anything else). The notice at the bottom right says which window it is
in and, on Windows, **Show the window** restores it and brings it to the front (if Windows does not
allow that, it is left flashing on the taskbar; a Windows Terminal tab cannot be brought back this
way). If the window is closed before it finishes, the notice changes to **The window was closed**;
if your agent has done nothing with the app in 3 minutes (it is usually waiting for an answer in its
window), it changes to **The agent has not started**, with **Show the window**, **Launch again** and
**Mark as finished**. On macOS and Linux, the buttons open Terminal.app or your desktop's terminal;
to use another one (iTerm2, kitty…), set `CAI_TERMINAL=iterm` (or its name or path) in `.env`.

**Spending tiers.** On the same page, “Economy”, “Balanced” and “Maximum” store the agent and model
for the main actions. “Economy” uses a local model to process, assess and classify replies, and
your most capable agent for the CV. Fill them in once and apply one with a click. “Undo the last
one” puts your preferences back as they were.

## 12. Configuration

- **`.env`** (at the root, outside git): `CAI_DATA_DIR`, `SOFFICE_PATH`, InfoJobs and Adzuna keys,
  IMAP (`CAI_IMAP_HOST`, `CAI_IMAP_PORT`, `CAI_IMAP_USER`, `CAI_IMAP_PASSWORD`, `CAI_IMAP_FOLDER`),
  `CAI_BROWSER_CHANNEL` (`chrome` or `msedge` for assisted
  applications), `CAI_OPEN_WITH=default` (`cai start` opens the portal in your default browser
  instead of Google Chrome, which it uses when installed), `CAI_EMBEDDINGS=off`, `CAI_UPDATE_CHECK=off` (does not ask GitHub whether a new
  version is out), `UV_PATH` (uv outside the PATH), `CAI_LANG` (`es` or
  `en`: language shown first in the `cai start` messages in the terminal, which appear in both, and of the orders to your agent until
  you choose a language in the portal; without it, your system's). Nothing
  is required. Passwords and keys (`CAI_IMAP_PASSWORD`, `CAI_ADZUNA_APP_KEY`,
  `CAI_INFOJOBS_CLIENT_SECRET`) are better kept in the system keychain: if you put them in `.env`,
  the app offers to move them there.
- **`config/policies.yaml`:** score threshold, score weights, daily ingestion time, email polling,
  limits for browser search and for LinkedIn's public search, "job closed" phrases… After changing
  the score, `cai match rescore` recalculates and `cai eval matching` measures the effect.
- **Your profile:** preferences (roles, level, remote mode, locations, languages), default template,
  template rules and photo policy per country.

### Language

The interface is in **English** and **Spanish**. The globe button at the bottom of the sidebar
opens the list of languages; the change is instant and the app
remembers it in this browser. The first time, it follows your browser's language: Spanish if it is
Spanish, English otherwise. Dates and numbers follow the language too. Changing it redraws the
page: a dialog or a half-written form closes, so finish it first.

What the interface does not translate: your own data (jobs, profile, notes), what your agent writes
(CVs, letters and assessments follow each job's language) and a few messages that the server
writes without a code to translate (some warnings and run results), which stay in Spanish.

## 13. Updating

**The notice on Home.** When a new version is published, Home says so, with a link to what is new.
To know, the app asks GitHub which is the latest published version, at most every 12 hours; the
request carries none of your data (only the app's version). It does not ask in the demo or with
`CAI_UPDATE_CHECK=off` in `.env`. "Not now" hides the notice until the next version.

- **With the Windows installer**, **"Update now"** does it all: after you confirm, the app closes
  and a window opens that downloads the new version, checks its SHA-256 checksum, installs it and
  opens CandidatAI again; your browser tab reloads by itself. If your AI agent is open, its MCP
  server uses the app: the window says so and waits for you to close it. It works when the app was
  opened with its shortcut (`cai start`).
- **On macOS and Linux, with Docker or from the repository**, the notice gives you the command to
  copy or the link to this section.

**With the installer, by hand:** run the same installation line again; your data
(`%LOCALAPPDATA%\CandidatAI\data`) is not touched and migrations apply by themselves.

**Backups and older versions.** Before applying changes to the database, the app saves a copy in
`data/backups/` (`antes-de-migrar-….db`, the latest 5). An older version cannot open data that a
newer one has already brought up to date: the installer does not install it over that data, and if
it does get to start, the app says so and touches nothing. To try an older version, install it in
another folder with `-InstallDir` (`--install-dir` on macOS and Linux).

**From the repository**, with your agent **closed** (its MCP server locks the Python environment):

```powershell
copy data\candidatai.db data\candidatai.db.bak     # backup
git pull
cd backend; uv sync
cd ..\frontend; pnpm install; pnpm build
```

`cai start` applies migrations when it starts. Restart CandidatAI and your agent.

## 14. Troubleshooting

| Symptom | Fix |
|---|---|
| Something's wrong and you do not know what | `uv run cai doctor` checks database, PDF, Chromium, templates, photo, email and capture |
| "Ejecuta `cai db upgrade`" | There are new migrations: `uv run cai db upgrade` |
| `uv sync` fails with "file in use" | Close your agent (its MCP server uses `cai-mcp.exe`) and try again |
| No PDFs | Install LibreOffice or run `uv run playwright install chromium`; `cai doctor` checks it |
| The UI cannot reach the API | Start CandidatAI (`cai start` or the shortcut) and keep its window open |
| "Ports 8000 to 8009 are used by other programs" | Close one of them or use `cai start --port <other>` (with `--port`, the app does not look for another port if that one is taken) |
| The built UI is missing | In the repository, `cd frontend; pnpm install; pnpm build` (the installer ships it) |
| Nothing comes in by itself in the morning | CandidatAI must be open (`cai start` runs the worker) |
| A template says it has no permission to read its folder (or **Templates** shows `PermissionError`) | A sandboxed agent (Codex on Windows) created it without giving your user access. In PowerShell **as administrator**: `takeown /f "<folder>" /r /d Y` and `icacls "<folder>" /reset /t` (on a Spanish Windows, `/d S`) |
| Accents look wrong in `cai --help` | Known Windows console (cp1252) issue; `--json` output is fine |

## 15. Development

```powershell
cd backend
uv run pytest                                   # tests
uv run ruff check --fix; uv run ruff format     # style
uv run cai eval matching                         # matching quality
cd ..\frontend
pnpm typecheck; pnpm test; pnpm build
pnpm gen:api                                    # regenerates the client after API changes
cd ..
uv run scripts/sync_agents.py                   # regenerates agent configuration from .agents/
```

Project rules and architecture: [`AGENTS.md`](../AGENTS.md) and
[`ARCHITECTURE.md`](ARCHITECTURE.md) (Spanish). Contributing: [`CONTRIBUTING.md`](../CONTRIBUTING.md).
