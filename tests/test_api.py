from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch

from app import scoring
from app.models import DayLog
from tests.conftest import auth

TODAY = date(2026, 11, 24)
ALL = sorted(set(scoring.REQUIRED) | {"gate", "bonus"})


def at_today(day=TODAY):
    return patch("app.routers.board.today_for", return_value=day), patch("app.services.today_for", return_value=day)


def test_health_and_unknown_api(client):
    h = client.get("/api/health").json()
    assert h["status"] == "ok" and h["database"] == "ok" and "postgres" not in str(h)
    assert client.get("/api/nope").status_code == 404


def test_sign_in_list_and_pin(client, family):
    names = client.get("/api/auth/members").json()
    assert [n["name"] for n in names] == ["Alpha", "Bravo", "Sierra"] and all(n["has_pin"] for n in names)
    bad = client.post("/api/auth/member", json={"member_id": family["A"].id, "pin": "9999"})
    assert bad.status_code == 401
    h = auth(client, family["A"])
    assert client.get("/api/auth/me", headers=h).json()["name"] == "Alpha"


def test_board_needs_sign_in(client, family):
    assert client.get("/api/board/leaderboard").status_code == 401
    assert client.get("/api/board/leaderboard", headers={"Authorization": "Bearer junk"}).status_code == 401


def test_pin_login_is_rate_limited(client, family):
    for _ in range(10):
        client.post("/api/auth/member", json={"member_id": family["A"].id, "pin": "0000"})
    r = client.post("/api/auth/member", json={"member_id": family["A"].id, "pin": "1234"})
    assert r.status_code == 429


def test_member_marks_own_day_and_scores(client, family, db):
    mulk_last_night(db, family["A"])
    h = auth(client, family["A"])
    a, b = at_today()
    with a, b:
        r = client.put("/api/board/day", headers=h, json={"member_id": family["A"].id, "date": TODAY.isoformat(),
                                                           "tasks": ALL + ["hack"]})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["score"]["delta"] == 1 and body["editable"]  # the bonus only counts on the Legendary quest
        assert "hack" not in sum(([t["key"] for t in g["tasks"]] for g in body["groups"]), [])
        board = client.get("/api/board/leaderboard", headers=h).json()
    rows = board["rows"]
    alpha = next(r for r in rows if r["member"]["name"] == "Alpha")
    # base 17; 22 and 23 Nov were empty weekdays: -1 each; today's +1 arrives at midnight
    assert alpha["level"] == 17 - 2 and alpha["pending"] == 1 and alpha["is_me"]
    assert alpha["tier"]["name"] == "Gold" and alpha["week_delta"] == -2
    assert rows[0]["member"]["name"] == "Sierra" and rows[0]["rank"] == 1
    assert board["week"] == {"number": 1, "start": "2026-11-22", "days_left": 4}  # scoring began 22 Nov


def test_member_cannot_mark_others_or_old_days(client, family):
    h = auth(client, family["A"])
    a, b = at_today()
    with a, b:
        other = client.put("/api/board/day", headers=h, json={"member_id": family["B"].id, "date": TODAY.isoformat(), "tasks": []})
        assert other.status_code == 403
        old = client.put("/api/board/day", headers=h, json={"member_id": family["A"].id,
                                                             "date": (TODAY - timedelta(days=2)).isoformat(), "tasks": ["fajr"]})
        assert old.status_code == 403
        future = client.put("/api/board/day", headers=h, json={"member_id": family["A"].id,
                                                                "date": (TODAY + timedelta(days=1)).isoformat(), "tasks": []})
        assert future.status_code == 403


def test_admin_marks_any_member_any_past_day(client, family):
    h = auth(client, admin=True)
    a, b = at_today()
    with a, b:
        r = client.put("/api/board/day", headers=h, json={"member_id": family["B"].id, "date": "2026-11-22",
                                                           "tasks": ALL})
        assert r.status_code == 200 and r.json()["score"]["delta"] == 1  # no bonus off the Legendary quest


def test_admin_only_endpoints(client, family):
    hm = auth(client, family["A"])
    assert client.get("/api/admin/members", headers=hm).status_code == 403
    ha = auth(client, admin=True)
    m = client.post("/api/admin/members", headers=ha, json={"name": "Quebec", "code": "Q", "base_honor": 28, "pin": "4321"})
    assert m.status_code == 201
    assert client.post("/api/auth/member", json={"member_id": m.json()["id"], "pin": "4321"}).status_code == 200
    assert client.patch(f"/api/admin/members/{m.json()['id']}", headers=ha, json={"pin": "12"}).status_code == 422
    assert client.post("/api/admin/adjustments", headers=ha, json={"member_id": family["B"].id, "delta": 3,
                                                                    "note": "helped a lot"}).status_code == 201
    assert client.put("/api/admin/settings", headers=ha, json={"timezone": "Mars/Base"}).status_code == 400
    s = client.put("/api/admin/settings", headers=ha, json={"timezone": "Asia/Riyadh", "cut_misses": 6}).json()
    assert s["timezone"] == "Asia/Riyadh" and s["cut_misses"] == 6


def test_adjustment_changes_leaderboard(client, family):
    ha = auth(client, admin=True)
    a, b = at_today()
    with a, b:
        before = {r["member"]["name"]: r["level"] for r in client.get("/api/board/leaderboard", headers=ha).json()["rows"]}
        client.post("/api/admin/adjustments", headers=ha, json={"member_id": family["B"].id, "delta": 3})
        after = {r["member"]["name"]: r["level"] for r in client.get("/api/board/leaderboard", headers=ha).json()["rows"]}
    assert after["Bravo"] == before["Bravo"] + 3


def test_import_from_sheet(client, family, db):
    ha = auth(client, admin=True)
    tasks = "\t".join(["S, A"] + ["S"] * 17 + ["S, X"])
    text = f"11/23/2026\t{tasks}\t\t\tA\n11/30/2026\t{tasks}\n"
    r = client.post("/api/admin/import", headers=ha, json={"text": text, "start": "2026-11-19", "end": "2026-11-24"})
    assert r.status_code == 200, r.text
    assert r.json() == {"days": 1, "entries": 2, "unknown_initials": ["X"]}
    log = db.query(DayLog).filter_by(member_id=family["S"].id).one()
    assert set(log.tasks) == set(scoring.SHEET_COLUMNS)
    alpha = db.query(DayLog).filter_by(member_id=family["A"].id).one()
    assert alpha.tasks == ["gate"] and alpha.excuse


def test_history_shape(client, family):
    h = auth(client, family["A"])
    a, b = at_today()
    with a, b:
        hist = client.get("/api/board/history?days=7", headers=h).json()
    assert len(hist["dates"]) == 7 and hist["dates"][-1]["date"] == TODAY.isoformat()
    row = hist["rows"][0]["cells"]
    assert row[-1]["state"] == "open" and row[0]["state"] == "pre"


def test_first_admin_from_environment(db, monkeypatch):
    from app import main
    from app.models import Admin
    monkeypatch.setattr(main.settings, "admin_email", "Owner@Example.com")
    monkeypatch.setattr(main.settings, "admin_password", "a-long-password")
    monkeypatch.setattr(main, "SessionLocal", lambda: db)
    main.ensure_first_admin()
    assert db.query(Admin).one().email == "owner@example.com"
    main.ensure_first_admin()  # second start: no duplicate
    assert db.query(Admin).count() == 1


def mulk_last_night(db, member, day=TODAY):
    """Surah Mulk read the night before: it counts for `day`."""
    from app.models import DayLog
    db.add(DayLog(member_id=member.id, day=day - timedelta(days=1), tasks=["mulk"], excuse="", late={}))
    db.commit()


def put_day(client, h, member, day, tasks, excuse=""):
    return client.put("/api/board/day", headers=h, json={"member_id": member.id, "date": day.isoformat(),
                                                          "tasks": tasks, "excuse": excuse})


def test_makeup_depends_on_rank(client, family, db):
    """Bravo (Good Honor) may make up 1 task the next day; Sierra (Highest Honor) 2."""
    family["B"].base_honor, family["S"].base_honor = 13, 56  # after Sun/Mon cuts: XI (Silver) and LIV (Sapphire)
    db.commit()
    mon, tue = date(2026, 11, 23), TODAY
    hb, hs = auth(client, family["B"]), auth(client, family["S"])
    a, b = at_today(mon)
    with a, b:
        put_day(client, hb, family["B"], mon, ["gate", "fajr"])
        put_day(client, hs, family["S"], mon, ["gate", "fajr"])
    a, b = at_today(tue)
    with a, b:
        view = client.get(f"/api/board/day?member_id={family['B'].id}&date={mon}", headers=hb).json()
        assert view["mode"] == "makeup" and view["makeup_left"] == 1 and not view["excuse_editable"]
        assert put_day(client, hb, family["B"], mon, ["gate", "fajr", "yaseen"]).status_code == 200
        r = put_day(client, hb, family["B"], mon, ["gate", "fajr", "yaseen", "dalail"])
        assert r.status_code == 403 and "next day" in r.json()["detail"]
        assert put_day(client, hs, family["S"], mon, ["gate", "fajr", "yaseen", "dalail"]).status_code == 200
        # cannot untick what was ticked on the day, cannot make up the bonus, cannot add an excuse later
        assert put_day(client, hb, family["B"], mon, ["gate", "yaseen"]).status_code == 403
        r = put_day(client, hs, family["S"], mon, ["gate", "fajr", "yaseen", "dalail", "bonus"])  # the bonus can't be made up
        assert r.status_code == 403
        assert put_day(client, hb, family["B"], mon, ["gate", "fajr", "yaseen"], "sick").status_code == 403
        # a made-up task can be unticked again
        assert put_day(client, hb, family["B"], mon, ["gate", "fajr"]).status_code == 200
    log = db.query(DayLog).filter_by(member_id=family["S"].id, day=mon).one()
    assert log.late == {"yaseen": "2026-11-24", "dalail": "2026-11-24"}


def test_lowest_rank_cannot_make_up(client, family, db):
    from app.models import Member
    m = Member(name="Zulu", code="Zu", base_honor=2, pin_hash=family["A"].pin_hash, created_at=family["A"].created_at)
    db.add(m)
    db.commit()
    h = auth(client, m)
    a, b = at_today()
    with a, b:
        view = client.get(f"/api/board/day?member_id={m.id}&date=2026-11-23", headers=h).json()
        assert view["mode"] == "locked" and view["makeup_left"] == 0
        r = put_day(client, h, m, date(2026, 11, 23), ["fajr"])
        assert r.status_code == 403 and "Silver" in r.json()["detail"]


def test_legendary_quest_flow(client, family, db):
    from app.models import Member
    m = Member(name="Delta", code="D", base_honor=94, pin_hash=family["A"].pin_hash, created_at=family["A"].created_at)
    db.add(m)
    db.commit()
    h = auth(client, m)
    a, b = at_today()
    with a, b:
        assert client.post("/api/board/quest", headers=auth(client, family["B"]), json={"member_id": m.id}).status_code == 403
        lb = client.get("/api/board/leaderboard", headers=h).json()["rows"]
        me = next(r for r in lb if r["is_me"])
        # 22 & 23 Nov were empty: 94 - 2 = 92 (Diamond), so no quest yet
        assert me["level"] == 92 and not me["can_start_quest"]
    m.base_honor = 97
    db.commit()
    a, b = at_today()
    with a, b:
        me = next(r for r in client.get("/api/board/leaderboard", headers=h).json()["rows"] if r["is_me"])
        assert me["tier"]["key"] == "obsidian" and me["can_start_quest"]
        q = client.post("/api/board/quest", headers=h, json={"member_id": m.id}).json()
        assert q["level"] == 1 and q["quest"]["active"] and q["tier"]["key"] == "bronze"
        assert client.post("/api/board/quest", headers=h, json={"member_id": m.id}).status_code == 400
        quest = next(x for x in client.get("/api/board/achievements", headers=h).json()["items"] if x["key"] == "quest")
        assert quest["unlocked"] and quest["gems"] == 500  # starting the quest is the greatest achievement


def test_avatar(client, family):
    h = auth(client, family["A"])
    assert client.put("/api/board/avatar", headers=h, json={"avatar": "lion"}).status_code == 400  # Common now: buy it first
    assert client.put("/api/board/avatar", headers=h, json={"avatar": ""}).json() == {"avatar": ""}  # Plain is free
    assert client.put("/api/board/avatar", headers=h, json={"avatar": "<b>"}).status_code == 400
    assert client.put("/api/board/avatar", headers=auth(client, admin=True), json={"avatar": "lion"}).status_code == 400


def test_migrations_run_on_a_fresh_database(tmp_path, monkeypatch):
    from sqlalchemy import create_engine, inspect

    from app import main
    url = f"sqlite:///{tmp_path}/fresh.db"
    monkeypatch.setenv("DATABASE_URL", url)
    from app.config import get_settings
    get_settings.cache_clear()
    try:
        main.run_migrations()
    finally:
        get_settings.cache_clear()
    cols = {c["name"] for c in inspect(create_engine(url)).get_columns("day_logs")}
    assert {"late", "tasks", "excuse"} <= cols


def test_misconfigured_production_explains_itself(client, monkeypatch):
    from app import main
    monkeypatch.setattr(main, "CONFIG_PROBLEMS", ["SECRET_KEY is missing or shorter than 32 characters"])
    monkeypatch.setattr(main, "STARTUP_PROBLEMS", ["SECRET_KEY is missing or shorter than 32 characters"])
    monkeypatch.setitem(main._state, "ready", False)
    h = client.get("/api/health").json()
    assert h["status"] == "needs setup" and "SECRET_KEY" in h["problems"][0] and h["setup"] == "not done yet"
    r = client.get("/api/auth/members")
    assert r.status_code == 503 and "not set up" in r.json()["detail"]


def test_sleeping_database_is_retried(client, monkeypatch):
    """A free Neon database can refuse the first connections while it wakes up."""
    from sqlalchemy.exc import OperationalError

    from app import main
    calls = {"n": 0}

    def flaky():
        calls["n"] += 1
        if calls["n"] <= 3:
            raise OperationalError("SELECT 1", {}, Exception('connection to server at "ep-x.neon.tech" failed: timeout'))

    monkeypatch.setattr(main, "run_migrations", flaky)
    monkeypatch.setattr(main.settings, "run_migrations", True)
    monkeypatch.setattr(main.time, "sleep", lambda s: None)
    monkeypatch.setitem(main._state, "ready", False)
    monkeypatch.setitem(main._state, "last_try", 0.0)
    assert main.ensure_ready(force=True) is False  # three quick attempts all fail
    assert "neon.tech" not in main.STARTUP_PROBLEMS[0] and "OperationalError" in main.STARTUP_PROBLEMS[0]
    assert client.get("/api/auth/members").status_code == 503  # retried too soon: still waiting
    monkeypatch.setitem(main._state, "last_try", 0.0)
    assert client.get("/api/auth/members").status_code == 200  # next try succeeds
    assert main.STARTUP_PROBLEMS == [] and main._state["ready"]


def test_member_without_initials_gets_hidden_tag(client, family):
    ha = auth(client, admin=True)
    a = client.post("/api/admin/members", headers=ha, json={"name": "Amir", "base_honor": 1, "pin": "1111"}).json()
    b = client.post("/api/admin/members", headers=ha, json={"name": "Amina", "base_honor": 1, "pin": "2222"}).json()
    assert a["code"] and b["code"] and a["code"].lower() != b["code"].lower()
    assert a["code"].lower() != "a"  # "A" is Alpha's already


def test_import_with_letter_mapping(client, family, db):
    ha = auth(client, admin=True)
    tasks = "\t".join(["S, Q"] + ["Q"] * 17 + ["Q"])
    text = f"11/23/2026\t{tasks}\n"
    prev = client.post("/api/admin/import/preview", headers=ha, json={"text": text}).json()
    assert prev == {"days": 1, "first": "2026-11-23", "last": "2026-11-23", "letters": ["Q", "S"]}
    r = client.post("/api/admin/import", headers=ha, json={"text": text, "start": "2026-11-23", "end": "2026-11-23",
                                                           "mapping": {"Q": family["B"].id}})
    assert r.json() == {"days": 1, "entries": 1, "unknown_initials": ["S"]}
    log = db.query(DayLog).filter_by(member_id=family["B"].id).one()
    assert set(log.tasks) == set(scoring.SHEET_COLUMNS)


