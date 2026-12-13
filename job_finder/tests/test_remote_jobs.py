"""Tests for remote jobs from Jobicy (remote_jobs.py) and how they travel:
added only when new (pipeline.only_new), kept apart in the snapshot, and shown
with no distance. Nothing is downloaded: the feed's jobs are written here."""

import json

import pytest

import pipeline
import snapshot
from remote_jobs import jobicy_pairs, other_countries_only, place_text


def feed_job(**changes):
    """One job as Jobicy's feed sends it (the fields the app reads)."""
    return {"url": "https://jobicy.com/jobs/1-qa-engineer", "jobTitle": "QA Engineer",
            "companyName": "Canonical", "jobGeo": "EMEA", "jobLevel": "Any",
            "jobType": ["Full-Time"], "pubDate": "2026-12-10T09:00:00+00:00",
            "jobDescription": "<p>Test <b>things</b>.</p>", **changes}


@pytest.mark.parametrize("geo, shown", [
    ("EMEA", "Remote (EMEA)"),
    ("EMEA,  LATAM,  Canada,  USA", "Remote (EMEA, LATAM, Canada, USA)"),
    ("Argentina, Austria, Belgium, Israel, Japan", "Remote (5 countries, incl. Israel)"),
    ("APAC,  EMEA,  LATAM,  Canada,  USA", "Remote (EMEA and 4 more)"),
    ("", "Remote"),
])
def test_the_place_says_where_a_remote_job_is_open(geo, shown):
    assert place_text(geo) == shown


def test_a_feed_job_becomes_a_remote_job_credited_to_jobicy():
    [(listing, posting)] = jobicy_pairs([feed_job()])
    assert listing["company"] == "Canonical" and listing["title"] == "QA Engineer"
    assert listing["field"] == "qa"
    assert listing["points"] == []              # no office to travel to: no distance
    assert listing["work_mode"] == "remote" and listing["via"] == "Jobicy"
    assert listing["updated"] == "2026-12-10"
    # The job's link and its Apply link go to Jobicy's page, as its terms ask.
    assert listing["url"] == posting["apply_url"] == "https://jobicy.com/jobs/1-qa-engineer"
    assert posting["text"] == "Test things."
    assert posting["source"] == "Jobicy" and posting["time_type"] == "Full-Time"


def test_a_job_not_linking_to_jobicy_or_listed_twice_is_skipped():
    pairs = jobicy_pairs([feed_job(), feed_job(),                       # the same link twice
                          feed_job(url="https://elsewhere.example/job")])  # not Jobicy's page
    assert len(pairs) == 1


def test_a_remote_job_already_in_the_list_isnt_added_again():
    # Welo Global's job is already read from its own Lever board.
    listings = [{"company": "Welo Global", "title": "Junior Hebrew Linguist"}]
    pairs = jobicy_pairs([
        feed_job(companyName="Welo Global", jobTitle="Junior Hebrew Linguist",
                 url="https://jobicy.com/jobs/2"),
        # The same job twice under two links, as the feed sometimes has.
        feed_job(jobTitle="Accounts Payable Clerk", url="https://jobicy.com/jobs/3"),
        feed_job(jobTitle="Accounts Payable Clerk", url="https://jobicy.com/jobs/4"),
    ])
    postings = {}
    new = pipeline.only_new(listings, pairs, postings)
    assert [job["url"] for job in new] == ["https://jobicy.com/jobs/3"]
    assert list(postings) == ["https://jobicy.com/jobs/3"]


def test_the_snapshot_keeps_remote_jobs_and_their_texts_apart():
    israeli = {"company": "Acme", "title": "Engineer", "url": "https://acme/1"}
    remote = {"company": "Canonical", "title": "QA Engineer", "url": "https://jobicy.com/jobs/1",
              "via": "Jobicy"}
    postings = {"https://acme/1": {"text": "employer's words"},
                "https://jobicy.com/jobs/1": {"text": "Jobicy's copy"}}
    contents = snapshot.build([israeli, remote], [], postings)
    # Older apps read only "jobs", so they never show a job they can't credit.
    assert contents["jobs"] == [israeli]
    assert contents["remote_jobs"] == [remote]
    # Only the remote job's text travels: employers' texts are read by each app.
    assert contents["remote_postings"] == {"https://jobicy.com/jobs/1": {"text": "Jobicy's copy"}}


