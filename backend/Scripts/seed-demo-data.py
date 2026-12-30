#!/usr/bin/env python3
"""
Seeds a demo environment with realistic data via the CoachOS API.

Reads seed-data.json (co-located) and POSTs to the API. Zero external
dependencies — stdlib only.

Usage:
    python3 seed-demo-data.py [API_BASE]

Default API_BASE is http://localhost:5142/api.
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any


DEFAULT_API_BASE = "http://localhost:5142/api"
# Mailpit (docker-compose service 'mailpit') — SMTP catcher for local dev.
# Web UI + JSON API both live on this port (see docker-compose.yml). Override met de
# omgevingsvariabele MAILPIT_BASE voor een parallelle stack op andere poorten.
MAILPIT_BASE = os.environ.get("MAILPIT_BASE", "http://localhost:3001")
SCRIPT_DIR = Path(__file__).resolve().parent
DATA_FILE = SCRIPT_DIR / "seed-data.json"


# ── HTTP ─────────────────────────────────────────────────────────────────────

# Every failed request lands here; main() exits non-zero when it is not empty so
# that drift between seed data and validators breaks the reset-flow loudly.
FAILED_REQUESTS: list[str] = []


@dataclass
class ApiClient:
    base: str
    token: str | None = None
    # HTTP status of the last request — some endpoints (e.g. the head-trainer
    # promotion below) respond 204 No Content on success, which decodes to the
    # same `None` as a failed request; callers that need to tell the two apart
    # read this instead of the return value.
    last_status: int | None = None

    def post(self, path: str, body: dict[str, Any] | list[Any] | None = None,
             auth: bool = True) -> Any:
        return self._request("POST", path, body, auth)

    def put(self, path: str, body: dict[str, Any] | list[Any] | None = None,
            auth: bool = True) -> Any:
        return self._request("PUT", path, body, auth)

    def get(self, path: str, auth: bool = True) -> Any:
        return self._request("GET", path, None, auth)

    def _request(self, method: str, path: str,
                 body: dict | list | None, auth: bool) -> Any:
        headers = {"Content-Type": "application/json"}
        if auth and self.token:
            headers["Authorization"] = f"Bearer {self.token}"

        data = json.dumps(body).encode("utf-8") if body is not None else None

        for attempt in range(3):
            req = urllib.request.Request(
                f"{self.base}{path}", data=data, method=method, headers=headers)
            try:
                with urllib.request.urlopen(req, timeout=30) as resp:
                    self.last_status = resp.status
                    raw = resp.read().decode("utf-8")
                    return json.loads(raw) if raw else None
            except urllib.error.HTTPError as e:
                self.last_status = e.code
                if e.code == 429 and attempt < 2:
                    print(f"  Rate limited on {method} {path} "
                          f"— waiting 62s before retry {attempt + 2}/3...",
                          file=sys.stderr)
                    time.sleep(62)
                    continue
                err_body = e.read().decode("utf-8", errors="replace")
                print(f"  ERROR {e.code} on {method} {path}: {err_body}",
                      file=sys.stderr)
                FAILED_REQUESTS.append(f"{e.code} {method} {path}: {err_body}")
                return None
            except urllib.error.URLError as e:
                self.last_status = None
                print(f"  ERROR on {method} {path}: {e.reason}", file=sys.stderr)
                FAILED_REQUESTS.append(f"{method} {path}: {e.reason}")
                return None
        return None


# ── Date helpers ─────────────────────────────────────────────────────────────

def add_months(d: date, months: int) -> date:
    """Naive month arithmetic that clamps to end-of-month."""
    month_total = d.month - 1 + months
    year = d.year + month_total // 12
    month = month_total % 12 + 1
    # clamp day to month length
    for day in (d.day, 30, 29, 28):
        try:
            return date(year, month, day)
        except ValueError:
            continue
    return date(year, month, 28)


def iso_date(d: date) -> str:
    return d.strftime("%Y-%m-%d")


def iso_utc(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


# ── Domain helpers ───────────────────────────────────────────────────────────

def strip_quotes(value: Any) -> str | None:
    """API endpoints that return a bare GUID come back as a JSON string."""
    if value is None:
        return None
    if isinstance(value, str):
        return value.strip('"') or None
    return None


def generate_lessons_from_template(template: list[dict], start: date, end: date,
                                   trainer_id: str) -> list[dict]:
    """Expand a weekly template across [start, end] inclusive."""
    lessons: list[dict] = []
    week_start = start - timedelta(days=start.weekday())
    current = week_start
    while current <= end:
        for slot in template:
            lesson_date = current + timedelta(days=slot["dayOfWeek"])
            if lesson_date < start or lesson_date > end:
                continue
            lessons.append({
                "trainerId": trainer_id,
                "date": iso_date(lesson_date),
                "startTime": slot["startTime"],
                "endTime": slot["endTime"],
                "courtName": slot["courtName"],
                "maxStudents": slot["maxStudents"],
            })
        current += timedelta(days=7)
    return lessons


def template_with_trainer(template: list[dict], trainer_id: str | None) -> list[dict]:
    return [{**slot, "trainerId": trainer_id} for slot in template]


# ── Seed steps ───────────────────────────────────────────────────────────────

def authenticate(api: ApiClient, admin: dict) -> dict | None:
    print("1. Registering admin user...")
    auth = api.post("/auth/register", admin, auth=False)

    if not auth or not auth.get("token"):
        print("   Registration failed - user may already exist. Trying login...")
        failures_before_login = len(FAILED_REQUESTS)
        auth = api.post("/auth/login", {
            "email": admin["email"], "password": admin["password"]}, auth=False)
        if auth and auth.get("token") and failures_before_login:
            # Register mislukte enkel omdat de admin al bestond — geen echte fout.
            FAILED_REQUESTS.pop(failures_before_login - 1)

    if not auth or not auth.get("token"):
        print("   Cannot authenticate. Exiting.", file=sys.stderr)
        return None

    api.token = auth["token"]
    print(f"   OK - Logged in as {auth.get('firstName')} {auth.get('lastName')}")
    return auth


def create_clubs(api: ApiClient, clubs: list[dict]) -> list[str]:
    print("\n2. Creating tennis clubs...")
    ids: list[str] = []
    for club in clubs:
        cid = strip_quotes(api.post("/tennisclubs", club))
        if cid:
            ids.append(cid)
            print(f"   Created: {club['name']}")
    return ids


def invite_trainers_and_pick_id(api: ApiClient, trainers: list[dict],
                                fallback_user_id: str) -> str:
    print("\n3. Inviting trainers...")
    for t in trainers:
        api.post("/trainers/invite", t)
        print(f"   Invited: {t['firstName']} {t['lastName']}")

    trainer_list = api.get("/trainers") or []
    active = [t for t in trainer_list if t.get("isActive")]
    print(f"   Active trainers: {len(active)}")
    return active[0]["id"] if active else fallback_user_id


def fetch_invite_token_from_mailpit(email: str, retries: int = 15) -> str | None:
    """Haalt de meest recente trainer-invite-token voor `email` op via de lokale
    Mailpit API (docker-compose service 'mailpit', web/API op MAILPIT_BASE).
    Nodig omdat de invite-flow het wachtwoord-token enkel per mail verstuurt —
    er is geen dev-bootstrap-shortcut zoals voor de super-admin. Polls kort
    omdat de mail asynchroon via SMTP wordt afgeleverd."""
    query = urllib.parse.quote(f"to:{email}")
    for _ in range(retries):
        try:
            with urllib.request.urlopen(
                    f"{MAILPIT_BASE}/api/v1/search?query={query}", timeout=10) as resp:
                result = json.loads(resp.read().decode("utf-8"))
        except (urllib.error.URLError, urllib.error.HTTPError):
            time.sleep(1)
            continue
        messages = sorted(result.get("messages", []),
                          key=lambda m: m.get("Created", ""), reverse=True)
        if messages:
            with urllib.request.urlopen(
                    f"{MAILPIT_BASE}/api/v1/message/{messages[0]['ID']}", timeout=10) as resp2:
                msg = json.loads(resp2.read().decode("utf-8"))
            match = re.search(r"/invite/([a-f0-9]{32})", msg.get("Text") or "")
            if match:
                return match.group(1)
        time.sleep(1)
    return None


def activate_and_promote_head_trainer(api: ApiClient, trainers: list[dict],
                                      cfg: dict, club_ids: list[str]) -> dict | None:
    """Activeert een uitgenodigde demo-trainer (accept-invite via de Mailpit
    invite-mail, zie fetch_invite_token_from_mailpit) en promoot haar tot
    hoofdtrainer van een club via PUT /trainers/{id}/head-trainer-clubs.
    Levert een inlogbare hoofdtrainer op voor de club-scoping E2E-check
    (zie backend/CLAUDE.md — reset-flow). Retourneert credentials of None
    bij falen; faalt nooit hard zodat de rest van de seed kan doorlopen."""
    print("\n5. Activating demo trainer as head-trainer of a club...")
    if not club_ids:
        print("   No clubs - skipping head-trainer promotion.")
        return None

    trainer_spec = trainers[cfg["trainerIndex"]]
    email = trainer_spec["email"]
    password = cfg["password"]

    token = fetch_invite_token_from_mailpit(email)
    if not token:
        print(f"   Could not find invite mail for {email} in Mailpit "
              f"({MAILPIT_BASE}) - skipping head-trainer promotion.",
              file=sys.stderr)
        return None

    accepted = api.post("/trainers/accept-invite",
                        {"token": token, "password": password}, auth=False)
    if not accepted or not accepted.get("token"):
        print(f"   accept-invite failed for {email} - skipping promotion.",
              file=sys.stderr)
        return None
    print(f"   Activated: {email}")

    trainer_list = api.get("/trainers") or []
    trainer = next((t for t in trainer_list if t.get("email") == email), None)
    if not trainer:
        print(f"   Could not find trainer {email} after activation.", file=sys.stderr)
        return None

    club_idx = min(cfg.get("clubIndex", 0), len(club_ids) - 1)
    club_id = club_ids[club_idx]
    api.put(f"/trainers/{trainer['id']}/head-trainer-clubs", {"clubIds": [club_id]})
    print(f"   Promoted {email} to head-trainer of club {club_id} "
          f"-> HTTP {api.last_status}")

    return {"id": trainer["id"], "email": email, "password": password,
            "clubId": club_id}


def activate_plain_trainer(api_base: str, trainers: list[dict],
                           cfg: dict, club_ids: list[str]) -> dict | None:
    """Activeert een gewone (niet-hoofd-)trainer via de Mailpit invite-mail en vult met zijn
    eigen login enkele tijdvakken in via /me/trainer-availabilities. Levert een inlogbare
    trainer op voor de trainer-beschikbaarheidspagina. Faalt nooit hard, zodat de rest van
    de seed kan doorlopen."""
    print("\n5b. Activating plain trainer and filling in own availability...")
    trainer_spec = trainers[cfg["trainerIndex"]]
    email = trainer_spec["email"]
    password = cfg["password"]

    token = fetch_invite_token_from_mailpit(email)
    if not token:
        print(f"   Could not find invite mail for {email} in Mailpit "
              f"({MAILPIT_BASE}) - skipping plain trainer.", file=sys.stderr)
        return None

    trainer_api = ApiClient(api_base)
    accepted = trainer_api.post("/trainers/accept-invite",
                                {"token": token, "password": password}, auth=False)
    if not accepted or not accepted.get("token"):
        print(f"   accept-invite failed for {email} - skipping plain trainer.",
              file=sys.stderr)
        return None
    trainer_api.token = accepted["token"]
    print(f"   Activated: {email}")

    created = 0
    for plan in cfg.get("availabilities", []):
        club_idx = plan.get("clubIndex")
        tennis_club_id = None
        if club_idx is not None and club_ids:
            tennis_club_id = club_ids[min(club_idx, len(club_ids) - 1)]
        result = trainer_api.post("/me/trainer-availabilities", {
            "tennisClubId": tennis_club_id,
            "dayOfWeek": plan["dayOfWeek"],
            "startTime": plan["startTime"],
            "endTime": plan["endTime"],
        })
        if result is not None:
            created += 1
    print(f"   Created {created} own availabilities for {email}")

    return {"email": email, "password": password}


def create_trainer_availabilities(api: ApiClient, club_ids: list[str]) -> None:
    """Legt per actieve trainer een paar vaste beschikbaarheden vast (demo-data).
    Club x weekdag x tijdvak. dayOfWeek: 0 = maandag ... 6 = zondag. De twee
    slots staan op verschillende dagen zodat de per-trainer overlap-check niet
    afgaat."""
    print("\n3b. Creating trainer availabilities...")
    if not club_ids:
        print("   No clubs - skipping availabilities.")
        return

    trainer_list = api.get("/trainers") or []
    active = [t for t in trainer_list if t.get("isActive")]
    if not active:
        print("   No active trainers - skipping availabilities.")
        return

    # clubIndex None = club-loze beschikbaarheid (geldt voor eender welke club).
    plans = [
        {"dayOfWeek": 0, "clubIndex": 0, "startTime": "17:00", "endTime": "21:00"},
        {"dayOfWeek": 2, "clubIndex": None, "startTime": "18:00", "endTime": "22:00"},
    ]

    created = 0
    for trainer in active:
        for plan in plans:
            if plan["clubIndex"] is None:
                tennis_club_id = None
            else:
                club_idx = min(plan["clubIndex"], len(club_ids) - 1)
                tennis_club_id = club_ids[club_idx]
            body = {
                "trainerId": trainer["id"],
                "tennisClubId": tennis_club_id,
                "dayOfWeek": plan["dayOfWeek"],
                "startTime": plan["startTime"],
                "endTime": plan["endTime"],
            }
            result = api.post("/trainer-availabilities", body)
            if result is not None:
                created += 1
            else:
                print(f"   ERR availability for {trainer.get('email')} failed "
                      f"(see stderr)", file=sys.stderr)
    print(f"   Created {created} availabilities for {len(active)} trainer(s)")


def create_simple_series(api: ApiClient, series_specs: list[dict],
                         club_ids: list[str], trainer_id: str,
                         today: date, deadline_iso: str) -> list[str]:
    print("\n4. Creating lesson series (with full lesson schedules)...")
    if not club_ids:
        print("   No clubs created - skipping series.")
        return []

    ids: list[str] = []
    for spec in series_specs:
        club_idx = min(spec["clubIndex"], len(club_ids) - 1)
        start = today + timedelta(days=spec["startOffsetDays"])
        end = add_months(today, spec["endOffsetMonths"])
        template = template_with_trainer(spec["weeklyTemplate"], trainer_id)
        lessons = generate_lessons_from_template(spec["weeklyTemplate"], start, end, trainer_id)

        body = {
            "trainerId": trainer_id,
            "tennisClubId": club_ids[club_idx],
            "name": spec["name"],
            "description": spec["description"],
            "level": spec["level"],
            "price": spec["price"],
            "startDate": iso_date(start),
            "endDate": iso_date(end),
            "registrationDeadline": deadline_iso,
            "maxRegistrations": spec["maxRegistrations"],
            "minAge": spec.get("minAge", 3),
            "maxAge": spec.get("maxAge", 99),
            "minimumAvailableSlots": spec.get("minimumAvailableSlots", 1),
            "weeklyTemplate": template,
            "lessons": lessons,
            "allowSoloEnrollment": spec.get("allowSoloEnrollment", True),
            "allowGroupEnrollment": spec.get("allowGroupEnrollment", True),
            "acceptOnlinePayment": spec.get("acceptOnlinePayment", False),
            "acceptManualPayment": spec.get("acceptManualPayment", True),
        }
        sid = strip_quotes(api.post("/lessonseries", body))
        if sid:
            ids.append(sid)
            print(f"   Created: {spec['name']} ({len(lessons)} lessons)")
            if spec.get("prices"):
                add_prices_and_manual_enrollment(api, sid, spec)
    return ids


def add_prices_and_manual_enrollment(api: ApiClient, series_id: str, spec: dict) -> None:
    """Prijsopties (incl. een niet-publieke) en een handmatige inschrijving op zo'n optie."""
    saved = api.put(f"/lessonseries/{series_id}/prices", {"prices": spec["prices"]}) or []
    manual = dict(spec.get("manualEnrollment") or {})
    label = manual.pop("priceLabel", None)
    option_id = next((p["id"] for p in saved if p["label"] == label), None)
    if option_id is None:
        return
    body = {**manual, "selectedPriceOptionId": option_id, "responses": []}
    if api.post(f"/lessonseries/{series_id}/enrollments/manual", body) is not None:
        print(f"   Manual enrollment on hidden price option: {manual['studentName']}")


