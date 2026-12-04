from datetime import date, timedelta

from app import scoring
from app.makeup import check_week, remaining, week_start
from app.progress import simulate
from app.tiers import BY_KEY, tier_for

FULL = sorted(set(scoring.REQUIRED) | {"gate", "bonus"})
MON, TUE, WED, THU, FRI, SAT, SUN = (date(2026, 11, 23) + timedelta(days=i) for i in range(7))


def test_tier_boundaries_match_the_table():
    expect = {1: "bronze", 6: "bronze", 7: "silver", 14: "silver", 15: "gold", 24: "gold", 25: "platinum", 36: "platinum",
              37: "emerald", 48: "emerald", 49: "sapphire", 62: "sapphire", 63: "ruby", 78: "ruby",
              79: "diamond", 92: "diamond", 93: "obsidian", 99: "obsidian", 0: "member", -1: "low", -3: "low"}
    for level, key in expect.items():
        assert tier_for(level, False).key == key, level
    assert tier_for(120, False).key == "obsidian"  # no Legendary without the quest
    assert tier_for(100, True).key == "legendary"


def test_week_starts_on_sunday():
    assert week_start(THU) == date(2026, 11, 22) and week_start(SUN) == SUN


def test_next_day_makeup_limits():
    good, highest, diamond = BY_KEY["silver"], BY_KEY["sapphire"], BY_KEY["obsidian"]
    one = {MON: {"fajr": TUE}}
    two = {MON: {"fajr": TUE, "mulk": TUE}}
    assert check_week(good, one) is None and check_week(good, two)
    assert check_week(highest, two) is None
    assert check_week(BY_KEY["bronze"], one)
    assert check_week(good, {MON: {"fajr": WED}})  # two days late
    assert remaining(good, MON, TUE, {}) == 1 and remaining(highest, MON, TUE, {}) == 2
    assert remaining(diamond, MON, TUE, {}) == 3 and remaining(good, MON, WED, {}) == 0


def test_thursday_rule():
    high = BY_KEY["platinum"]
    assert check_week(high, {THU: {"fajr": SAT}}) is None  # Thursday task made up on Saturday
    assert check_week(high, {THU: {"fajr": FRI, "mulk": FRI}}) is None  # 1 next-day + 1 Thursday
    assert check_week(high, {THU: {"fajr": FRI, "mulk": FRI, "milk": SAT}})  # 3 is too many
    assert check_week(high, {WED: {"fajr": FRI}})  # Wednesday is not covered for High Honor
    assert remaining(high, THU, SAT, {}) == 1 and remaining(high, THU, FRI, {}) == 2


def test_supreme_shares_wed_or_thu_and_diamond_gets_both():
    sup, dia = BY_KEY["diamond"], BY_KEY["obsidian"]
    assert check_week(sup, {WED: {"fajr": FRI}}) is None
    assert check_week(sup, {WED: {"fajr": FRI}, THU: {"mulk": SAT}})  # only one of Wed or Thu
    assert check_week(dia, {WED: {"fajr": FRI, "mulk": FRI}, THU: {"milk": SAT, "lang": SAT}}) is None
    assert check_week(dia, {WED: {"fajr": FRI, "mulk": FRI, "milk": SAT}})  # max 2 for Wednesday


def test_legendary_fifteen_a_week_any_day():
    leg = BY_KEY["legendary"]
    keys = scoring.REQUIRED
    week = {MON: {k: SAT for k in keys[:10]}, TUE: {k: FRI for k in keys[:5]}}
    assert check_week(leg, week) is None
    week[WED] = {"fajr": THU}
    assert check_week(leg, week)
    assert check_week(leg, {SAT: {"fajr": SAT + timedelta(days=1)}})  # next week is too late


def run(base, days, quest=(), today=None, start=MON, **kw):
    today = today or start + timedelta(days=len(days))
    logs = {start + timedelta(days=i): (t, "") for i, t in enumerate(days)}
    return simulate(base, logs, {}, list(quest), start, today, 5, **kw)


def test_level_is_capped_at_99_without_legendary():
    p = run(98, [FULL] * 5)
    assert p.level == 99 and not p.legendary


def test_quest_restarts_at_one_and_reaches_legendary_when_perfect():
    p = run(93, [FULL] * 52, quest=[MON])
    assert p.legendary and p.level >= 100 and p.legendary_since is not None


def test_one_imperfect_day_breaks_the_quest():
    days = [FULL] * 3 + [[k for k in FULL if k != "bonus"]] + [FULL] * 80
    p = run(93, days, quest=[MON])
    assert not p.legendary and p.quest_broken_on == THU and p.quest_start is None


def test_a_recorded_quest_start_always_restarts_at_one():
    # Only Obsidian members can start the quest (the server checks when it starts), so a recorded start is trusted:
    # it restarts at I even if a parent's change that same morning is what made them Obsidian.
    p = run(80, [FULL] * 2, quest=[MON])
    assert p.level == 5 and p.quest_start == MON


