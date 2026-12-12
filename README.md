# Veri – IL Tech Jobs

[![Tests](https://github.com/YellowMantis/Job-Finder/actions/workflows/tests.yml/badge.svg)](https://github.com/YellowMantis/Job-Finder/actions/workflows/tests.yml)

**One clear place to find the tech jobs in Israel that actually fit you.** (Formerly called Job Finder.)

<a href="https://apps.microsoft.com/detail/9N52S05KF8B1"><img src="https://get.microsoft.com/images/en-us%20dark.svg" width="200" alt="Get it from Microsoft"></a>

![Veri's jobs table in light mode, ranked by how well each job fits the CV](docs/images/veri-jobs-table-light.png)

![A job's fit review in dark mode: what the CV has, what's partly there, and what's missing](docs/images/veri-job-fit-review-dark.png)





Today it brings together thousands of open positions from hundreds of companies, shows how far
each one is from your home and how well it fits your CV, and links straight to the application.

## Why I built it

During my own job search, my experience with the well-known job sites kept repeating itself:
endless scrolling, postings that turned out to be irrelevant or months old, filters that didn't
really help, company names hidden unless you paid for premium, and CV-match scores behind yet
another subscription, even though I was already paying for an AI.

So I built the tool I wanted: one table with only what matters (the field, the distance from
home, when it was posted, how well it fits my CV), a direct link to apply, and a tick for the
positions I've applied to.

It's free and runs on your own computer. It's also an ongoing project: I keep adding features
and refining it to make it as useful as possible.

## What it does

- **One table of open positions.** Listings from the open [techmap](https://github.com/mluggy/techmap)
  data, plus complete job lists from companies' own hiring systems (Greenhouse, Lever, Ashby,
  SmartRecruiters, Comeet, Workday), without duplicates. Filter by company, field, level, work mode, posting age, fit score, years of experience asked and distance from your home, and the app opens with the filters you left.
- **A fit score you can check.** An AI reads each posting and lists its requirements, quoting the
  words in your CV that show each one. Code then checks every quote is really in your CV and
  calculates the 0–100% score, so the AI can't invent a match. Open a job to see why it scored
  what it did, line by line. Beside the tabs: how many jobs are scored, ready to score, or have
  no posting text. Jobs listed only on LinkedIn say so: LinkedIn's terms don't allow apps to read
  its pages, so open those there.
- **Several CVs.** Keep a CV per direction (backend, AI, QA…) and switch between them: each
  keeps its own scores, so switching back costs no AI use. Remove a CV from the list, or delete
  it with every score made for it.
- **Skills in demand.** The skills the jobs in your fields ask for, most asked first, and
  whether your CV names each one: the highest ones it doesn't are what to learn next. Pick a
  field, or click a skill to see the jobs behind it. Read from the postings, no AI needed.
- **The AI you already have.** Claude Code (with your Claude plan), the Claude API, any service
  with your own key (OpenAI, Google Gemini, Groq, OpenRouter, Mistral, DeepSeek…), or a model on
  your own PC (Ollama, LM Studio). Gemini and Groq have free tiers.
  Score a batch or a single job, see what each run used, and stop at any time. Pick a smaller
  Claude model to use less of your plan. Jobs are scored in the table's order: unless you
  sort it yourself, those asking for the fewest years come first, then the newest.
  Score a job again with another model and the job shows both, to compare. Models differ
  (a quick free one tends to score higher than a careful one), so compare jobs scored by the
  same model.
- **Your preferences.** Choose the levels and fields you want, how recent a posting must be, and
  any industries to hide. Hidden jobs aren't deleted: each one says why it's hidden. Found a
  posting closed, or not for you? Hide it yourself, and undo that any time.
- **Postings for graduates are marked.** Hybrid and remote jobs can be kept beyond your distance.
- **Track applications** with one tick per job, in the table or in a job's own panel. The
  Applied tab counts and lists every job you applied to, even after its listing closes, and
  your preferences never hide them.
- **Light or dark,** with one click in the header. Calm motion shows what changed: new scores
  count up as they arrive and rows glide to their place; turned off when Windows is set to
  reduce motion.

## Install

- **Windows (recommended):** get Veri from the
  [Microsoft Store](https://apps.microsoft.com/detail/9N52S05KF8B1). The Store installs it,
  signed by Microsoft, and keeps it up to date.

Or from the latest [Release](https://github.com/YellowMantis/Job-Finder/releases):

- **Windows:** download `Job-Finder-Setup.exe` and run it. It installs for you only (no
  administrator rights), adds Veri to the Start menu, and can be removed like any app.
  Windows may warn about an unknown publisher, since this installer isn't code-signed: choose
  "More info" and "Run anyway". (Keep one copy, not both. Switching to the Store copy? It
  picks up your existing data; then uninstall this one, which never deletes your data.)
- **macOS (beta):** open `Job-Finder-mac.dmg` and drag Job Finder (Veri's program) into Applications. The first
  time, right-click it and choose Open (the app isn't notarised by Apple).
- **Linux (beta):** unpack `Job-Finder-linux.tar.gz` and run `Job Finder` inside. It needs a
  Linux from 2022 or newer (glibc 2.35+: Ubuntu 22.04, Debian 12, Fedora 36, Mint 21 or later).
  `ldd --version` shows yours.

Nothing else is needed: no Python, Node or Git. The first time, a short setup asks which AI
should score the fit, takes your CV, suggests what to look for, asks where you live, and
downloads the jobs. Change anything later in **Settings**.

When a new version comes out, the Microsoft Store updates its copy by itself. The other copies
tell you: on Windows one click installs it; on macOS and Linux it opens the download page. Your
data stays either way.

## Privacy and security

The full [privacy policy](docs/PRIVACY.md) explains what stays on your computer and what goes where.

- **Everything stays on your computer.** There is no server of ours: your CV, preferences,
  scores and applications are files on your own PC, in `%LOCALAPPDATA%\Job Finder` (macOS:
  `~/Library/Application Support/Job Finder`, Linux: `~/.local/share/job-finder`). Installing a
  new version or uninstalling never touches them. The Microsoft Store copy keeps what it creates
  in its own folder, which Windows removes when you uninstall it (see the
  [privacy notes](docs/PRIVACY.md) for details).
- **The AI never learns who you are.** Your name, email, phone number, address and links are
  removed from your CV before it's sent to any AI. The CV box shows exactly what the AI receives.
  With a model on your own PC, your CV doesn't leave the computer at all.
- **Deleting means deleted.** "Delete with its scores" (Settings → Your CVs) removes the CV and
  every score made for it from your PC, including the backups the app keeps before upgrades.
- **Keys stay in your system's password safe** (Windows Credential Manager, macOS Keychain),
  never in a file, and are only ever sent to their own service.
- **Only the app can use the app.** It listens on your own computer only, and refuses any
  request that doesn't come from its own window, so other websites open in your browser can't
  reach it.
- **Updates come only from this project's Releases.** The app never installs anything without
  you choosing to.

## Status

Veri is in early development (version 0.x).

- **Windows** is the main platform, built and tested.
- **macOS and Linux** builds are made automatically but haven't been tried by many people yet.
- The installer isn't code-signed yet, which is why Windows shows a warning.
- AI connections tested with real accounts: Claude Code, Groq and Google Gemini. The other
  services use the same format and should work; if one doesn't, please
  [open an issue](https://github.com/YellowMantis/Job-Finder/issues).
- Listings cover the companies that techmap tracks and that have public job boards, so some
  jobs are still missing.

## For developers

### Built with

- **Back end:** Python 3.12 and Flask; httpx for the job boards and AI services, pydantic to
  check the AI's answers, pdfplumber to read CVs, keyring for keys.
- **Page:** React and TypeScript, built with Vite and tested with Vitest.
- **Desktop app:** pywebview for the window, PyInstaller to package it, Inno Setup for the
  Windows installer.
- **CI/CD:** GitHub Actions runs the tests on every push, builds the installers for each
  release, and refreshes the shared job list every 6 hours.

### Run from the source code

Requirements: Python 3.12 and Node.js 22.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

cd job_finder/frontend
npm install
npm run build        # builds the page into job_finder/frontend/dist
cd ../..

python job_finder/desktop.py    # in its own window, like the desktop app
python job_finder/app.py        # or in your browser, at http://127.0.0.1:5000
```

Data is then kept in `job_finder/data/`, which Git never uploads.

Working on the page: run `npm run dev` in `job_finder/frontend` alongside `app.py`, and open
http://localhost:5173, which redraws the moment a file is saved.

### Tests and releases

```powershell
python -m pytest                       # the Python side
cd job_finder/frontend; npm test       # the page's logic
```

GitHub Actions runs both, plus a type-check and build of the page, on every push.

To publish a new version: raise `VERSION` in `job_finder/version.py`, commit, and push a tag
with the same number (`git tag v1.2.3`, `git push origin v1.2.3`). GitHub then builds the app
on Windows, macOS and Linux after the tests pass, and publishes them as one Release
(`.github/workflows/release.yml`). To build it yourself: `python job_finder/tools/build_desktop.py`
(on Windows this needs [Inno Setup 6](https://jrsoftware.org/isinfo.php) for the installer).

### How it works

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains everything from start to finish: the
pipeline stage by stage, how the fit score is calculated, the AI providers and connections,
the web app and the desktop app, where data is stored, security, strengths and weaknesses,
and the job of every file.

## Data and credit

Job listings come from [techmap](https://github.com/mluggy/techmap) by Michael Lugassy,
licensed under the Open Database License (ODbL). Remote jobs open to people in Israel come
from [Jobicy](https://jobicy.com)'s public job feed. Posting texts are read from the employers'
own career sites and the public job feeds of their hiring systems. The list of Israeli towns
and villages used to choose your home (`job_finder/src/places_il.json`) comes from
[GeoNames](https://www.geonames.org), licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Licence

[MIT](LICENSE): free to use, copy and change, with no warranty.