def simple_enrollments(api: ApiClient, students: list[dict],
                       series_ids: list[str]) -> None:
    print("\n6. Creating enrollments...")
    if not series_ids:
        print("   No series created - skipping enrollments.")
        return
    count = 0
    slot_cache: dict[str, list[str]] = {}
    for student in students:
        target = series_ids[student["seriesIndex"] % len(series_ids)]
        # Publieke inschrijving vereist minstens `minimumAvailableSlots` tijdvakken
        # met voorkeur Beschikbaar (1): kies de eerste N weekslots van de reeks.
        if target not in slot_cache:
            series = api.get(f"/public/lessonseries/{target}", auth=False) or {}
            slots = api.get(f"/public/lessonseries/{target}/timeslots", auth=False) or []
            minimum = series.get("minimumAvailableSlots", 1)
            slots.sort(key=lambda sl: (sl["dayOfWeek"], sl["startTime"], sl.get("courtName") or ""))
            slot_cache[target] = [sl["id"] for sl in slots][:minimum]
        body = {
            "studentName":    student["studentName"],
            "studentEmail":   student["studentEmail"],
            "studentPhone":   student["studentPhone"],
            "dateOfBirth":    student["dateOfBirth"],
            "enrollmentType": student.get("enrollmentType", "solo"),
            "timeSlotPreferences": [
                {"weeklyTemplateEntryId": slot_id, "preference": 1}
                for slot_id in slot_cache[target]
            ],
            "responses":      [],
        }
        # Groepsinschrijving (bv. voor een reeks met allowSoloEnrollment=false).
        if student.get("groupMembers"):
            body["groupMembers"] = [
                {**m, "responses": []} for m in student["groupMembers"]
            ]
        result = api.post(f"/public/lessonseries/{target}/enroll", body, auth=False)
        if result:
            count += 1 + len(body.get("groupMembers", []))
    print(f"   Created {count} enrollments")


