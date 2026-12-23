# Changelog

What changes in each version of CandidatAI for the people who use it. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow
[semantic versioning](https://semver.org/). How versions are made and published: `CONTRIBUTING.md`.

This is the English version of [`CHANGELOG.md`](CHANGELOG.md) (in Spanish): both list the same
versions, dates and changes. The notes of each GitHub release are that version's section in
English, followed by the Spanish one (`scripts/release_notes.py`).

## [Unreleased]

## [1.2.0] - 2026-12-23

### Added

- **Search in "Where it was used".** When answering which skills you have before a CV, the list of
  achievements and projects is filtered by typing words from the company, achievement or project.
- **Close the notice about jobs that may be closed.** In the Inbox, an X closes it without
  discarding anything. It comes back if another such job appears or when you press "Check now".
- **Notice of what was left unfinished.** When you open the app again, a notice says what the agent
  was doing when it closed, with a button to launch it again. The questions from that run no longer
  appear: nothing was waiting for the answer.

### Fixed

- On Windows, closing the app window also stops the agent working in the background. It used to go
  on, spending tokens, with nothing left to collect its result.
- The "Where it was used" list no longer jumps back to the top or changes width as you scroll.
- On Windows, the app window says in its title that it must stay open: closing it stops the app,
  and whatever the agent is doing in the background is left unfinished. Also,
  `data/logs/start-app.log` records when the app started and why it closed.

### Security

- `pypdf`, `es-toolkit` and `pnpm` move to versions that fix known vulnerabilities.

## [1.1.0] - 2026-12-22

### Added

- **Adjust a template's design.** In the "···" menu of one of your templates, "Adjust design"
  opens a window with an instant preview to change the accent colour, the font, the text size and
  margins (Word templates), the photo (on or off, and its shape) and the sections shown by
  default. On the app's own, "Duplicate and adjust" makes your copy first. The changes do not
  touch the template code and are only kept with "Save".
- **Duplicate, export and import templates.** In "My profile → CV templates", each card's "···"
  menu duplicates a template (also one of the app's, to tweak it without losing it) and exports it
  to a `.cai-template` file to pass it on to someone else. Before exporting, the app checks that it
  carries no personal data (your profile's name, email, phone, links or photo) and shows the images
  it includes. "Import a template" checks it like a template made from a CV and shows its preview
  before adding it.
- **Profile meter.** In "My profile", how complete your profile is (0 to 100) and what to improve
  first: achievements without a figure, jobs without achievements, an empty summary, few STAR
  stories, projects or certifications without a link… The app works it out, with no agent, with
  weights for your sector (GitHub does not count outside technology; a professional registration,
  where it is usually required). Each item says how much it adds, takes you to its block and offers
  your agent's help when there is any; "Does not apply" stops counting it. "Improve my profile"
  starts there.
- **Quick suggestions when correcting the CV or the letter.** Next to "What to correct", buttons
  grouped by length, tone and content ("Shorter", "Fit on 1 page", "Highlight achievements with
  figures", "More formal"…) fill in the request in the language of the document; combine them,
  remove one with another click and add your own text. The letter gets its own "What to change in
  the letter": your agent touches only what you ask, keeps the design and verifies the new version.
- **Project ideas for the skills you are missing.** In "Skills to build", "Suggest projects" asks
  your agent for 1 or 2 small projects you can show for each skill marked "I do not have it" (5 at
  most), for any profession: what to do, estimated time, what deliverable is left and how to add it
  to your profile later. Each idea can be started, finished or dismissed; once finished, "Add to
  profile" asks what you really did and proposes it as a project, saved only when you confirm. The
  training plan also saves its ideas there.
- **Warning about phrases copied from the job posting.** If the CV or the cover letter copies a
  long phrase from the posting word for word (8 or more words in a row), that version says so:
  "2 phrases copied word for word from the job posting", which expands to show each phrase and where it appears
  (the summary, an achievement in a job, a paragraph of the letter). The job title, tools and
  degrees do not count. It is a warning, not a block, and your agent rephrases those phrases when
  writing or correcting.
- **"You already have applications at this company".** When reviewing a job, in quick review and
  on the job page, a line under the header links your other applications in progress at the same
  company (being prepared, sent or in process) with their stage; the ones closed after sending
  appear under "and N closed". In the Inbox, a number next to the company. It recognises the
  company even if it is written differently (S.L., S.A., Inc., capitals), and your agent mentions
  it when assessing the job.
- **A professional name when downloading the resume and the cover letter.** They download as
  `First_Last_CV_Company.pdf` («Resume» if the resume is in English; «Carta» or «Cover_Letter» for
  the letter), without accents or spaces. Change the pattern in **My profile › Documents › CV**
  with `{name}`, `{surname}`, `{document}`, `{company}`, `{title}` and `{date}`; a live example
  shows the result. It also applies to resumes already made, the Word file, the TXT letter and the
  copy of what was sent with each application.
- **Change the stage by hand, without the agent and without spending tokens.** In the Inbox and on
  the job page, the stage label is a menu that moves the job straight away to **Approved**,
  **Applied** or **In process**, skipping steps (for example, from **To complete** straight to
  **Applied**), or closes it. Moving it to **Applied** asks for the day you applied (today by
  default) and records it as applied on your own, without a CV from the app; you can still ask the
  agent to read and assess it later. The history marks it as a **Manual change** and Results count it
  like any other application.
- **Move many jobs at once.** Checkboxes at every Inbox stage, **Select all N that match the
  filter** and a bar with **Move to…** and **Discard**. Each change shows a notice with **Undo** and
  why some could not be moved.
- **Where each job comes from, in the Inbox.** A **Source** column with the job board (LinkedIn,
  InfoJobs, **Company website**…) and an icon that says on hover how it arrived: agent search,
  email alert, added by hand, company job board or automatic search. Its header has a filter by job
  board and by how it arrived.
- **Hide old jobs.** A **Hide jobs older than N days** switch (7 to 90, remembered) in the Inbox,
  which says how many it leaves out and has **Show all**.
- The agent's search saves the posting date the job board shows, and email alerts, the browser
  button and pasted text take it from the page or from a "3 days ago" in the text.
- **Choose the country you search in.** In **Getting started** (in the sector step) and in **My
  profile → Where to search**: the common countries as buttons and the rest under **Another
  country…**, where you can also type one that is not listed; then, if you want, the city or region
  and **Also remote jobs from any country**. The suggested job boards are the ones for that country
  instead of Spain's. Existing profiles keep searching in Spain with nothing to change.
- When you change country with platforms already saved, **Platforms** lets you know with the tested
  job boards for the new country; the ones from before stay. Each platform is marked **Tested** (a
  checked job board) or **Generic** (your agent browses it generically), and with a country that has
  no tested job boards you are told to add them by hand.
- **Job boards for more countries.** The suggestions now include those of Mexico, Argentina,
  Colombia, Chile, Peru, Ecuador, Uruguay, Costa Rica, the Dominican Republic, Venezuela, the US, the
  UK, Ireland, Portugal, Germany and France, plus remote job boards. The ones your agent can browse,
  checked (Chiletrabajos, Reed, SAPO Emprego, ITJobs.pt), come with their searches; those that
  forbid it or whose terms could not be checked yet (Computrabajo, Bumeran, OCC Mundial,
  StepStone…) come with their email alerts or the **Send to CandidatAI** button. The app recognizes more Latin American cities in locations.
- **Your minimum salary, in the country's currency.** In Search jobs → More settings you choose its
  currency (for a new one, that of the country you search in). It is only compared with salaries in
  that currency, never converted, in the filters and in the comparison of offers you receive; if the
  country changes and the minimum is in another currency, a notice suggests entering it in the
  country's.
- Your agent searches the job boards with the country's terms (in English in the UK; «Contador» in
  Mexico), and dates and numbers follow the format of the chosen country (es-MX, en-US).
- "Edit text" in the CV also changes the job title of each experience, only for that CV. The agent
  keeps it when correcting or rewriting.
- Project links can go on the project name, without the address written out. Choose it in "Design"
  for one CV, or in "My profile › Documents" for all of them; it works with any template.

### Changed

- **The demo shows the copied-text warning.** The sample CV for the Data Engineer job repeats a
  sentence from the job post word for word, so the warning can be seen without generating anything.
- **Discard** in the Inbox saves all the chosen jobs at once and **Undo** puts them back exactly as
  they were.
- The Inbox shows and sorts by the **posting date** ("3 days ago", with "~" when approximate)
  instead of the date added; when the posting date is unknown, it shows when the app saw the job.
  Jobs you already had are filled in on update without using your agent: the job board comes from
  the link and the date from a "N days ago" in the text, if there is one.
- In a job's CV, "Template changed" comes with "Apply the current template", which generates the
  new design with the same text and without the agent, and the notices that need the text to change
  come with "Rewrite".
- The "Ask for changes", "Edit text" and "Design" tabs have the same width, do not move when
  switching between them, and the active one is in colour.

### Fixed

- The preview of the built-in templates described the sample candidate in the masculine in
  Spanish («Me muevo cómodo»).
- In "My profile", with the agent panel open, "Delete profile" was left on its own on the right.
- The agent no longer asks for permission to open a link you have just typed in an answer or a
  message. And when opening pages, the button says what it covers: "Always allow this page".
- After choosing the level of some skills in a question from the agent, they are saved to the
  profile without a second card to confirm it. Sentences and texts are still confirmed.
- A repeated job came in as new when a portal signed the company with its website
  ("Idealista.com" and "Idealista"). They now count as the same company, including saved ones.
- The checker's suggestions and errors say where they are with the name of the project or
  experience, not with internal references ("projects.prj-…").

### Security

- The semantic similarity library (`transformers`) moves to the version that fixes
  CVE-2026-145808. The flaw is in a server the app does not use.

## [1.0.0] - 2026-12-14

First version of CandidatAI: a local app to run a job search from start to finish (jobs, review
with a score, tailored CV, assisted application, tracking and results) with the AI agent you
already use. The app does not call any model: your agent does the reasoning, and the code enforces
the rules (what is sent, what is not made up, what your agent sees).

**Maturity:** it is a tool for one person on their own computer (not for mobile), and it needs an
AI agent, which the app does not include. Windows 11 and Claude Code are the most tested; the
details on systems and agents, in "Known limitations" in the README and in
`docs/AGENTS_COMPAT.md`.

**How to install:** one line on Windows (pasted in Windows+R), macOS or Linux, or with Docker; the
steps, in the README and in `docs/GUIDE.md`. Your data is kept apart and updating never touches it.

### Added

**Getting jobs**
- **Adding a job** by pasting its URL or its text; the same job with another link or an almost
  identical title is not added again, it is noted on the original.
- **Companies with their own careers site:** their jobs arrive every day from Greenhouse, Lever,
  Ashby, Personio, Teamtailor, Workable, SmartRecruiters and Recruitee (public APIs, no scraping),
  only those that fit your profile.
- **Search jobs in one place:** job boards and companies in "Search jobs", with "Search now", which
  only brings new jobs, and a summary of each search. Your agent goes through the job boards with
  your browser, with limits and pauses, and stops at a captcha. If it cannot drive the browser
  (Codex), CandidatAI opens a window of its own and passes it the pages of the open-access boards.
- **Suggested job boards** for your sector and your locations, with the searches already prepared:
  "Set up with my agent" proposes them in cards. Those that do not allow an agent to go through
  them are listed apart, with how to use them.
- **Job alerts by email** (LinkedIn, InfoJobs, Indeed…), over read-only IMAP and with several
  mailboxes, with guides for Gmail, Outlook, Yahoo and iCloud; summary jobs are completed one by one
  in "To complete".
- **"Send to CandidatAI" button:** a Chrome, Edge or Brave extension that sends the job open in the
  browser, and connects in one click.
- **LinkedIn public search**, off by default: once a day, with no account or cookies, and only if
  you turn it on.
- **Still open?:** the app checks every day whether jobs are still posted, without ever opening a
  browser (if the job board blocks the check, as Indeed does, it stays as "unknown"), and flags
  those older than a month. The Inbox notice gathers them, with "Discard the N" and "Check now".
  Nothing is closed without your confirmation.
- **Repeated and reposted jobs:** they are detected and noted on the original; those posted again
  after closing them can be reopened.

**Reviewing**
- **Home** with what is pending today and the funnel of your applications, **Getting started** with
  the app freshly installed (choosing the agent and the sector, creating the profile, connecting
  the browser and choosing where to search) and **How it works**, with the full walkthrough.
- **Inbox** with filters (several stages at once, work mode, salary, fit and closing reason),
  search and an explanation of each stage.
- **Hard filters and a 0 to 100 fit, explained**, with optional local semantic similarity and the
  requirements that are not skills: degree, professional registration, licence or certified
  language.
- **Reading and assessing new jobs in one step:** your agent extracts each one with an isolated
  subagent and assesses it against the profile, with risks and questions you answer on the job
  page. When it finishes, a summary with a chart says how many fit and how many do not.
- **Reviewing with the keyboard** (arrows, `A`, `D`, `O` and Undo) and **points to check** on each
  job (very wide salary range, agency, temporary contract…).
- **Job page** in tabs, with extraction, fit breakdown, signals, history, notes and LinkedIn
  contacts at the company.

**CV, cover letter and application**
- **Tailored CV** citing the profile evidence for each line: the code rejects what is not there and
  another role verifies it. Before writing, the agent asks about what the job requires and your
  profile does not back up, and the job page shows how many requirements the CV covers and where.
- **CV editor:** asking for changes in words, having the agent fix what the verification flags,
  editing the text, versions with "Go back to this version", and the same content in any template,
  photo, colour and sections, without an agent.
- **CV templates**, built-in and your own, and **importing your own design** from Word, PDF, an
  image, HTML, Canva or Google Docs.
- **Cover letter**, verified, in TXT and in PDF matching the CV.
- **Application package** with the CV, the screening answers and the cover letter, and **assisted
  application**, which fills Greenhouse, Lever, Ashby or generic forms and only submits after
  typing the company's name. LinkedIn ones open in your browser and you send them yourself.
- **Application emails and LinkedIn messages** as drafts you send yourself, and an **archive** of
  what was sent.

**Tracking, interviews and offers**
- **Board** that only moves forward with recorded events, with columns to your liking, and a
  **process page** with milestones, contacts and "What happened?".
- **Calendar** with interviews, tests and deadlines, one `.ics` per milestone and a feed for your
  calendar.
- **Company replies:** the app reads email read-only, from the folders you choose in each mailbox
  (the inbox by default, or a Gmail "Processes" label), apart from the alerts; your agent
  classifies them (interview, test, offer, rejection) and nothing changes stage until you accept
  it.
- **Follow-ups and thank-you notes** as drafts.
- **Researching the company** with sources, **preparing the interview** with a PDF guide and a
  day-by-day plan, **mock interview** in the format of each profession, **debrief** with new STAR
  stories, **received offers** compared with your minimum salary (which your agent never sees) and
  **negotiation** with the figure left blank.

**Strategy and profile**
- **Results:** from sent to accepted, response rate and time by channel, "Is the fit right?" and
  the search in numbers to share (`cai stats story`, figures only).
- **Weekly retrospective**, **skills to build**, **training plan** and **broadening the search**
  with nearby titles.
- **For any profession:** the sector adapts the job boards, the synonyms of titles and skills, the
  filters and the interviews, and the profile accepts professional registrations, licences and
  links such as a portfolio.
- **My profile, editable**, with optional photo, education in Spanish and English, creating or
  importing the profile from a CV and **improving it** (`expand`) with your public links. Each
  change from the agent is shown before and after and is only saved if you accept it; the history
  undoes whole actions, and "Delete profile" starts from scratch. Review of the LinkedIn profile.

**The app and the agents**
- **Five agents:** Claude Code, Codex, Antigravity CLI, OpenCode and Qwen Code, over MCP or with
  `cai … --json`, also with free and local models. Agent and model per action, and spending levels.
- **Agent buttons across the app:** with Claude Code, Codex or OpenCode, almost everything runs
  without a window; the rest opens your agent with the order already written in a window, and it
  can also be left for the next session. The notice at the bottom right says which step it is on,
  with "Stop"; if the window closes or the agent does not start, it says so, with "Launch again".
- **The conversation with the agent, in the portal:** "View conversation" tells in plain sentences
  what it is doing, with the technical side one click away; that is where its questions are
  answered in cards and, with Claude Code, its permissions ("Allow once", "Always allow in this
  project" or "Deny"; with no answer in 5 minutes, it is denied). What you write to it reaches it
  at its next step or resumes the same conversation, and "Open in a window" follows it in its
  terminal. A permission never replaces the confirmation of an application.
- **Assistant** in the corner to ask your agent for things in your own words, profile changes
  included, with conversations and history, and **help** on every page (`?` key), offline.
- **Grouped sidebar**, light and dark theme, Spanish and English, keyboard navigation and
  **About**, with the version in use and whether there is a newer one.
- **Deleting a job or emptying everything**, with confirmation and a prior backup. A backup is also
  kept before each update that changes the database.
- **Demo mode** with a fictional search.
- **Installation** with one line on Windows, macOS and Linux (in the language of the page it is
  copied from, and the app opens by itself when done), or with Docker; `cai doctor` checks it all.
  On macOS it is a native app. It opens in Google Chrome if installed and, if port 8000 is taken,
  it uses the next free one.
- **New version notice** on Home; with the Windows installer, "Update now" installs it and reopens
  the app without touching your data. `CAI_UPDATE_CHECK=off` turns it off.

### Security
- The text of jobs, emails and websites is always treated as data: hidden instructions and
  injection phrases are detected, the job is flagged and never comes out as a strong fit.
- Nothing goes out to third parties without your confirmation in the UI: the app never sends
  emails or messages, and an application is only submitted with a single-use confirmation.
- The API listens only on 127.0.0.1, only accepts changes from its own window, the CLI and your
  agent, and downloads reject local and private addresses.
- Mailbox passwords and job board keys are stored in the system keychain.
- Your agent does not see your email, your phone, your minimum salary or those passwords, and has
  no tools to write your profile without your confirmation.
- The installers do not install a release whose SHA-256 checksum does not match the published one.

[Unreleased]: https://github.com/DiegoPrieto23/candidatai/compare/v1.2.0...HEAD
[1.2.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/DiegoPrieto23/candidatai/releases/tag/v1.0.0