def test_one_missed_task_cuts_honor(client, family):
    """Default rule: a finished weekday with any task not done is −1 Honor."""
    h = auth(client, admin=True)
    nearly = [k for k in ALL if k not in ("mulk", "bonus")]  # pledge + 16 of 17 tasks
    a, b = at_today()
    with a, b:
        r = client.put("/api/board/day", headers=h, json={"member_id": family["B"].id, "date": "2026-11-23", "tasks": nearly})
        assert r.json()["score"]["cut"] == -1 and r.json()["score"]["delta"] == -1
        today = client.put("/api/board/day", headers=h, json={"member_id": family["B"].id, "date": TODAY.isoformat(), "tasks": nearly})
        assert today.json()["score"]["cut"] == 0  # today is still open


def test_week_number_counts_from_scoring_start():
    from app.services import week_info
    start = date(2026, 11, 25)  # a Wednesday: its week (from Sunday 22 Nov) is Week 1
    assert week_info(date(2026, 11, 28), start)["number"] == 1
    assert week_info(date(2026, 11, 29), start)["number"] == 2  # next Sunday
    assert week_info(date(2026, 12, 13), start)["number"] == 4


def test_new_member_is_not_cut_for_days_before_joining(client, family, db):
    from datetime import datetime, timezone

    from app.models import Member
    m = Member(name="Tom", code="T", base_honor=5, pin_hash=family["A"].pin_hash,
               created_at=datetime(2026, 11, 24, 9, 0, tzinfo=timezone.utc))
    db.add(m)
    db.commit()
    a, b = at_today()
    with a, b:
        rows = client.get("/api/board/leaderboard", headers=auth(client, admin=True)).json()["rows"]
        hist = client.get("/api/board/history?days=4", headers=auth(client, admin=True)).json()
    assert next(r for r in rows if r["member"]["name"] == "Tom")["level"] == 5  # 22 & 23 Nov not counted
    tom = next(r for r in hist["rows"] if r["member"]["name"] == "Tom")["cells"]
    assert [c["state"] for c in tom] == ["pre", "pre", "pre", "open"]


def test_profile_frames_and_themes_unlock_by_rank(client, family):
    h = auth(client, family["A"])  # Alpha: base 10 (Gold), 8 after two empty days: Gold
    a, b = at_today()
    with a, b:
        prof = client.get("/api/board/profile", headers=h).json()
        assert prof["member"]["name"] == "Alpha" and prof["tier"]["key"] == "gold"
        frames = {f["key"]: f["available"] for f in prof["frames"]}
        themes = {t["key"]: t["available"] for t in prof["themes"]}
        assert frames["plain"] and frames["silver"] and frames["gold"] and not frames["ruby"] and not frames["galaxy"]
        assert "classic" not in themes and themes["bronze"] and themes["gold"] and not themes["obsidian"] and not themes["ocean"]
        assert client.put("/api/board/profile", headers=h, json={"frame": "silver", "avatar": "", "theme": "gold"}).status_code == 200
        assert client.put("/api/board/profile", headers=h, json={"frame": "ruby"}).status_code == 403
        assert client.put("/api/board/profile", headers=h, json={"theme": "ocean"}).status_code == 403
        assert client.put("/api/board/profile", headers=h, json={"frame": "neon"}).status_code == 400
        row = next(r for r in client.get("/api/board/leaderboard", headers=h).json()["rows"] if r["is_me"])
        info = client.get("/api/board/today", headers=h).json()
    assert row["member"]["frame"] == "silver" and row["member"]["avatar"] == "" and info["viewer"]["theme"] == "gold"
    assert client.get("/api/board/profile", headers=auth(client, admin=True)).status_code == 400


def test_shop_spends_gems(client, family, db):
    h = auth(client, family["S"])  # Sierra
    a, b = at_today()
    with a, b:
        # earn: 18 ticks a day = 90 gems a day (Monday filled in by the admin), plus any new-level rewards
        put_day(client, auth(client, admin=True), family["S"], date(2026, 11, 23), ALL)
        put_day(client, h, family["S"], TODAY, ALL)
        from app.models import DailyClaim
        db.add(DailyClaim(member_id=family["S"].id, day=TODAY - timedelta(days=5), gems=100))  # an earlier streak chest
        db.commit()
        prof = client.get("/api/board/profile", headers=h).json()
        earned = prof["gems"]["earned"]
        assert prof["gems"]["today"] == 90 and prof["gems"]["balance"] == earned  # 18 ticks (the bonus is open to all now)
        too_dear = client.post("/api/board/shop/buy", headers=h, json={"kind": "frame", "key": "galaxy"})
        assert too_dear.status_code == 400 and "more gems" in too_dear.json()["detail"]
        assert client.post("/api/board/shop/buy", headers=h, json={"kind": "frame", "key": "gold"}).status_code == 400  # earned, not sold
        r = client.post("/api/board/shop/buy", headers=h, json={"kind": "avatar", "key": "panda"})
        assert r.status_code == 200 and r.json()["gems"]["balance"] == earned - 100 and r.json()["member"]["avatar"] == "panda"
        assert client.post("/api/board/shop/buy", headers=h, json={"kind": "avatar", "key": "panda"}).status_code == 400
        # unticking tasks takes their gems back
        put_day(client, h, family["S"], TODAY, [])
        assert client.get("/api/board/profile", headers=h).json()["gems"]["today"] == 0


def test_admin_edits_tasks(client, family):
    ha, hm = auth(client, admin=True), auth(client, family["A"])
    assert client.get("/api/admin/tasks", headers=hm).status_code == 403
    a, b = at_today()
    with a, b, patch("app.routers.admin.today_for", return_value=TODAY):
        tasks = client.get("/api/admin/tasks", headers=ha).json()
        assert len(tasks) == 17 and tasks[3]["shown_today"] == "251 × Darood Sharif"  # the Bronze number
        assert [{"rank": r["rank"], "label": r["label"]} for r in tasks[3]["by_rank"][:3]] == [
            {"rank": "bronze", "label": "251 × Darood Sharif"}, {"rank": "silver", "label": "276 × Darood Sharif"},
            {"rank": "gold", "label": "301 × Darood Sharif"}]
        # Darood: 300 at Bronze, +20 for each rank above; no more daily growth
        r = client.patch("/api/admin/tasks/darood", headers=ha, json={"number_today": 300, "rank_step": 20, "step": 2}).json()
        assert r["shown_today"] == "300 × Darood Sharif" and r["shown_tomorrow"] == "300 × Darood Sharif" and r["step"] == 0
        # push-ups: keep the number, change the per-rank step
        r = client.patch("/api/admin/tasks/push", headers=ha, json={"rank_step": 3}).json()
        assert r["number_today"] == 10 and r["by_rank"][1]["label"] == "13 push-ups"
        # new task with a number
        new = client.post("/api/admin/tasks", headers=ha, json={"label": "Squats", "group": "Fitness", "fitness": True,
                                                                "number_today": 10, "step": 1}).json()
        assert new["shown_today"] == "10 Squats" and new["key"] == "squats"
        client.patch("/api/admin/tasks/squats", headers=ha, json={"move": -1})
        # remove a task; rename another
        assert client.delete("/api/admin/tasks/milk", headers=ha).status_code == 204
        client.patch("/api/admin/tasks/lang", headers=ha, json={"label": "Arabic class"})
        view = client.get(f"/api/board/day?member_id={family['A'].id}", headers=hm).json()
    labels = [t["label"] for g in view["groups"] for t in g["tasks"]]
    # Alpha is Gold (two ranks above Bronze): Darood 300 + 2 × 20
    assert "340 × Darood Sharif" in labels and "10 Squats" in labels and "Milk" not in labels and "Arabic class" in labels
    assert labels.index("10 Squats") < labels.index("20 s mountain climbers")
    assert view["score"]["of"] == 17  # 17 - Milk + Squats


def test_new_task_counts_for_the_day(client, family, db):
    mulk_last_night(db, family["A"])
    ha = auth(client, admin=True)
    a, b = at_today()
    with a, b, patch("app.routers.admin.today_for", return_value=TODAY):
        client.post("/api/admin/tasks", headers=ha, json={"label": "Read a hadith"})
        r = client.put("/api/board/day", headers=ha, json={"member_id": family["A"].id, "date": TODAY.isoformat(), "tasks": ALL})
        assert r.json()["score"]["done"] == 17 and r.json()["score"]["of"] == 18 and r.json()["score"]["gain"] == 0
        r = client.put("/api/board/day", headers=ha, json={"member_id": family["A"].id, "date": TODAY.isoformat(),
                                                           "tasks": ALL + ["readahadith"]})
        assert r.json()["score"]["gain"] == 1


def test_rank_up_show_is_owed_once_and_follows_the_member(client, family):
    h, ha = auth(client, family["B"]), auth(client, admin=True)  # Bravo: Silver
    a, b = at_today()
    with a, b:
        first = client.get("/api/board/profile", headers=h).json()
        assert first["celebrate"] is None  # where you start gets no show
        client.post("/api/admin/adjustments", headers=ha, json={"member_id": family["B"].id, "delta": 7})
        prof = client.get("/api/board/profile", headers=h).json()
        assert prof["tier"]["key"] == "gold"
        assert prof["celebrate"]["tier"] == "gold" and prof["celebrate"]["reward"] >= 0
        # Still owed on another device until watched.
        assert client.get("/api/board/profile", headers=auth(client, family["B"])).json()["celebrate"]["tier"] == "gold"
        assert client.post("/api/board/profile/celebrated", headers=h).json()["celebrate"] is None
        assert client.get("/api/board/profile", headers=h).json()["celebrate"] is None
        # Dropping a rank is noted silently; climbing back earns the show again.
        client.post("/api/admin/adjustments", headers=ha, json={"member_id": family["B"].id, "delta": -7})
        assert client.get("/api/board/profile", headers=h).json()["celebrate"] is None
        client.post("/api/admin/adjustments", headers=ha, json={"member_id": family["B"].id, "delta": 7})
        assert client.get("/api/board/profile", headers=h).json()["celebrate"]["tier"] == "gold"


def test_new_member_climbing_before_first_login_gets_the_show(client, family):
    ha = auth(client, admin=True)
    a, b = at_today()
    with a, b:
        m = client.post("/api/admin/members", headers=ha, json={"name": "Tango", "pin": "1234", "base_honor": 2}).json()
        client.post("/api/admin/adjustments", headers=ha, json={"member_id": m["id"], "delta": 6})
        tok = client.post("/api/auth/member", json={"member_id": m["id"], "pin": "1234"}).json()["token"]
        prof = client.get("/api/board/profile", headers={"Authorization": "Bearer " + tok}).json()
    assert prof["tier"]["key"] == "silver" and prof["celebrate"]["tier"] == "silver"


def test_bonus_only_on_the_legendary_quest(client, family, db):
    mulk_last_night(db, family["A"])
    h = auth(client, family["A"])
    a, b = at_today()
    with a, b:
        r = client.put("/api/board/day", headers=h, json={"member_id": family["A"].id, "date": TODAY.isoformat(),
                                                           "tasks": ALL + ["bonus"]})
        assert r.status_code == 200 and r.json()["bonus"]["done"] and not r.json()["bonus"]["honor"] and r.json()["score"]["delta"] == 1
        assert client.get("/api/board/today", headers=h).json()["bonus"]["on"] is False


def test_special_period_pauses_and_shrinks_tasks(client, family, db):
    mulk_last_night(db, family["A"])
    ha, h = auth(client, admin=True), auth(client, family["A"])
    a, b = at_today()
    with a, b:
        r = client.post("/api/admin/periods", headers=ha, json={"name": "Ramadan", "start": TODAY.isoformat(),
                        "end": (TODAY + timedelta(days=29)).isoformat(), "off": ["lap", "jj"], "numbers": {"push": 5}})
        assert r.status_code == 201, r.text
        view = client.get(f"/api/board/day?member_id={family['A'].id}", headers=h).json()
        keys = [t["key"] for g in view["groups"] for t in g["tasks"] if not t.get("paused")]
        paused = {t["key"]: t["paused"] for g in view["groups"] for t in g["tasks"] if t.get("paused")}
        assert "lap" not in keys and "jj" not in keys and view["score"]["of"] == 15
        assert set(paused) == {"lap", "jj"} and all(paused.values())  # shown crossed out, with the period's name
        lighter = [t for g in view["groups"] for t in g["tasks"] if t.get("lighter")]
        assert lighter and all(t["lighter"]["less"] > 0 and t["lighter"]["was"] != t["label"] for t in lighter)
        push = next(t for g in view["groups"] for t in g["tasks"] if t["key"] == "push")
        assert push["label"].startswith("5 ") and view["periods"][0]["name"] == "Ramadan"
        done = [k for k in ALL if k not in ("lap", "jj")]
        r = put_day(client, h, family["A"], TODAY, done)
        assert r.json()["score"]["gain"] == 1
        assert client.post("/api/admin/periods", headers=ha, json={"name": "x", "start": TODAY.isoformat(),
                           "end": (TODAY - timedelta(days=1)).isoformat(), "off": ["lap"]}).status_code == 400
        pid = client.get("/api/admin/periods", headers=ha).json()[0]["id"]
        assert client.delete(f"/api/admin/periods/{pid}", headers=ha).status_code == 204


def test_special_period_for_chosen_members_only(client, family, db):
    ha = auth(client, admin=True)
    a, b = at_today()
    with a, b:
        r = client.post("/api/admin/periods", headers=ha, json={"name": "Sick week", "start": TODAY.isoformat(),
                        "end": TODAY.isoformat(), "off": ["lap"], "members": [family["A"].id]})
        assert r.status_code == 201 and r.json()["members"] == [family["A"].id]
        keys = lambda m: [t["key"] for g in client.get(f"/api/board/day?member_id={m.id}", headers=ha).json()["groups"] for t in g["tasks"] if not t.get("paused")]
        assert "lap" not in keys(family["A"]) and "lap" in keys(family["B"])
        assert client.post("/api/admin/periods", headers=ha, json={"name": "x", "start": TODAY.isoformat(),
                           "end": TODAY.isoformat(), "off": ["lap"], "members": ["nobody"]}).status_code == 400


def test_member_excuses_one_task_with_a_reason(client, family, db):
    mulk_last_night(db, family["A"])
    h, ha = auth(client, family["A"]), auth(client, admin=True)
    a, b = at_today()
    with a, b:
        done = [k for k in ALL if k != "fajr"]
        r = client.put("/api/board/day", headers=h, json={"member_id": family["A"].id, "date": TODAY.isoformat(),
                                                          "tasks": done, "task_excuses": {"fajr": "Travelling"}})
        body = r.json()
        assert body["score"]["gain"] == 1 and body["score"]["of"] == 16 and body["task_excuses"] == {"fajr": "Travelling"}
        fajr = next(t for g in body["groups"] for t in g["tasks"] if t["key"] == "fajr")
        assert fajr["excused"] == "Travelling" and not fajr["done"]
        # Ticking other things keeps the excuse unless it is sent again.
        r = put_day(client, h, family["A"], TODAY, done)
        assert r.json()["task_excuses"] == {"fajr": "Travelling"}
        row = next(x for x in client.get("/api/board/leaderboard", headers=ha).json()["rows"] if x["member"]["name"] == "Alpha")
        assert row["excused_today"][0]["reason"] == "Travelling"
        assert "excused_today" not in client.get("/api/board/leaderboard", headers=h).json()["rows"][0]
        # A finished day can't get a new excuse from a member.
        r = client.put("/api/board/day", headers=h, json={"member_id": family["A"].id, "date": (TODAY - timedelta(days=1)).isoformat(),
                                                          "tasks": ["mulk"], "task_excuses": {"fajr": "late"}})
        assert r.status_code == 403


def test_achievements_unlock_from_history_and_pay_once(client, family, db):
    mulk_last_night(db, family["A"])
    h, ha = auth(client, family["A"]), auth(client, admin=True)  # Alpha started at Gold
    a, b = at_today()
    with a, b:
        data = client.get("/api/board/achievements", headers=h).json()
        got = {x["key"]: x for x in data["items"]}
        assert got["gold"]["unlocked"] and got["silver"]["unlocked"] and not got["spark"]["unlocked"]
        assert data["total"] == len(data["items"]) >= 20
        put_day(client, h, family["A"], TODAY, ALL)  # a perfect day
        got = {x["key"]: x for x in client.get("/api/board/achievements", headers=h).json()["items"]}
        assert got["spark"]["unlocked"] and got["days10"]["progress"] == 1
        before = client.get("/api/board/profile", headers=h).json()
        assert before["achievements_ready"] >= 3
        client.post("/api/board/achievements/spark/claim", headers=h)
        after = client.get("/api/board/profile", headers=h).json()
        assert after["gems"]["balance"] == before["gems"]["balance"] + 15
        assert client.post("/api/board/achievements/spark/claim", headers=h).status_code == 400
        assert client.post("/api/board/achievements/days100/claim", headers=h).status_code == 400
        # Parents can look at a member's achievements.
        assert client.get(f"/api/board/achievements?member_id={family['A'].id}", headers=ha).json()["member"]["name"] == "Alpha"