def create_standalone_lessons(api: ApiClient, specs: list[dict],
                              club_ids: list[str], trainer_id: str, today: date) -> None:
    """Creates losse lessen + uitnodigingen via /standalone-lessons."""
    print("\n9. Creating standalone lessons...")
    if not specs:
        print("   None configured - skipping.")
        return
    if not club_ids:
        print("   No clubs — skipping standalone lessons.")
        return
    created = 0
    for spec in specs:
        club_idx = min(spec.get("clubIndex", 0), len(club_ids) - 1)
        body = {
            "date": iso_date(today + timedelta(days=spec["startOffsetDays"])),
            "startTime": spec["startTime"],
            "durationMinutes": spec["durationMinutes"],
            "courtName": spec["courtName"],
            "tennisClubId": club_ids[club_idx],
            "level": spec.get("level"),
            "trainerId": trainer_id,
            "maxParticipants": spec["maxParticipants"],
            "notes": spec.get("notes"),
            "participantEmails": spec["participantEmails"],
        }
        result = api.post("/standalone-lessons", body)
        if result is not None:
            created += 1
            label = spec.get("label") or "(unnamed)"
            print(f"   Created: {label} ({len(spec['participantEmails'])} invites)")
    print(f"   Total: {created}/{len(specs)} standalone lessons")


