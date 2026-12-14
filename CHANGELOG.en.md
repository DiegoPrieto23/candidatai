# Changelog

What changes in each version of CandidatAI for the people who use it. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow
[semantic versioning](https://semver.org/). How versions are made and published: `CONTRIBUTING.md`.

This is the English version of [`CHANGELOG.md`](CHANGELOG.md) (in Spanish): both list the same
versions, dates and changes. The notes of each GitHub release are that version's section in
English, followed by the Spanish one (`scripts/release_notes.py`).

## [Unreleased]

## [1.13.3] - 2026-12-14

### Changed

- “How to connect it” and “How to fix it” say in which window to connect the browser extension by
  hand, and leave it for last, only in case your agent does not detect it.

## [1.13.2] - 2026-12-14

### Fixed

- The agent panel and notice show the title of every task. For 16 of them, such as “Set up with my
  agent”, an internal code appeared.
- Stopping a task closes the questions it had left open.
- A queued task says it may also be waiting for the previous one to finish.

## [1.13.1] - 2026-12-14

### Fixed

- “Set up with my agent” asks only once which job boards to search, you can pick several, and it
  prepares all of them. Before, it asked again and the first click kept only one.

## [1.13.0] - 2026-12-14

### Added

- When the first steps are complete, a notice says you can start searching and takes you to “Search jobs”.

### Changed

- “View conversation” minimizes the agent notice when it opens the side panel.
- In the conversation, what the agent corrects and repeats no longer shows as “Failed”, and the note
  about permissions only shows while it works.

### Fixed

- With Codex, creating the profile could be marked as finished halfway if you took a while to review a
  proposal. It now waits for the answer, and if an agent ends without waiting, the app says so.
- The agent gets the fields of each profile section, so its proposals are right sooner.

## [1.12.0] - 2026-12-14

### Added

- Search the job boards with Codex and with any agent that does not control the browser: CandidatAI
  opens a window of its own, reads the pages and passes them to your agent. No extensions. Only job
  boards with free access; it respects their robots.txt and stops at a captcha or a block.

### Fixed

- With Codex, "Create the profile from a CV" saved only the headline and the summary. Without a
  window, Codex could not read the full instructions for each task; now it always receives them.
- The searches suggested for Infoempleo did not filter by role or location. Fix the ones you already
  saved in "Where to search" or with "Set up with your agent".

## [1.11.0] - 2026-12-14

### Added

- "Getting started" begins with choosing your AI agent from the ones installed (Claude Code, Codex,
  Antigravity…), with what changes from one to another, without going to "Agent" first.

### Changed

- In "Getting started", choosing where to search is just setting it up with your agent (or adding a
  job board by hand): your agent recommends job boards for the sector you chose before. The list of
  suggested job boards is still in "Where to search".

## [1.10.0] - 2026-12-14

### Added

- "Getting started" has one more step, "Connect your agent to the browser", needed to search the job
  boards. With Claude Code it explains how to install and connect the Claude in Chrome extension; with
  other agents, it says it has not been checked and how else jobs arrive. The same notice shows in
  "Search jobs" until a search brings jobs or you confirm it. Before, it was only explained once a
  search had already failed.

## [1.9.2] - 2026-12-14

### Changed

- "Assisted application" with a LinkedIn job works like the other job boards: the job opens in your
  usual browser, where you are already signed in, and not in CandidatAI's, which asked you to sign in
  again. If it takes you to the company's website, paste the address of the form and CandidatAI fills
  it in. "Open and prepare" and "Reopen the job" are gone.
- "Open browser" only shows when CandidatAI is going to fill in a company's website; it was not needed
  on LinkedIn and the job boards.

### Fixed

- "Open browser" no longer moves when you click it, and "Prepare again" looks like a button.

## [1.9.1] - 2026-12-13

### Fixed

- When your agent cannot search because it cannot reach the browser, the notice gives the most common
  cause (the Claude in Chrome extension is missing or not connected), with its link, and "How to fix
  it" opens the steps to install it, connect it and search again. It used to point to a section,
  "Before you start", that no longer exists. It is also in the help.
- The app and the getting started guide say that in Opera the agent search may fail even if the
  extension installs: Google Chrome is recommended to search the job boards.

## [1.9.0] - 2026-12-13

### Changed

- "Assess new jobs" reads and assesses only the jobs in "To read". Before, it also assessed again the
  ones in "To review" with no assessment or an outdated one. Those now have their own button in
  "To review": "Assess the missing ones". The notice counts finished jobs; it used to count two steps
  per job (reading it and assessing it).
- In proposed profile changes, each change you accept or discard folds into one line, with "Change"
  in case you need to go back to it, and answering the last one saves them. The button at the bottom
  accepts all the remaining ones at once, and a proposal already decided is shown folded.
- The guide to install the browser button has one step fewer: the folder path is already there to copy
  where it is needed, without opening the folder first.
- On a job's page, "Assisted application" now sits right below the CV.
- In the sidebar, hovering over a page or "New job" shows what it is for.
- In "New job", "the browser button" links to the page where it is installed.

### Fixed

- The "Enviar a CandidatAI" button finds the description on LinkedIn by itself: if "About the job" has
  not loaded yet, it scrolls down to it, waits a few seconds and leaves the page where it was. Before,
  it asked you to select the text with the mouse. To get it, reload (⟳) the extension on the browser's
  extensions page.
- Buttons that open a folder now bring it in front of the browser on Windows; it used to open behind.
- The cursor changes to a hand when hovering over buttons.
- In proposed profile changes, "Accept" did not seem to do anything: every change was already
  accepted from the start.
- If installing the meaning-based comparison is cut short (for example, by an app update), it repairs
  itself the next time CandidatAI opens and the fit of the affected jobs is calculated again. Before,
  it was taken as installed and those jobs were left without it.
- Opening "Instructions for this CV" no longer shows the title twice.
- In "Covers N of M job requirements", the status of each requirement always shows on the right; with
  long ones it dropped to the next line.

## [1.8.0] - 2026-12-11

### Changed

- Level B and basic skills can appear in the CV's skill list like the rest (when the job asks for
  them), without "Knowledge of X" and without an achievement or project to back them. The verifier
  no longer flags it as an error; it still flags a summary or an achievement that presents them as
  experience.