def test_oath_needs_i_swear_and_the_tour_is_remembered(client, family):
    h = auth(client, family["A"])
    a, b = at_today()
    with a, b:
        prof = client.get("/api/board/profile", headers=h).json()
        assert prof["oath"] is False and prof["toured"] is False
        assert client.post("/api/board/oath", headers=h, json={"words": "i promise"}).status_code == 400
        assert client.post("/api/board/oath", headers=h, json={"words": "  i   swear "}).json()["oath"] is True
        assert client.post("/api/board/toured", headers=h).json()["toured"] is True
        assert client.post("/api/board/oath", headers=auth(client, admin=True), json={"words": "I SWEAR"}).status_code == 400


def test_quest_resets_to_one_even_after_a_parent_raised_them_today(client, family, db):
    ha = auth(client, admin=True)
    m = family["B"]  # Bravo, base 10
    a, b = at_today()
    with a, b, patch("app.routers.admin.today_for", return_value=TODAY):
        client.post("/api/admin/adjustments", headers=ha, json={"member_id": m.id, "delta": 85, "note": "to Obsidian"})
        from app.models import Adjustment
        for adj in db.query(Adjustment).all():  # made this morning (the test clock is fixed on TODAY)
            adj.created_at = datetime(TODAY.year, TODAY.month, TODAY.day, 9, tzinfo=timezone.utc)
        db.commit()
        h = auth(client, m)
        me = next(r for r in client.get("/api/board/leaderboard", headers=h).json()["rows"] if r["is_me"])
        assert me["tier"]["key"] == "obsidian" and me["can_start_quest"]
        q = client.post("/api/board/quest", headers=h, json={"member_id": m.id}).json()
        assert q["level"] == 1 and q["tier"]["key"] == "bronze" and q["quest"]["active"] and q["label"] == "+I"
        # A parent's change after the quest started still counts.
        client.post("/api/admin/adjustments", headers=ha, json={"member_id": m.id, "delta": 2, "note": "well done"})
        late = db.query(Adjustment).filter(Adjustment.delta == 2).one()
        late.created_at = datetime.now(timezone.utc)  # after the quest started
        db.commit()
        me = next(r for r in client.get("/api/board/leaderboard", headers=h).json()["rows"] if r["is_me"])
        assert me["level"] == 3


def test_reset_tasks_to_the_original_sheet(client, family):
    ha = auth(client, admin=True)
    with patch("app.routers.admin.today_for", return_value=TODAY):
        client.patch("/api/admin/tasks/lap", headers=ha, json={"label": "1"})  # a mistake like "2 1"
        client.post("/api/admin/tasks", headers=ha, json={"label": "Extra"})
        out = client.post("/api/admin/tasks/reset", headers=ha).json()
    keys = [t["key"] for t in out]
    assert keys == [t.key for t in scoring.DEFAULT_SPECS]
    lap = next(t for t in out if t["key"] == "lap")
    assert lap["label"] == "{n} laps" and lap["number_today"] is not None
    assert next(t for t in out if t["key"] == "mulk")["next_day"]
    assert client.post("/api/admin/tasks/reset", headers=auth(client, family["A"])).status_code == 403


def test_asr_before_noon_breaks_the_oath(client, family, db):
    h = auth(client, family["A"])
    a, b = at_today()
    with a, b:
        client.post("/api/board/oath", headers=h, json={"words": "I SWEAR"})
        with patch("app.routers.board.clock_for", return_value="11:30"):
            view = client.get(f"/api/board/day?member_id={family['A'].id}", headers=h).json()
            asr = next(t for g in view["groups"] for t in g["tasks"] if t["key"] == "asr")
            assert asr["not_before"] == "12:00 PM"
            r = client.put("/api/board/day", headers=h, json={"member_id": family["A"].id, "date": TODAY.isoformat(), "tasks": ["asr"]})
            assert r.status_code == 409 and r.json()["detail"].startswith("too_early")
        prof = client.get("/api/board/profile", headers=h).json()
        assert prof["oath"] is False and "Asr" in prof["oath_note"]
        with patch("app.routers.board.clock_for", return_value="12:05"):
            assert client.put("/api/board/day", headers=h, json={"member_id": family["A"].id, "date": TODAY.isoformat(), "tasks": ["asr"]}).status_code == 200
        assert client.post("/api/board/oath", headers=h, json={"words": "I SWEAR"}).json()["oath_note"] == ""
        early = next(x for x in client.get("/api/admin/members", headers=auth(client, admin=True)).json() if x["name"] == "Alpha")
        assert early["early_ticks"] == 1
        # Parents can tick it any time.
        with patch("app.routers.board.clock_for", return_value="09:00"):
            assert client.put("/api/board/day", headers=auth(client, admin=True), json={"member_id": family["B"].id, "date": TODAY.isoformat(), "tasks": ["asr"]}).status_code == 200


def test_same_level_earlier_finisher_ranks_higher(client, family, db):
    ha = auth(client, admin=True)
    a, b = at_today()
    with a, b, patch("app.routers.admin.today_for", return_value=TODAY):
        for code in ("A", "B", "S"):
            mulk_last_night(db, family[code])
        # Make Bravo and Sierra level with Alpha (base 17).
        client.patch(f"/api/admin/members/{family['B'].id}", headers=ha, json={"base_honor": 17})
        client.patch(f"/api/admin/members/{family['S'].id}", headers=ha, json={"base_honor": 17})
        rows = client.get("/api/board/leaderboard", headers=ha).json()["rows"]
        assert sorted(r["rank"] for r in rows) == [1, 2, 3]  # nobody shares a place
        put_day(client, auth(client, family["S"]), family["S"], TODAY, ALL)  # Sierra finishes first
        put_day(client, auth(client, family["B"]), family["B"], TODAY, ALL)  # then Bravo
        rows = client.get("/api/board/leaderboard", headers=ha).json()["rows"]
    order = [r["member"]["name"] for r in rows]
    assert order[:2] == ["Sierra", "Bravo"] and rows[0]["rank"] == 1 and rows[1]["rank"] == 2


PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="


def test_art_tournament(client, family):
    sat = date(2026, 11, 28)
    hs = {c: auth(client, family[c]) for c in ("A", "B", "S")}
    ha = auth(client, admin=True)
    a, b = at_today()  # Tuesday
    with a, b, patch("app.routers.events.today_for", return_value=TODAY):
        info = client.get("/api/events", headers=hs["A"]).json()
        assert info["open"] is False and info["next"] is None and info["suggested_day"] == sat.isoformat()
        assert client.post("/api/events/create", headers=hs["A"], json={"day": sat.isoformat()}).status_code == 403
        r = client.post("/api/events/create", headers=ha, json={"day": sat.isoformat(), "title": "Art Tournament", "prompt": "Your favourite animal"})
        assert r.status_code == 200 and r.json()["next"]["prompt"] == "Your favourite animal"
        assert client.post("/api/events/create", headers=ha, json={"day": sat.isoformat()}).status_code == 400  # one per day
        assert client.post("/api/events/entry", headers=hs["A"], json={"title": "Sun", "image": PNG}).status_code == 403
    a, b = at_today(sat)
    with a, b, patch("app.routers.events.today_for", return_value=sat):
        for c, t in (("A", "Sunset"), ("B", "Cat"), ("S", "Mosque")):
            assert client.post("/api/events/entry", headers=hs[c], json={"title": t, "image": PNG}).status_code == 200
        assert client.post("/api/events/entry", headers=hs["A"], json={"title": "x", "image": "data:text/html;base64,PGI+"}).status_code == 400
        info = client.get("/api/events", headers=hs["A"]).json()
        assert info["open"] and info["event"]["title"] == "Art Tournament" and len(info["current"]) == 3 and info["mine"]["title"] == "Sunset"
        assert sum(1 for e in info["current"] if e["anon"]) == 2  # members don't see who made the others
        ids = {e["member"]["name"]: e["id"] for e in client.get("/api/events", headers=auth(client, admin=True)).json()["current"]}
        img = client.get(f"/api/events/image/{ids['Bravo']}", headers=hs["A"])
        assert img.status_code == 200 and img.headers["content-type"] == "image/png"
        before = client.get("/api/board/profile", headers=hs["S"]).json()["gems"]["balance"]
        assert client.post("/api/events/judge", headers=hs["A"], json={"day": sat.isoformat(), "first": ids["Sierra"]}).status_code == 403
        client.post("/api/events/judge", headers=ha, json={"day": sat.isoformat(), "first": ids["Sierra"], "second": ids["Alpha"], "third": ids["Bravo"]})
        prof = client.get("/api/board/profile", headers=hs["S"]).json()
        assert prof["gems"]["balance"] == before + 100 and prof["event_win"]["place"] == 1
        ach = {x["key"] for x in client.get("/api/board/achievements", headers=hs["S"]).json()["items"]}
        assert not {"art1", "art2", "art3"} & ach  # no art achievements any more
        client.post(f"/api/events/seen/{prof['event_win']['id']}", headers=hs["S"])
        assert client.get("/api/board/profile", headers=hs["S"]).json()["event_win"] is None
        assert client.post("/api/events/entry", headers=hs["S"], json={"title": "again", "image": PNG}).status_code == 400  # judged
        ev = client.get("/api/events", headers=ha).json()["event"]
        client.delete(f"/api/events/{ev['id']}", headers=ha)  # its art goes too and the prizes are taken back
        assert client.get("/api/board/profile", headers=hs["S"]).json()["gems"]["balance"] == before



def test_event_times_prizes_fee_banner_and_edit(client, family, db):
    sat = date(2026, 11, 28)
    ha, h = auth(client, admin=True), auth(client, family["A"])
    a, b = at_today(sat)
    with a, b, patch("app.routers.events.today_for", return_value=sat), patch("app.routers.events.clock_for", return_value="09:00"):
        r = client.post("/api/events/create", headers=ha, json={"day": sat.isoformat(), "title": "Calligraphy", "opens": "10:00",
                        "closes": "18:00", "prize1": 200, "prize2": 80, "prize3": 30, "fee": 20, "banner": "custom", "banner_image": PNG})
        assert r.json()["event"] is None  # not taking art yet
        ev = r.json()["next"]
        assert ev["state"] == "upcoming" and ev["prizes"] == {"1": 200, "2": 80, "3": 30} and ev["fee"] == 20 and ev["banner_image"]
        assert client.get(f"/api/events/banner/{ev['id']}", headers=h).status_code == 200
        assert client.post("/api/events/entry", headers=h, json={"title": "x", "image": PNG}).status_code == 403  # not open yet
        bad = client.put(f"/api/events/{ev['id']}", headers=ha, json={"day": sat.isoformat(), "opens": "18:00", "closes": "10:00"})
        assert bad.status_code == 400
    from app.models import DailyClaim
    db.add(DailyClaim(member_id=family["A"].id, day=sat - timedelta(days=9), gems=100))
    db.commit()
    with a, b, patch("app.routers.events.today_for", return_value=sat), patch("app.routers.events.clock_for", return_value="12:00"):
        before = client.get("/api/board/profile", headers=h).json()["gems"]["balance"]
        assert client.post("/api/events/entry", headers=h, json={"title": "Bismillah", "image": PNG}).status_code == 200
        assert client.get("/api/board/profile", headers=h).json()["gems"]["balance"] == before - 20  # entry fee
        client.delete("/api/events/entry/mine", headers=h)
        assert client.get("/api/board/profile", headers=h).json()["gems"]["balance"] == before  # fee back
        client.post("/api/events/entry", headers=h, json={"title": "Bismillah", "image": PNG})
        eid = client.get("/api/events", headers=h).json()["mine"]["id"]
        client.post("/api/events/judge", headers=ha, json={"day": sat.isoformat(), "first": eid})
        assert client.get("/api/board/profile", headers=h).json()["gems"]["balance"] == before - 20 + 200
        client.put(f"/api/events/{ev['id']}", headers=ha, json={"day": sat.isoformat(), "title": "Calligraphy", "opens": "10:00",
                   "closes": "18:00", "prize1": 150, "prize2": 80, "prize3": 30, "fee": 20, "banner": "ocean"})
        assert client.get("/api/board/profile", headers=h).json()["gems"]["balance"] == before - 20 + 150  # new prize
    with a, b, patch("app.routers.events.today_for", return_value=sat), patch("app.routers.events.clock_for", return_value="18:30"):
        info = client.get("/api/events", headers=h).json()
        assert info["open"] is False and info["past"][0]["title"] == "Calligraphy"
        assert client.post("/api/events/entry", headers=auth(client, family["B"]), json={"title": "late", "image": PNG}).status_code == 403


def test_new_member_sets_own_four_digit_pin_once(client, family, db):
    ha = auth(client, admin=True)
    m = client.post("/api/admin/members", headers=ha, json={"name": "Newbie", "base_honor": 1}).json()
    assert not m["has_pin"]
    assert client.post("/api/auth/member/setup", json={"member_id": m["id"], "pin": "12345"}).status_code == 422
    assert client.post("/api/auth/member/setup", json={"member_id": m["id"], "pin": "12a4"}).status_code == 422
    r = client.post("/api/auth/member/setup", json={"member_id": m["id"], "pin": "4321"})
    assert r.status_code == 200 and r.json()["viewer"]["name"] == "Newbie"
    assert client.post("/api/auth/member/setup", json={"member_id": m["id"], "pin": "0000"}).status_code == 409
    assert client.post("/api/auth/member", json={"member_id": m["id"], "pin": "4321"}).status_code == 200


def test_quest_music_upload_is_admin_only_and_served_to_family(client, family):
    ha, h = auth(client, admin=True), auth(client, family["A"])
    assert client.get("/api/media/quest-music/info", headers=h).json()["has"] is False
    song = b"ID3" + b"\x00" * 5000
    assert client.put("/api/media/quest-music", headers={**h, "Content-Type": "audio/mpeg"}, content=song).status_code == 403
    assert client.put("/api/media/quest-music", headers={**ha, "Content-Type": "text/plain"}, content=b"hi").status_code == 400
    r = client.put("/api/media/quest-music", headers={**ha, "Content-Type": "audio/mpeg"}, content=song)
    assert r.status_code == 200 and r.json()["size"] == len(song)
    assert client.patch("/api/media/quest-music", headers=ha, json={"start": 12, "volume": 70}).json()["start"] == 12
    assert client.patch("/api/media/quest-music", headers=ha, json={"start": 12, "end": 80, "volume": 70}).json()["end"] == 80
    assert client.patch("/api/media/quest-music", headers=ha, json={"start": 12, "volume": 70, "offset_ms": 4500}).json()["offset_ms"] == 4500
    assert client.patch("/api/media/quest-music", headers=ha, json={"start": 30, "end": 20, "volume": 70}).status_code == 400
    got = client.get("/api/media/quest-music", headers=h)
    assert got.status_code == 200 and got.content == song and got.headers["content-type"] == "audio/mpeg"
    assert client.get("/api/media/quest-music").status_code == 401
    every = client.get("/api/media", headers=h).json()
    assert every["quest-music"]["has"] and every["quest-music"]["size"] == len(song) and not every["chest"]["has"]
    assert client.put("/api/media/rankup-music-gold", headers={**ha, "Content-Type": "audio/mpeg"}, content=song).status_code == 200
    assert client.get("/api/media", headers=h).json()["rankup-music-gold"]["has"]
    assert client.put("/api/media/nonsense", headers={**ha, "Content-Type": "audio/mpeg"}, content=song).status_code == 404
    assert client.delete("/api/media/quest-music", headers=ha).json()["has"] is False


def test_event_for_today_must_not_be_already_over(client, family):
    from app.routers import events as ev_mod
    ha = auth(client, admin=True)
    a, b = at_today()
    with a, b, patch.object(ev_mod, "clock_for", lambda cfg: "20:30"), patch.object(ev_mod, "today_for", lambda cfg: TODAY):
        r = client.post("/api/events/create", headers=ha, json={"day": TODAY.isoformat(), "title": "Late", "opens": "09:00", "closes": "18:00"})
        assert r.status_code == 400 and "already over" in r.json()["detail"]
        r = client.post("/api/events/create", headers=ha, json={"day": TODAY.isoformat(), "title": "Tonight", "opens": "20:00", "closes": "23:00"})
        assert r.status_code == 200 and r.json()["open"] is True and r.json()["timezone"]


