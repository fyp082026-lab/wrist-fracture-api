"""Admin API tests with an in-memory fake of the Supabase client (no network)."""
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

from analysis_server.admin import build_admin_router, mount_admin_site

U1, U2, ADMIN = "u1", "u2", "admin"
TABLES = {
    "profiles": [
        {"id": U1, "full_name": "User One", "hospital": "City Clinic", "role": "user"},
        {"id": ADMIN, "full_name": "Boss", "hospital": None, "role": "admin"},
    ],
    "patients": [{"id": "p1", "patient_code": "P-1", "age_months": 96, "gender": "M"}],
    "scans": [
        {"id": "s1", "user_id": U1, "patient_id": "p1", "status": "completed", "analysis_mode": "both", "image_path": "u1/s1.jpg", "created_at": "2026-10-25T10:00:00+00:00"},
        {"id": "s2", "user_id": U1, "patient_id": "p1", "status": "failed", "analysis_mode": "both", "image_path": "u1/s2.jpg", "created_at": "2026-10-24T10:00:00+00:00"},
        {"id": "s3", "user_id": U1, "patient_id": "p1", "status": "completed", "analysis_mode": "bone_age", "image_path": "u1/s3.jpg", "created_at": "2026-10-23T10:00:00+00:00"},
        {"id": "s4", "user_id": U1, "patient_id": "p1", "status": "completed", "analysis_mode": "fracture", "image_path": "u1/s4.jpg", "created_at": "2026-10-22T10:00:00+00:00"},
    ],
    "analysis_results": [
        {"scan_id": "s1", "fracture_detected": True, "confidence": 0.9, "bone_age_months": 100.0,
         "detections": [{"label": "Fracture", "confidence": 0.9, "box_normalized": [0.1, 0.1, 0.2, 0.2]}]},
        {"scan_id": "s3", "fracture_detected": None, "confidence": None, "bone_age_months": 120.0, "detections": []},
        {"scan_id": "s4", "fracture_detected": True, "confidence": 0.5, "bone_age_months": None,
         "detections": [{"label": "Fracture", "confidence": 0.5, "box_normalized": [0.3, 0.3, 0.4, 0.4]}]},
    ],
    "scan_feedback": [],
}


class Query:
    def __init__(self, rows, table=None):
        self.rows, self.count, self.table, self.negate, self.action = list(rows), None, table, False, None

    def select(self, *_a, **_k):
        return self

    @property
    def not_(self):
        self.negate = True
        return self

    def eq(self, col, val):
        self.rows = [r for r in self.rows if r.get(col) == val]
        return self

    def neq(self, col, val):
        self.rows = [r for r in self.rows if r.get(col) != val]
        return self

    def in_(self, col, vals):
        keep = not self.negate
        self.negate = False
        self.rows = [r for r in self.rows if (r.get(col) in vals) == keep]
        return self

    def upsert(self, row, on_conflict=None):
        table = TABLES[self.table]
        table[:] = [r for r in table if r.get(on_conflict) != row[on_conflict]] + [dict(row)]
        self.rows = [row]
        return self

    def delete(self):
        self.action = "delete"
        return self

    def order(self, col, desc=False):
        self.rows.sort(key=lambda r: r.get(col) or "", reverse=desc)
        return self

    def limit(self, n):
        self.rows = self.rows[:n]
        return self

    def range(self, a, b):
        self.count = len(self.rows)
        self.rows = self.rows[a:b + 1]
        return self

    def execute(self):
        if self.action == "delete":
            gone = {id(r) for r in self.rows}
            TABLES[self.table][:] = [r for r in TABLES[self.table] if id(r) not in gone]
        return SimpleNamespace(data=self.rows, count=self.count)


def user(uid, email, meta=None):
    return SimpleNamespace(id=uid, email=email, user_metadata=meta or {}, created_at="2026-10-01T00:00:00Z")