- The installer shows a spinner with what it is doing and the seconds it has taken ("Unpacking the
  app", "Installing Python and the app's libraries", "Downloading Chromium"…) in steps 3 and 4,
  which used to sit silent for a while.

## [1.7.0] - 2026-12-11

### Changed

- CV verification now separates what must be fixed from what need not be. At the top, in red, only
  the errors that stop it from being sent ("2 errors to fix before sending this CV"), with a "Fix
  with your agent" button that passes exactly those errors on. Judgement suggestions and
  notes about the "covers X of Y" count (which do not change the CV) appear separately, folded.
- Verifier problems (for the CV and the cover letter) are written in plain words: no internal
  references such as "policy §1.2", field names or profile ids.
- A language requirement in a job ("English C1") counts as covered when your profile has that
  language: before there was no way to say so and it showed as "No evidence in the profile" even
  when it was there. And if an existing CV leaves it out of the count, the page says "Your profile
  backs it, but the CV does not count it as covered", not that your profile lacks it.
- The verifier's notes on the requirement count are now called "notes about the requirement
  list", explain what they are and come with their own button to fix them with your agent, also
  when the CV has already passed verification.
- The app does not save a CV that lists a basic-level skill like any other (it must say "Knowledge
  of X"), that highlights a level C or basic skill in the subtitle, or whose requirement count
  says something appears in a section where it does not. Your agent fixes it before saving,
  instead of it reaching you as a verifier problem.
- Before saving, your agent sees the requirements your profile backs that the count leaves as a
  gap (a language, a degree), and resolves them. If an error remains after two rounds, it says so
  plainly and warns that the CV should not be sent as it is.

### Fixed

- Deleting an Assistant conversation or removing an "always allow" from your agent's permissions
  always failed with "La petición tiene que ser JSON y venir de la UI". It now works.
- The demo's sample CV listed dbt and Docker (basic knowledge) as experience skills. They now read
  "Knowledge of dbt" and "Knowledge of Docker".
- In the demo, on macOS and Linux without LibreOffice, the sample CV for the Data Engineer job
  took two pages and the job never reached "CV ready". It now fits on one page.

## [1.6.0] - 2026-12-10

### Added

- The sector of the job search (technology and data, health and psychology, architecture and
  engineering, education, administration and legal, sales and marketing, design, industry and
  trades, hospitality and customer service, or other). It is chosen with cards in “Getting started”,
  before the profile is created, or in “My profile”, and the agent suggests it when it creates the
  profile from the CV. Without a sector, everything works as before.
- With a sector, “More settings” in “Search jobs” shows only what applies: “Exclude consultancies
  that place their staff with a client” appears in technology, engineering and administration (if it
  was on in another sector, it still applies and can be turned off), and there are suggested words
  that discard a job. The example in the job title field also follows the sector.
- “Other links” in “My profile”: portfolio, website, Behance, Dribbble, Google Scholar, ORCID,
  Kaggle, your professional body profile or other. They go in the CV contact details, as links,
  unless “On the CV” is unticked.
- Certifications can also be a professional registration or a licence or permit, with its number
  (shown on the CV next to the issuer, e.g. “COAG · No. 4567”) and, for a registration, the country.
  With any of them, the CV section is called “Licences and certifications”.
- When adding a skill, the usual categories of the sector are suggested.
- The agent reads from each job the requirements that are not skills: degree, professional
  registration or authorisation, licence and language certificate, required or preferred. They show
  on the job page and in the fit breakdown (“Required credentials”), with what the profile has and
  what it lacks, and they count in the fit (“Requirements”).
- “More settings” in “Search jobs” can discard jobs that require a professional registration or a
  licence that is not in the profile. It is optional and shows in every sector except technology.
- Job title and skill synonyms for each sector (health psychologist, site manager, teacher,
  accountant, cook, forklift operator…; AutoCAD, cognitive behavioural therapy, HACCP, SAP…). The
  ones of the profile's sector are used; without a sector, the technology ones, as before.
- Job boards suggested for the sector, in “Getting started” and in “Where to search → Job boards”
  while there are none: general ones (Infoempleo, Trabajos.com, Talent.com) and those of the sector
  (PortalesMedicos, Colejobs, Edutalent, Turijobs, Hosteleo, Manfred…), in Spain and in the
  countries of the profile locations. “Add” opens “Add job board” already filled in with searches
  for the roles and locations in the profile. Those that do not allow an agent to browse them
  (InfoJobs, Indeed, LinkedIn, Tecnoempleo, Domestika…) are listed apart, with how to use them:
  email alerts, the “Send to CandidatAI” button or their API. “Set up with my agent” starts from
  the same suggestions.

### Changed

- The levels are now called “Internship”, “Junior”, “Mid-level”, “Senior” and “Lead or manager”.
  Choosing them is optional: with none, a job's level does not discard it.
- “How are my applications going?”, on Home and in Results, has a new drawing: a centred flow that
  narrows step by step, with the conversion above each band, what stopped at each step leaving from
  underneath (what is still open, striped) and an axis with each step's name and figure. A sentence
  on top sums up what was sent, what got a reply and the interviews. “Show the numbers” is now “View
  as a table”.
- The company research is now called a “company brief” in the English app and guides, and the
  interview prep file a “prep guide”.
- The README and the project website have a new structure and look.
- Wording that only fitted technology now fits any profession: “Test or exercise” instead of
  “Technical test”, the “Technical or practical” interview, the “Missing what they ask for” discard
  reason, and “How they work” and “Tools and technologies” in a company brief. Skill levels are
  described as “expert”, “fluent at work”, “known” and “basic”.
- The GitHub field in “My profile” only shows for technology, another sector or no sector, or when
  it already has something in it.
- The fit no longer penalises jobs that list few skills: with a single one, or none, how close the
  job title is to the roles in the search counts more (“Role” in the breakdown). A title with the
  role and more words (“Architect for a small practice”) also counts, and words such as “head”,
  “lead” or “trainee” in Spanish titles are read as a level unless they are part of the role in the
  search. Fits are recalculated automatically.
- The agent adapts to the profession in the profile:
  - interview prep guides and mock interviews prepare the round each profession expects (a clinical
    case, a demo lesson, a portfolio review, a sales role-play, a practical test…) and only include
    code for software or data jobs;
  - company research looks at the sources of its sector (services offered, published projects,
    certifications…);
  - “Improve my profile content” reads the portfolio, publications or the professional body's register;
  - the assessment takes into account the registration or licence the job asks for;
  - the CV always includes the degree, registration or licence the job asks for if the profile has
    it, and the coverage matrix can point to “Education” and “Certifications”.
- The help, the guides, the README and the website say the app works for any profession and explain
  the sector, links, professional registrations and licences, credentials in the fit and the
  suggested job boards. The help has three new questions: whether it works outside tech, what the
  sector is for and where to put a registration number, a licence or a portfolio.
- The screenshots, animations and videos in the README, the website and the guides show the current
  interface, with the new funnel. The image shown when the website link is shared is new, in the
  website's style and with an example Data Engineer job, as is the example card on the website.
- In the demo, the example CV for the first job uses the whole page: the candidate (Olivia in
  English, Lucía in Spanish) has a few more achievements, a project and a talk. In the English demo,
  that job comes with its requirements one by one, as in the Spanish one.

### Fixed

- With the app in English, the “Room left on the page” notice on a CV no longer adds an explanation
  in Spanish: the fix suggestion is enough.

## [1.5.0] - 2026-12-08

### Added

- When «Assess new jobs» finishes, a summary appears with a chart and a table: how many jobs fit,
  how many are unsure or a poor fit, how many were left unassessed by the threshold, how many the
  filters closed and how many could not be read. It opens again with «View summary» in the notice or
  the conversation, and each row opens the job inbox with only those jobs.
- In the questions before the CV, a «Yes» asks on the same card for the level (required), the
  category (the app suggests one) and, optionally, the experience or project where it was used.
  Skills marked «I have it» that are not in the profile yet are asked too, for their level.
- The «Questions for you» of a job assessment are answered on the job page with «Answer». The
  answer goes to the Assistant, which proposes the profile change with its card and assesses the
  job again; the answered question moves to «Answered questions» and is not asked again.
- The Assistant changes the profile: for «Add Kafka to my basic skills» it proposes the change with
  the usual card (accept, edit or discard) and asks for whatever is missing, such as a skill's
  level, instead of explaining the steps in «My profile».

### Changed

- Every drop-down in the portal (milestone type, channel, work mode, skill or language level,
  letter design and colour, board columns…) uses the app's own list, styled like the other menus,
  instead of the browser's. Suggestions while typing (skill category, languages, countries, tags)
  also appear in an app list.
- "Add job board" no longer has the "Pick a job board…" drop-down: the name and the searches are
  enough (one address per line, with an example); the app recognises the board and sets its id.
- A job whose open status could not be checked is settled from its page: "Still open" (marked as
  checked by hand, with a note in the history), "It is closed" (discarded as closed) or the X, which
  only closes the notice.
- "My profile → Experience and education": each section takes the full width, also on large
  screens, and skills spread over as many columns as fit. "Add skill" opens a pop-up (name, level
  and category) that saves it when accepted. Skills and Languages no longer show the "This is how
  the profile will change" box: they save like the other blocks, and the change is shown and undone
  in "History".
- "Quick review": moving between jobs is done only with the up and down arrows (no longer J/K).
- **Set up with my agent** (in **Where to search → Job boards**) no longer opens a terminal: the
  conversation happens in the panel and each job board is proposed in a card with its searches,
  saved with **Save** (or you ask for changes or discard it). What still needs a window (**Search
  jobs**, **Handle requests**, **Turn into a template**) opens in front with focus, not minimized
  in the taskbar.
- The agent conversation panel reads at a glance: plain words instead of tool names ("Reading the
  app rules", not "Using get_policies"), each subagent in one line ("Writing the CV", with its
  spinner) that expands, and no failures your agent retries successfully. **Show details** shows
  everything technical. While it works, a spinner at the end of the chat; if you have scrolled up,
  **Go to latest** takes you down and says how many new messages there are.
- The agent conversation panel scrolls down by itself when a new request arrives (a question, a
  permission, a proposed change), even if it had been scrolled up to read something earlier, and
  stays at the bottom while the latest item grows.
- In the agent's questions, «Continue without it» becomes «Skip the question» or «Skip all the
  questions», with an explanation on hover: it skips the whole batch; to skip only part of it, say so
  in the answer.
- When «Assess new jobs» finishes, the notice says «Jobs assessed» with its check mark and, if any
  job has questions, how many: they are answered on each job page.
- The answers before the CV are saved to the profile on their own: a «Yes» goes to the skills with
  its level and a «Somewhat» to the basic skills, in a version that can be undone in the history
  («Answers before the CV»). The CV keeps being written in the same run, without sending you to
  «My profile» or asking for it to be generated again.
- On the job page, under «Application», the CV takes the full width; the package, the assisted
  application and the cover letter go below. While your agent writes or corrects the CV, the page
  says so instead of showing half-done versions and checks: only the final CV appears.
- When launching something that is not shown in the bottom-right notice, the button says where the
  result will appear (e.g. «Generating the English summary: it will appear in its box when it
  finishes.»). In «My profile», «Generate English summary» sits right below its box.
- The mock interview without a window proposes new facts to the profile with the usual card
  (accept, edit or discard) instead of sending you to «My profile».

### Fixed

- When the meaning-based comparison finished installing, the "Installing…" spinner stayed until the
  page was reloaded. It now updates by itself (also with the tab in the background) and shows a
  notice: "Meaning-based comparison installed: fit recalculated".
- «Assess new jobs» no longer asks for permission to use the assessment (`assess-fit`) halfway
  through the run.
- When assessing finishes, the notice no longer says «Your agent needs to know something» with a
  warning triangle when all that is left are the jobs' questions: the assessment has finished.
- When generating a CV, the panel no longer says «Done» while your agent is still working (for
  example, correcting after a check): «Done» and the end of the top notice arrive together.
- A job whose open status cannot be checked (the website prevents it) no longer shows up as a
  problem when generating the CV.

### Security

- `filelock`, which the semantic comparison uses when downloading its model, moves to 4.3.3, which
  fixes several vulnerabilities (CVE-2026-144334 and others).

## [1.4.5] - 2026-12-03

### Changed

- When the agent asks for the level of each skill, it no longer has to be typed: a grid appears with
  one row per skill and the levels (F, C+, C, B) as buttons, with what each one means above. One
  click picks it and another click clears it.
- The agent conversation panel (on the right) gets wider or narrower by dragging its left edge (or
  with the arrow keys), and remembers its width. Double-click the edge: the default one.

## [1.4.4] - 2026-12-03

### Changed

- Creating the profile from a CV, importing information from a CV, improving the profile and
  suggesting STAR stories, when the agent works without a window, now have their notice at the
  bottom right, like generating a CV: the steps, the time elapsed, «Respond» when it asks and «Stop».
- In the agent's questions, a selected option is cleared with another click, and a single option
  (such as «Skip this story») is a checkbox.
- The agent can ask for options to be picked in order of preference (e.g. the roles being sought):
  each one shows its number and the answer reaches it in that order.

## [1.4.3] - 2026-12-03

### Added

- If CandidatAI takes more than 30 seconds to open, the loading screen says what is going on: that
  it is still starting, that it stopped while starting (and where the details are), that the data
  comes from a newer version, that the ports are taken or that its window never got to start it. If
  the app stops while starting, the warning appears straight away, without waiting.

## [1.4.2] - 2026-12-03

### Changed

- The loading screen when opening CandidatAI now shows only the logo, its spinning ring and the
  name, without the Spanish and English texts. If the app does not start, the retry button still
  appears.

### Fixed

- An address that does not exist (e.g. `http://127.0.0.1:8000/test`) opens the portal's "not
  found" page, with a button back to the home page, instead of a bare `{"detail":"Not Found"}`.

### Security

- `lxml-html-clean`, which cleans the HTML of job postings when reading them, moves to 0.4.7, which
  fixes a vulnerability (CVE-2026-141555).

## [1.4.1] - 2026-12-02

### Changed

- The notes of each version on GitHub are in English, with the Spanish ones below under "Notas en
  español". The English changelog is `CHANGELOG.en.md`.
- "Getting started", on Home, explains what the app does and what the agent is in a shorter
  paragraph that uses the full width of the card.
- With no job board set up, "Search jobs" carries in the menu the same dot as "My profile" without a
  profile, and so do its "Where to search" and "Job boards" tabs.

## [1.4.0] - 2026-12-02

### Added

- With the app freshly installed, if Google Chrome is not on the computer and the portal opens in
  Safari, Firefox or another browser outside the Chrome family, Home recommends downloading Chrome,
  with its official link: job search with the agent's browser and the "Send to CandidatAI" button
  work with it. On a Mac, the notice explains that Brave, Opera or Edge also work and that Safari
  lacks those two features. "Not now" dismisses it.

### Changed

- CandidatAI opens in Google Chrome if it is installed, even if the default browser is another one.
  `CAI_OPEN_WITH=default` in `.env` goes back to the default browser.

## [1.3.0] - 2026-12-02

### Changed

- "Import information from a CV" closes as soon as the agent button is pressed, without waiting: a
  notice under the button says the agent is reading the CV. If it cannot be launched, the pop-up
  comes back with the error and with the CV already uploaded.
- The notice at the top "The agent is working in the background" has an X to stop it: it asks for
  confirmation in the notice itself and switches to "Stopping…" until it stops (an Assistant
  request is cancelled with it). If the task is queued, the X removes it from the queue without
  asking.
- When setting up a mailbox, "Server and encryption" appears collapsed, also with a custom server
  (if the server is missing, it says so without expanding). It only expands if testing or saving
  fails on one of those fields.
- In "Skills to build", "I have it" turns light green on hover and "I do not have it", light red,
  in light and dark mode.
- On wide monitors the portal uses the screen, with the same font size: the content grows up to
  about 1600 px and is centred next to the sidebar. "My profile" puts the details next to the
  summaries and the short sections two by two; a job's page, the fit next to the job and the other
  tabs in two columns; the job boards and the companies, two by two; and "Search jobs" and "CV
  templates", with more cards per row. "How it works", "New job" and the browser button stay at a
  comfortable reading width, centred.

### Fixed

- Profile change proposals no longer show JSON in any case (for example, in "Other sections"):
  each value reads in words, bilingual texts appear in the portal's language with the other one
  below, in grey, and sections with items, as a title and a list with dates. The same in the
  profile history.
- On a narrow screen, the "You need an AI agent" notice no longer makes the page scroll sideways.


## [1.2.0] - 2026-12-01

### Added

- "Delete profile" in "My profile", to start from scratch: it removes the profile, the photo and
  their copies, with two warnings and typing the profile's name. It first saves a copy in
  `data/backups/`; uploaded documents, the context and the CVs already generated stay, and the
  database keeps the earlier versions those CVs cite, although they are no longer used.
- "My profile" warns if the profile is the example one (the fictional candidate) and replaces it
  with a new one in one click; if the file was changed by hand and not imported, it imports it with
  "Import it"; and if your own profile still carries data from the example one, it says in which
  sections.
- In the help, a new question on what to do if the profile is the example one or you want to start
  from scratch; the ones on the profile history and on creating the profile, up to date.

### Changed

- The agent's proposals for the profile read without YAML: a summary line ("3 achievements
  rewritten · 2 skills added"), each change with the name of its item ("Experience › Company ·
  Role"), the before and after of each text with the changed words highlighted and skills as tags
  (in green those added, struck through those removed). Each change is accepted, corrected or
  discarded, and "Save the accepted ones" saves only those. The full file stays in "View in
  detail", and the countdown only says "Pending decision · expires in 14 min".
- The "My profile" history shows one entry per action, not one per section: an import from a CV is
  a single row ("Import from CV · today 18:48 · Experience (3 changes) · Skills (4 changes)…"), the
  same as what the agent does in one run or a few saves in a row in "My profile" (less than 5
  minutes apart). Opening it shows the detail by section, and you can go back to how the whole
  profile was ("Restore all") or only one section ("Restore only this section"). Existing versions
  are grouped the same way on update.
- "Undo the last change" undoes the whole last action (for example, a whole import from a CV), and
  saved copies count actions, not sections, so an import no longer uses up the limit.
- The "Send to CandidatAI" extension (version 0.4.0) follows the app even if it starts on another
  port: the app tells it where it is when it opens. It needs to be reloaded once in
  `chrome://extensions`.
- `cai profile init` no longer copies the example candidate without being asked: it needs
  `--example`. The profile is created in "My profile" (from a CV or by hand) or with the agent.
- The agent no longer asks you to run commands in a terminal: it does what is needed itself or the
  app does it, and if something fails it explains it in words.

### Fixed

- If another program uses port 8000, CandidatAI no longer stops with an error: it starts on the
  next free one (8001, 8002… up to 8009), says so in its window, opens the portal on that port and
  remembers it for next time. If it was already open on any of them, it opens it instead of
  starting another one. With `cai start --port` that port is used or none, as before.
- The "Starting CandidatAI…" page no longer mistakes the app for another program answering on
  8000.
- "Import information from a CV" no longer gets stuck with a profile that was not imported nor
  asks for terminal commands: the app imports the file before the agent reads it. With the example
  profile, it creates a new one from the CV that replaces it, with no trace of the fictional
  candidate.
- When answering a question, a permission or a proposal from the agent, its window closes at once
  with the "Answer sent" notice and the question is no longer shown in the agent panel and in its
  notice, so it is not answered twice. If sending fails, the window opens again with the error.

## [1.1.0] - 2026-11-30

### Added

- "Create my profile from my CV" no longer opens a terminal: the agent works in the portal's panel,
  reads the uploaded CV, asks for what is missing in cards and proposes the profile section by
  section. Each change comes with its before and after and is saved with "Save"; with "Ask for
  changes" you tell it what to correct and it proposes it again, and "Discard" leaves it as it was.
  The same for "Import information from a CV", "Improve with my agent", "Propose stories from my
  experience" and "Add the ones marked 'I have it' to the profile".
- Also without a terminal: the mock interview (each question is answered in a card in the panel
  and the agent comments on the answer there), the interview debrief, the questions before
  accepting, the negotiation, changing the guide, reviewing and broadening the search, the training
  plan, reviewing company replies, follow-ups, messages and "Improve profile". Only job search,
  choosing the job boards and turning a CV into a template still use a window, and their button
  says so before pressing it, with the reason.
- "Handle with no window" on the "Agent" page: each request you left for the next session is
  launched as its own task, with its notice and its panel, and closes by itself when done.
- With Codex, the profile, the mock interview, the debrief, the negotiation, the guide, the search
  and the drafts also run without a window.

### Changed

- Answers to the agent and the messages written to it accept up to 20,000 characters (a contract or
  long notes fit). An answer without options has a bigger field and is sent with Ctrl+Enter
  (⌘+Enter on a Mac).
- The agent's questions are easier to answer from the portal: it can ask several things at once in
  a single card, each option explains what it implies, one can come marked as recommended, some
  accept several answers and you can always write another answer. Everything is sent with a single
  "Send".
- The conversation with the agent in the panel reads as in the terminal: its text with formatting
  (lists, bold, code and tables), each tool with what it uses (e.g. `Read(docs/POLICIES.md)`),
  consecutive finished tools folded into one line and, with the agents that provide it, its task
  list up to date.
- A question from a task without a window no longer says it will be answered "in the terminal": if
  it is not answered, the agent carries on without it.

### Fixed

- "Improve with my agent" on an achievement or a story also works without a window.

## [1.0.3] - 2026-11-30

### Fixed

- On a Mac with Apple silicon (M1 to M5), opening "CandidatAI" no longer asks to install Rosetta.
  The macOS installer builds the app on the Mac itself as a native app (for Apple silicon and for
  Intel) instead of a script. To get it, run the installer again: your data is not touched.

## [1.0.2] - 2026-11-30

### Added

- Before applying changes to the database on update, the app saves a copy in `data/backups/` (the
  last 5).

### Changed

- The sidebar is easier to read: pages use a bigger font, like the CandidatAI logo; "How it
  works", "About", the language and the theme go back to the earlier font, and "Collapse the menu"
  stays one point smaller. With a tall window (from 760 px), the whole bar is 10% bigger and fills
  the height without a gap; in a shorter one it fits as before, without scrolling.

### Fixed

- With data already updated by a newer version, an earlier version of the app no longer closes
  with an error that points to the log: the terminal explains that the data is from a newer
  version, that nothing has been changed and that the latest one must be installed. The installers
  do not put an earlier version on top of that data either.

## [1.0.1] - 2026-11-29

### Added

- When reading a job, the agent also saves its requirements one by one, required and nice to have,
  as the job writes them. That way the ones that are not a skill ("code reviews",
  "observability"…) are saved too. The app matches them against your profile and says which ones
  some achievement, project or skill backs and which ones do not. It is the first step for the
  tailored CV to answer the whole job.
- "Read the job again", in the CV section of an approved job read before this change: it reads it
  again to save its requirements, without moving it from its stage. When generating the CV, the
  agent also suggests it if they are missing.
- Before writing a CV, the agent asks at once, in a portal notice, about everything the job asks
  for that your profile does not back: required skills, also the nice-to-have ones, and
  requirements such as "event streaming" or "observability". Each one is answered "Yes",
  "Somewhat" or "No", and there is room for its doubts about your profile (a skill that does not
  match an achievement, a role). A "No" is marked as "I do not have it" in "Skills to build": it is
  not asked again nor shown in the CV. A "Yes" or a "Somewhat" goes to your profile before writing.
- The tailored CV is saved with its requirements matrix, and the CV section of the job page shows
  it: "Covers 9 of the job's 11 requirements", with the ones that have no evidence in your
  profile, the ones you marked as "I do not have it" and, when expanded, where each one appears in
  the CV.
- The tailored CV makes the most of the page: if the last page is below 90%, the agent expands it
  with content from your profile relevant to the job (achievements it had left out, more detail in
  those already there, one more project, skills), never with filler. If your profile has nothing
  more to give, the CV stays as it is and the job page warns with "Room left on the page". When
  correcting a CV it does not expand: it only does what you ask. The threshold is
  `target_fill_pct` in `layout` of `config/policies.yaml`.
- Education and certifications in "My profile" are written in Spanish and in English (two fields),
  and each CV uses the version in its language: a CV in English no longer comes out with "Grado
  en…". If the version in the CV's language is missing, the available one is used and the CV warns
  with "Not translated" so you add it in your profile; the app never translates. The titles you
  already had keep working as they are. The agent, when creating or improving your profile, asks
  you for the missing version.
- In the portal's help, what "Covers X of Y requirements", "Room left on the page" and "Not
  translated" mean in the CV.

### Changed

- The tailored CV answers the job better: each requirement your profile proves has to appear in the
  CV with the job's term, experience comes before a project that tells the same thing, the role is
  the one in your profile and everything is in the CV's language, also the names of the skill
  groups (the app rejects one with words from the other language). The verifier stops invented
  roles, scope your profile does not state ("end-to-end", "owned") and anything in the other
  language, and warns about the requirements with evidence that are left out.
- The sidebar is somewhat more compact (slightly smaller font and entries): at 100% zoom it fits
  whole without a scroll bar on most screens.
- Reading company replies is easier to turn on. In "Replies", "Connect your email" opens your
  mailbox right there with replies already turned on (or the form for a new one). In the mailbox
  settings it is a switch that explains what it does, and folders are only changed if needed
  ("Change folders"; by default, the inbox). "Edit" on a mailbox is renamed "Set up".
- "Research company" and "Prepare" (interview) run in the background with Claude Code, like
  "Generate CV": without a terminal window, with a notice in the portal and the conversation in
  view. Researching the company searches and opens pages without asking (it does not read your
  profile). Preparing the interview does read it, so it asks you in the portal before opening each
  page, and you also answer its questions there. With Codex and OpenCode they still open in a
  terminal.

## [1.0.0] - 2026-11-28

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
  your browser, with limits and pauses, and stops at a captcha.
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
- **Home** with what is pending today, "Getting started" with the app freshly installed and **How
  it works**, with the full walkthrough.
- **Inbox** with filters (several stages at once, work mode, salary, fit and closing reason),
  search and an explanation of each stage.
- **Hard filters and a 0 to 100 fit, explained**, with optional local semantic similarity.
- **Reading and assessing new jobs in one step:** your agent extracts each one with an isolated
  subagent and assesses it against the profile, with risks and questions.
- **Reviewing with the keyboard** (`J`/`K`, `A`, `D`, `O` and Undo) and **points to check** on each
  job (very wide salary range, agency, temporary contract…).
- **Job page** in tabs, with extraction, fit breakdown, signals, history, notes and LinkedIn
  contacts at the company.

**CV, cover letter and application**
- **Tailored CV** citing the profile evidence for each line: the code rejects what is not there and
  another role verifies it.
- **CV editor:** asking for changes in words, editing the text, versions with "Go back to this
  version", and the same content in any template, photo, colour and sections, without an agent.
- **CV templates**, built-in and your own, and **importing your own design** from Word, PDF, an
  image, HTML, Canva or Google Docs.
- **Cover letter**, verified, in TXT and in PDF matching the CV.
- **Application package** with the CV, the screening answers and the cover letter, and **assisted
  application**, which fills Greenhouse, Lever, Ashby or generic forms and only submits after
  typing the company's name.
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
  day-by-day plan, **mock interview**, **debrief** with new STAR stories, **received offers**
  compared with your minimum salary (which your agent never sees) and **negotiation** with the
  figure left blank.

**Strategy and profile**
- **Results:** from sent to accepted, response rate and time by channel, "Is the fit right?" and
  the search in numbers to share (`cai stats story`, figures only).
- **Weekly retrospective**, **skills to build**, **training plan** and **broadening the search**
  with nearby titles.
- **My profile, editable**, with version history, optional photo, summary in English, creating or
  importing the profile from a CV and **improving it** (`expand`) with your public links, always
  with your confirmation. Review of the LinkedIn profile.

**The app and the agents**
- **Five agents:** Claude Code, Codex, Antigravity CLI, OpenCode and Qwen Code, over MCP or with
  `cai … --json`, also with free and local models. Agent and model per action, and spending levels.
- **Agent buttons across the app:** with Claude Code, Codex or OpenCode, what does not need to ask
  runs without a window; the rest opens your agent with the order already written in a window (on
  Windows, minimised in the taskbar, behind the browser or in Windows Terminal, as you choose), and
  it can also be left for the next session. The notice at the bottom right says which step it is
  on, with "Stop"; if the window closes or the agent does not start, it says so, with "Launch
  again".
- **The conversation with the agent, in the portal:** "View conversation" shows each tool it uses
  and what it writes; that is where its questions are answered and, with Claude Code, its
  permissions ("Allow once", "Always allow in this project" or "Deny"; with no answer in 5 minutes,
  it is denied). What you write to it reaches it at its next step or resumes the same conversation,
  and "Open in a window" follows it in its terminal. A permission never replaces the confirmation
  of an application.
- **Assistant** in the corner to ask your agent for things in your own words, with conversations
  and history, and **help** on every page (`?` key), offline.
- **Grouped sidebar**, light and dark theme, Spanish and English, keyboard navigation and
  **About**, with the version in use and whether there is a newer one.
- **Deleting a job or emptying everything**, with confirmation and a prior backup.
- **Demo mode** with a fictional search.
- **Installation** with one line on Windows, macOS and Linux (in the language of the page it is
  copied from, and the app opens by itself when done), or with Docker; `cai doctor` checks it all.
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

[Unreleased]: https://github.com/DiegoPrieto23/candidatai/compare/v1.13.3...HEAD
[1.13.3]: https://github.com/DiegoPrieto23/candidatai/compare/v1.13.2...v1.13.3
[1.13.2]: https://github.com/DiegoPrieto23/candidatai/compare/v1.13.1...v1.13.2
[1.13.1]: https://github.com/DiegoPrieto23/candidatai/compare/v1.13.0...v1.13.1
[1.13.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.12.0...v1.13.0
[1.12.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.11.0...v1.12.0
[1.11.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.10.0...v1.11.0
[1.10.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.9.2...v1.10.0
[1.9.2]: https://github.com/DiegoPrieto23/candidatai/compare/v1.9.1...v1.9.2
[1.9.1]: https://github.com/DiegoPrieto23/candidatai/compare/v1.9.0...v1.9.1
[1.9.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.8.0...v1.9.0
[1.8.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.4.5...v1.5.0
[1.4.5]: https://github.com/DiegoPrieto23/candidatai/compare/v1.4.4...v1.4.5
[1.4.4]: https://github.com/DiegoPrieto23/candidatai/compare/v1.4.3...v1.4.4
[1.4.3]: https://github.com/DiegoPrieto23/candidatai/compare/v1.4.2...v1.4.3
[1.4.2]: https://github.com/DiegoPrieto23/candidatai/compare/v1.4.1...v1.4.2
[1.4.1]: https://github.com/DiegoPrieto23/candidatai/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/DiegoPrieto23/candidatai/compare/v1.0.3...v1.1.0
[1.0.3]: https://github.com/DiegoPrieto23/candidatai/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/DiegoPrieto23/candidatai/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/DiegoPrieto23/candidatai/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/DiegoPrieto23/candidatai/releases/tag/v1.0.0