def create_planning_series(api: ApiClient, spec: dict, club_ids: list[str],
                           trainer_id: str, today: date,
                           deadline_iso: str) -> str | None:
    print(f"\n7. Creating {spec['name']}...")
    if not club_ids:
        print("   No clubs — skipping planning series.")
        return None

    club_idx = min(spec["clubIndex"], len(club_ids) - 1)
    start = today + timedelta(days=spec["startOffsetDays"])
    end = add_months(today, spec["endOffsetMonths"])

    # Planning series: weekly template has trainerId=null (demonstrates unassigned slots).
    template_unassigned = template_with_trainer(spec["weeklyTemplate"], None)
    lessons = generate_lessons_from_template(
        spec["weeklyTemplate"], start, end, trainer_id)

    body = {
        "tennisClubId": club_ids[club_idx],
        "name": spec["name"],
        "description": spec["description"],
        "level": spec["level"],
        "price": spec["price"],
        "startDate": iso_date(start),
        "endDate": iso_date(end),
        "registrationDeadline": deadline_iso,
        "maxRegistrations": spec["maxRegistrations"],
        "minAge": spec.get("minAge", 3),
        "maxAge": spec.get("maxAge", 99),
        "weeklyTemplate": template_unassigned,
        "lessons": lessons,
        "allowSoloEnrollment": spec.get("allowSoloEnrollment", True),
        "allowGroupEnrollment": spec.get("allowGroupEnrollment", True),
        "acceptOnlinePayment": spec.get("acceptOnlinePayment", False),
        "acceptManualPayment": spec.get("acceptManualPayment", True),
    }
    sid = strip_quotes(api.post("/lessonseries", body))
    if not sid:
        print("   Failed to create planning series.")
        return None
    print(f"   Created: {spec['name']} ({sid})")
    return sid