def test_pillar_of_shame_locks_picture_and_frame(client, family, db):
    ha = auth(client, admin=True)
    m = client.post("/api/admin/members", headers=ha, json={"name": "Low", "pin": "1234", "base_honor": -2}).json()
    h = {"Authorization": "Bearer " + client.post("/api/auth/member", json={"member_id": m["id"], "pin": "1234"}).json()["token"]}
    prof = client.get("/api/board/profile", headers=h).json()
    assert prof["member"]["avatar"] == "👹" and prof["member"]["frame"] == "shame" and prof["member"]["shamed"]
    assert client.put("/api/board/profile", headers=h, json={"avatar": "lion"}).status_code == 403
    row = next(r for r in client.get("/api/board/leaderboard", headers=ha).json()["rows"] if r["member"]["name"] == "Low")
    assert row["member"]["avatar"] == "👹"
    assert next(x for x in client.get("/api/auth/members").json() if x["name"] == "Low")["frame"] == "shame"


def test_goblin_raid_only_comes_when_the_admin_sends_it(client, family, db):
    from app.models import Member as M
    ha = auth(client, admin=True)
    m = client.post("/api/admin/members", headers=ha, json={"name": "Faller", "pin": "1234", "base_honor": 0}).json()
    h = {"Authorization": "Bearer " + client.post("/api/auth/member", json={"member_id": m["id"], "pin": "1234"}).json()["token"]}
    row = db.get(M, m["id"]); row.gems_stolen = -500; db.commit()  # give them 500 gems to lose
    first = client.get("/api/board/profile", headers=h).json()
    assert first["raid"] is None and first["gems"]["balance"] == 500
    send = lambda **k: client.post("/api/tests/fall", headers=ha, json={"member_id": m["id"], **k})
    assert send().status_code == 400  # not on the Pillar of Shame
    fall = lambda d: client.post("/api/admin/adjustments", headers=ha, json={"member_id": m["id"], "delta": d, "note": "t"})
    fall(-1)  # to −I: nothing happens on its own
    assert client.get("/api/board/profile", headers=h).json()["raid"] is None
    listed = client.get("/api/tests/fall", headers=ha).json()
    assert [x["name"] for x in listed if not x["waiting"]].count("Faller") == 1
    send()  # Shaytan and goblins: 15–35 at −I
    one = client.get("/api/board/profile", headers=h).json()
    assert 15 <= one["raid"]["stolen"] <= 35 and one["raid"]["shaytan"] and one["raid"]["goblins"]
    assert one["gems"]["balance"] == 500 - one["raid"]["stolen"]
    assert next(x for x in client.get("/api/tests/fall", headers=ha).json() if x["name"] == "Faller")["waiting"]
    seen = client.post("/api/board/profile/raid-seen", headers=h).json()
    assert seen["raid"] is None
    fall(-1)  # to −II, sent with no Shaytan and no goblins: just the chains, nothing stolen
    send(shaytan=False, goblins=False)
    two = client.get("/api/board/profile", headers=h).json()
    assert two["raid"] == {"stolen": 0, "shaytan": False, "goblins": False} and two["gems"]["balance"] == seen["gems"]["balance"]


def test_swearing_the_oath_unlocks_the_i_swear_achievement(client, family):
    h = auth(client, family["A"])
    item = lambda: next(x for x in client.get("/api/board/achievements", headers=h).json()["items"] if x["key"] == "oath")
    assert not item()["unlocked"] and item()["gems"] == 5
    client.post("/api/board/oath", headers=h, json={"words": "I SWEAR"})
    assert item()["unlocked"]
    before = client.get("/api/board/profile", headers=h).json()["gems"]["balance"]
    client.post("/api/board/achievements/oath/claim", headers=h)
    assert client.get("/api/board/profile", headers=h).json()["gems"]["balance"] == before + 5


def test_dalilul_khairat_has_the_days_video_link(client, family):
    from app.scoring import DALAIL_LINKS
    h, ha = auth(client, family["A"]), auth(client, admin=True)
    a, b = at_today()
    with a, b:
        view = client.get(f"/api/board/day?member_id={family['A'].id}", headers=h).json()
        dal = next(t for g in view["groups"] for t in g["tasks"] if t["key"] == "dalail")
        assert dal["link"] == DALAIL_LINKS[TODAY.weekday()]
        tasks = client.get("/api/admin/tasks", headers=ha).json()
        assert next(t for t in tasks if t["key"] == "dalail")["links"][6].endswith("t=492s")
        links = [""] * 7
        links[TODAY.weekday()] = "https://example.com/v"
        assert client.patch("/api/admin/tasks/dalail", headers=ha, json={"links": links}).status_code == 200
        dal = next(t for g in client.get(f"/api/board/day?member_id={family['A'].id}", headers=h).json()["groups"]
                   for t in g["tasks"] if t["key"] == "dalail")
        assert dal["link"] == "https://example.com/v"
        assert client.patch("/api/admin/tasks/dalail", headers=ha, json={"links": ["javascript:x"]}).status_code == 422


def test_free_and_achievement_pictures(client, family):
    h = auth(client, family["A"])
    pics = {x["key"]: x for x in client.get("/api/board/profile", headers=h).json()["avatars"]}
    assert pics["bunny"]["available"] and pics["bunny"]["price"] == 0
    assert not pics["squire"]["available"] and pics["squire"]["unlock"]["name"] == "I Swear"
    assert client.put("/api/board/profile", headers=h, json={"avatar": "squire"}).status_code == 403
    assert client.post("/api/board/shop/buy", headers=h, json={"kind": "avatar", "key": "squire"}).status_code == 400
    client.post("/api/board/oath", headers=h, json={"words": "I SWEAR"})
    assert client.put("/api/board/profile", headers=h, json={"avatar": "squire"}).status_code == 200
    assert client.put("/api/board/profile", headers=h, json={"avatar": "bunny"}).status_code == 200
    assert not pics["eagle"]["available"] and pics["eagle"]["unlock"]["key"] == "shop1"


def test_ticking_a_video_task_before_watching_means_swearing_again(client, family, db, watch_rule):
    h = auth(client, family["A"])
    a, b = at_today()
    with a, b:
        client.post("/api/board/oath", headers=h, json={"words": "I swear"})
        r = put_day(client, h, family["A"], TODAY, ["gate", "dalail"])
        assert r.status_code == 409 and r.json()["detail"].startswith("too_early")
        assert "Dalilul Khairat" in r.json()["detail"]
        assert client.get("/api/board/profile", headers=h).json()["oath"] is False
        client.post("/api/board/oath", headers=h, json={"words": "I swear"})
        w = client.post("/api/board/watched", headers=h,
                        json={"member_id": family["A"].id, "date": TODAY.isoformat(), "task": "dalail"})
        assert w.status_code == 200
        dal = next(t for g in client.get(f"/api/board/day?member_id={family['A'].id}", headers=h).json()["groups"]
                   for t in g["tasks"] if t["key"] == "dalail")
        assert dal["watched"] is True
        assert put_day(client, h, family["A"], TODAY, ["gate", "dalail"]).status_code == 200
        assert client.post("/api/board/watched", headers=auth(client, family["B"]),
                           json={"member_id": family["A"].id, "date": TODAY.isoformat(), "task": "dalail"}).status_code == 403


def test_announcements(client, family):
    h, ha = auth(client, family["A"]), auth(client, admin=True)
    assert client.post("/api/news", headers=h, json={"title": "x"}).status_code == 403
    r = client.post("/api/news", headers=ha, json={"title": "Trip on Sunday", "body": "Zoo!", "emoji": "🦁"})
    assert r.status_code == 201
    pin = client.post("/api/news", headers=ha, json={"title": "Rules", "pinned": True}).json()
    got = client.get("/api/news", headers=h).json()
    assert got["unread"] == 2 and got["items"][0]["title"] == "Rules"
    client.post("/api/news/seen", headers=h)
    assert client.get("/api/news", headers=h).json()["unread"] == 0
    assert client.patch(f"/api/news/{pin['id']}", headers=ha, json={"pinned": False}).json()["pinned"] is False
    assert client.delete(f"/api/news/{pin['id']}", headers=ha).status_code == 204
    assert [i["title"] for i in client.get("/api/news", headers=ha).json()["items"]] == ["Trip on Sunday"]


def test_only_godfathers_get_the_godfather_frame(client, family):
    h, ha = auth(client, family["A"]), auth(client, admin=True)
    frames = [f["key"] for f in client.get("/api/board/profile", headers=h).json()["frames"]]
    assert "godfather" not in frames
    assert client.put("/api/board/profile", headers=h, json={"frame": "godfather"}).status_code == 403
    assert client.post("/api/board/shop/buy", headers=h, json={"kind": "frame", "key": "godfather"}).status_code == 400
    assert client.patch(f"/api/admin/members/{family['A'].id}", headers=h, json={"godfather": True}).status_code == 403
    assert client.patch(f"/api/admin/members/{family['A'].id}", headers=ha, json={"godfather": True}).json()["godfather"] is True
    prof = client.get("/api/board/profile", headers=h).json()
    assert prof["frames"][0]["key"] == "godfather" and prof["frames"][0]["available"]
    assert client.put("/api/board/profile", headers=h, json={"frame": "godfather"}).status_code == 200
    client.patch(f"/api/admin/members/{family['A'].id}", headers=ha, json={"godfather": False})
    assert client.get("/api/board/profile", headers=h).json()["member"]["frame"] != "godfather"


def test_admin_gives_takes_and_sets_gems(client, family):
    h, ha = auth(client, family["A"]), auth(client, admin=True)
    url = f"/api/admin/members/{family['A'].id}/gems"
    assert client.post(url, headers=h, json={"delta": 50}).status_code == 403
    start = client.get("/api/board/profile", headers=h).json()["gems"]["balance"]
    assert client.post(url, headers=ha, json={"delta": 50, "note": "helped"}).json()["balance"] == start + 50
    assert client.get("/api/board/profile", headers=h).json()["gems"]["balance"] == start + 50
    assert client.post(url, headers=ha, json={"balance": 7}).json() == {"balance": 7, "delta": 7 - start - 50}
    assert client.post(url, headers=ha, json={"delta": -100}).json()["balance"] == 0  # never below 0
    assert client.get("/api/admin/gems", headers=ha).json()[family["A"].id] == 0


def test_godfather_achievement_is_only_for_godfathers(client, family):
    h, ha = auth(client, family["A"]), auth(client, admin=True)
    keys = [a["key"] for a in client.get("/api/board/achievements", headers=h).json()["items"]]
    assert "godfather" not in keys
    assert client.post("/api/board/achievements/godfather/claim", headers=h).status_code == 404
    client.patch(f"/api/admin/members/{family['A'].id}", headers=ha, json={"godfather": True})
    prof = client.get("/api/board/profile", headers=h).json()
    assert prof["godfather"] == {"is": True, "seen": False}
    before = prof["gems"]["balance"]
    gf = next(a for a in client.get("/api/board/achievements", headers=h).json()["items"] if a["key"] == "godfather")
    assert gf["unlocked"] and gf["gems"] == 113
    client.post("/api/board/achievements/godfather/claim", headers=h)
    assert client.get("/api/board/profile", headers=h).json()["gems"]["balance"] == before + 113
    client.post("/api/board/profile/godfather-seen", headers=h)
    assert client.get("/api/board/profile", headers=h).json()["godfather"]["seen"] is True


def test_before_the_program_starts_tasks_are_a_preview(client, family, db):
    from app.models import AppSettings
    cfg = db.get(AppSettings, 1)
    cfg.score_from = TODAY + timedelta(days=3)
    db.commit()
    h, ha = auth(client, family["A"]), auth(client, admin=True)
    a, b = at_today()
    with a, b:
        view = client.get(f"/api/board/day?member_id={family['A'].id}", headers=h).json()
        assert view["mode"] == "preview" and not view["editable"]
        assert client.get("/api/board/today", headers=h).json()["bonus"]["dhikr"] == "يا الله"  # counts from the start: Ya Allah first
        r = put_day(client, h, family["A"], TODAY, ["gate", "fajr"])
        assert r.status_code == 403 and "preview" in r.json()["detail"]
        assert put_day(client, ha, family["A"], TODAY, ["gate", "fajr"]).status_code == 200  # a parent still can


def test_bonus_starts_from_ya_allah_on_the_start_day(client, family):
    h = auth(client, family["A"])
    for offset, name in ((0, "يا الله"), (1, "يا رحمن"), (2, "يا رحيم")):
        a, b = at_today(date(2026, 11, 22) + timedelta(days=offset))
        with a, b:
            assert client.get("/api/board/today", headers=h).json()["bonus"]["dhikr"] == name


def test_legend_achievement_gives_1000():
    from app.achievements import BY_KEY
    assert BY_KEY["legendary"].gems == 1000


def test_a_new_members_first_day_never_costs_honor(client, family, db):
    """Added on the 24th; the clock moves on to the 25th (a time zone change, or just midnight) with nothing ticked."""
    from app.models import Member
    m = Member(name="Newbie", code="N", base_honor=0, pin_hash=family["A"].pin_hash,
               created_at=datetime(2026, 11, 24, 18, 0, tzinfo=timezone.utc), seen_rank="member")
    db.add(m)
    db.commit()
    h = auth(client, m)
    a, b = at_today(TODAY + timedelta(days=1))
    with a, b:
        prof = client.get("/api/board/profile", headers=h).json()
    assert prof["level"] == 0 and prof["tier"]["key"] == "member"
    assert not prof.get("raid")


def test_an_undone_fall_calls_the_goblins_off(client, family, db):
    m = family["A"]
    m.raid_owed, m.gems_stolen, m.raid_depth = 20, 20, -1  # a raid recorded but not yet shown
    db.commit()
    h = auth(client, m)
    a, b = at_today()
    with a, b:
        prof = client.get("/api/board/profile", headers=h).json()
    db.refresh(m)
    assert not prof.get("raid") and m.gems_stolen == 0 and m.raid_owed == -1


def test_admin_can_switch_to_dark(client, family):
    ha, h = auth(client, admin=True), auth(client, family["A"])
    assert client.get("/api/board/today", headers=ha).json()["viewer"]["theme"] == "white"
    assert client.put("/api/admin/theme", headers=ha, json={"theme": "dark"}).json() == {"theme": "dark"}
    assert client.get("/api/board/today", headers=ha).json()["viewer"]["theme"] == "dark"
    assert client.put("/api/admin/theme", headers=ha, json={"theme": "pink"}).status_code == 422
    assert client.put("/api/admin/theme", headers=h, json={"theme": "dark"}).status_code == 403


def test_community_posts_pictures_wins_and_likes(client, family, db):
    from app.models import Event, EventEntry
    h, hb, ha = auth(client, family["A"]), auth(client, family["B"]), auth(client, admin=True)
    a, b = at_today()
    with a, b:
        client.post("/api/board/oath", headers=h, json={"words": "I swear"})
        assert client.put("/api/board/profile", headers=h, json={"avatar": "cat"}).status_code == 200
        assert client.put("/api/board/profile", headers=h, json={"avatar": "bunny"}).status_code == 200  # merged
    feed = client.get("/api/news", headers=hb).json()["items"]
    pics = [x for x in feed if x["kind"] == "picture"]
    assert len(pics) == 1 and pics[0]["data"]["avatar"] == "bunny" and pics[0]["member"]["name"] == "Alpha"
    pid = pics[0]["id"]
    assert client.post(f"/api/news/{pid}/like", headers=hb).json() == {"likes": 1, "liked": True, "likers": ["Bravo"]}
    client.post(f"/api/news/{pid}/like", headers=ha)
    item = next(x for x in client.get("/api/news", headers=hb).json()["items"] if x["id"] == pid)
    assert item["likes"] == 2 and item["liked"] and item["likers"] == ["Bravo", "Parent"]
    assert client.post(f"/api/news/{pid}/like", headers=hb).json()["liked"] is False  # un-like
    # 1st place in a tournament
    sat = date(2026, 11, 28)
    db.add(Event(day=sat, title="Art Tournament"))
    e1 = EventEntry(event_day=sat, member_id=family["A"].id, title="Sunset", image=b"x")
    e2 = EventEntry(event_day=sat, member_id=family["B"].id, title="Cat", image=b"x")
    db.add_all([e1, e2])
    db.commit()
    assert client.post("/api/events/judge", headers=ha, json={"day": sat.isoformat(), "first": e1.id}).status_code == 200
    client.post("/api/events/judge", headers=ha, json={"day": sat.isoformat(), "first": e2.id, "second": e1.id})
    wins = [x for x in client.get("/api/news", headers=h).json()["items"] if x["kind"] == "win"]
    assert len(wins) == 1 and wins[0]["member"]["name"] == "Bravo" and wins[0]["data"]["entry_id"] == e2.id