def test_legendary_is_lost_after_three_missed_weekdays_and_never_returns():
    start = date(2026, 11, 1)  # a Sunday
    days = [FULL] * 52 + [[]] * 5 + [FULL] * 30
    p = run(93, days, quest=[start], start=start)
    assert p.banned and not p.legendary and p.demoted_on is not None
    assert p.level == 99  # climbs back to the Obsidian cap, never Legendary again
    again = run(93, days + [FULL] * 3, quest=[start, start + timedelta(days=100)], start=start)
    assert not again.legendary and again.quest_start is None


def test_week_delta_counts_only_this_week():
    p = simulate(10, {SAT - timedelta(days=7): (FULL, ""), MON - timedelta(days=1): (["mulk"], ""), MON: (FULL, "")}, {}, [],
                 SAT - timedelta(days=7), TUE, 5,
                 week_from=week_start(TUE))
    assert p.week_delta == 1 + (-1)  # Monday +1 (no bonus off the quest), Tuesday still open, Sunday rest; previous week excluded


def test_gems_from_tasks_levels_and_ranks():
    # base 14 (Silver). Monday: all 17 (+1 level: XV = new Gold rank). The bonus gives no Honor off the quest.
    p = run(14, [FULL])
    assert p.gems_tasks == 18 * 5
    assert p.gems_levels == 10 + 100  # XV, and Gold (100) reached for the first time
    assert p.best_level == 15 and p.streak == 1


def test_no_gems_twice_for_the_same_level():
    # up 1, down 1 (empty weekday), up 1 again: only levels never reached before pay
    p = run(24, [FULL, ["mulk"], FULL, FULL])  # Surah Mulk read the night before counts for the next day
    assert p.level == 26 and p.gems_levels == (10 + 150) + 0 + 0 + 10  # XXV (+Platinum, 150); XXV again (nothing); XXVI


def test_streak_skips_weekends_and_resets_on_a_missed_weekday():
    start = date(2026, 11, 26)  # Thursday
    p = run(10, [FULL, [], ["mulk"], FULL], start=start)  # Thu done, Fri+Sat empty (weekend), Sun done
    assert p.streak == 2
    p = run(10, [FULL, FULL, ["mulk"], FULL], start=MON)  # Wednesday missed
    assert p.streak == 1


def test_surah_mulk_counts_for_the_next_day():
    no_mulk = [k for k in FULL if k != "mulk"]
    d1, d2 = MON, MON + timedelta(days=1)

    def days(a, b):
        return simulate(10, {d1: (a, ""), d2: (b, "")}, {}, [], d1, d2 + timedelta(days=1), 1).history

    # Day 1 is the first day, so its Mulk is free. Day 2 needs Mulk ticked on day 1.
    h = days(no_mulk, no_mulk)
    assert h[d1] == 1 and h[d2] == -1
    assert days(FULL, no_mulk)[d2] == 1
    # Ticking Mulk on the day itself doesn't help that day: it is for tomorrow.
    assert days(no_mulk, FULL)[d2] == -1


def test_gems_only_for_the_full_day():
    thu = date(2026, 11, 26)  # the new rates start here
    half = FULL[:5]
    p = simulate(10, {thu: (FULL, ""), thu + timedelta(days=1): (half, "")}, {}, [], thu, thu + timedelta(days=2), 1)
    assert p.gems_tasks == 20  # nothing per task, 20 for the full day, nothing for the half day


def test_level_never_goes_below_minus_three():
    from app.tiers import LOW_FLOOR
    p = simulate(0, {}, {MON: -10}, [], MON - timedelta(days=1), MON + timedelta(days=1), 5)
    assert p.level == LOW_FLOOR == -3 and tier_for(p.level, False).key == "low"
    assert simulate(-9, {}, {}, [], MON, MON, 5).level == -3
    sick = {MON - timedelta(days=1) + timedelta(days=i): ([], "sick") for i in range(4)}
    up = simulate(0, sick, {MON: -10, TUE: 2}, [], MON - timedelta(days=1), TUE + timedelta(days=1), 5)
    assert up.level == -1  # climbing back starts from −III, not from −X


def test_quest_prize_and_quest_day_gems_follow_the_settings():
    base = run(93, [FULL] * 52, quest=[MON])
    more = run(93, [FULL] * 52, quest=[MON], legendary_gems=50, quest_day_gems=3)
    assert more.legendary and more.gems_levels == base.gems_levels - 1000 + 50 + 3 * more.quest_days


def test_quest_days_use_the_quest_number_and_legendary_only_tasks():
    from datetime import date as _d
    from app.scoring import TaskSpec, day_plan, RANK_ORDER
    specs = [TaskSpec("push", "{n} push-ups", "Fitness", number=10, rank_step=2, quest_number=99),
             TaskSpec("extra", "Quest extra", "Fitness", min_rank="legendary")]
    leg = RANK_ORDER.index("legendary")
    normal = day_plan(specs, None, _d(2026, 11, 24), 1)
    assert [t.key for t in normal] == ["push"] and normal[0].label_on(_d(2026, 11, 24)) == "10 push-ups"
    quest = day_plan(specs, None, _d(2026, 11, 24), leg, quest=True)
    assert [t.key for t in quest] == ["push", "extra"] and quest[0].label_on(_d(2026, 11, 24)) == "99 push-ups"