def setup_second_org(api_base: str, cfg: dict) -> None:
    """Registreert een tweede organisatie met eigen admin en nodigt de eerste
    admin uit als trainer in die nieuwe org. Omdat die user al globaal actief
    is, krijgt hij meteen een actief membership — handig om de org-switcher
    in de FE meteen te kunnen testen na ./reset.sh."""
    print("\n10. Setting up second org for multi-org demo...")
    second_api = ApiClient(api_base)
    auth = second_api.post("/auth/register", cfg["admin"], auth=False)
    if not auth or not auth.get("token"):
        # Already exists from a previous seed run — just log in.
        auth = second_api.post("/auth/login", {
            "email": cfg["admin"]["email"],
            "password": cfg["admin"]["password"],
        }, auth=False)
    if not auth or not auth.get("token"):
        print("   Could not register/login second admin — skipping.")
        return
    second_api.token = auth["token"]
    print(f"   Created org: {cfg['admin']['organizationName']} "
          f"(admin: {cfg['admin']['email']})")

    invite = cfg["inviteExistingTrainer"]
    second_api.post("/trainers/invite", invite)
    print(f"   Invited existing trainer {invite['email']} - direct membership")


def generate_and_confirm_planning(api: ApiClient, planning_series_id: str) -> None:
    """Run the admin planning flow so ScheduleAssignments exist for the demo.
    Produces assignments in AwaitingConfirmation state (each student has a
    per-assignment confirmation token they can act on — or simply view via
    the student portal)."""
    print("\n9. Generating planning proposal...")
    proposal = api.post(
        f"/lessonseries/{planning_series_id}/planning/generate?force=true",
        {},
    )
    if proposal is None:
        print("   Failed to generate planning proposal.")
        return

    print("   Confirming planning (locks schedule, creates student confirmation tokens)...")
    confirmed = api.post(f"/lessonseries/{planning_series_id}/planning/confirm", {})
    if confirmed is None:
        print("   WARNING: confirm returned an error (see stderr).", file=sys.stderr)
    else:
        print("   Done.")


