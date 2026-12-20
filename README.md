<p align="center">
  <img src="docs/brand/mark.svg" alt="" width="80" height="80">
</p>

<h1 align="center">CandidatAI</h1>

<p align="center">
  Your whole job search in one app: you decide, your AI agent reads and writes, and nothing is sent without you.
</p>

<p align="center">
  <b>English</b> · <a href="README.es.md">Español</a>
</p>

<p align="center">
  <a href="#windows"><img alt="Install on Windows" src="https://img.shields.io/badge/Install-Windows-0078D4?style=for-the-badge&logo=windows&logoColor=white"></a>
  <a href="#macos-and-linux"><img alt="Install on macOS or Linux" src="https://img.shields.io/badge/Install-macOS%20%C2%B7%20Linux-333333?style=for-the-badge&logo=linux&logoColor=white"></a>
  <a href="#docker"><img alt="Run with Docker" src="https://img.shields.io/badge/Run-Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white"></a>
</p>

<p align="center">
  <a href="https://github.com/DiegoPrieto23/candidatai/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/DiegoPrieto23/candidatai?color=0F6E69"></a>
  <a href="https://github.com/DiegoPrieto23/candidatai/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/DiegoPrieto23/candidatai/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/github/license/DiegoPrieto23/candidatai?color=0F6E69"></a>
  <img alt="Python 3.12" src="https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/React-UI-149ECA?logo=react&logoColor=white">
  <img alt="MCP" src="https://img.shields.io/badge/MCP-server-555555">
</p>

CandidatAI takes you from a new job posting to an offer: it gathers jobs from many sources, shows
how well each one fits you, writes a tailored CV and cover letter with nothing made up, fills the
application form and waits for you to press Send, and then tracks every process with its
interviews, replies and follow-ups.