def test_streak_milestone_chest_post_and_freeze(client, family, db):
    from app.models import Announcement, DayLog
    m = family["A"]
    h = auth(client, m)
    assert client.post("/api/board/claim", headers=h).status_code == 410  # the weekly map is gone
    first = date(2026, 11, 22)
    for i in range(7):
        db.add(DayLog(member_id=m.id, day=first + timedelta(days=i), tasks=list(ALL), excuse="", late={}))
    db.add(DayLog(member_id=m.id, day=first - timedelta(days=1), tasks=["mulk"], excuse="", late={}))
    db.commit()
    a, b = at_today(date(2026, 11, 29))
    with a, b:
        prof = client.get("/api/board/profile", headers=h).json()
        st = prof["streak_info"]
        assert st["current"] >= 7 and st["chests"] and st["chests"][0]["days"] == 7
        assert any(x.kind == "streak" for x in db.query(Announcement).all())
        before = prof["gems"]["balance"]
        after = client.post(f"/api/board/streak/chest/{st['chests'][0]['id']}", headers=h).json()
        assert after["gems"]["balance"] == before + 50 and not after["streak_info"]["chests"]
        bought = client.post("/api/board/streak/freeze", headers=h).json()
        assert bought["gems"]["balance"] == before + 50 - 30  # (the freeze counts from the real day it was bought)
        from app.models import Purchase
        assert db.query(Purchase).filter(Purchase.item.like("freeze:%")).count() == 1
        rows = client.get("/api/board/leaderboard", headers=h).json()["rows"]
        assert next(r for r in rows if r["member"]["id"] == m.id)["streak"] >= 7

def test_no_separate_gems_for_finishing_the_day_from_the_27th(client, family, db):
    from app.progress import gems_earned
    from app.services import get_settings_row, progress_for
    m = family["A"]
    mulk_last_night(db, m, date(2026, 11, 26))
    h = auth(client, m)
    for d in (date(2026, 11, 26), date(2026, 11, 27)):
        a, b = at_today(d)
        with a, b:
            assert put_day(client, h, m, d, ALL).status_code == 200
    cfg = get_settings_row(db)
    p = progress_for(db, cfg, [m], date(2026, 11, 27))[m.id]
    assert p.gems_tasks == 25  # 5 for Mulk on the 25th (old rate), 20 for the 26th; the 27th pays nothing extra: the map is the reward
    assert gems_earned(p) >= 20


def test_northern_lights_theme_is_won_by_centurion(client, family):
    h = auth(client, family["A"])
    themes = {x["key"]: x for x in client.get("/api/board/profile", headers=h).json()["themes"]}
    assert {"lavender", "sunset", "northern"} <= set(themes)
    assert themes["lavender"]["price"] == 600 and themes["sunset"]["price"] == 650
    n = themes["northern"]
    assert not n["available"] and n["unlock"]["key"] == "days100"
    assert client.post("/api/board/shop/buy", headers=h, json={"kind": "theme", "key": "northern"}).status_code == 400
    assert client.put("/api/board/profile", headers=h, json={"theme": "northern"}).status_code == 403
    cent = next(a for a in client.get("/api/board/achievements", headers=h).json()["items"] if a["key"] == "days100")
    assert cent["theme"] == {"key": "northern", "name": "Northern lights"}


def test_launch_gobi_at_the_pillar_once_a_day(client, family, db):
    from app.models import Member
    low = Member(name="Lowe", code="L", base_honor=-1, pin_hash=family["A"].pin_hash, created_at=family["A"].created_at)
    db.add(low)
    db.commit()
    h, hl = auth(client, family["B"]), auth(client, low)
    a, b = at_today()
    with a, b:
        row = next(r for r in client.get("/api/board/leaderboard", headers=h).json()["rows"] if r["member"]["id"] == low.id)
        assert row["can_gobi"] and not row["gobi_hit"]
        before = client.get("/api/board/profile", headers=h).json()["gems"]["balance"]
        r = client.post(f"/api/board/gobi/{low.id}", headers=h)
        assert r.status_code == 200 and r.json()["profile"]["gems"]["balance"] == before + 10
        assert client.post(f"/api/board/gobi/{low.id}", headers=h).status_code == 400  # once a day
        rows = client.get("/api/board/leaderboard", headers=h).json()["rows"]
        assert next(r for r in rows if r["member"]["id"] == low.id)["gobi_hit"]
        assert not any(r["can_gobi"] for r in rows)
        assert client.get("/api/board/profile", headers=hl).json()["gobi_today"] == ["Bravo"]
        assert client.get("/api/board/profile", headers=hl).json()["gobi_splat"] == ["Bravo"]
        client.post("/api/board/gobi-seen", headers=hl)
        assert client.get("/api/board/profile", headers=hl).json()["gobi_splat"] == []
        assert client.post(f"/api/board/gobi/{family['A'].id}", headers=auth(client, family["S"])).status_code == 400  # not on the Pillar


def test_deploy_shaytan_and_what_follows(client, family, db):
    h, ha, hb = auth(client, family["A"]), auth(client, admin=True), auth(client, family["B"])
    assert client.post("/api/tests/shaytan", headers=h, json={"member_id": family["A"].id}).status_code == 403
    t = client.post("/api/tests/shaytan", headers=ha, json={"member_id": family["A"].id}).json()
    assert client.post("/api/tests/shaytan", headers=ha, json={"member_id": family["A"].id}).status_code == 400  # one at a time
    a, b = at_today()
    with a, b:
        prof = client.get("/api/board/profile", headers=h).json()
        assert prof["shaytan"] == {"id": t["id"], "show": "offer", "offer": 50, "ladder": [50, 100, 500]}
        assert client.post(f"/api/tests/{t['id']}/answer", headers=hb, json={"accept": True}).status_code == 403
        before = prof["level"]
        assert client.post(f"/api/tests/{t['id']}/answer", headers=h, json={"accept": True, "refusals": 1}).json() == {"answer": "yes"}
        assert client.get("/api/board/profile", headers=h).json()["gems"]["balance"] == prof["gems"]["balance"]  # no gems: he lied
        assert client.post(f"/api/tests/{t['id']}/reward", headers=ha, json={"gems": 10}).status_code == 400
        prof = client.get("/api/board/profile", headers=h).json()  # saying yes cut 1 Honor straight away
        assert prof["level"] == before - 1 and prof["shaytan"] == {"id": t["id"], "show": "cut", "levels": 1}
        assert client.post(f"/api/tests/{t['id']}/cut", headers=ha, json={"levels": 2}).json()["cut"] == 3  # and the admin can add more
        prof = client.get("/api/board/profile", headers=h).json()
        assert prof["level"] == before - 3 and prof["shaytan"] == {"id": t["id"], "show": "cut", "levels": 3}
        client.post(f"/api/tests/{t['id']}/seen", headers=h, json={"what": "cut"})
        assert client.get("/api/board/profile", headers=h).json()["shaytan"] is None
        client.post(f"/api/tests/{t['id']}/post", headers=ha)
        assert any(x["kind"] == "shaytan" for x in client.get("/api/news", headers=hb).json()["items"])
        # Bravo refuses and gets a reward
        t2 = client.post("/api/tests/shaytan", headers=ha, json={"member_id": family["B"].id, "offer": 100}).json()
        client.post(f"/api/tests/{t2['id']}/answer", headers=hb, json={"accept": False})
        beat = next(x for x in client.get("/api/board/achievements", headers=hb).json()["items"] if x["key"] == "shaytan")
        assert beat["unlocked"] and beat["gems"] == 30 and beat["tier"] == "bronze"
        nope = next(x for x in client.get("/api/board/achievements", headers=h).json()["items"] if x["key"] == "shaytan")
        assert not nope["unlocked"]  # Alpha said yes
        g = client.get("/api/board/profile", headers=hb).json()["gems"]["balance"]
        client.post(f"/api/tests/{t2['id']}/reward", headers=ha, json={"gems": 30})
        prof = client.get("/api/board/profile", headers=hb).json()
        assert prof["gems"]["balance"] == g + 30 and prof["shaytan"]["show"] == "reward"
        listed = client.get("/api/tests", headers=ha).json()
        assert [x["answer"] for x in listed] == ["no", "yes"]
        assert (listed[0]["refusals"], listed[0]["final_offer"]) == (3, 1000)  # started at 100: turned down 100, 200, 1000
        assert (listed[1]["refusals"], listed[1]["final_offer"]) == (1, 100)  # said no to 50, yes to 100


def test_avatar_reminder_is_sent_by_the_admin(client, family):
    h, ha = auth(client, family["A"]), auth(client, admin=True)
    assert client.get("/api/board/profile", headers=h).json()["avatar_nudge"] is False  # never on its own
    assert client.post(f"/api/admin/members/{family['A'].id}/avatar-nudge", headers=ha).json()["avatar_nudge"] is True
    assert client.get("/api/board/profile", headers=h).json()["avatar_nudge"] is True
    client.post("/api/board/profile/avatar-nudge-seen", headers=h)
    assert client.get("/api/board/profile", headers=h).json()["avatar_nudge"] is False
    assert client.post(f"/api/admin/members/{family['A'].id}/avatar-nudge", headers=h).status_code == 403


def test_new_likes_on_my_picture_since_last_visit(client, family):
    h, hb, hc, ha = auth(client, family["A"]), auth(client, family["B"]), auth(client, family["S"]), auth(client, admin=True)
    assert client.get("/api/board/profile", headers=h).json()["new_likes"] is None  # starts counting now
    a, b = at_today()
    with a, b:
        client.post("/api/board/oath", headers=h, json={"words": "I swear"})
        client.put("/api/board/profile", headers=h, json={"avatar": "cat"})
    pid = next(x for x in client.get("/api/news", headers=h).json()["items"] if x["kind"] == "picture")["id"]
    client.post(f"/api/news/{pid}/like", headers=h)  # own like doesn't count
    for x in (hb, hc, ha):
        client.post(f"/api/news/{pid}/like", headers=x)
    nl = client.get("/api/board/profile", headers=h).json()["new_likes"]
    assert nl["count"] == 3 and nl["names"] == ["Parent", "Sierra"] and "picture" in nl["what"]
    client.post("/api/board/profile/likes-seen", headers=h)
    assert client.get("/api/board/profile", headers=h).json()["new_likes"] is None


def test_help_sends_feature_requests_and_bugs_to_the_admin(client, family):
    h, ha = auth(client, family["A"]), auth(client, admin=True)
    assert client.post("/api/feedback", headers=h, json={"kind": "feature", "text": "A pet to look after", "page": "/profile"}).status_code == 201
    assert client.post("/api/feedback", headers=h, json={"kind": "bug", "text": "The map didn't open"}).status_code == 201
    assert client.post("/api/feedback", headers=h, json={"kind": "spam", "text": "hello"}).status_code == 422
    assert client.get("/api/feedback", headers=h).status_code == 403  # only the admin reads them
    box = client.get("/api/feedback", headers=ha).json()
    assert box["unread"] == 2 and box["items"][0]["kind"] == "bug" and box["items"][1]["name"] == "Alpha"
    client.post("/api/feedback/read", headers=ha)
    assert client.get("/api/feedback/unread", headers=ha).json()["unread"] == 0
    fid = box["items"][0]["id"]
    assert client.patch(f"/api/feedback/{fid}", headers=ha, json={"done": True}).json()["done"] is True
    client.delete(f"/api/feedback/{fid}", headers=ha)
    assert len(client.get("/api/feedback", headers=ha).json()["items"]) == 1


def test_collecting_achievements_posts_to_community_except_the_oath(client, family, db):
    from app.models import AchievementClaim
    h, hb = auth(client, family["A"]), auth(client, family["B"])
    a, b = at_today()
    with a, b:
        client.post("/api/board/oath", headers=h, json={"words": "I swear"})
        assert client.post("/api/board/achievements/oath/claim", headers=h).status_code == 200
        assert not [x for x in client.get("/api/news", headers=hb).json()["items"] if x["kind"] == "achievement"]
        put_day(client, h, family["A"], TODAY, ALL)
        ready = [x["key"] for x in client.get("/api/board/achievements", headers=h).json()["items"] if x["unlocked"] and not x["claimed"]]
        assert ready
        for k in ready:
            client.post(f"/api/board/achievements/{k}/claim", headers=h)
    posts = [x for x in client.get("/api/news", headers=hb).json()["items"] if x["kind"] == "achievement"]
    assert len(posts) == 1 and len(posts[0]["data"]["items"]) == len(ready)  # one post for "Collect all"
    assert posts[0]["member"]["name"] == "Alpha" and "oath" not in [i["key"] for i in posts[0]["data"]["items"]]


def test_man_in_the_cloak_gives_back_more_or_reveals_shaytan(client, family):
    h, hb, ha = auth(client, family["A"]), auth(client, family["B"]), auth(client, admin=True)
    for x in (family["A"], family["B"]):
        client.post(f"/api/admin/members/{x.id}/gems", headers=ha, json={"balance": 30})
    t = client.post("/api/tests/charity", headers=ha, json={"member_id": family["A"].id, "ask": 20, "give_back": 50}).json()
    assert client.post("/api/tests/charity", headers=ha, json={"member_id": family["A"].id}).status_code == 400  # one at a time
    assert client.get("/api/board/profile", headers=h).json()["charity"] == {"id": t["id"], "ask": 20}
    assert client.post(f"/api/tests/charity/{t['id']}/answer", headers=hb, json={"give": True}).status_code == 403
    r = client.post(f"/api/tests/charity/{t['id']}/answer", headers=h, json={"give": True}).json()
    assert r == {"answer": "give", "given": 20, "give_back": 50}
    p = client.get("/api/board/profile", headers=h).json()
    assert p["charity"] is None and p["gems"]["balance"] == 60  # 30 − 20 + 50
    ach = next(x for x in client.get("/api/board/achievements", headers=h).json()["items"] if x["key"] == "sadaqah")
    assert ach["unlocked"] and ach["tier"] == "silver" and ach["gems"] == 40
    # Get lost: nothing changes, no achievement
    t2 = client.post("/api/tests/charity", headers=ha, json={"member_id": family["B"].id, "ask": 100, "give_back": 10}).json()
    assert client.post(f"/api/tests/charity/{t2['id']}/answer", headers=hb, json={"give": False}).json()["answer"] == "refuse"
    assert client.get("/api/board/profile", headers=hb).json()["gems"]["balance"] == 30
    assert not next(x for x in client.get("/api/board/achievements", headers=hb).json()["items"] if x["key"] == "sadaqah")["unlocked"]
    assert [x["answer"] for x in client.get("/api/tests/charity", headers=ha).json()] == ["refuse", "give"]


def test_carrier_pigeon_brings_a_note_and_gems_once(client, family):
    h, hb, ha = auth(client, family["A"]), auth(client, family["B"]), auth(client, admin=True)
    t = client.post("/api/tests/pigeon", headers=ha, json={"member_id": family["A"].id, "gems": 75, "sender": "Mum"}).json()
    assert t["sender"] == "Mum" and t["opened_at"] is None
    before = client.get("/api/board/profile", headers=h).json()
    assert before["pigeon"] == {"id": t["id"], "sender": "Mum", "gems": 75, "message": ""}
    assert client.post(f"/api/tests/pigeon/{t['id']}/open", headers=hb).status_code == 403
    assert client.post(f"/api/tests/pigeon/{t['id']}/open", headers=h).json() == {"gems": 75}
    assert client.post(f"/api/tests/pigeon/{t['id']}/open", headers=h).json() == {"gems": 0}  # once
    after = client.get("/api/board/profile", headers=h).json()
    assert after["pigeon"] is None and after["gems"]["balance"] == before["gems"]["balance"] + 75
    t2 = client.post("/api/tests/pigeon", headers=ha, json={"member_id": family["B"].id}).json()
    assert t2["sender"] == "Parent" and t2["gems"] == 50  # from the admin by default