def test_an_update_from_the_snapshot_brings_the_remote_jobs_and_texts(tmp_path, monkeypatch):
    for name, file in [("JOBS_PATH", "jobs.json"), ("BOARDS_PATH", "boards.json"),
                       ("POSTINGS_PATH", "postings.json"), ("MISSING_PATH", "missing.json")]:
        monkeypatch.setattr(pipeline, name, tmp_path / file)
    import preferences
    monkeypatch.setattr(preferences, "PREFERENCES_PATH", tmp_path / "preferences.json")
    remote = {"company": "Canonical", "title": "QA Engineer", "url": "https://jobicy.com/jobs/1",
              "field": "qa", "level": "not stated", "level_reason": "", "industries": {},
              "points": [], "via": "Jobicy", "work_mode": "remote"}
    monkeypatch.setattr(pipeline.snapshot, "download", lambda: {
        "jobs": [], "companies": {}, "remote_jobs": [remote],
        "remote_postings": {remote["url"]: {"text": "Jobicy's copy", "location": "",
                                            "apply_url": remote["url"], "source": "Jobicy"}}})

    pipeline.update_from_snapshot({"done": 0, "total": 0})

    assert json.loads((tmp_path / "jobs.json").read_text()) == [remote]
    assert json.loads((tmp_path / "postings.json").read_text())[remote["url"]]["text"] == "Jobicy's copy"


def test_a_remote_job_shows_no_distance_and_its_credit(tmp_path, monkeypatch):
    import preferences

    def save(name, data):
        (tmp_path / name).write_text(json.dumps(data), encoding="utf-8")
        return tmp_path / name
    monkeypatch.setattr(preferences, "PREFERENCES_PATH",
                        save("preferences.json", {"home": {"lat": 32.7, "lon": 35.3}}))
    job = {"company": "Canonical", "title": "QA Engineer", "url": "https://jobicy.com/jobs/1",
           "city": "Remote (EMEA)", "points": [], "level": "not stated", "industries": {},
           "via": "Jobicy", "work_mode": "remote"}
    monkeypatch.setattr(pipeline, "JOBS_PATH", save("jobs.json", [job]))
    monkeypatch.setattr(pipeline, "POSTINGS_PATH", tmp_path / "none.json")
    monkeypatch.setattr(pipeline, "FITS_PATH", tmp_path / "none.json")

    row = pipeline.jobs_for_display()[0]

    assert row["distance_km"] is None
    assert row["work_mode"] == "remote"   # known before its text is read
    assert row["via"] == "Jobicy"
    assert row["job_type"] == "not stated"  # stated with the text, which isn't here yet

    [(_, posting)] = jobicy_pairs([feed_job(jobType=["Contract"])])
    monkeypatch.setattr(pipeline, "POSTINGS_PATH", save("postings.json", {job["url"]: posting}))
    assert pipeline.jobs_for_display()[0]["job_type"] == "freelance"


@pytest.mark.parametrize("text", [
    "- Location: Remote \u2013 UK, EU, or the Americas (Must be legally authorized to work in your country of residence)",
    "You must be based in Germany or the Netherlands.",
    "Candidates must have the right to work in the UK.",
    "This role is only open to candidates located in Poland, Romania or Bulgaria.",
])
def test_a_text_that_limits_the_job_to_other_countries_is_found(text):
    assert other_countries_only("We build great things.\n" + text) is not None


@pytest.mark.parametrize("text", [
    # It shuts countries out: Israel is fine.
    "Please note that we are unable to consider applications from candidates based in France, Italy, or Germany for this role.",
    # Israel, or a region holding it, is allowed too.
    "You must be based in the UK, Germany or Israel.",
    "You must be located in EMEA.",
    # Working hours, not where you live.
    "You must be able to work within CET hours, like our team in Germany.",
    # About the company, not a requirement.
    "Our team is based in London and Berlin.",
    "Join us!",
])
def test_a_text_that_doesnt_limit_the_job_keeps_it(text):
    assert other_countries_only(text) is None


def test_a_job_limited_to_other_countries_is_left_out():
    pairs = jobicy_pairs([feed_job(jobDescription="<p>You must be based in Spain or Portugal.</p>")])
    assert pairs == []