It is for anyone looking for a job, in **any profession**, who wants their search in one place, with
their data on their own computer: a psychologist, a site manager, a teacher, a salesperson or a cook
use it just like someone looking in tech. Once you pick your sector, the app shows the settings, the
synonyms for job titles and skills and the job boards that suit it. And you choose the country you search in: Spain, Latin America, the US, the UK and other European countries have their job boards, and the app uses that country's currency and date format. The reading and writing is done by an AI agent you already use (Claude Code, Codex,
Antigravity CLI…), which the app does not include. It is a young project with one maintainer, most
tested on Windows 11 with Claude Code: see the [limits and what is still untested](#limits-and-what-is-still-untested).

**Get started:** [install it](#install) · [Start here](docs/START_HERE.md), if
you are not technical · [the project website](https://diegoprieto23.github.io/candidatai/en/).

## See it at work

<p align="center">
  <img src="docs/img/en/anim/tour.webp" alt="A tour of the app: Home, approving and discarding jobs in the quick review, a verified CV switched to another template and colour, the application form filled in and stopped at the confirmation, a card dragged on the Processes board, and the results" width="100%">
  <br><sub>Everything you see is the demo: a fictional candidate, companies and jobs. The agent's work
  (reading jobs, writing the CV) is already done in it; with a real agent each step takes from
  seconds to a few minutes. Played at 1.5× speed.</sub>
</p>

<p align="center"><a href="https://github.com/DiegoPrieto23/candidatai/releases/download/v1.0.0/candidatai-tour-en.mp4">Watch the full tour on video</a> (1:26, with subtitles)</p>

**Some pages, one by one:**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/en/dark/home.webp">
  <img src="docs/img/en/home.webp" alt="Home: what is waiting for you and for your agent today, the next seven days, your jobs' journey and how your applications are going" width="100%">
</picture>
<p align="center"><sub>Home tells you what is waiting for you and for your agent, and the next step.</sub></p>

<table>
  <tr>
    <td width="50%"><img src="docs/img/en/triage.webp" alt="Quick review: a list of jobs by fit and, beside it, the selected job with its fit breakdown and skills" width="100%"><br><sub>Review jobs by fit and decide with one key.</sub></td>
    <td width="50%"><img src="docs/img/en/job-cv.webp" alt="The CV of a job: verified, next to a panel to ask for changes, edit the text or change the design" width="100%"><br><sub>A verified CV you correct in plain words or restyle in seconds.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/img/en/processes.webp" alt="Processes board: approved, CV ready, applied, in process and closed, with interview dates and follow-ups due" width="100%"><br><sub>Every application on one board, moved by recorded steps.</sub></td>
    <td><img src="docs/img/en/funnel.webp" alt="Results: how long companies take to reply and, by channel and by source, reply rate and time" width="100%"><br><sub>See which channels get you replies, and how fast.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/img/en/replies.webp" alt="Company replies read from the mailbox, each with a proposed step to accept" width="100%"><br><sub>Company emails, sorted for you to accept.</sub></td>
    <td><img src="docs/img/en/calendar.webp" alt="Calendar of the month with interviews, tests or assignments and a posting deadline" width="100%"><br><sub>Interviews, tests and deadlines in one calendar.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/img/en/search.webp" alt="Search jobs: roles, places, work mode and level as tags, and the job boards your agent will go through" width="100%"><br><sub>Say what you are after and where your agent searches.</sub></td>
    <td><img src="docs/img/en/profile-experience.webp" alt="My profile: experience by company and skills with their private level, edited by blocks" width="100%"><br><sub>Your profile, the only source of what goes in a CV.</sub></td>
  </tr>
</table>

<sub>All screenshots use the demo's fictional data. The short animations of each feature are in
[`docs/FEATURES.md`](docs/FEATURES.md).</sub>

## What it does

- **Jobs from many sources:** paste a link or the text, follow companies through their own career sites through their
  public job boards (Greenhouse, Lever, Ashby and five more), read your email job alerts, send the
  page you are on with a browser button, or let your agent search the job boards you choose.
  Duplicates are merged.
- **For any profession:** ten sectors, from health and education to hospitality, construction or
  the trades. The app also reads the requirements that are not skills (degree, professional
  registration, licence, language certificate), your profile keeps your portfolio, your professional
  body and your licences with their number, and interview prep follows the format of each profession.
- **Text aimed at an AI is caught:** posting text is only ever data. Hidden instructions are
  detected and flagged, and such a job can never come out as a strong fit.
- **An explained fit for every job:** hard filters, a 0-100 fit that says where each point comes
  from, and your agent's reasoned verdict. Approve or discard from the keyboard.
- **A tailored CV for each job:** your agent writes it from your profile, the app renders it with
  your template, photo and colour, and a separate verifier checks it. Ask for changes
  in plain words, edit it yourself or go back to any version.
- **Your own CV design:** import any CV (Word, PDF, an image, Canva) as a template, and change
  template, colour or sections in seconds without using your agent.
- **No made-up experience:** every line of a CV must point to evidence in your profile, or the code
  rejects it.
- **Cover letters and form answers** that match the CV and the job, from your own instructions.
- **Assisted applications:** the app fills Greenhouse, Lever, Ashby or generic forms and stops at
  captchas and logins.
- **Nothing leaves without your confirmation:** submitting takes your click, application by
  application. Messages and emails are drafts you send yourself.
- **Every process on one board:** a board that only moves with recorded steps, a calendar, follow-up
  reminders and company replies read from your mailbox and sorted for you to accept.
- **Interviews and offers:** a prep guide in PDF with a day-by-day plan, mock interviews, debriefs,
  company research with sources, and offers compared with your minimum salary without the agent
  ever seeing it.
- **Results that tell you what works:** which channel gets you more replies and sooner, where each
  application stopped, by source, role, template and referral, and whether the fit score predicted
  what really happened.

**Every feature, page by page and skill by skill:** [`docs/FEATURES.md`](docs/FEATURES.md).

## Install

<a id="run-it-on-your-computer"></a>

1. **What you need.** A computer with Windows, macOS or Linux; no Python, Node or admin rights,
   because the installer brings what it needs. And an AI agent: Claude Code, Codex or Antigravity
   CLI with a subscription you may already pay (Claude, ChatGPT or Google AI Pro), Antigravity CLI
   also with a free Google account, or a local model. **The app never calls an AI itself.** Which
   one to pick and what each costs: [Start here](docs/START_HERE.md).
2. **Install it.**
   - <a id="windows"></a>**Windows** (Windows 11): press Windows+R, paste this line and press
     Enter (it also works pasted in PowerShell):

     ```powershell
     powershell -ExecutionPolicy Bypass -NoExit -Command "cd ([IO.Path]::GetTempPath()); iwr -useb https://raw.githubusercontent.com/DiegoPrieto23/candidatai/main/install.ps1 -OutFile cai-install.ps1; .\cai-install.ps1 -Lang en"
     ```

   - <a id="macos-and-linux"></a>**macOS and Linux**, in a terminal (no `sudo`):

     ```bash
     curl -fsSL https://raw.githubusercontent.com/DiegoPrieto23/candidatai/main/install.sh | bash
     ```

   - <a id="docker"></a>**Docker** (optional): from a copy of the repository, `docker compose up -d --build`. Your
     agent stays outside the container, with some limits: see
     [With Docker](docs/GUIDE.md#with-docker-optional).

   The installers download the [latest release](https://github.com/DiegoPrieto23/candidatai/releases/latest),
   **check its SHA-256 checksum** and create a "CandidatAI" shortcut; on Windows, the app opens
   by itself when it finishes. To update, run them again:
   your data is not touched. When a new version is out, Home says so and, on Windows, its "Update
   now" button does it for you. To see first what they would do, add `-WhatIf` after
   `.\cai-install.ps1` in the Windows line or use `| bash -s -- --dry-run`.
3. **Open it.** Use the "CandidatAI" shortcut: on the desktop and in the Start menu on Windows, in
   `~/Applications` on macOS (Spotlight finds it) and in the applications menu on Linux. A terminal
   window starts the app and your browser opens at `http://127.0.0.1:8000`, which is your own
   computer. Keep that window open while you use it. From a terminal, it is `uv run cai start` in
   the app's `backend` folder:

   ```bash
   cd $env:LOCALAPPDATA\CandidatAI\app\backend               # Windows (PowerShell)
   cd ~/"Library/Application Support/CandidatAI/app/backend"   # macOS
   cd ~/.local/share/candidatai/app/backend                    # Linux
   uv run cai start
   ```

   `uv run cai --help` lists the other commands: `cai doctor` checks that nothing is missing. With
   Docker, the app starts with the container and you open it at that same address.
4. **Try the demo, then make it yours.** `uv run cai demo seed` loads a fictional search to look
   around. Then create your profile from your CV and connect your agent:
   [Start here](docs/START_HERE.md) step by step, or the [user guide](docs/GUIDE.md).

## Why it is built this way

<p align="center">
  <img src="docs/img/how-it-works-en.svg" alt="How it works in eight steps: jobs come in, the agent extracts and assesses, you review, the agent writes the CV, the app verifies and renders it, the app fills the form and only you send it, the app tracks the process, and the agent prepares your interviews" width="100%">
</p>

Each colour is who does the step: **you** decide, **your agent** reasons, **the app** stores,
checks and automates. The agent works through a dedicated interface (MCP tools plus an equivalent
`cai … --json` CLI) and can only fill strict schemas that the code validates. Skills such as
`generate-cv 42` or `process-jobs` run from your agent or from a button in the app. More in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) (Spanish).

Two well-known open projects also use an AI agent for the job search, and both inspired this one:
[AI Job Search](https://github.com/ai-job-search-dev/ai-job-search) and
[career-ops](https://github.com/career-ops-hq/career-ops). CandidatAI is different in three ways:
it is an **app** you install like any program and can use without opening your agent; its rules
(no made-up CV lines, nothing sent without you, posting text is only data) are **enforced by
code**, whichever agent you use; and it covers the whole search, **up to the offer**, in one place.

**What they do better, today:** career-ops works with more agents and models, covers more job
sources and countries and is far more battle-tested; AI Job Search is simpler (fork it and run
`/setup`) and has a real hiring story behind it. Both have large communities that this project
does not have yet.

<details>
<summary><b>Side by side</b> (checked on 6 November 2026)</summary>
<br>

| | CandidatAI | AI Job Search | career-ops |
|---|---|---|---|
| What it is | An **app** with a web UI, a database and a background worker | Instructions and commands for Claude Code over files | An agent with many modes and Node scripts over files, a terminal dashboard and a web UI |
| Installing | One command, a desktop shortcut, nothing installed beforehand | Fork, then Claude Code, Python, Bun and LaTeX | `npx … init` with Node installed |
| Without the agent open | Reviewing jobs, board, calendar, results, profile, CV designs | Nothing | Scanning, the dashboard and the web UI |
| Rules | **Enforced by code**: a CV line without evidence in your profile is rejected; sending needs your click | Instructions, least-privilege permissions and an injection filter in code | Instructions, plus fact and wording checks of the CV in code |
| Agents | 5 configured; Claude Code fully tested | Claude Code | 12 CLIs, free and local models |
| Community | One maintainer, just released | ~70k stars, ~90 contributors, the author's real search | ~81k stars, ~470 contributors, Discord, many success stories |

The full comparison, feature by feature and with its sources, is in
[`docs/COMPARATIVA.md`](docs/COMPARATIVA.md) (Spanish).
</details>

## Limits and what is still untested

<a id="known-limitations"></a>

- **Desktop only.** The app is made for a computer screen; it is not designed for a phone.
- **One person, one computer.** It runs on your own machine at `127.0.0.1`, with no accounts and
  no sync between devices.
- **You need an AI agent.** Without one you can review jobs, track processes and change CV designs,
  but reading jobs and writing CVs, letters or interview guides needs an agent, which the app
  does not include.
- **What has really been tested:** Windows 11 the most, including a clean install from the release;
  macOS and Linux have an installer and run the tests in CI, but have not been installed by hand from
  a release. Claude Code is tested end to end, Codex with one job and Antigravity CLI in part;
  OpenCode was only tried with a small local model, which did not finish the test, and Qwen Code is
  configured but untested. Details in [`docs/AGENTS_COMPAT.md`](docs/AGENTS_COMPAT.md).
- **English and Spanish only**, in the app and in the guides.
- **No scraping of job boards without an API** and no automated LinkedIn applications, by design:
  those jobs come in through email alerts, the browser button or your agent searching with your
  browser.

## Privacy and security

Nothing leaves your computer without your confirmation, and posting or email text is never followed
as instructions. To report a vulnerability, see [`SECURITY.md`](SECURITY.md); the rules the app
enforces are in [`docs/POLICIES.md`](docs/POLICIES.md).

## Docs and contributing

- [Start here](docs/START_HERE.md): what you need and how to install it, without being technical.
- [User guide](docs/GUIDE.md): every page and how to use it day to day.
- [Features](docs/FEATURES.md): everything the app does, page by page and skill by skill.
- [Policies](docs/POLICIES.md): the rules on truthfulness, privacy and applying.
- [Agents](docs/AGENTS_COMPAT.md): which agents are supported and how well they have been tested.
- [All documents](docs/README.md), grouped. Technical documents are in Spanish; the guides
  exist in English and Spanish.
- [Changelog](CHANGELOG.en.md): what changed in each version.

**To contribute**, read [`CONTRIBUTING.md`](CONTRIBUTING.md) and the
[development section of the guide](docs/GUIDE.md#15-development).

## License and credits

CandidatAI is free software under the [MIT License](LICENSE), © 2026 Diego Prieto. You can use,
change and share it, also commercially, as long as you keep the copyright notice and the license
text. It comes with no warranty.

**Credits.** Projects that inspired this one:

- **[Dossier](https://github.com/AienTech/dossier)**, by AienTech, is the main inspiration. Much of
  how CandidatAI understands a job search comes from it: one profile as the only source of every
  tailored CV and letter, documents that never invent experience, and every application followed
  from the posting to the offer. Dossier is a separate project, under the
  [AGPL-3.0](https://github.com/AienTech/dossier/blob/main/LICENSE).
- [ackyer/job-search-agent-template](https://github.com/ackyer/job-search-agent-template) (MIT) was
  the starting point: a job search driven by an AI agent.
- [career-ops](https://github.com/career-ops-hq/career-ops) and
  [AI Job Search](https://github.com/ai-job-search-dev/ai-job-search) (both MIT) gave ideas on
  working with several agents, skills and job sources.

CandidatAI is not affiliated with any of these projects, nor with Anthropic, OpenAI, Google,
LinkedIn or any job portal.
