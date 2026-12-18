# Start here

**English** · [Español](EMPEZAR.md)

A guide for anyone, technical or not: what you need, how to install CandidatAI, a first look with
the demo, your profile and your first search. For everything else, the [user guide](GUIDE.md).

It works for **any profession**: a psychologist, a site manager, a teacher, a salesperson or a cook
use it just like someone looking for a job in tech. At the start you pick your sector, and the app
shows the settings, examples and job boards that suit it.

## Contents

1. [What you need](#1-what-you-need)
2. [Install the app](#2-install-the-app)
3. [Install your agent](#3-install-your-agent)
4. [First run: the demo](#4-first-run-the-demo)
5. [Create your profile](#5-create-your-profile)
6. [Your first search](#6-your-first-search)
7. [Questions](#7-questions)

## 1. What you need

| | What | Why |
|---|---|---|
| 💻 | **A computer** with Windows 11, macOS or Linux, and an internet connection | Windows 11 is the most tested, also installed from scratch; macOS and Linux have an installer and pass the tests, but have not been installed by hand from a release yet |
| 📦 | **The app** (this project, free) | It keeps your jobs, profile, CVs and processes, applies the rules and does the automatic work |
| 🤖 | **An AI agent** | It reads the postings, judges the fit and writes your CV and letters. **The app never calls an AI itself**, so without an agent you can review jobs and track, but not write |
| 🌐 | **Google Chrome** (recommended) | It has every feature: the agent searches job boards with the browser and the "Send to CandidatAI" button saves a job with one click. Edge, Brave and other Chromium-based browsers also work (in Opera, the agent search may fail); in Safari and Firefox the app works, but without those two. Download: [google.com/chrome](https://www.google.com/chrome/) |

An **AI agent** is a program that talks to an AI model and can use tools: here, CandidatAI's. It runs
in a terminal window, and CandidatAI's buttons open it for you with the right instructions. You
choose which one, and that decides what it costs and where your data goes:

| Agent | What it costs (checked on 6 November 2026) | Where the postings and your profile go | How well it works here |
|---|---|---|---|
| **Claude Code** | Included in Claude Pro, about US$20 a month, or higher plans | To Anthropic | **The reference**: tested end to end |
| **Codex** | Included in ChatGPT Plus, about US$20 a month, or higher plans; the free plan has limited access | To OpenAI | Tested with one job |
| **Antigravity CLI** | Included in Google AI Pro, about US$20 a month (€21.99 in Spain), or Google AI Ultra; also free with a Google account, with a weekly quota | To Google | Extracts and assesses well. On the free plan, the quota runs out when it starts on CVs; with Google AI Pro, not measured yet |
| **OpenCode** or **Qwen Code** with a free cloud model (OpenRouter `:free`) | Free, about 50 requests a day (1,000 if you have ever bought US$10 of credit) | To the model's provider | Configured, not yet measured with a cloud model |
| **A local model** (Ollama or LM Studio) with OpenCode, Codex or Qwen Code | Free | **Nowhere**: it stays on your computer | Needs a powerful computer: measured with a 20B model on 16 GB of memory and no graphics card, it did not finish the test |

Prices change: check [claude.com/pricing](https://claude.com/pricing),
[chatgpt.com/pricing](https://chatgpt.com/pricing) and
[gemini.google/subscriptions](https://gemini.google/subscriptions/) before subscribing. If you are not sure, start
with **Claude Code**: it is the one that has been tested the most with CandidatAI. Free and local
models, step by step: [`MODELOS_GRATIS.md`](MODELOS_GRATIS.md) (Spanish). What each agent does,
measured: [`evals/compat/REPORT.md`](../evals/compat/REPORT.md).

Whichever you choose, **the agent never receives your email, phone or salary minimum**, and it cannot
send anything to a company: you do that.

## 2. Install the app

You do not need administrator rights, Python or anything else beforehand.

### On Windows

1. Press **Windows+R** (the Windows key and R at the same time): the "Run" window opens.
2. Copy this line, paste it into that window (Ctrl+V) and press Enter. It is a single line, even if
   it wraps here. It also works pasted into a PowerShell window:

   ```powershell
   powershell -ExecutionPolicy Bypass -NoExit -Command "cd ([IO.Path]::GetTempPath()); iwr -useb https://raw.githubusercontent.com/DiegoPrieto23/candidatai/main/install.ps1 -OutFile cai-install.ps1; .\cai-install.ps1 -Lang en"
   ```

3. Wait. It installs [uv](https://docs.astral.sh/uv/) (which brings Python), downloads the latest
   CandidatAI release, checks it, and prepares the browser it uses to make PDFs. It takes a few
   minutes the first time. You follow it in a PowerShell window, in English (change ` -Lang en`
   to ` -Lang es` for Spanish). When it finishes, CandidatAI
   opens in your browser by itself and you can close that PowerShell window. A **"CandidatAI"**
   shortcut appears on your desktop and in the Start menu to open it next time.

**To update later** you do not need any of this: when a new version is out, Home tells you and
**"Update now"** installs it without touching your data. Running the same line again also works.

**About Windows warnings.** With this line you will not see the blue **SmartScreen** window
("Windows protected your PC"): it only appears for programs downloaded with a browser, and here
nothing is downloaded that way. `-ExecutionPolicy Bypass` lets PowerShell run that one script
without changing your settings. If you downloaded `install.ps1` from the browser instead, right
click it → **Properties** → tick **Unblock** → OK, and run it in PowerShell with
`powershell -ExecutionPolicy Bypass -File <folder>\install.ps1`. If your antivirus asks, the script
is the one in this repository: you can read it before running it.

**Want to see first what it would do?** Add ` -WhatIf` right after `.\cai-install.ps1`, before the
closing quotes: it explains each step and changes nothing.

### On macOS or Linux

Open **Terminal** (on macOS: Cmd + Space, type `Terminal`), paste this line and press Enter:

```bash
curl -fsSL https://raw.githubusercontent.com/DiegoPrieto23/candidatai/main/install.sh | bash
```

It does the same as on Windows and leaves **CandidatAI** in Applications (macOS) or in the
applications menu (Linux). On macOS, the first time, it may ask for permission to control Terminal:
allow it. On Linux, if the PDF browser is missing system libraries, it tells you which command to
run (that one does need `sudo`).

### The checksum: how you know the download was not altered

Each [release](https://github.com/DiegoPrieto23/candidatai/releases/latest) publishes
`candidatai.zip` and a `candidatai.zip.sha256` file with its "fingerprint". **The installer checks
it by itself**: if the download does not match, it stops and installs nothing. To check it by hand
(for example, if you downloaded the zip yourself), put both files in the same folder and run:

```powershell
# Windows (PowerShell), in that folder
(Get-FileHash .\candidatai.zip -Algorithm SHA256).Hash.ToLower()
Get-Content .\candidatai.zip.sha256
```

```bash
# macOS or Linux, in that folder
shasum -a 256 -c candidatai.zip.sha256
```

On Windows the two lines must start with the same long code; on macOS and Linux it says `OK`. The
checksum catches a corrupt or tampered download, not a compromised release (see
[`SECURITY.md`](../SECURITY.md)).

### Open it

Double click **CandidatAI**. A window opens (keep it open while you use the app; closing it closes
CandidatAI) and then Google Chrome, if it is installed (otherwise your default browser), at
`http://127.0.0.1:8000`. That address is your own computer:
nothing is online. If another program already uses that port, CandidatAI starts on the next free one
(`8001`, `8002`…), says so in the window and opens your browser there.

## 3. Install your agent

An agent is not the Claude chat app or claude.ai: it is a separate program you install on your
computer, with the same account and subscription (Claude Code, in Claude's case). While you have
none, **Home** and **Agent** warn you with "You need an AI agent" and the steps to install Claude
Code: open PowerShell (or Terminal on macOS), paste the command they give you with **Copy**, sign in
by typing `claude` and open CandidatAI again.

For another agent, press **Configure agents**, in **Agent**: it lists the agents the app
knows, marks the ones you do not have as **Not installed** and gives you the command to install each
one, ready to copy.
Their official pages: [Claude Code](https://code.claude.com/docs/en/setup),
[Codex](https://developers.openai.com/codex/cli),
[Antigravity CLI](https://antigravity.google/docs/install?tab=cli),
[OpenCode](https://opencode.ai) and [Qwen Code](https://qwenlm.github.io/qwen-code-docs/). Sign in
with your account the first time you open it.

Back in **Agent**, the top says "Your agent: Claude Code, ready". If you have several, choose yours
as the default agent in **Configure agents**. From then on, buttons such as **Assess new jobs**
or **Generate CV** open it in a separate window with the instruction already typed:
you watch what it does and approve it. If it cannot be opened, the button shows you the whole
instruction, with **Copy**, so you can paste it into your agent. Their small arrow also offers **In the background**
(no window; a notice tells you when it is done) and **Leave for my next session**.

If, the first time your agent opens in the CandidatAI folder, it asks whether you trust it, accept,
or it will not be able to use the app. Claude Code, Codex, OpenCode and Antigravity then use the
CandidatAI tools without asking anything else. Qwen Code also asks you to approve its server
("Approve this server"); you can approve it beforehand with `qwen mcp approve candidatai` in that
folder.

<img src="img/en/agent.webp" alt="Agent page: the agent ready, “Configure agents”, what is left for the next session and the meaning-based comparison" width="88%">

## 4. First run: the demo

Before using your own data, look around with the **demo**: a fictional candidate with 65 jobs,
8 weeks of history and 2 CVs, so no page is empty. It lives in its own folder and never touches your
data.

1. Close CandidatAI (its window).
2. Open PowerShell (or Terminal) and run:

   ```powershell
   cd $env:LOCALAPPDATA\CandidatAI\app\backend
   uv run cai demo seed --lang en --dir data-demo-en
   $env:CAI_DATA_DIR = "data-demo-en"; uv run cai start
   ```

   If you already created it, skip the second line (or add `--force` to start it afresh). On macOS
   the first line is `cd ~/"Library/Application Support/CandidatAI/app/backend"`, on Linux
   `cd ~/.local/share/candidatai/app/backend`, and the last line is
   `CAI_DATA_DIR=data-demo-en uv run cai start`.
3. Your browser opens with a **"Demo mode"** banner. Try **Quick review**, in the Inbox (move with the `↑`/`↓` arrows, approve
   with `A`, discard with `D`), open a job, change the CV template and press **Generate**, and look at
   the **Board** and the **Results**.

To go back to your own data, close that window and open CandidatAI as usual.

## 5. Create your profile

Your **profile** is the single source of truth: nothing goes into a CV that is not in it. You do not
have to fill it in by hand: your agent builds it from your CV. With no CV or no agent, you can also
start it by hand.

First, in **Getting started** on **Home**, pick the **agent** to work with, if you have several
installed (you can change it whenever you like, there or in **Agent**), and your **sector** (health and psychology, education,
hospitality, technology…) from a card. It is optional and you can change it in **My profile**, but
with it the app shows only what helps in that sector: the search settings, the examples and the
suggested job boards. If you do not pick one, your agent proposes it when it builds your profile.
In the same step, choose the **country you search in** (Spain, Mexico, the US…), with the city or
region if you want and whether you also want remote jobs from any country: it decides the job boards,
the currency of your minimum salary and the date format. Without one, the search is in Spain.

The easiest way is from the app. Open **My profile**: while you have no profile, it suggests
starting with your CV. Click **Upload my CV** (PDF or Word) and then **Create my profile from my
CV**. With Claude Code, your agent works in the panel at the bottom right of the portal, with no
window (with other agents, in a terminal with the request already written). It reads your CV,
asks about what it does not say (your skill levels, the figures behind your achievements, what
you are looking for) and proposes your profile part by part: each part shows its before and after,
and is only saved when you click **Save** (with **Ask for changes** you tell it what to fix). When
it is done, your profile shows up on its own in **My profile**: carry on with step 3.

With no agent (or no CV), click **Start by hand** in **My profile**: write your name, your headline,
the role you are looking for and the levels you accept, and click **Create my profile**. The editor
opens so you can carry on block by block; what it did not ask (work mode, locations, photo on the CV)
starts open to anything and you change it in **Search jobs** and in **My profile**.

If you would rather do it from your agent:

1. Open your agent in the app folder. On Windows, in PowerShell (with Claude Code; for another
   agent, its command instead of `claude`):

   ```powershell
   cd $env:LOCALAPPDATA\CandidatAI\app
   claude
   ```

   On macOS the first line is `cd ~/"Library/Application Support/CandidatAI/app"` and on Linux
   `cd ~/.local/share/candidatai/app`.
2. Ask it: *"Create my profile from my CV"*, and tell it where your CV is (Word or PDF). It uses the
   `update-profile` skill: it reads your CV, asks you for what is missing and saves it, without
   making anything up.
3. Then review it block by block in **My profile**: experience and achievements (with numbers if you
   have them), skills and languages, your links (portfolio, website, your professional body…) and,
   if you have them, your professional registration or licences with their number; and in
   **Search jobs**, what you are looking for: roles, locations and work mode at the top, and under **More settings** your salary minimum, years of experience and contract. Each change can be undone.

<img src="img/en/search-settings.webp" alt="“Search jobs” with “More settings” open" width="88%">

Your salary minimum is used to discard jobs below it and to compare offers, but **your agent never
sees the figure**.

## 6. Your first search

Jobs can come in several ways; start with one or two:

- **Paste a job** you have seen: **New job**, paste its link or its text.
- **Job boards**: with the set up button in **Getting started**, your agent recommends the ones for
  your sector (in the country you search in and in the countries of your locations); you can also add them by hand in
  **Where to search → Job boards**. Then it browses them with your browser. Those that do not allow it are listed apart, with how to use them.
  To search (not to choose them), Claude Code uses the browser through the Claude in Chrome
  extension, and the last step of **Getting started** explains how to connect it. With Codex and other
  agents there is nothing to install: CandidatAI opens a window of its own and reads the job boards
  with free access there.
- **Companies you would like to work for**: in **Search jobs**, the **Where to search → Company career sites** section. If they use Greenhouse, Lever,
  Ashby and the like, their new jobs arrive every day by themselves.
- **Job alerts by email** (LinkedIn, InfoJobs, Indeed…): **Where to search → Email alerts**, add your mailbox step by step.
  The app only reads; it never sends or deletes email.

Then:

1. On **Home**, press **Assess new jobs**: your agent reads each job, the app gives it a fit from
   0 to 100 and your agent explains why it fits you or not.
2. In **Quick review**, in the Inbox, approve or discard each job.
3. For an approved job, open it and press **Generate CV**. Then you choose the design and press
   **Generate**, and the app checks that every line comes from your profile.
4. When you apply, the app can fill the form and **stops before sending**: you check it and press
   Send yourself.

This journey is also in the app: **How it works**, in the menu, with a link to each screen.
Every page and what you can do in it: [`FEATURES.md`](FEATURES.md).

## 7. Questions

Day-to-day questions (how to add a job, correct a CV, record an interview…) are in the
[Frequent questions](FAQ.md) and behind the app's **Help** button, at the bottom right.

**What data leaves my computer?** CandidatAI itself sends nothing anywhere: your data is in a folder
on your computer (`cai paths` tells you which). What does leave is what your agent reads (the
postings and your profile, without your email, phone or salary minimum), and it goes to the company
behind your agent's model, unless you use a local model. The app also reads public job pages, the
APIs of the job boards you set up and, once per website, the icon of each job board and company in
**Where to search**. That site sees a visit from your connection, with nothing of yours. The icon
is saved in your data folder, so opening the page does not notify anyone again.

**Does it send applications by itself?** No. It fills in forms and stops; sending takes your click,
one application at a time. Messages and emails are drafts that you copy and send.

**Is it safe to connect my email?** The app opens only the folder or label you choose, read-only
(IMAP): it reads alerts and, if you turn it on, company replies, and never sends, moves, deletes or marks anything as
read. You give it an **app password**, not your normal one, and you can revoke it at any moment. Be
aware that with Gmail an app password can reach the whole mailbox (Google offers nothing narrower);
the limit to one label is set by the app. The password stays in the `.env` file on your computer
and your agent never sees it. If you would rather not connect anything, you can export the alert emails
and drop them in a folder. Step by step for Gmail, Outlook, Yahoo and iCloud:
[`CONFIGURAR_CORREO.md`](CONFIGURAR_CORREO.md) (Spanish). An email can contain text aimed at an AI:
the app detects it and treats it as data, never as an instruction.

**What about LinkedIn?** No automated applications on LinkedIn, ever. LinkedIn jobs reach you through
your email alerts or the browser button. Searching LinkedIn (with your browser, or its public search
without your account) only happens if you turn it on, and it is at your own risk.

**How much does it cost?** The app is free (MIT licence). The agent costs what its plan costs (see
[section 1](#1-what-you-need)): nothing with a free or local model, around US$20 a month with Claude
Pro or ChatGPT Plus.

**Can I use it without an agent?** In part: you can add, approve and discard jobs, follow your processes, see
the calendar and the results, edit your profile and re-render a CV with another design. Reading
postings and writing CVs needs the agent.

**Where do I ask for help?** In the repository's
[Discussions](https://github.com/DiegoPrieto23/candidatai/discussions) or by opening an
[issue](https://github.com/DiegoPrieto23/candidatai/issues) (with the demo data, never yours). If
something does not start, `uv run cai doctor` in the app's `backend` folder checks everything and
tells you what is missing, and the [user guide](GUIDE.md#14-troubleshooting) lists the usual
problems.
