"""The whole job finder as functions the web app can call.

update_jobs()        download -> label -> fetch posting texts, and save the results
jobs_for_display()   combine the saved results into the rows the table shows,
                     marking the ones your preferences hide
"""

import json
import re
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import date

from applied import APPLIED_PATH
from career_sites import Unreachable, _normalise, comeet_id, fetch_posting
from companies import company_points, load_companies, locate_cities, nearest_km, place_points
from download import download_data
from hidden_by_you import HIDDEN_BY_YOU_PATH
from job_boards import (FEED_KEYS, ashby_jobs, greenhouse_jobs, job_key, lever_jobs,
                        merge_board_jobs, smartrecruiters_jobs)
from jobs import job_type, label_listings, load_listings, web_link, with_own_field
import hidden_by_you
import new_jobs
import snapshot
from preferences import hidden_reason, load_preferences
from remote_jobs import jobicy_pairs
from years import years_asked
from settings import DATA_DIR, RETRY_MISSING_POSTINGS_AFTER_DAYS, SITES_AT_ONCE, TECHMAP_DIR
from saving import save_json

JOBS_PATH = DATA_DIR / "jobs.json"
OLD_EXCLUDED_PATH = DATA_DIR / "excluded.json"  # no longer made; removed if found
POSTINGS_PATH = DATA_DIR / "postings.json"
FITS_PATH = DATA_DIR / "fits.json"
MISSING_PATH = DATA_DIR / "missing_postings.json"  # {job link: date it wasn't found}
BOARDS_PATH = DATA_DIR / "company_boards.json"  # {company: its job board ids (snapshot.BOARD_KEYS)}