class FakeSupabase:
    def __init__(self):
        accounts = [
            user(U1, "one@x.org"), user(U2, "two@x.org", meta={"full_name": "Two From Metadata"}), user(ADMIN, "boss@x.org"),
        ]
        self.auth = SimpleNamespace(admin=SimpleNamespace(
            list_users=lambda page=1, per_page=50: accounts if page == 1 else [],
            # Same shape as the real client: the account is in `.user`.
            get_user_by_id=lambda uid: SimpleNamespace(user=next(a for a in accounts if a.id == uid)),
        ))
        self.storage = SimpleNamespace(from_=lambda _b: SimpleNamespace(
            create_signed_url=lambda path, _s: {"signedURL": f"https://signed/{path}"}))

    def table(self, name):
        return Query(TABLES[name], name)


TOKENS = {"admin-token": user(ADMIN, "boss@x.org"), "user-token": user(U1, "one@x.org")}


def verify_token(authorization: str | None = Header(None)):
    # Same contract as main.verify_token: no header is 401, not 422.
    if not authorization:
        raise HTTPException(401, "Sign-in required")
    u = TOKENS.get(authorization.removeprefix("Bearer "))
    if not u:
        raise HTTPException(401, "Invalid or expired token")
    return u


def get_role(user_id):
    """Same rule as analysis_server.main.get_role: the profiles.role column, default 'user'."""
    rows = [p for p in TABLES["profiles"] if p["id"] == user_id]
    return (rows[0].get("role") or "user") if rows else "user"


@pytest.fixture
def client():
    TABLES["scan_feedback"].clear()
    app = FastAPI()
    app.include_router(build_admin_router(FakeSupabase(), verify_token, get_role))
    return TestClient(app)


ADMIN_H = {"Authorization": "Bearer admin-token"}
USER_H = {"Authorization": "Bearer user-token"}


def test_missing_and_bad_tokens_are_rejected(client):
    assert client.get("/admin/api/me").status_code == 401
    assert client.get("/admin/api/me", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_role_decides_access(client):
    for path in ("/admin/api/me", "/admin/api/users", "/admin/api/scans", "/admin/api/scans/s1"):
        assert client.get(path, headers=USER_H).status_code == 403
    r = client.get("/admin/api/me", headers=ADMIN_H)
    assert r.status_code == 200 and r.json()["role"] == "admin"


def test_role_change_takes_effect_immediately(client):
    TABLES["profiles"][0]["role"] = "admin"
    try:
        assert client.get("/admin/api/me", headers=USER_H).status_code == 200
    finally:
        TABLES["profiles"][0]["role"] = "user"
    assert client.get("/admin/api/me", headers=USER_H).status_code == 403


def test_users_come_from_one_table_with_roles(client):
    rows = {u["id"]: u for u in client.get("/admin/api/users", headers=ADMIN_H).json()["users"]}
    assert rows[ADMIN]["role"] == "admin"
    assert rows[U1]["role"] == "user" and rows[U1]["organisation"] == "City Clinic"
    assert rows[U2]["role"] == "user"  # no profile row yet: default user
    assert rows[U2]["full_name"] == "Two From Metadata"
    assert set(rows[U1]) == {"id", "email", "full_name", "organisation", "role", "created_at"}


def test_scans_list_filters_and_joins(client):
    d = client.get("/admin/api/scans?status=completed", headers=ADMIN_H).json()
    assert d["total"] == 3  # s1, s3, s4
    s = d["scans"][0]
    assert s["user_email"] == "one@x.org" and s["patient_code"] == "P-1" and s["fracture_detected"] is True
    assert client.get("/admin/api/scans?status=bogus", headers=ADMIN_H).status_code == 400


def test_scan_detail_has_signed_image_and_404(client):
    d = client.get("/admin/api/scans/s1", headers=ADMIN_H).json()
    assert d["image_url"] == "https://signed/u1/s1.jpg"
    assert d["user_email"] == "one@x.org"
    assert d["result"]["detections"][0]["label"] == "Fracture"
    assert client.get("/admin/api/scans/missing", headers=ADMIN_H).status_code == 404


def test_site_is_served_and_api_still_wins(tmp_path):
    (tmp_path / "index.html").write_text("<h1>admin</h1>")
    app = FastAPI()
    app.include_router(build_admin_router(FakeSupabase(), verify_token, get_role))
    mount_admin_site(app, str(tmp_path))
    c = TestClient(app)
    r = c.get("/admin", follow_redirects=False)
    assert r.status_code in (301, 302, 307) and r.headers["location"] == "/admin/"
    assert "admin" in c.get("/admin/").text
    assert c.get("/admin/api/me", headers=ADMIN_H).json()["role"] == "admin"


def test_page_is_never_stale_and_hashed_bundles_cache_forever(tmp_path):
    (tmp_path / "index.html").write_text("<h1>admin</h1>")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "index-abc123.js").write_text("console.log(1)")
    app = FastAPI()
    mount_admin_site(app, str(tmp_path))
    c = TestClient(app)
    assert c.get("/admin/").headers["cache-control"] == "no-cache"
    assert c.get("/admin/index.html").headers["cache-control"] == "no-cache"
    assert "immutable" in c.get("/admin/assets/index-abc123.js").headers["cache-control"]