def planning_enrollments(api: ApiClient, planning_series_id: str,
                         enrollments: list[dict]) -> None:
    print("   Fetching time slots...")
    slots = api.get(f"/public/lessonseries/{planning_series_id}/timeslots",
                    auth=False) or []
    slots.sort(key=lambda s: (s["dayOfWeek"], s["startTime"], s.get("courtName") or ""))
    slot_ids = [s["id"] for s in slots]
    print(f"   Found {len(slot_ids)} time slots")

    print("\n8. Creating planning enrollments...")
    for e in enrollments:
        prefs = e.get("slotPreferences", [])
        time_slot_prefs = [
            {"weeklyTemplateEntryId": slot_ids[i], "preference": pref}
            for i, pref in enumerate(prefs)
            if i < len(slot_ids)
        ]
        body = {
            "studentName":  e["studentName"],
            "studentEmail": e["studentEmail"],
            "studentPhone": e.get("studentPhone"),
            "dateOfBirth":  e["dateOfBirth"],
            "enrollmentType": e.get("enrollmentType", "solo"),
            "maxGroupSize": e.get("maxGroupSize"),
            "timeSlotPreferences": time_slot_prefs,
            "responses": [],
        }
        if e.get("groupMembers"):
            body["groupMembers"] = [
                {**m, "responses": []} for m in e["groupMembers"]
            ]
        result = api.post(f"/public/lessonseries/{planning_series_id}/enroll",
                          body, auth=False)
        label = e.get("label") or e["studentName"]
        member_count = len(body.get("groupMembers", []))
        students = member_count + 1 if member_count else 1
        if result is not None:
            print(f"   OK  {label} ({students} student(s))")
        else:
            print(f"   ERR {label} — enrollment failed (see stderr)", file=sys.stderr)