def read_json(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def write_json(path, data):
    """Save all or nothing (see saving.py)."""
    save_json(path, data)


def in_parallel(work, items, progress):
    """Run work(item) for every item, on up to SITES_AT_ONCE items at the same
    time, and yield the results in the items' order, each as soon as it (and
    those before it) are done. progress["done"] counts finished items."""
    lock = threading.Lock()

    def counted(item):
        result = work(item)
        with lock:
            progress["done"] += 1
        return result

    with ThreadPoolExecutor(max_workers=SITES_AT_ONCE) as pool:
        yield from pool.map(counted, items)


def due_for_fetch(url, missing, today):
    """False if the posting was looked for recently and not found."""
    if url not in missing:
        return True
    return (today - date.fromisoformat(missing[url])).days >= RETRY_MISSING_POSTINGS_AFTER_DAYS


def _read_boards(company, offices, only_titles=None):
    """A company's complete job lists from the job feeds it has (job_boards.py):
    (listing, posting) pairs. only_titles: simplified titles to read descriptions
    for, on feeds that need a request per job (SmartRecruiters); None for all."""
    pairs = []
    if company.get("greenhouseId"):
        pairs += greenhouse_jobs(company, offices)
    if company.get("leverId"):
        pairs += lever_jobs(company, offices)
    if company.get("ashbyId"):
        pairs += ashby_jobs(company, offices)
    if company.get("smartrecruitersId"):
        pairs += smartrecruiters_jobs(company, offices, only_titles)
    return pairs


def _has_feed(company):
    return any(company.get(key) for key in FEED_KEYS)


def collect_listings(progress):
    """The part of an update that is the same for everyone: every job listing,
    labelled, with its position. Used by the full update below, and by the
    shared snapshot (snapshot.py), which runs it once for all users.

    Returns (jobs, board_postings, companies): board_postings are the texts the
    job boards sent along, by job link."""
    progress["stage"] = "Downloading listings"
    download_data()

    progress["stage"] = "Reading companies"
    companies = load_companies()
    city_locations = locate_cities(companies)
    # The whole country, all categories. Listings in unknown cities are kept
    # too (with no position), so the distance filter decides what you see.
    listings = load_listings(city_locations, only_known_cities=False)

    # Job boards (Greenhouse, Lever, Ashby, SmartRecruiters) publish each
    # company's complete job list with full descriptions. New jobs join the
    # listings; jobs we already had just receive their description.
    board_companies = [company for company in companies if _has_feed(company)]
    progress.update(stage="Reading job boards", done=0,
                    total=len(board_companies))
    board_pairs = [pair for pairs in in_parallel(
        lambda company: _read_boards(company, company_points(company, city_locations)),
        board_companies, progress) for pair in pairs]
    new_listings, board_postings = merge_board_jobs(listings, board_pairs)

    # Remote jobs open to people in Israel (remote_jobs.py), with their texts.
    progress.update(stage="Reading remote jobs", done=0, total=0)
    remote = only_new(listings + new_listings, jobicy_pairs(), board_postings)

    # Every job is kept, labelled with its level and industries; your
    # preferences decide later what the table hides.
    progress.update(stage="Labelling jobs", done=0, total=0)
    jobs = label_listings(listings + new_listings + remote, companies,
                          read_json(TECHMAP_DIR / "categories.json", {}))
    return jobs, board_postings, companies


def only_new(listings, pairs, postings):
    """The listings among (listing, posting) pairs that aren't already in
    listings (same company and title) nor earlier in pairs: a job the app
    already has from the company's own board isn't shown twice. Their
    postings are added to postings, by job link."""
    known = {job_key(listing["company"], listing["title"]) for listing in listings}
    new = []
    for listing, posting in pairs:
        key = job_key(listing["company"], listing["title"])
        if key not in known:
            known.add(key)
            new.append(listing)
            postings[listing["url"]] = posting
    return new


def fetch_texts(jobs, companies_by_name, progress, board_postings=None):
    """The part of an update that depends on you: posting texts for the jobs
    your preferences show, in your fields, that don't have one yet.

    board_postings: texts a full update already got from the job boards. When
    None (an update from the snapshot, which carries no texts), the job boards
    are read here, but only for the companies of jobs that need a text.
    Returns how many texts are new."""
    preferences = load_preferences()
    jobs = [with_own_field(job) for job in jobs]
    wanted = [job for job in jobs if job["field"] in preferences["fields"]
              and hidden_reason(job, preferences) is None]
    postings = read_json(POSTINGS_PATH, {})
    known_before = set(postings)

    if board_postings is None:
        missing_titles = {}  # company: the titles of its jobs still without a text
        for job in wanted:
            if (job["url"] not in postings and job["company"] in companies_by_name
                    and _has_feed(companies_by_name[job["company"]])):
                missing_titles.setdefault(job["company"], set()).add(_normalise(job["title"]))
        needed = sorted(missing_titles)
        progress.update(stage="Reading job boards for your jobs", done=0, total=len(needed))
        pairs = [pair for found in in_parallel(
            lambda name: _read_boards({"name": name, **companies_by_name[name]}, [],
                                      missing_titles[name]),
            needed, progress) for pair in found]
        _, found = merge_board_jobs([job for job in jobs if job["company"] in needed], pairs)
        urls = {job["url"] for job in jobs}
        board_postings = {url: posting for url, posting in found.items() if url in urls}
    postings.update(board_postings)  # board descriptions are refreshed on every update
    write_json(POSTINGS_PATH, postings)

    # Careers sites (Workday, Comeet): only jobs we haven't fetched before, and
    # not those looked for recently without success.
    today = date.today()
    missing = read_json(MISSING_PATH, {})
    to_fetch = [job for job in wanted
                if job["url"] not in postings and due_for_fetch(job["url"], missing, today)
                and ((companies_by_name.get(job["company"]) or {}).get("workdaySite")
                     or comeet_id(job, companies_by_name.get(job["company"])))]

    # One company's careers site at a time per worker, several companies at once.
    by_company = {}
    for job in to_fetch:
        by_company.setdefault(job["company"], []).append(job)
    progress.update(stage="Fetching posting texts", done=0, total=len(by_company))
    comeet_pages = {}  # each company's Comeet page, downloaded once per update

    def fetch_company(company_jobs):
        company = companies_by_name.get(company_jobs[0]["company"])
        results = []
        for job in company_jobs:
            try:
                results.append((job["url"], fetch_posting(job, company, comeet_pages)))
            except Unreachable:
                # The site asked us to slow down, or didn't answer: leave it alone
                # for the rest of this update. Its jobs aren't noted as missing,
                # so the next update tries them again.
                break
        return results

    for results in in_parallel(fetch_company, list(by_company.values()), progress):
        for url, posting in results:
            if posting:
                postings[url] = posting
                missing.pop(url, None)
            else:
                missing[url] = today.isoformat()
        # Saved after each company, so stopping loses little.
        write_json(POSTINGS_PATH, postings)
        write_json(MISSING_PATH, missing)
    return len(set(postings) - known_before)


def _summary(jobs, new_postings):
    preferences = load_preferences()
    hidden = sum(1 for job in jobs if hidden_reason(job, preferences))
    return {"jobs": len(jobs) - hidden, "hidden": hidden, "new_postings": new_postings}


def update_jobs(progress):
    """The full update, done on this computer: everything from the sources.
    Used when the shared snapshot can't be had (see refresh_listings)."""
    jobs, board_postings, companies = collect_listings(progress)
    write_json(JOBS_PATH, jobs)
    new_jobs.record_first_seen(jobs)
    hidden_by_you.forget_gone({job["url"] for job in jobs})
    OLD_EXCLUDED_PATH.unlink(missing_ok=True)
    by_name = {company["name"]: company for company in companies}
    # Kept for updates from the snapshot later: which companies have job boards.
    write_json(BOARDS_PATH, snapshot.company_boards(companies))
    return _summary(jobs, fetch_texts(jobs, by_name, progress, board_postings))


def update_from_snapshot(progress):
    """The quick update: the shared snapshot (built every few hours for
    everyone), then the posting texts for your jobs. Raises
    snapshot.Unavailable if it can't be had."""
    progress.update(stage="Downloading the latest listings", done=0, total=0)
    shared = snapshot.download()
    if shared is not None:  # None: unchanged since last time
        listed = shared["jobs"] + shared.get("remote_jobs", [])
        write_json(JOBS_PATH, listed)
        new_jobs.record_first_seen(listed)
        hidden_by_you.forget_gone({job["url"] for job in listed})
        write_json(BOARDS_PATH, shared["companies"])
        # The remote jobs' texts come with them (snapshot.build).
        postings = read_json(POSTINGS_PATH, {})
        postings.update(shared.get("remote_postings", {}))
        write_json(POSTINGS_PATH, postings)
    jobs = read_json(JOBS_PATH, [])
    return _summary(jobs, fetch_texts(jobs, read_json(BOARDS_PATH, {}), progress))


def refresh_listings(progress):
    """What "Update listings" does: the shared snapshot when it can be had,
    otherwise the full update on this computer."""
    try:
        return update_from_snapshot(progress)
    except snapshot.Unavailable:
        return update_jobs(progress)


# Phrases where the posting calls THE ROLE ITSELF junior: "As a Junior Engineer,
# you'll...", "this junior role", "an entry-level position". A bare "junior" is
# not enough: postings for experienced people often say "mentor junior engineers"
# or list "Junior DevOps" as acceptable past experience.
JUNIOR_ROLE_PHRASE = re.compile(
    r"\b(as an?|this|our|an?|the)\s+(junior|entry[- ]level)\b"
    r"|\b(junior|entry[- ]level)\s+(position|role|opportunity)\b",
    flags=re.IGNORECASE)
MENTORING_WORDS = re.compile(r"\b(mentor\w*|coach\w*|guid\w*|train\w*|lead\w*|support)\b",
                             flags=re.IGNORECASE)


def describes_junior_role(text, fit):
    """True if the posting text presents the role as junior.

    Three checks: a junior-role phrase must appear; the few words just before it
    must not be about mentoring ("guide a junior..."); and if the job's review
    found it asks for 3 or more years, it is not junior whatever the text says."""
    if fit and fit.get("years_required", 0) >= 3:
        return False
    for match in JUNIOR_ROLE_PHRASE.finditer(text):
        words_before = text[max(0, match.start() - 40):match.start()]
        if not MENTORING_WORDS.search(words_before):
            return True
    return False


# Postings meant for people just out of university. In a title, the words
# alone are enough ("Graduate QA Automation Engineer", "New College Grad").
# In a text they appear in other senses too ("graduate of an elite unit",
# "the Field Academy"), so only clear phrases count there.
GRADUATE_TITLE = re.compile(r"\bgraduates?\b|\bgrads?\b|\bacademy\b|entry[- ]level", re.IGNORECASE)
GRADUATE_TEXT = re.compile(
    r"\b(?:new|recent|fresh)[ -]?grad(?:uate)?s?\b|\bgraduate (?:program|track|position)"
    r"|entry[- ]level (?:role|position|opportunity)"
    r"|\bno (?:prior |previous )?(?:professional |work )?experience (?:is )?(?:required|needed|necessary)"
    r"|(?<![\d.])0\s*[-–]\s*[12]\s*(?:years|yrs)",
    re.IGNORECASE)


def for_graduates(title, text):
    """True if the posting is aimed at recent graduates."""
    return bool(GRADUATE_TITLE.search(title) or GRADUATE_TEXT.search(text or ""))


def jobs_for_display(cv_id=None):
    """Return every job as a table row: joined with its posting text and its fit
    review, if we have them, and with "hidden": the reason your preferences
    hide it, or None if it is shown.

    cv_id identifies the CV currently loaded; a fit review made for a
    different CV is not shown."""
    postings = read_json(POSTINGS_PATH, {})
    fits = read_json(FITS_PATH, {})
    applied = read_json(APPLIED_PATH, {})
    yours = read_json(HIDDEN_BY_YOU_PATH, {})  # the jobs you hid yourself
    first_seen = new_jobs.first_seen()
    preferences = load_preferences()
    chosen = preferences["home"]  # None until the first-run setup is done
    home = (chosen["lat"], chosen["lon"]) if chosen else None
    jobs = [with_own_field(job) for job in read_json(JOBS_PATH, [])]
    # Companies where a review found a job defence-related. That is a fact
    # about the company, not about one job or your CV, so all its jobs get
    # the label, including ones never reviewed.
    defence_found = {job["company"]: job["title"] for job in jobs
                     if fits.get(job["url"], {}).get("defence_related")}
    rows = []

    for job in jobs:
        posting = postings.get(job["url"])
        review = fits.get(job["url"])
        fit = review if review and review.get("cv") == cv_id else None
        industries = dict(job.get("industries", {}))
        if job["company"] in defence_found:
            industries.setdefault("defence", "the review of its job "
                                  f'"{defence_found[job["company"]]}" found it serves military customers')
        row = {**job, "has_text": posting is not None, "text": "", "location": "",
               "apply_url": web_link(job["url"]), "fit": fit,
               # Remote jobs from a job site say "remote" themselves; others
               # learn it from their posting text below.
               "work_mode": job.get("work_mode", ""), "source": "",
               # The job site a job was found on, to credit it ("Jobicy"); "" if none.
               "via": job.get("via", ""),
               # Full-time, freelance...: from the title, and from the
               # posting's stated type once its text is here (below).
               "job_type": job_type("", job["title"]),
               "industries": industries,
               # Distance from your home to where the job is. (Jobs saved before
               # positions were kept still carry a distance; it is used until
               # the next update.)
               "distance_km": nearest_km(job["points"], home) if "points" in job
               else job.get("distance_km"),
               "level_reason": job.get("level_reason", ""),
               # The date you marked this job as applied to, or None.
               "applied": applied.get(job["url"], {}).get("date"),
               # Years of experience the posting asks for; None if unknown.
               "years": None,
               # When the job first appeared in your list ("" if it was in the first one).
               "first_seen": first_seen.get(job["url"], ""),
               "for_graduates": for_graduates(job["title"], "")}

        if posting:
            row["text"] = posting["text"]
            # The careers site's own statement of where the job is. Listings often
            # name the company's head office instead, so when we can place the
            # site's location, the distance is measured to it.
            row["location"] = posting["location"]
            site_points = place_points(posting["location"])
            if site_points:
                row["distance_km"] = nearest_km(site_points, home)
            row["source"] = posting.get("source", "Workday")
            # Stated by the company itself (Comeet), so better than the AI's reading.
            row["work_mode"] = posting.get("work_mode") or row["work_mode"]
            row["job_type"] = job_type(posting.get("time_type"), job["title"])
            # Prefer the company's own apply page over the listing site.
            row["apply_url"] = web_link(posting["apply_url"]) or web_link(job["url"])
            # Some postings call the role junior in the text but not in the title.
            if row["level"] == "not stated" and describes_junior_role(posting["text"], fit):
                row["level"] = "junior"
                row["level_reason"] = "the posting text presents the role as junior"
            # The AI's reading when a review found a number (it is about the
            # posting, so any review will do, whatever CV it was for), else
            # the code's own reading of the text.
            ai_years = (review or {}).get("years_required") or 0
            row["years"] = ai_years if ai_years > 0 else years_asked(posting["text"])
            row["for_graduates"] = (for_graduates(job["title"], posting["text"])
                                    or row["years"] == 0)

        # A job you hid yourself is hidden, whatever else. A job you applied to
        # stays in the table whatever your preferences say, so it doesn't seem
        # to vanish once it gets older than they allow.
        row["hidden_by_you"] = job["url"] in yours
        if row["hidden_by_you"]:
            row["hidden"] = hidden_by_you.reason_text(yours[job["url"]])
        else:
            row["hidden"] = None if row["applied"] else hidden_reason(row, preferences)
        rows.append(row)
    return rows