def test_scans_can_be_filtered_by_model(client):
    def ids(model):
        return [s["id"] for s in client.get(f"/admin/api/scans?model={model}", headers=ADMIN_H).json()["scans"]]
    assert ids("fracture") == ["s1", "s2", "s4"]
    assert ids("bone_age") == ["s1", "s2", "s3"]
    # The base fixture has no Fusion scans; the Fusion filter works and is empty here.
    assert client.get("/admin/api/scans?model=fusion", headers=ADMIN_H).status_code == 200
    assert ids("fusion") == []


def test_fracture_model_stats(client):
    s = client.get("/admin/api/models/fracture/stats", headers=ADMIN_H).json()
    assert (s["scans"], s["completed"], s["failed"]) == (3, 2, 1)
    assert (s["fracture_suggested"], s["no_fracture"], s["lower_confidence"]) == (2, 0, 1)
    assert s["mean_confidence"] == 0.7
    assert s["confidence_bins"][5] == 1 and s["confidence_bins"][9] == 1


def test_bone_age_model_stats(client):
    s = client.get("/admin/api/models/bone_age/stats", headers=ADMIN_H).json()
    assert (s["scans"], s["completed"], s["with_estimate"]) == (3, 2, 2)
    # patient is 96 months; estimates 100 and 120 -> gaps +4 and +24
    assert s["mean_abs_gap_months"] == 14.0 and s["mean_gap_months"] == 14.0
    assert s["within_12_months"] == 1
    assert {"actual_months": 96.0, "bone_age_months": 120.0} in s["points"]


def test_model_stats_are_admin_only_and_known_models_only(client):
    assert client.get("/admin/api/models/fracture/stats", headers=USER_H).status_code == 403
    assert client.get("/admin/api/models/nope/stats", headers=ADMIN_H).status_code == 404


@pytest.fixture
def fusion_rows():
    """Three Fusion AI scans added to the shared fake tables for one test, then removed."""
    added_scans = [
        {"id": "f1", "user_id": U1, "patient_id": "p1", "status": "completed", "analysis_mode": "fusion", "image_path": "u1/f1.jpg", "created_at": "2026-10-21T10:00:00+00:00"},
        {"id": "f2", "user_id": U1, "patient_id": "p1", "status": "completed", "analysis_mode": "fusion", "image_path": "u1/f2.jpg", "created_at": "2026-10-20T10:00:00+00:00"},
        {"id": "f3", "user_id": U1, "patient_id": "p1", "status": "failed", "analysis_mode": "fusion", "image_path": "u1/f3.jpg", "created_at": "2026-10-19T10:00:00+00:00"},
    ]
    added_results = [
        {"scan_id": "f1", "fracture_detected": True, "confidence": 0.8, "bone_age_months": 110.0, "fracture_type": "physeal", "detections": []},
        {"scan_id": "f2", "fracture_detected": False, "confidence": None, "bone_age_months": 90.0, "fracture_type": None, "detections": []},
    ]
    TABLES["scans"].extend(added_scans)
    TABLES["analysis_results"].extend(added_results)
    yield
    for r in added_scans:
        TABLES["scans"].remove(r)
    for r in added_results:
        TABLES["analysis_results"].remove(r)