def create_camps(api: ApiClient, club_ids: list[str], trainer_id: str,
                 today: date, deadline_iso: str) -> list[str]:
    """Creates demo camps (one paid with day/half-day prices, per-day trainers and a
    custom form field; one free whole-day-only camp) and a handful of public enrollments (solo + group).
    Paid-camp enrollments stay PendingPayment (no real Mollie in seed); free-camp
    enrollments come back Confirmed. Emails are distinct per participant because
    each camp has a unique (CampId, ParticipantEmail) active index."""
    print("\n11. Creating camps...")
    if not club_ids:
        print("   No clubs created - skipping camps.")
        return []

    camp_ids: list[str] = []

    # Standaarduren van de dagdelen (zoals bij Turnhoutse Tennis & Padel).
    am = {"morningStart": "09:15", "morningEnd": "12:00"}
    pm = {"afternoonStart": "13:15", "afternoonEnd": "16:00"}

    # ── Paid camp: 4 days, halve dagen toegestaan, donderdag enkel voormiddag ──
    paid_start = today + timedelta(days=21)
    paid_body = {
        "name": "Paaskamp Gevorderden",
        "description": "Vier dagen intensief trainen tijdens de paasvakantie.",
        "tennisClubId": club_ids[0],
        "level": 3,
        "dayPrice": 32.5,
        "halfDayPrice": 20,
        "allowHalfDays": True,
        "startDate": iso_date(paid_start),
        "endDate": iso_date(paid_start + timedelta(days=3)),
        "registrationDeadline": deadline_iso,
        "maxParticipants": 20,
        "days": [
            {"date": iso_date(paid_start), **am, **pm,
             "trainers": [{"trainerId": trainer_id, "startTime": "09:15", "endTime": "12:00"}]},
            {"date": iso_date(paid_start + timedelta(days=1)), **am, **pm, "trainers": []},
            {"date": iso_date(paid_start + timedelta(days=2)), **am, **pm, "trainers": []},
            {"date": iso_date(paid_start + timedelta(days=3)), **am, "trainers": []},
        ],
    }
    paid_id = strip_quotes(api.post("/camps", paid_body))
    paid_day_ids: list[str] = []
    if paid_id:
        camp_ids.append(paid_id)
        print(f"   Created paid camp: {paid_body['name']} ({len(paid_body['days'])} days)")
        public_camp = api.get(f"/public/camps/{paid_id}", auth=False) or {}
        paid_day_ids = [d["id"] for d in sorted(public_camp.get("days", []), key=lambda d: d["date"])]

        # Custom enrollment form with one extra (optional) field.
        form_result = api.put(
            f"/camps/{paid_id}/form",
            {"fields": [
                {"label": "Allergieen", "type": 1, "isRequired": False, "order": 0},
            ]},
        )
        if form_result is not None:
            print("   Added custom form field to paid camp")
        else:
            print("   WARNING: could not set paid-camp form (see stderr).",
                  file=sys.stderr)
    else:
        print("   WARNING: paid camp creation failed (see stderr).", file=sys.stderr)

    # ── Free camp: 2 days, enkel hele dagen, no day-trainers required ────────
    free_start = today + timedelta(days=35)
    free_body = {
        "name": "Gratis Padel Proefkamp",
        "description": "Twee dagen gratis kennismaken met padel.",
        "tennisClubId": club_ids[0],
        "level": 1,
        "dayPrice": 0,
        "halfDayPrice": 0,
        "allowHalfDays": False,
        "startDate": iso_date(free_start),
        "endDate": iso_date(free_start + timedelta(days=1)),
        "registrationDeadline": deadline_iso,
        "maxParticipants": 16,
        "days": [
            {"date": iso_date(free_start), **am, **pm,
             "trainers": [{"trainerId": trainer_id, "startTime": "13:15", "endTime": "16:00"}]},
            {"date": iso_date(free_start + timedelta(days=1)), **am, **pm, "trainers": []},
        ],
    }
    free_id = strip_quotes(api.post("/camps", free_body))
    free_day_ids: list[str] = []
    if free_id:
        camp_ids.append(free_id)
        print(f"   Created free camp: {free_body['name']} ({len(free_body['days'])} days)")
        public_free = api.get(f"/public/camps/{free_id}", auth=False) or {}
        free_day_ids = [d["id"] for d in sorted(public_free.get("days", []), key=lambda d: d["date"])]
    else:
        print("   WARNING: free camp creation failed (see stderr).", file=sys.stderr)

    # ── Public enrollments (no auth) ─────────────────────────────────────────
    print("\n12. Creating camp enrollments...")

    def enroll(camp_id: str, label: str, body: dict) -> None:
        result = api.post(f"/public/camps/{camp_id}/enroll", body, auth=False)
        if result is not None:
            print(f"   OK  {label}")
        else:
            print(f"   ERR {label} - camp enrollment failed (see stderr)",
                  file=sys.stderr)

    # Betaalde camp: inschrijven maakt GEEN betaling meer aan (de deelnemer kiest
    # cash of online op de betaalpagina). De inschrijving blijft PendingPayment,
    # ook zonder Mollie-koppeling. Zo toont de seed de "wacht op betaling"-toestand
    # in de beheer-UI.
    def day(day_id: str, morning: bool, afternoon: bool) -> dict:
        return {"campDayId": day_id, "morning": morning, "afternoon": afternoon}

    if paid_id and len(paid_day_ids) == 4:
        # Heel kamp: alle beschikbare dagdelen (3 hele dagen + donderdag voormiddag).
        enroll(paid_id, "Betaald kamp - Sofie (heel kamp, wacht op betaling)", {
            "participantName": "Sofie Peeters",
            "participantEmail": "sofie.peeters@example.com",
            "participantPhone": "+32470111222",
            "dateOfBirth": "2012-04-03",
            "responses": [],
            "enrollmentType": "solo",
            "days": [day(paid_day_ids[0], True, True), day(paid_day_ids[1], True, True),
                     day(paid_day_ids[2], True, True), day(paid_day_ids[3], True, False)],
        })
        # Gemengde keuze: maandag hele dag, dinsdag voormiddag, woensdag namiddag.
        enroll(paid_id, "Betaald kamp - Jules (gemengd, wacht op betaling)", {
            "participantName": "Jules Maes",
            "participantEmail": "jules.maes@example.com",
            "participantPhone": "+32470333444",
            "dateOfBirth": "2010-11-08",
            "responses": [],
            "enrollmentType": "solo",
            "days": [day(paid_day_ids[0], True, True), day(paid_day_ids[1], True, False),
                     day(paid_day_ids[2], False, True)],
        })
        # Groep van twee (zussen): zelfde dagkeuze voor iedereen.
        enroll(paid_id, "Betaald kamp - Lotte + Fien (groep, halve dagen)", {
            "participantName": "Lotte Willems",
            "participantEmail": "lotte.willems@example.com",
            "participantPhone": "+32470444555",
            "dateOfBirth": "2011-06-30",
            "responses": [],
            "enrollmentType": "group",
            "groupMembers": [{"participantName": "Fien Willems",
                              "participantEmail": "fien.willems@example.com",
                              "dateOfBirth": "2013-02-14"}],
            "days": [day(paid_day_ids[1], True, False), day(paid_day_ids[2], True, False)],
        })

    if free_id and len(free_day_ids) == 2:
        full_free = [day(free_day_ids[0], True, True), day(free_day_ids[1], True, True)]
        enroll(free_id, "Gratis kamp - Noor (solo)", {
            "participantName": "Noor Janssens",
            "participantEmail": "noor.janssens@example.com",
            "participantPhone": "+32470777888",
            "dateOfBirth": "2013-09-14",
            "responses": [],
            "enrollmentType": "solo",
            "days": full_free,
        })
        enroll(free_id, "Gratis kamp - Milan (solo)", {
            "participantName": "Milan Claes",
            "participantEmail": "milan.claes@example.com",
            "participantPhone": "+32470999000",
            "dateOfBirth": "2011-01-22",
            "responses": [],
            "enrollmentType": "solo",
            "days": full_free,
        })

    # ── Geannuleerd kamp: één inschrijving, daarna het hele kamp annuleren ────
    cancel_start = today + timedelta(days=49)
    cancel_body = {**free_body,
                   "name": "Herfstkamp (geannuleerd)",
                   "description": "Gaat niet door: te weinig inschrijvingen.",
                   "startDate": iso_date(cancel_start),
                   "endDate": iso_date(cancel_start + timedelta(days=1)),
                   "days": [
                       {"date": iso_date(cancel_start), "startTime": "09:00", "endTime": "12:00",
                        "trainers": []},
                       {"date": iso_date(cancel_start + timedelta(days=1)), "startTime": "09:00",
                        "endTime": "12:00", "trainers": []},
                   ]}
    cancel_id = strip_quotes(api.post("/camps", cancel_body))
    if cancel_id:
        camp_ids.append(cancel_id)
        enroll(cancel_id, "Geannuleerd kamp - Lars (solo)", {
            "participantName": "Lars Wouters",
            "participantEmail": "lars.wouters@example.com",
            "participantPhone": "+32470555666",
            "dateOfBirth": "2012-06-30",
            "responses": [],
            "enrollmentType": "solo",
        })
        api.post(f"/camps/{cancel_id}/cancel", {"reason": "Te weinig inschrijvingen."})
        if api.last_status == 204:
            print(f"   Cancelled camp: {cancel_body['name']}")
        else:
            print("   WARNING: camp cancel failed (see stderr).", file=sys.stderr)
    else:
        print("   WARNING: cancelled-camp creation failed (see stderr).", file=sys.stderr)

    return camp_ids