def test_rude_kid_gobi_costs_gems_and_kindness_earns_gentle_heart(client, family):
    h, hb, ha = auth(client, family["A"]), auth(client, family["B"]), auth(client, admin=True)
    client.post(f"/api/admin/members/{family['A'].id}/gems", headers=ha, json={"balance": 30})
    client.post(f"/api/admin/members/{family['B'].id}/gems", headers=ha, json={"balance": 10})
    ta = client.post("/api/tests/bully", headers=ha, json={"member_id": family["A"].id}).json()
    tb = client.post("/api/tests/bully", headers=ha, json={"member_id": family["B"].id}).json()
    assert client.get("/api/board/profile", headers=h).json()["bully"] == {"id": ta["id"], "price": 25, "tell_price": 100, "elder": ""}
    assert client.post(f"/api/tests/bully/{tb['id']}/answer", headers=hb, json={"choice": "gobi"}).status_code == 400  # only 10 gems
    assert client.post(f"/api/tests/bully/{ta['id']}/answer", headers=h, json={"choice": "gobi"}).json() == {"answer": "gobi", "paid": 25}
    assert client.get("/api/board/profile", headers=h).json()["gems"]["balance"] == 5
    assert client.post(f"/api/tests/bully/{tb['id']}/answer", headers=hb, json={"choice": "kind"}).json()["answer"] == "kind"
    gentle = lambda hh: next(x for x in client.get("/api/board/achievements", headers=hh).json()["items"] if x["key"] == "kindness")
    assert gentle(hb)["unlocked"] and gentle(hb)["tier"] == "silver" and not gentle(h)["unlocked"]


def test_owl_quiz_one_try_per_question_and_gems_for_right_answers(client, family):
    h, ha = auth(client, family["A"]), auth(client, admin=True)
    qs = [{"q": "How many surahs are in the Quran?", "options": ["114", "100", "99"], "answer": 0},
          {"q": "First surah?", "options": ["Al-Baqarah", "Al-Fatihah"], "answer": 1},
          {"q": "Dua before eating?", "options": ["Bismillah", "Alhamdulillah"], "answer": 0}]
    assert client.post("/api/tests/quiz", headers=ha, json={"member_id": family["A"].id, "questions": [{"q": "x", "options": ["a", ""], "answer": 0}]}).status_code == 400
    t = client.post("/api/tests/quiz", headers=ha, json={"member_id": family["A"].id, "questions": qs, "gems_each": 10}).json()
    b0 = client.get("/api/board/profile", headers=h).json()
    assert "answer" not in b0["quiz"]["questions"][0]  # no peeking
    assert client.post(f"/api/tests/quiz/{t['id']}/answer", headers=h, json={"index": 0, "choice": 0}).json()["right"] is True
    assert client.post(f"/api/tests/quiz/{t['id']}/answer", headers=h, json={"index": 0, "choice": 1}).status_code == 400  # one try
    r = client.post(f"/api/tests/quiz/{t['id']}/answer", headers=h, json={"index": 1, "choice": 0}).json()
    assert r["right"] is False and r["answer"] == 1 and not r["done"]
    assert client.get("/api/board/profile", headers=h).json()["quiz"]["questions"][1]["answer"] == 1  # shown once answered
    r = client.post(f"/api/tests/quiz/{t['id']}/answer", headers=h, json={"index": 2, "choice": 0}).json()
    assert r["done"] and r["score"] == 2
    p = client.get("/api/board/profile", headers=h).json()
    assert p["quiz"] is None and p["gems"]["balance"] == b0["gems"]["balance"] + 20
    assert client.get("/api/tests/quiz", headers=ha).json()[0]["right"] == 2


def test_thirsty_kitten_secret_mercy_unlocks_oasis_kitten(client, family):
    h, hb, ha = auth(client, family["A"]), auth(client, family["B"]), auth(client, admin=True)
    client.post(f"/api/admin/members/{family['A'].id}/gems", headers=ha, json={"balance": 80})
    mercy = lambda hh: next(x for x in client.get("/api/board/achievements", headers=hh).json()["items"] if x["key"] == "mercy")
    pharaoh = lambda hh: next(x for x in client.get("/api/board/profile", headers=hh).json()["avatars"] if x["key"] == "oasiskitten")
    assert mercy(h)["name"] == "???" and mercy(h)["secret"] and pharaoh(h)["unlock"]["name"] == "???" and not pharaoh(h)["available"]
    ta = client.post("/api/tests/kitten", headers=ha, json={"member_id": family["A"].id}).json()
    tb = client.post("/api/tests/kitten", headers=ha, json={"member_id": family["B"].id}).json()
    assert client.get("/api/board/profile", headers=h).json()["kitten"] == {"id": ta["id"]}
    assert client.post(f"/api/tests/kitten/{ta['id']}/answer", headers=h, json={"water": True}).json() == {"answer": "water", "gems": 80}
    assert client.get("/api/board/profile", headers=h).json()["gems"]["balance"] == 80  # every gem given back
    m = mercy(h)
    assert m["unlocked"] and m["name"] == "Mercy to All Creatures" and m["tier"] == "gold" and not m["secret"]
    assert pharaoh(h)["available"] and pharaoh(h)["unlock"]["name"] == "Mercy to All Creatures"
    client.post(f"/api/tests/kitten/{tb['id']}/answer", headers=hb, json={"water": False})
    assert not mercy(hb)["unlocked"] and not pharaoh(hb)["available"]


def test_left_the_kitten_post_gets_reactions_not_likes(client, family):
    h, hb, ha = auth(client, family["A"]), auth(client, family["B"]), auth(client, admin=True)
    t = client.post("/api/tests/kitten", headers=ha, json={"member_id": family["A"].id}).json()
    assert client.post(f"/api/tests/kitten/{t['id']}/post", headers=ha).status_code == 400  # not answered yet
    client.post(f"/api/tests/kitten/{t['id']}/answer", headers=h, json={"water": False})
    assert client.post(f"/api/tests/kitten/{t['id']}/post", headers=ha).json()["posted"] is True
    assert client.post(f"/api/tests/kitten/{t['id']}/post", headers=ha).status_code == 400  # once
    post = next(x for x in client.get("/api/news", headers=hb).json()["items"] if x["kind"] == "kitten")
    assert "left the kitten" in post["title"] and post["reactions"] == {"👎": 0, "😤": 0, "😠": 0}
    assert client.post(f"/api/news/{post['id']}/like", headers=hb).status_code == 400  # no ❤️ here
    r = client.post(f"/api/news/{post['id']}/like", headers=hb, json={"reaction": "😤"}).json()
    assert r["reactions"]["😤"] == 1 and r["my_reaction"] == "😤"
    r = client.post(f"/api/news/{post['id']}/like", headers=hb, json={"reaction": "👎"}).json()  # switch
    assert r["reactions"] == {"👎": 1, "😤": 0, "😠": 0}
    client.post(f"/api/news/{post['id']}/like", headers=ha, json={"reaction": "😠"})
    assert client.post(f"/api/news/{post['id']}/like", headers=hb, json={"reaction": "👎"}).json()["my_reaction"] == ""  # take back
    assert client.get("/api/board/profile", headers=h).json()["new_likes"] is None  # no "people liked your post" pop-up


def test_rude_kid_tell_a_grown_up_needs_100_and_gives_it_back(client, family):
    h, ha = auth(client, family["A"]), auth(client, admin=True)
    client.post(f"/api/admin/members/{family['A'].id}/gems", headers=ha, json={"balance": 99})
    t = client.post("/api/tests/bully", headers=ha, json={"member_id": family["A"].id, "elder": "Grandpa"}).json()
    assert client.get("/api/board/profile", headers=h).json()["bully"]["elder"] == "Grandpa"
    assert client.post(f"/api/tests/bully/{t['id']}/answer", headers=h, json={"choice": "tell"}).status_code == 400
    client.post(f"/api/admin/members/{family['A'].id}/gems", headers=ha, json={"balance": 120})
    assert client.post(f"/api/tests/bully/{t['id']}/answer", headers=h, json={"choice": "tell"}).json() == {"answer": "tell", "paid": 0}
    assert client.get("/api/board/profile", headers=h).json()["gems"]["balance"] == 120


def test_tasks_appear_from_a_rank_and_grow_by_rank(client, family):
    ha, h_alpha, h_bravo = auth(client, admin=True), auth(client, family["A"]), auth(client, family["B"])
    a, b = at_today()
    with a, b, patch("app.routers.admin.today_for", return_value=TODAY):
        client.get("/api/admin/tasks", headers=ha)
        new = client.post("/api/admin/tasks", headers=ha, json={"label": "Tahajjud", "group": "Ibadah", "min_rank": "gold"}).json()
        assert new["min_rank"] == "gold"
        keys = lambda h, m: [t["key"] for g in client.get(f"/api/board/day?member_id={m.id}", headers=h).json()["groups"] for t in g["tasks"]]
        assert new["key"] in keys(h_alpha, family["A"])  # Gold: has it
        lvl_b = client.get("/api/board/leaderboard", headers=h_bravo).json()
        bravo = next(r for r in lvl_b["rows"] if r["member"]["name"] == "Bravo")
        if bravo["tier"]["key"] in ("bronze", "silver", "member", "low"):
            assert new["key"] not in keys(h_bravo, family["B"])


def test_resolved_help_message_shows_the_member_a_pop_up_once(client, family):
    h, ha = auth(client, family["A"]), auth(client, admin=True)
    client.post("/api/feedback", headers=h, json={"kind": "feature", "text": "A pet to look after"})
    fid = client.get("/api/feedback", headers=ha).json()["items"][0]["id"]
    assert client.get("/api/board/profile", headers=h).json()["resolved"] == []
    assert client.patch(f"/api/feedback/{fid}", headers=ha, json={"done": True, "link": "/nowhere"}).status_code == 422
    client.patch(f"/api/feedback/{fid}", headers=ha, json={"done": True, "reply": "Added a pet shop!", "link": "/profile"})
    got = client.get("/api/board/profile", headers=h).json()["resolved"]
    assert got == [{"id": fid, "kind": "feature", "text": "A pet to look after", "reply": "Added a pet shop!", "link": "/profile"}]
    client.post(f"/api/feedback/{fid}/seen", headers=h)
    assert client.get("/api/board/profile", headers=h).json()["resolved"] == []


def test_adding_a_note_to_an_already_resolved_message_shows_the_pop_up_again(client, family):
    h, ha = auth(client, family["A"]), auth(client, admin=True)
    client.post("/api/feedback", headers=h, json={"kind": "bug", "text": "Map broken"})
    fid = client.get("/api/feedback", headers=ha).json()["items"][0]["id"]
    client.patch(f"/api/feedback/{fid}", headers=ha, json={"done": True})
    client.post(f"/api/feedback/{fid}/seen", headers=h)
    client.patch(f"/api/feedback/{fid}", headers=ha, json={"done": True, "reply": "The map opens now"})
    assert client.get("/api/board/profile", headers=h).json()["resolved"][0]["reply"] == "The map opens now"


def test_event_posted_midweek_opens_and_closes_on_chosen_days(client, family):
    wed, fri, sat = date(2026, 11, 25), date(2026, 11, 27), date(2026, 11, 28)
    ha, h = auth(client, admin=True), auth(client, family["A"])
    def at(d, t):
        a, b = at_today(d)
        return a, b, patch("app.routers.events.today_for", return_value=d), patch("app.routers.events.clock_for", return_value=t)
    a, b, c, d = at(wed, "10:00")
    with a, b, c, d:
        r = client.post("/api/events/create", headers=ha, json={"day": sat.isoformat(), "open_day": fri.isoformat(), "opens": "16:00",
                                                                 "closes": "20:00", "title": "Weekend Art"}).json()
        assert r["next"]["open_day"] == fri.isoformat() and r["next"]["state"] == "upcoming" and not r["open"]
        assert client.post("/api/events/entry", headers=h, json={"title": "x", "image": PNG}).status_code == 403
        bad = client.post("/api/events/create", headers=ha, json={"day": fri.isoformat(), "open_day": sat.isoformat(), "opens": "10:00", "closes": "18:00"})
        assert bad.status_code == 400  # must close after it opens
    a, b, c, d = at(fri, "17:00")
    with a, b, c, d:
        assert client.get("/api/events", headers=h).json()["open"] is True
        assert client.post("/api/events/entry", headers=h, json={"title": "Friday art", "image": PNG}).status_code == 200
    a, b, c, d = at(sat, "19:00")
    with a, b, c, d:
        info = client.get("/api/events", headers=h).json()
        assert info["open"] and info["mine"]["title"] == "Friday art"  # still open on Saturday, same entry
    a, b, c, d = at(sat, "20:30")
    with a, b, c, d:
        info = client.get("/api/events", headers=h).json()
        assert not info["open"] and info["past"][0]["entries"][0]["title"] == "Friday art"


def test_polls_vote_change_and_results(client, family):
    h, hb, ha = auth(client, family["A"]), auth(client, family["B"]), auth(client, admin=True)
    assert client.post("/api/polls", headers=h, json={"question": "Q", "options": ["a", "b"]}).status_code == 403
    r = client.post("/api/polls", headers=ha, json={"question": "Where shall we go on Sunday?", "options": ["Park", "Zoo", "Beach"]}).json()
    pid = r["items"][0]["id"]
    mine = client.get("/api/polls", headers=h).json()
    assert mine["waiting"] == 1 and mine["items"][0]["counts"] is None  # results only after voting
    assert client.post(f"/api/polls/{pid}/vote", headers=h, json={"choices": [0, 1]}).status_code == 400  # one answer
    r = client.post(f"/api/polls/{pid}/vote", headers=h, json={"choices": [1]}).json()
    assert r["waiting"] == 0 and r["items"][0]["counts"] == [0, 1, 0] and r["items"][0]["mine"] == [1]
    client.post(f"/api/polls/{pid}/vote", headers=h, json={"choices": [2]})  # change of mind
    client.post(f"/api/polls/{pid}/vote", headers=hb, json={"choices": [2]})
    adm = client.get("/api/polls", headers=ha).json()["items"][0]
    assert adm["counts"] == [0, 0, 2] and adm["who"][2] == ["Alpha", "Bravo"]
    client.patch(f"/api/polls/{pid}", headers=ha, json={"closed": True})
    assert client.post(f"/api/polls/{pid}/vote", headers=h, json={"choices": [0]}).status_code == 400
    anon = client.post("/api/polls", headers=ha, json={"question": "Secret?", "options": ["yes", "no"], "anonymous": True, "multi": True}).json()["items"][0]
    client.post(f"/api/polls/{anon['id']}/vote", headers=h, json={"choices": [0, 1]})
    assert "who" not in client.get("/api/polls", headers=ha).json()["items"][0]


def test_admin_sets_quest_prize_and_quest_numbers(client, family):
    ha = auth(client, admin=True)
    r = client.put("/api/admin/settings", headers=ha, json={"legendary_gems": 600, "quest_day_gems": 5}).json()
    assert r["legendary_gems"] == 600 and r["quest_day_gems"] == 5
    tasks = client.get("/api/admin/tasks", headers=ha).json()
    push = next(t for t in tasks if t["key"] == "push")
    t = client.patch("/api/admin/tasks/push", headers=ha, json={"quest_number": 77}).json()
    assert t["quest_number"] == 77 and "77" in t["on_quest"]
    t = client.patch("/api/admin/tasks/push", headers=ha, json={"quest_number": -1}).json()
    assert t["quest_number"] is None and push["key"] == "push"


def test_quest_info_shows_prize_tasks_and_people(client, family):
    ha, h = auth(client, admin=True), auth(client, family["A"])
    client.put("/api/admin/settings", headers=ha, json={"legendary_gems": 700})
    client.patch("/api/admin/tasks/push", headers=ha, json={"quest_number": 88})
    r = client.get("/api/board/quest-info", headers=h).json()
    assert r["prize"] == 700 and r["goal"] == 100 and r["me"]["goal"] == 100
    assert any("88" in t["label"] for t in r["tasks"] if t["key"] == "push")
    assert client.get("/api/board/quest-info", headers=ha).json()["me"] is None


def test_online_dot_only_after_a_ping(client, family):
    h, ha = auth(client, family["A"]), auth(client, admin=True)
    assert client.get("/api/board/online", headers=h).status_code == 403
    assert not client.get("/api/board/online", headers=ha).json()[family["A"].id]["online"]
    assert client.post("/api/board/ping", headers=h, json={"page": "/news"}).status_code == 204
    me = client.get("/api/board/online", headers=ha).json()[family["A"].id]
    assert me["online"] and me["page"] == "/news"


def test_task_numbers_set_per_rank(client, family):
    ha = auth(client, admin=True)
    client.get("/api/admin/tasks", headers=ha)
    t = client.patch("/api/admin/tasks/push", headers=ha, json={"rank_numbers": {"bronze": 3, "gold": 40}}).json()
    by = {r["rank"]: r for r in t["by_rank"]}
    assert by["bronze"]["number"] == 3 and by["gold"]["number"] == 40 and by["gold"]["set"] and not by["silver"]["set"]
    assert client.patch("/api/admin/tasks/push", headers=ha, json={"rank_numbers": {"nope": 3}}).status_code == 400
    ranks = client.get("/api/board/rank-tasks", headers=auth(client, family["A"])).json()
    assert any(x["label"].startswith("40 ") for x in ranks["gold"] if x["key"] == "push")