def test_half_rule_move_on_hold_or_cut():
    from datetime import date as _d
    from app.scoring import TaskSpec, score_day
    specs = [TaskSpec(f"t{i}", f"T{i}", "G") for i in range(10)]
    mon, later = _d(2026, 11, 30), _d(2026, 12, 5)  # a Monday after the rule starts
    keys = [t.key for t in specs]
    assert score_day(mon, ["gate", *keys], None, later, 1, specs).delta == 1  # all done: move on
    assert score_day(mon, ["gate", *keys[:5]], None, later, 1, specs).delta == 0  # half: hold
    assert score_day(mon, ["gate", *keys[:4]], None, later, 1, specs).delta == -1  # under half: cut
    old = _d(2026, 11, 23)
    assert score_day(old, ["gate", *keys[:9]], None, later, 1, specs).delta == -1  # before the change: any miss cut


def test_each_member_has_their_own_today():
    from types import SimpleNamespace
    from app.services import today_for, clock_for
    cfg = SimpleNamespace(timezone="UTC")
    ahead, behind = SimpleNamespace(timezone="Pacific/Kiritimati"), SimpleNamespace(timezone="Pacific/Pago_Pago")
    assert (today_for(cfg, ahead) - today_for(cfg, behind)).days == 1  # 25 hours apart: always different days
    assert today_for(cfg, SimpleNamespace(timezone="")) == today_for(cfg)
    assert len(clock_for(cfg, ahead)) == 5


def test_a_streak_freeze_saves_one_missed_weekday():
    days = [FULL] * 3 + [[]] + [FULL] * 2  # Mon–Wed done, Thursday missed, then Fri, Sat
    no = run(5, days)
    yes = run(5, days, freezes=[MON])
    assert no.streak < yes.streak and yes.freezes_used == 1 and yes.freezes_left == 0
    assert any(v == "freeze" for v in yes.streak_days.values())


def test_switch_to_the_new_scale_keeps_everyone_at_their_rank(monkeypatch):
    """On the switch day every level doubles (Legendary moved from L to C): same rank, no extra gems, history intact."""
    import app.tiers as tiers
    monkeypatch.setattr(tiers, "RESCALE_DAY", MON + timedelta(days=2))  # Wednesday
    p = run(10, [FULL, FULL])  # Mon and Tue on the old scale: 10 -> 12 (old Gold); "today" is Wednesday, the switch
    before = run(10, [FULL, FULL, FULL])  # Wed is the first day on the new scale
    monkeypatch.setattr(tiers, "RESCALE_DAY", date(2000, 1, 1))
    assert p.level == 24 and tiers.tier_for(24, False).key == "gold"  # 12 (old Gold) shows as 24 (Gold) from the switch on
    # 12 doubles to 24 (still Gold), then Wednesday's +1 makes 25 (Platinum on the new scale)
    assert before.level == 25 and tiers.tier_for(24, False).key == "gold"
    assert before.history[MON + timedelta(days=2)] == 1  # the doubling isn't counted as a gain
    # gems: XI and XII paid on the old scale (10 each), then only XXV (+ Platinum) after the switch: no gems for the jump
    assert before.gems_levels == 10 + 10 + 10 + 150


def test_from_december_only_a_new_rank_pays_and_the_bonus_is_10():
    """Levels stopped paying 10 gems each on 3 Dec 2026: only reaching a new rank pays. The ⭐ Bonus pays a flat 10."""
    start = date(2026, 12, 7)  # a Monday
    p = run(13, [FULL], start=start, today=start + timedelta(days=1))  # Silver XIII -> XIV: no gems for the level
    assert p.gems_levels == 0
    p = run(14, [FULL], start=start, today=start + timedelta(days=1))  # XIV -> XV: a new rank (Gold), 100 gems
    assert p.gems_levels == 100
    assert p.gems_tasks == 10  # the ticked ⭐ Bonus (FULL includes it)


def test_weekends_need_the_oath_from_4_december():
    from app.scoring import score_day
    tasks = [k for k in FULL if k not in ("gate", "bonus")]
    fri_before, fri_after = date(2026, 11, 27), date(2026, 12, 4)
    today = date(2026, 12, 20)
    sd = lambda d, done: score_day(d, done, "", today, 3)
    assert sd(fri_before, tasks).gain == 1  # old weekends: no oath needed
    assert sd(fri_after, tasks).gain == 0  # now: tasks without the oath earn nothing...
    assert sd(fri_after, tasks).cut == 0  # ...and still cost nothing
    assert sd(fri_after, ["gate", *tasks]).gain == 1