# ── Main ─────────────────────────────────────────────────────────────────────

def main() -> int:
    api_base = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_API_BASE
    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))

    print("\n=== CoachOS Demo Seed ===")
    print(f"API: {api_base}\n")

    api = ApiClient(api_base)

    # Bootstrap super admin via dev-only endpoint (alleen beschikbaar in Development).
    # Idempotent: als de user al bestaat wordt enkel de IsSuperAdmin flag gezet.
    if "superAdmin" in data:
        sa = data["superAdmin"]
        print("0. Bootstrapping super admin...")
        result = api.post("/dev/super-admin/bootstrap", sa, auth=False)
        if result is None:
            print("   [!] Super admin bootstrap mislukt (dev-only endpoint niet bereikbaar?).")
        else:
            print(f"   [OK] Super admin: {sa['email']}")

    auth = authenticate(api, data["admin"])
    if auth is None:
        return 1

    today = date.today()
    deadline_iso = iso_utc(datetime.combine(add_months(today, 3),
                                            datetime.min.time()))

    club_ids = create_clubs(api, data["clubs"])
    trainer_id = invite_trainers_and_pick_id(
        api, data["trainers"], auth["userId"])
    create_trainer_availabilities(api, club_ids)

    head_trainer = None
    if "headTrainer" in data:
        head_trainer = activate_and_promote_head_trainer(
            api, data["trainers"], data["headTrainer"], club_ids)

    plain_trainer = None
    if "plainTrainer" in data:
        plain_trainer = activate_plain_trainer(
            api_base, data["trainers"], data["plainTrainer"], club_ids)

    simple_ids = create_simple_series(
        api, data["simpleSeries"], club_ids, trainer_id, today, deadline_iso)
    simple_enrollments(api, data["simpleEnrollments"], simple_ids)

    planning_id = create_planning_series(
        api, data["planningSeries"], club_ids, trainer_id, today, deadline_iso)
    if planning_id:
        planning_enrollments(api, planning_id, data["planningEnrollments"])
        generate_and_confirm_planning(api, planning_id)

    create_standalone_lessons(
        api, data.get("standaloneLessons", []), club_ids, trainer_id, today)

    create_camps(api, club_ids, trainer_id, today, deadline_iso)

    if "secondOrg" in data:
        setup_second_org(api_base, data["secondOrg"])

    print("\n=== Seed Complete ===\n")
    print("Login credentials:")
    print(f"  Email:    {data['admin']['email']}")
    print(f"  Password: {data['admin']['password']}")
    if "superAdmin" in data:
        print(f"\n  Super admin: {data['superAdmin']['email']}")
        print(f"  Password:    {data['superAdmin']['password']}")
    if "secondOrg" in data:
        print(f"\n  Second org admin: {data['secondOrg']['admin']['email']}")
        print(f"  Jan is lid van beide orgs - org-switcher zichtbaar in topbar")
    if head_trainer:
        print(f"\n  Head-trainer (club {head_trainer['clubId']}): "
              f"{head_trainer['email']}")
        print(f"  Password: {head_trainer['password']}")
    if plain_trainer:
        print(f"\n  Trainer (gewoon, met eigen beschikbaarheid): {plain_trainer['email']}")
        print(f"  Password: {plain_trainer['password']}")
    print("\nURLs:")
    print("  Frontend:  http://localhost:5317")
    print("  API:       http://localhost:5142/swagger")
    print("  Email:     http://localhost:3001")
    print()

    if FAILED_REQUESTS:
        print(f"!!! Seed finished with {len(FAILED_REQUESTS)} failed request(s):",
              file=sys.stderr)
        for failure in FAILED_REQUESTS:
            print(f"  - {failure}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