def test_fusion_scans_are_listed_under_fusion_only(client, fusion_rows):
    ids = [s["id"] for s in client.get("/admin/api/scans?model=fusion", headers=ADMIN_H).json()["scans"]]
    assert ids == ["f1", "f2", "f3"]


def test_fusion_model_stats(client, fusion_rows):
    s = client.get("/admin/api/models/fusion/stats", headers=ADMIN_H).json()
    assert s["model"] == "fusion"
    assert (s["scans"], s["completed"], s["failed"], s["in_progress"]) == (3, 2, 1, 0)
    assert (s["fracture_suggested"], s["no_fracture"], s["lower_confidence"]) == (1, 1, 0)
    assert s["mean_confidence"] == 0.8
    assert s["confidence_bins"][8] == 1
    assert s["fracture_types"] == {"physeal": 1}


def test_fusion_stats_do_not_count_fracture_or_bone_age_scans(client):
    # The base fixture has no Fusion scans: every number is zero, not a mix of other models.
    s = client.get("/admin/api/models/fusion/stats", headers=ADMIN_H).json()
    assert (s["scans"], s["completed"], s["fracture_suggested"], s["fracture_types"]) == (0, 0, 0, {})
    assert s["mean_confidence"] is None


# ---------------------------------------------------------------- admin feedback (migration 012)

def test_feedback_is_saved_with_the_ai_answer_and_shown_in_the_drawer(client):
    r = client.post("/admin/api/scans/s1/feedback", headers=ADMIN_H, json={"verdict": "wrong_place", "note": "  real break is lower  "})
    assert r.status_code == 200
    saved = TABLES["scan_feedback"][0]
    assert saved["verdict"] == "wrong_place" and saved["note"] == "real break is lower"
    assert saved["ai_fracture_detected"] is True and saved["ai_confidence"] == 0.9
    assert saved["reviewed_by"] == ADMIN
    d = client.get("/admin/api/scans/s1", headers=ADMIN_H).json()
    assert d["feedback"]["verdict"] == "wrong_place" and d["feedback"]["reviewed_by_email"] == "boss@x.org"
    # A second review replaces the first (one row per scan).
    client.post("/admin/api/scans/s1/feedback", headers=ADMIN_H, json={"verdict": "correct"})
    assert len(TABLES["scan_feedback"]) == 1 and TABLES["scan_feedback"][0]["verdict"] == "correct"


def test_feedback_must_fit_what_the_ai_said(client):
    # s1: the AI suggested a fracture, so "missed" makes no sense.
    assert client.post("/admin/api/scans/s1/feedback", headers=ADMIN_H, json={"verdict": "missed"}).status_code == 422
    # s3 ran bone age only: nothing to review.
    assert client.post("/admin/api/scans/s3/feedback", headers=ADMIN_H, json={"verdict": "correct"}).status_code == 409
    # s2 failed: no result.
    assert client.post("/admin/api/scans/s2/feedback", headers=ADMIN_H, json={"verdict": "correct"}).status_code == 409
    assert client.post("/admin/api/scans/nope/feedback", headers=ADMIN_H, json={"verdict": "correct"}).status_code == 404
    assert client.post("/admin/api/scans/s1/feedback", headers=ADMIN_H, json={"verdict": "maybe"}).status_code == 422
    assert client.post("/admin/api/scans/s1/feedback", headers=ADMIN_H, json={"verdict": "correct", "note": "x" * 501}).status_code == 422
    assert TABLES["scan_feedback"] == []