def test_friends_quest_sealed_bids_and_prizes(client, family):
    ha = auth(client, admin=True)
    ids = [family[k].id for k in "ABS"]
    r = client.post("/api/friends", headers=ha, json={"title": "Darood together", "dhikr": "Darood Sharif", "prizes": [100, 50],
                                                       "teams": [[ids[0], ids[1]], [ids[2]]]})
    assert r.status_code == 201 and not r.json()["launched"]
    qid = r.json()["id"]
    ha_, hb, hs = auth(client, family["A"]), auth(client, family["B"]), auth(client, family["S"])
    assert client.get("/api/friends", headers=hb).json()["items"] == []  # not launched: hidden from members
    assert client.post(f"/api/friends/{qid}/bid", headers=ha_, json={"count": 1}).status_code == 400
    assert client.post(f"/api/friends/{qid}/launch", headers=ha, json={}).json()["open"]
    intro = client.get("/api/board/profile", headers=ha_).json()["friend_intro"]
    assert intro["friends"][0]["name"] == "Bravo" and len(intro["everyone"]) == 2
    client.post(f"/api/friends/{qid}/intro-seen", headers=ha_)
    assert client.get("/api/board/profile", headers=ha_).json()["friend_intro"] is None
    client.post(f"/api/friends/{qid}/bid", headers=ha_, json={"count": 300})
    seen_by_s = client.post(f"/api/friends/{qid}/bid", headers=hs, json={"count": 500}).json()
    assert all(t["count"] is None for t in seen_by_s["teams"])  # sealed
    b = client.get("/api/friends", headers=hb).json()["items"][0]
    assert b["mine"]["count"] == 300 and b["mine"]["entered_by"] == "Alpha"
    before = client.get("/api/board/profile", headers=hb).json()["gems"]["balance"]
    done = client.post(f"/api/friends/{qid}/close", headers=ha).json()
    assert [t["place"] for t in done["teams"]] == [1, 2]
    assert client.get("/api/board/profile", headers=hb).json()["gems"]["balance"] == before + 50
    assert client.post(f"/api/friends/{qid}/bid", headers=hb, json={"count": 9}).status_code == 400


def test_member_time_zone(client, family):
    ha = auth(client, admin=True)
    mid = family["A"].id
    assert client.patch(f"/api/admin/members/{mid}", headers=ha, json={"timezone": "Mars/Base"}).status_code == 400
    r = client.patch(f"/api/admin/members/{mid}", headers=ha, json={"timezone": "Pacific/Kiritimati"})
    assert r.status_code == 200 and r.json()["timezone"] == "Pacific/Kiritimati"
    assert client.get("/api/board/today", headers=auth(client, family["A"])).status_code == 200
    assert client.patch(f"/api/admin/members/{mid}", headers=ha, json={"timezone": ""}).json()["timezone"] == ""


def test_pledge_first_from_the_30th(client, family):
    from datetime import date as _d
    h = auth(client, family["A"])
    mon = _d(2026, 11, 30)
    a, b = at_today(mon)
    with a, b:
        r = client.put("/api/board/day", headers=h, json={"member_id": family["A"].id, "date": mon.isoformat(), "tasks": ["fajr"]})
        assert r.status_code == 403 and "first" in r.json()["detail"]
        assert client.put("/api/board/day", headers=h, json={"member_id": family["A"].id, "date": mon.isoformat(), "tasks": ["gate"]}).status_code == 200
        assert client.put("/api/board/day", headers=h, json={"member_id": family["A"].id, "date": mon.isoformat(), "tasks": ["gate", "fajr"]}).status_code == 200


def test_admin_sends_new_event_popup(client, family):
    ha, h = auth(client, admin=True), auth(client, family["A"])
    a, b = at_today()
    with a, b, patch("app.routers.events.today_for", return_value=TODAY):
        r = client.post("/api/events/create", headers=ha, json={"day": "2026-11-28", "open_day": "2026-11-28", "title": "Art Tournament",
                                                                "prompt": "A lion", "utensil": "Crayons", "opens": "00:00", "closes": "23:59",
                                                                "prize1": 100, "prize2": 50, "prize3": 25, "fee": 0, "banner": "sunset"})
        assert r.status_code == 200, r.text
        ev = next(e for e in r.json()["upcoming"] if e["title"] == "Art Tournament") if r.json().get("upcoming") else None
        eid = ev["id"] if ev else r.json()["next"]["id"]
        assert client.get("/api/board/profile", headers=h).json()["event_news"] is None
        client.post(f"/api/events/{eid}/announce", headers=ha)
        news = client.get("/api/board/profile", headers=h).json()["event_news"]
        assert news["prompt"] == "A lion" and news["utensil"] == "Crayons"
        client.post(f"/api/events/{eid}/announce-seen", headers=h)
        assert client.get("/api/board/profile", headers=h).json()["event_news"] is None


def test_name_style_and_task_saver(client, family, db):
    from app.models import DayLog, GemGrant
    m = family["A"]
    h = auth(client, m)
    db.add(GemGrant(member_id=m.id, delta=3000, note="test", created_by="t"))
    db.commit()
    a, b = at_today()
    with a, b:
        assert client.post("/api/board/name-style", headers=h, json={"key": "nope"}).status_code == 400
        p = client.post("/api/board/name-style", headers=h, json={"key": "gold"}).json()
        assert p["name_style"] == "gold" and any(x["owned"] for x in p["name_styles"] if x["key"] == "gold")
        rows = client.get("/api/board/leaderboard", headers=h).json()["rows"]
        assert next(r for r in rows if r["member"]["id"] == m.id)["member"]["name_style"] == "gold"
        assert client.post("/api/board/saver/use", headers=h, json={"date": (TODAY - timedelta(days=1)).isoformat(), "task": "fajr"}).status_code == 400
        assert client.post("/api/board/saver/buy", headers=h).json()["savers"] == 1
        assert client.post("/api/board/saver/use", headers=h, json={"date": TODAY.isoformat(), "task": "fajr"}).status_code == 400  # not today
        r = client.post("/api/board/saver/use", headers=h, json={"date": (TODAY - timedelta(days=1)).isoformat(), "task": "fajr"})
        assert r.status_code == 200 and any(t["key"] == "fajr" and t["done"] for g in r.json()["groups"] for t in g["tasks"])
        assert client.get("/api/board/profile", headers=h).json()["savers"] == 0


def test_shop_sale_lowers_prices_and_can_be_announced(client, family, db):
    m = family["A"]
    h, ha = auth(client, m), auth(client, admin=True)
    client.post(f"/api/admin/members/{m.id}/gems", headers=ha, json={"balance": 500})
    targets = client.get("/api/sales", headers=ha).json()["targets"]
    assert any(t["target"] == "freeze" for t in targets) and any(t["target"].startswith("frame:") for t in targets)
    assert client.post("/api/sales", headers=h, json={"target": "freeze", "percent": 50}).status_code == 403
    s = client.post("/api/sales", headers=ha, json={"target": "freeze", "percent": 50}).json()
    client.post("/api/sales", headers=ha, json={"target": "frame", "percent": 20})
    prof = client.get("/api/board/profile", headers=h).json()
    assert prof["streak_info"]["freeze_price"] == 15 and prof["streak_info"]["freeze_was"] == 30
    star = next(f for f in prof["frames"] if f["key"] == "star")
    assert star["price"] == 240 and star["sale"]["pct"] == 20 and star["sale"]["was"] == 300
    assert prof["sale_news"] is None
    bought = client.post("/api/board/streak/freeze", headers=h).json()
    assert bought["gems"]["balance"] == 485
    client.post(f"/api/sales/{s['id']}/announce", headers=ha)
    news = client.get("/api/board/profile", headers=h).json()["sale_news"]
    assert news and news["percent"] == 50
    client.post(f"/api/sales/{s['id']}/seen", headers=h)
    assert client.get("/api/board/profile", headers=h).json()["sale_news"] is None
    client.delete(f"/api/sales/{s['id']}", headers=ha)
    assert client.get("/api/board/profile", headers=h).json()["streak_info"]["freeze_price"] == 30


def test_admin_gives_and_takes_freezes_and_savers(client, family):
    m = family["A"]
    ha, h = auth(client, admin=True), auth(client, m)
    url = f"/api/admin/members/{m.id}/powerups"
    assert client.post(url, headers=h, json={"kind": "freeze", "delta": 1}).status_code == 403
    assert client.post(url, headers=ha, json={"kind": "freeze", "delta": 2}).json()["freezes"] == 2
    assert client.post(url, headers=ha, json={"kind": "freeze", "delta": -1}).json()["freezes"] == 1
    assert client.post(url, headers=ha, json={"kind": "saver", "delta": 3}).json()["savers"] == 3
    r = client.post(url, headers=ha, json={"kind": "saver", "delta": -5}).json()
    assert r["savers"] == 0 and r["freezes"] == 1
    prof = client.get("/api/board/profile", headers=h).json()
    assert prof["streak_info"]["freezes"] == 1 and prof["savers"] == 0


def test_custom_popup_to_chosen_members(client, family):
    a, b = family["A"], family["B"]
    ha = auth(client, admin=True)
    assert client.post("/api/popups", headers=auth(client, a), json={"title": "x"}).status_code == 403
    assert client.post("/api/popups", headers=ha, json={"title": "x", "link": "https://evil.example"}).status_code == 400
    p = client.post("/api/popups", headers=ha, json={"emoji": "🌙", "title": "Ramadan prep", "body": "Read 1 page", "button": "See tasks",
                                                     "link": "/ranks", "style": "night", "confetti": True, "to": [a.id]}).json()
    pa = client.get("/api/board/profile", headers=auth(client, a)).json()["popup"]
    assert pa["title"] == "Ramadan prep" and pa["link"] == "/ranks"
    assert client.get("/api/board/profile", headers=auth(client, b)).json()["popup"] is None
    client.post(f"/api/popups/{p['id']}/seen", headers=auth(client, a))
    assert client.get("/api/board/profile", headers=auth(client, a)).json()["popup"] is None
    row = client.get("/api/popups", headers=ha).json()[0]
    assert row["seen"] == [a.name] and row["waiting"] == []


def test_admin_sets_item_prices(client, family):
    m = family["A"]
    h, ha = auth(client, m), auth(client, admin=True)
    client.post(f"/api/admin/members/{m.id}/gems", headers=ha, json={"balance": 1000})
    items = client.get("/api/sales/items", headers=ha).json()
    star = next(i for i in items if i["target"] == "frame:star")
    assert star["default"] == star["price"] == 300
    assert client.put("/api/sales/items", headers=h, json={"target": "frame:star", "price": 5}).status_code == 403
    assert client.put("/api/sales/items", headers=ha, json={"target": "frame:nope", "price": 5}).status_code == 400
    client.put("/api/sales/items", headers=ha, json={"target": "frame:star", "price": 120})
    client.put("/api/sales/items", headers=ha, json={"target": "freeze", "price": 40})
    prof = client.get("/api/board/profile", headers=h).json()
    assert next(f for f in prof["frames"] if f["key"] == "star")["price"] == 120 and prof["streak_info"]["freeze_price"] == 40
    client.post("/api/sales", headers=ha, json={"target": "frame:star", "percent": 50})
    assert next(f for f in client.get("/api/board/profile", headers=h).json()["frames"] if f["key"] == "star")["price"] == 60
    after = client.post("/api/board/shop/buy", headers=h, json={"kind": "frame", "key": "star"}).json()
    assert after["gems"]["balance"] == 940
    client.put("/api/sales/items", headers=ha, json={"target": "freeze", "price": None})
    assert client.get("/api/board/profile", headers=h).json()["streak_info"]["freeze_price"] == 30


def test_what_they_chose_post_and_dismiss(client, family):
    from app.models import Announcement  # noqa: F401
    a = family["A"]
    ha = auth(client, admin=True)
    assert client.post("/api/tests/choices/dismiss", headers=auth(client, a), json={"key": "kitten:x1"}).status_code == 403
    r = client.post("/api/tests/choices/share", headers=ha, json={"key": "kitten:x1", "member_id": a.id, "title": f"{a.name} gave the kitten water", "emoji": "🐱"})
    assert r.status_code == 200, r.text
    client.post("/api/tests/choices/dismiss", headers=ha, json={"key": "shaytan:y2"})
    assert client.get("/api/tests/choices/marks", headers=ha).json() == {"kitten:x1": "posted", "shaytan:y2": "hidden"}
    items = client.get("/api/news", headers=auth(client, a)).json()["items"]
    assert any(i["kind"] == "choice" and i["title"].endswith("gave the kitten water") for i in items)


def test_every_rank_move_is_posted(db, family):
    from app.models import Announcement
    from app.routers.board import _post_rank_move
    m = family["A"]
    assert _post_rank_move(db, m, "silver") and not db.query(Announcement).all()  # first time: only remembered
    _post_rank_move(db, m, "gold")
    _post_rank_move(db, m, "silver")
    _post_rank_move(db, m, "low")
    _post_rank_move(db, m, "member")
    assert not _post_rank_move(db, m, "member")
    db.commit()
    posts = [(a.kind, a.title) for a in db.query(Announcement).order_by(Announcement.created_at)]
    assert posts == [("rankup", f"{m.name} went up to Gold!"), ("rankdown", f"{m.name} dropped to Silver"),
                     ("rankdown", f"{m.name} fell onto the Pillar of Shame"), ("rankup", f"{m.name} climbed back off the Pillar of Shame!")]


def test_no_post_for_a_picture_already_shown(client, family, db):
    from app.models import Announcement
    m = family["A"]
    h = auth(client, m)
    def pics():
        db.expire_all()
        return [a.data.get("avatar") for a in db.query(Announcement).filter(Announcement.kind == "picture").all()]
    def wear(k):
        assert client.put("/api/board/profile", headers=h, json={"avatar": k}).status_code == 200
    wear("tiger"); assert pics() == ["tiger"]
    wear("wolf"); assert pics() == ["wolf"]  # trying on within minutes: one post, updated
    wear("tiger"); assert pics() == ["tiger"]  # still the same post
    wear("fox"); wear("tiger"); assert pics() == ["tiger"]
    db.query(Announcement).delete(); db.commit()
    wear("fox"); assert pics() == ["fox"]
    wear("cat"); wear("fox")
    assert pics() == ["fox"]


def test_gem_goal(client, family):
    m = family["A"]
    h, ha = auth(client, m), auth(client, admin=True)
    client.post(f"/api/admin/members/{m.id}/gems", headers=ha, json={"balance": 100})
    g = client.post("/api/board/goal", headers=h, json={"target": "frame:star"}).json()["goal"]
    assert g["name"] == "Starlight" and g["price"] == 300 and g["remaining"] == 200
    assert client.post("/api/board/goal", headers=h, json={"target": "frame:nope"}).status_code == 400
    assert client.post("/api/board/goal", headers=h, json={"target": "name:gold"}).json()["goal"]["remaining"] == 1400
    assert client.post("/api/board/goal", headers=h, json={"target": ""}).json()["goal"] is None


@patch("app.routers.events.today_for", return_value=date(2026, 11, 29))
@patch("app.routers.board.today_for", return_value=date(2026, 11, 29))
def test_effort_badge_and_family_vote(_b, _e, client, family, db):
    from app.models import Event, EventEntry
    sat = date(2026, 11, 28)
    ha = auth(client, admin=True)
    A, B, S = family["A"], family["B"], family["S"]
    db.add(Event(day=sat, title="Art Tournament"))
    es = [EventEntry(event_day=sat, member_id=x.id, title=x.name, image=b"x") for x in (A, B, S)]
    db.add_all(es); db.commit()
    e1, e2, e3 = (e.id for e in es)
    before = client.get("/api/board/profile", headers=auth(client, A)).json()["gems"]["balance"]
    client.post("/api/events/effort", headers=ha, json={"entry_id": e1, "on": True})
    assert client.get("/api/board/profile", headers=auth(client, A)).json()["gems"]["balance"] == before + 15
    day = sat.isoformat()
    assert client.post("/api/events/vote", headers=auth(client, B), json={"day": day, "entry_id": e1}).status_code == 400  # not open yet
    client.post("/api/events/finalists", headers=ha, json={"day": day, "ids": [e1, e2, e3]})
    assert client.post("/api/events/vote", headers=auth(client, A), json={"day": day, "entry_id": e1}).status_code == 400  # own art
    for voter, pick in ((A, e3), (B, e3), (S, e2)):
        assert client.post("/api/events/vote", headers=auth(client, voter), json={"day": day, "entry_id": pick}).status_code == 200
    past = client.get("/api/events", headers=ha).json()["past"][0]
    assert past["vote_open"] and past["votes"] == 3 and past["tally"] == {e1: 0, e2: 1, e3: 2}
    out = client.post("/api/events/close-vote", headers=ha, json={"day": day}).json()["past"][0]
    assert {e["id"]: e["place"] for e in out["entries"]} == {e1: 3, e2: 2, e3: 1} and not out["vote_open"]