def test_type_answer_is_kept_only_when_the_ai_named_a_type(client):
    # s1 has no fracture type, so type_correct is dropped.
    client.post("/admin/api/scans/s1/feedback", headers=ADMIN_H, json={"verdict": "correct", "type_correct": True})
    assert TABLES["scan_feedback"][0]["type_correct"] is None
    TABLES["analysis_results"][0]["fracture_type"] = "physeal"
    try:
        client.post("/admin/api/scans/s1/feedback", headers=ADMIN_H, json={"verdict": "correct", "type_correct": False})
        assert TABLES["scan_feedback"][0]["type_correct"] is False
        assert TABLES["scan_feedback"][0]["ai_fracture_type"] == "physeal"
        # A false alarm has no type to judge.
        client.post("/admin/api/scans/s1/feedback", headers=ADMIN_H, json={"verdict": "false_alarm", "type_correct": True})
        assert TABLES["scan_feedback"][0]["type_correct"] is None
    finally:
        TABLES["analysis_results"][0].pop("fracture_type", None)


def test_only_admins_can_review_and_clear(client):
    assert client.post("/admin/api/scans/s1/feedback", headers=USER_H, json={"verdict": "correct"}).status_code == 403
    assert client.post("/admin/api/scans/s1/feedback", json={"verdict": "correct"}).status_code == 401
    client.post("/admin/api/scans/s1/feedback", headers=ADMIN_H, json={"verdict": "correct"})
    assert client.delete("/admin/api/scans/s1/feedback", headers=USER_H).status_code == 403
    assert client.delete("/admin/api/scans/s1/feedback", headers=ADMIN_H).status_code == 200
    assert TABLES["scan_feedback"] == []
    assert client.get("/admin/api/scans/s1", headers=ADMIN_H).json()["feedback"] is None


def test_review_counts_on_the_model_page(client):
    client.post("/admin/api/scans/s1/feedback", headers=ADMIN_H, json={"verdict": "correct"})       # 90%: higher band
    client.post("/admin/api/scans/s4/feedback", headers=ADMIN_H, json={"verdict": "false_alarm"})   # 50%: lower band
    rv = client.get("/admin/api/models/fracture/stats", headers=ADMIN_H).json()["review"]
    assert rv["reviewed"] == 2 and rv["reviewable"] == 2
    assert rv["correct"] == 1 and rv["false_alarm"] == 1 and rv["missed"] == 0
    assert rv["agreement"] == 0.5
    assert rv["bands"]["higher"] == {"reviewed": 1, "correct": 1}
    assert rv["bands"]["lower"] == {"reviewed": 1, "correct": 0}
    assert "review" not in client.get("/admin/api/models/bone_age/stats", headers=ADMIN_H).json()


def test_scans_can_be_filtered_by_review(client):
    client.post("/admin/api/scans/s4/feedback", headers=ADMIN_H, json={"verdict": "false_alarm"})
    ids = lambda q: [s["id"] for s in client.get(f"/admin/api/scans?review={q}", headers=ADMIN_H).json()["scans"]]
    assert ids("reviewed") == ["s4"] and ids("wrong") == ["s4"]
    # Unreviewed: finished scans with a fracture finding only (s3 is bone age, s2 failed).
    assert ids("unreviewed") == ["s1"]
    rows = {s["id"]: s for s in client.get("/admin/api/scans", headers=ADMIN_H).json()["scans"]}
    assert rows["s4"]["review_verdict"] == "false_alarm" and rows["s1"]["review_verdict"] is None
    assert client.get("/admin/api/scans?review=bad", headers=ADMIN_H).status_code == 400