def test_goals_by_rarity_and_goal_picker(client, family):
    m = family["A"]
    h, ha = auth(client, m), auth(client, admin=True)
    assert client.post("/api/tests/goal-pick", headers=ha, json={"member_ids": [m.id]}).json()["waiting"] == [m.name]
    assert client.get("/api/board/profile", headers=h).json()["goal_pick"] is True
    assert client.post("/api/board/goals", headers=h, json={"goals": {"common": "viking"}}).status_code == 400  # viking is rare
    p = client.post("/api/board/goals", headers=h, json={"goals": {"common": "otter", "rare": "viking", "epic": "moonrabbit", "legendary": "pegasus"}, "done": True}).json()
    assert [g["key"] for g in p["goals"]] == ["otter", "viking", "moonrabbit", "pegasus"] and p["goal_pick"] is False
    assert all(g["remaining"] >= 0 and g["price"] > 0 for g in p["goals"])


@patch("app.routers.events.today_for", return_value=date(2026, 11, 29))
@patch("app.routers.board.today_for", return_value=date(2026, 11, 29))
def test_art_results_show_and_monday_close(_b, _e, client, family, db):
    from app.models import Event, EventEntry
    from app.routers.events import auto_close, results_day
    sat = date(2026, 11, 28)
    assert results_day(Event(day=sat, title="x")) == date(2026, 11, 30)  # Saturday's tournament: results on Monday
    ha = auth(client, admin=True)
    A, B, S = family["A"], family["B"], family["S"]
    db.add(Event(day=sat, title="Art Tournament"))
    es = [EventEntry(event_day=sat, member_id=x.id, title=x.name, image=b"x") for x in (A, B, S)]
    db.add_all(es); db.commit()
    e1, e2, e3 = (e.id for e in es)
    day = sat.isoformat()
    client.post("/api/events/finalists", headers=ha, json={"day": day, "ids": [e1, e2, e3]})
    client.post("/api/events/vote", headers=auth(client, A), json={"day": day, "entry_id": e2})
    auto_close(db, date(2026, 11, 29))  # Sunday: still voting
    db.expire_all()
    assert db.query(Event).one().vote_open
    auto_close(db, date(2026, 11, 30))  # Monday: counted
    db.expire_all()
    assert not db.query(Event).one().vote_open
    show = client.get("/api/board/profile", headers=auth(client, S)).json()["art_results"]
    assert show and [p["place"] for p in show["places"]] == [1, 2, 3] and show["places"][0]["entry_id"] == e2
    client.post(f"/api/events/{show['id']}/results-seen", headers=auth(client, S))
    assert client.get("/api/board/profile", headers=auth(client, S)).json()["art_results"] is None


def test_members_dont_see_who_made_which_art(client, family, db):
    from app.models import Event, EventEntry
    sat = date(2026, 11, 28)
    A, B = family["A"], family["B"]
    db.add(Event(day=sat, title="Art Tournament"))
    db.add_all([EventEntry(event_day=sat, member_id=A.id, title="Sunset", image=b"x"), EventEntry(event_day=sat, member_id=B.id, title="Cat", image=b"x")])
    db.commit()
    entries = client.get("/api/events", headers=auth(client, A)).json()["past"][0]["entries"]
    mine = next(e for e in entries if e["mine"]); other = next(e for e in entries if not e["mine"])
    assert mine["member"]["name"] == A.name and other["anon"] and other["member"] == {"id": "", "name": "", "avatar": ""}
    admin = client.get("/api/events", headers=auth(client, admin=True)).json()["past"][0]["entries"]
    assert all(e["member"]["name"] for e in admin)


def test_eid_show_and_gift(client, family):
    a, b = family["A"], family["B"]
    ha, h = auth(client, admin=True), auth(client, a)
    assert client.post("/api/tests/celebrations", headers=h, json={"kind": "eid_fitr"}).status_code == 403
    client.post("/api/tests/celebrations", headers=ha, json={"kind": "eid_fitr", "gems": 50, "member_ids": [a.id]})
    before = client.get("/api/board/profile", headers=h).json()
    c = before["celebration"]
    assert c["kind"] == "eid_fitr" and c["gems"] == 50
    assert client.get("/api/board/profile", headers=auth(client, b)).json()["celebration"] is None
    assert client.post(f"/api/tests/celebrations/{c['id']}/collect", headers=h).json()["gems"] == 50
    assert client.post(f"/api/tests/celebrations/{c['id']}/collect", headers=h).json()["gems"] == 0  # only once
    after = client.get("/api/board/profile", headers=h).json()
    assert after["celebration"] is None and after["gems"]["balance"] == before["gems"]["balance"] + 50
    assert client.get("/api/tests/celebrations", headers=ha).json()[0]["seen"] == [a.name]


def test_perfect_week_and_comeback(client, family, db):
    from app.models import DayLog
    from app.routers.board import _post_rank_move
    m = family["A"]
    h = auth(client, m)
    first = date(2026, 11, 22)  # a Sunday
    for i in range(7):
        db.add(DayLog(member_id=m.id, day=first + timedelta(days=i), tasks=list(ALL), excuse="", late={}))
    db.add(DayLog(member_id=m.id, day=first - timedelta(days=1), tasks=["mulk"], excuse="", late={}))
    db.commit()
    a, b = at_today(date(2026, 11, 29))
    with a, b, patch("app.routers.board.today_for", return_value=date(2026, 11, 29)):
        pr = client.get("/api/board/profile", headers=h).json()
        assert pr["perfect_week"] == "2026-11-22"
        client.post("/api/board/perfect-week-seen", headers=h, json={"week": "2026-11-22"})
        assert client.get("/api/board/profile", headers=h).json()["perfect_week"] is None
    _post_rank_move(db, m, "low"); _post_rank_move(db, m, "low")
    m.shown_rank = "low"; db.commit()
    _post_rank_move(db, m, "member"); db.commit()
    assert m.comeback
    client.post("/api/board/comeback-seen", headers=h)
    db.expire_all()
    assert not m.comeback


def test_admin_likes_every_post_at_once(client, family):
    ha, h = auth(client, admin=True), auth(client, family["A"])
    for t in ("One", "Two", "Three"):
        client.post("/api/news", headers=ha, json={"title": t, "body": "b"})
    first = client.get("/api/news", headers=ha).json()["items"][0]
    client.post(f"/api/news/{first['id']}/like", headers=ha)  # already liked one
    assert client.post("/api/news/like-all", headers=h).status_code in (401, 403)  # members can't
    r = client.post("/api/news/like-all", headers=ha).json()
    items = client.get("/api/news", headers=ha).json()["items"]
    assert r["liked"] == len(items) - 1 and all(i["liked"] for i in items)
    assert client.post("/api/news/like-all", headers=ha).json()["liked"] == 0


def test_same_level_tie_is_fair_across_time_zones(client, family, db):
    """Finishing at 12:00 in London beats 14:00 in Dubai, even though Dubai's 14:00 came first in real time."""
    from app.models import DayLog
    ha = auth(client, admin=True)
    a_, b_ = family["B"], family["S"]
    a_.timezone, b_.timezone = "Asia/Dubai", "Europe/London"
    a_.base_honor = b_.base_honor = family["A"].base_honor = 30
    db.commit()
    with patch("app.routers.board.today_for", return_value=TODAY), patch("app.services.today_for", return_value=TODAY):
        for m, utc_hour in ((a_, 10), (b_, 12)):  # Dubai 14:00 = 10:00 UTC; London 12:00 = 12:00 UTC
            db.add(DayLog(member_id=m.id, day=TODAY, tasks=list(ALL), excuse="", late={}, task_excuses={}, watched=[],
                          completed_at=datetime(2026, 11, 24, utc_hour, tzinfo=timezone.utc)))
        db.commit()
        rows = client.get("/api/board/leaderboard", headers=ha).json()["rows"]
    order = [r["member"]["name"] for r in rows if r["member"]["name"] in ("Bravo", "Sierra")]
    assert order == ["Sierra", "Bravo"]


def test_bonus_pays_gems_by_rank_and_needs_every_task(client, family, db):
    from datetime import date as _d
    from app.tiers import BONUS_GEMS
    day = _d(2026, 12, 8)  # a Tuesday after the Bonus started paying
    h, m = auth(client, family["A"]), family["A"]  # Alpha: Gold
    mulk_last_night(db, m, day)
    with patch("app.routers.board.today_for", return_value=day), patch("app.services.today_for", return_value=day):
        start = client.get("/api/board/profile", headers=h).json()["gems"]["balance"]
        v = client.get(f"/api/board/day?member_id={m.id}&date={day}", headers=h).json()
        assert v["bonus"]["gems"] == BONUS_GEMS["gold"] and not v["bonus"]["honor"]
        keys = [t["key"] for g in v["groups"] for t in g["tasks"]]
        r = client.put("/api/board/day", headers=h, json={"member_id": m.id, "date": day.isoformat(), "tasks": ["gate", "bonus"]})
        assert not r.json()["bonus"]["done"]  # locked until every task is done
        r = client.put("/api/board/day", headers=h, json={"member_id": m.id, "date": day.isoformat(), "tasks": ["gate", "bonus", *keys]})
        assert r.json()["bonus"]["done"] and r.json()["score"]["bonus"] == 0  # gems, not Honor, off the quest
        after = client.get("/api/board/profile", headers=h).json()["gems"]["balance"]
    assert after - start == BONUS_GEMS["gold"]


def test_zikr_asks_who_or_alone_and_admin_can_reset_an_answer(client, family, db):
    h, ha, m = auth(client, family["A"]), auth(client, admin=True), family["A"]
    a, b = at_today()
    with a, b:
        v = client.get(f"/api/board/day?member_id={m.id}&date={TODAY}", headers=h).json()
        zikr = next(t for g in v["groups"] for t in g["tasks"] if t["key"] == "zikr")
        assert zikr["ask"] and "by myself" in zikr["ask_alt"]
        client.post("/api/board/task-note", headers=h, json={"member_id": m.id, "date": TODAY.isoformat(), "task": "zikr", "note": zikr["ask_alt"]})
        client.put("/api/board/day", headers=h, json={"member_id": m.id, "date": TODAY.isoformat(), "tasks": ["gate", "zikr"]})
        assert client.post("/api/board/task-note/clear", headers=h, json={"member_id": m.id, "date": TODAY.isoformat(), "task": "zikr"}).status_code == 403
        client.post("/api/board/task-note/clear", headers=ha, json={"member_id": m.id, "date": TODAY.isoformat(), "task": "zikr"})
        v = client.get(f"/api/board/day?member_id={m.id}&date={TODAY}", headers=h).json()
        zikr = next(t for g in v["groups"] for t in g["tasks"] if t["key"] == "zikr")
        assert zikr["note"] == "" and not zikr["done"]


def test_weekly_report_and_backup(client, family, db):
    ha, h = auth(client, admin=True), auth(client, family["A"])
    assert client.get("/api/admin/report", headers=h).status_code == 403
    mulk_last_night(db, family["A"])
    a, b = at_today()
    with a, b, patch("app.routers.report.today_for", return_value=TODAY):
        put_day(client, h, family["A"], TODAY, ALL)
        client.post("/api/board/task-note", headers=h, json={"member_id": family["A"].id, "date": TODAY.isoformat(), "task": "assist", "note": "washed the dishes"})
        r = client.get(f"/api/admin/report?week={TODAY}", headers=ha).json()
    assert r["week"]["start"] == "2026-11-22" and r["week"]["end"] == "2026-11-28"
    alpha = next(x for x in r["members"] if x["member"]["name"] == "Alpha")
    assert len(alpha["days"]) == 7 and alpha["missed"] == 2  # Sunday and Monday were empty
    tue = next(x for x in alpha["days"] if x["date"] == TODAY.isoformat())
    assert tue["notes"]["assist"] == "washed the dishes" and tue["state"] in ("done", "today")
    bk = client.get("/api/admin/backup", headers=ha)
    assert bk.status_code == 200 and "attachment" in bk.headers["content-disposition"]
    tables = bk.json()["tables"]
    assert any(m["name"] == "Alpha" for m in tables["members"]) and "pin_hash" in tables["members"][0]
    assert client.get("/api/admin/backup", headers=h).status_code == 403


def test_special_period_renames_a_task(client, family, db):
    ha, h = auth(client, admin=True), auth(client, family["A"])
    a, b = at_today()
    with a, b:
        r = client.post("/api/admin/periods", headers=ha, json={"name": "Ramadan", "start": TODAY.isoformat(), "end": TODAY.isoformat(),
                                                               "labels": {"fajr": "Fajr + Taraweeh", "jj": "{n} gentle jumping jacks"}})
        assert r.status_code == 201 and r.json()["labels"]["fajr"] == "Fajr + Taraweeh"
        view = client.get(f"/api/board/day?member_id={family['A'].id}&date={TODAY}", headers=h).json()
        labels = {t["key"]: t["label"] for g in view["groups"] for t in g["tasks"]}
        assert labels["fajr"] == "Fajr + Taraweeh" and labels["jj"].endswith("gentle jumping jacks") and labels["jj"][0].isdigit()
        day_after = client.get(f"/api/board/day?member_id={family['A'].id}&date={TODAY - timedelta(days=1)}", headers=h).json()
        assert {t["key"]: t["label"] for g in day_after["groups"] for t in g["tasks"]}["fajr"] == "Fajr"


def test_special_period_until_the_admin_ends_it(client, family, db):
    ha, h = auth(client, admin=True), auth(client, family["B"])
    with patch("app.routers.admin.today_for", return_value=TODAY), patch("app.routers.board.today_for", return_value=TODAY + timedelta(days=200)), \
            patch("app.services.today_for", return_value=TODAY + timedelta(days=200)):
        r = client.post("/api/admin/periods", headers=ha, json={"name": "Junior", "start": TODAY.isoformat(), "end": None,
                                                               "numbers": {"jj": 20}, "members": [family["B"].id]})
        assert r.status_code == 201 and r.json()["end"] is None
        later = TODAY + timedelta(days=200)  # still on, months later
        v = client.get(f"/api/board/day?member_id={family['B'].id}&date={later}", headers=h).json()
        assert any(t["key"] == "jj" and t.get("lighter") for g in v["groups"] for t in g["tasks"])
        ended = client.post(f"/api/admin/periods/{r.json()['id']}/end", headers=ha).json()
        assert ended["end"] == TODAY.isoformat()
        v = client.get(f"/api/board/day?member_id={family['B'].id}&date={later}", headers=h).json()
        assert not any(t.get("lighter") for g in v["groups"] for t in g["tasks"])


def test_report_someone_breaking_the_oath(client, family, db):
    ha, ha_ = auth(client, admin=True), None
    h = auth(client, family["A"])
    a, b = at_today()
    with a, b, patch("app.routers.reports.today_for", return_value=TODAY):
        put_day(client, auth(client, family["B"]), family["B"], TODAY, ["gate", "fajr"])
        assert client.post("/api/board/report", headers=h, json={"member_id": family["A"].id, "what": "game"}).status_code == 400
        assert client.post("/api/board/report", headers=h, json={"member_id": family["B"].id, "what": "other"}).status_code == 400
        assert client.post("/api/board/report", headers=h, json={"member_id": family["B"].id, "what": "youtube", "note": "in the lounge"}).status_code == 201
        assert client.get("/api/admin/reports", headers=h).status_code == 403
        assert client.get("/api/feedback/unread", headers=ha).json()["unread"] >= 1
        r = client.get("/api/admin/reports", headers=ha).json()[0]
        assert r["reporter"] == "Alpha" and r["member"]["name"] == "Bravo" and r["status"] == "new"
        assert client.post(f"/api/admin/reports/{r['id']}", headers=ha, json={"action": "break_oath"}).json()["status"] == "oath_broken"
        v = client.get(f"/api/board/day?member_id={family['B'].id}&date={TODAY}", headers=ha).json()
        assert not v["pledge"]["done"]
