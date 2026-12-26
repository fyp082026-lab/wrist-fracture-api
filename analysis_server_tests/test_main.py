"""Smoke tests of the real app module with Supabase replaced (no network, no models)."""
import importlib
from types import SimpleNamespace

from fastapi.testclient import TestClient

PROFILES = {"u1": "user", "boss": "admin"}


class Q:
    def __init__(self, rows):
        self.rows = rows

    def select(self, *_a, **_k):
        return self

    def eq(self, col, val):
        self.rows = [r for r in self.rows if r.get(col) == val]
        return self

    def limit(self, _n):
        return self

    def in_(self, col, values):
        self.rows = [r for r in self.rows if r.get(col) in values]
        return self

    def execute(self):
        return SimpleNamespace(data=self.rows)


def load_app(monkeypatch, get_user):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret_test")
    monkeypatch.setenv("ADMIN_SITE_DIR", "/nonexistent")
    import supabase as sb_mod
    fake = SimpleNamespace(
        auth=SimpleNamespace(get_user=get_user, admin=SimpleNamespace(list_users=lambda **_: [])),
        table=lambda name: Q([{"id": k, "role": v} for k, v in PROFILES.items()] if name == "profiles" else []),
    )
    monkeypatch.setattr(sb_mod, "create_client", lambda *_a, **_k: fake)
    import analysis_server.main as main
    return importlib.reload(main)


def tokens(tok):
    users = {"user-token": SimpleNamespace(id="u1", email="one@x.org"),
             "admin-token": SimpleNamespace(id="boss", email="boss@x.org"),
             "new-token": SimpleNamespace(id="new", email="new@x.org")}
    return SimpleNamespace(user=users[tok]) if tok in users else None


def test_health_reports_supabase_and_models(monkeypatch):
    c = TestClient(load_app(monkeypatch, tokens).app)
    h = c.get("/health").json()
    assert h["supabase"] == "ok"
    assert h["models"] == "error" and h["status"] == "degraded"  # torch is not installed in tests


def test_me_returns_role_from_profiles(monkeypatch):
    c = TestClient(load_app(monkeypatch, tokens).app)
    assert c.get("/me", headers={"Authorization": "Bearer user-token"}).json()["role"] == "user"
    assert c.get("/me", headers={"Authorization": "Bearer admin-token"}).json()["role"] == "admin"
    assert c.get("/me", headers={"Authorization": "Bearer new-token"}).json()["role"] == "user"  # no row yet
    assert c.get("/me", headers={"Authorization": "Bearer bad"}).status_code == 401


def test_analyze_is_for_users_only(monkeypatch):
    c = TestClient(load_app(monkeypatch, tokens).app)
    body = {"scan_id": "s1", "image_path": "u1/s1.jpg", "patient_age_months": 96, "patient_gender": "M"}
    assert c.post("/analyze", json=body, headers={"Authorization": "Bearer admin-token"}).status_code == 403
    # A user passes the role check; without the models the server answers 503, not a crash.
    assert c.post("/analyze", json=body, headers={"Authorization": "Bearer user-token"}).status_code == 503
    assert c.post("/analyze", json=body).status_code == 401


def test_rejected_server_key_is_503_not_401(monkeypatch):
    def boom(_tok):
        raise Exception("Unregistered API key")
    c = TestClient(load_app(monkeypatch, boom).app)
    assert c.get("/me", headers={"Authorization": "Bearer any"}).status_code == 503
    assert c.get("/health").json()["status"] == "degraded"


class Table(Q):
    """Q plus the writes /analyze makes; a status update can be made to fail."""

    def __init__(self, name, db):
        super().__init__(list(db.get(name, [])))
        self.name, self.db = name, db

    def update(self, values):
        if self.name == "scans" and values.get("status") in self.db["reject_status"]:
            raise Exception('new row violates check constraint "scans_status_check"')
        self.db["writes"].append((self.name, values))
        return self

    def upsert(self, row, **_k):
        self.db["writes"].append((self.name, row))
        return self


def fake_analysis_app(monkeypatch, reject_status=(), size=(600, 800), scan_status="uploaded",
                      patient=None, bone_loaded=True, yolo_error=None, fusion_loaded=False, image=None):
    """App with a fake database, storage and models; returns (client, db, calls).
    db["downloads"] lists the storage paths that were downloaded."""
    import io
    from PIL import Image
    main = load_app(monkeypatch, tokens)
    patient = patient or {"id": "p1", "user_id": "u1", "age_months": 96, "gender": "M"}
    db = {"profiles": [{"id": k, "role": v} for k, v in PROFILES.items()],
          "scans": [{"id": "s1", "user_id": "u1", "image_path": "u1/s1.jpg",
                     "patient_id": patient["id"], "status": scan_status}],
          "patients": [patient],
          "writes": [], "downloads": [], "genders": [], "reject_status": set(reject_status)}
    calls = []
    png = io.BytesIO()
    (image or _textured(size)).save(png, "PNG")

    def download(path):
        db["downloads"].append(path)
        return png.getvalue()

    def detect(_img):
        if yolo_error:
            raise RuntimeError(yolo_error)
        return calls.append("yolo") or [(0.9, 10, 10, 50, 40)]

    monkeypatch.setattr(main, "supabase", SimpleNamespace(
        auth=main.supabase.auth,
        table=lambda name: Table(name, db),
        storage=SimpleNamespace(from_=lambda _b: SimpleNamespace(download=download)),
    ))
    monkeypatch.setattr(main, "inference", SimpleNamespace(
        detect_fractures=detect,
        predict_bone_age=lambda _img, g: (db["genders"].append(g), calls.append("bone"), 97.4)[2],
        bone_model=object() if bone_loaded else None,
        fusion_model=object() if fusion_loaded else None,
        FUSION_CLASSES=("physeal", "metaphyseal", "shaft")))
    return TestClient(main.app), db, calls


def analyze(c, mode=None):
    body = {"scan_id": "s1", "image_path": "u1/s1.jpg", "patient_age_months": 96, "patient_gender": "M"}
    if mode:
        body["analysis_mode"] = mode
    return c.post("/analyze", json=body, headers={"Authorization": "Bearer user-token"})


def test_each_mode_runs_only_its_models(monkeypatch):
    for mode, expected in [("fracture", ["yolo"]), ("bone_age", ["bone"]), ("both", ["yolo", "bone"]), (None, ["yolo", "bone"])]:
        c, db, calls = fake_analysis_app(monkeypatch)
        r = analyze(c, mode)
        assert r.status_code == 200, (mode, r.text)
        assert calls == expected, mode
        body = r.json()
        assert body["analysis_mode"] == (mode or "both")
        assert (body["fracture_detected"] is None) == (mode == "bone_age")
        assert (body["bone_age_months"] is None) == (mode == "fracture")
        assert ("scans", {"status": "analyzing", "analysis_mode": mode or "both"}) in db["writes"]


def test_unknown_mode_is_rejected(monkeypatch):
    c, _, calls = fake_analysis_app(monkeypatch)
    assert analyze(c, "not_a_mode").status_code == 422 and calls == []


def test_saved_result_is_returned_even_if_status_update_fails(monkeypatch):
    """The original bug: the result was stored, then marking the scan completed
    was rejected by the database, and the user was told the analysis failed."""
    c, db, _ = fake_analysis_app(monkeypatch, reject_status={"completed"})
    r = analyze(c)
    assert r.status_code == 200 and r.json()["fracture_detected"] is True
    assert any(t == "analysis_results" for t, _ in db["writes"])
    assert ("scans", {"status": "failed"}) not in db["writes"]


def test_too_small_image_is_refused_before_any_model_runs(monkeypatch):
    c, db, calls = fake_analysis_app(monkeypatch, size=(300, 400))
    r = analyze(c)
    assert r.status_code == 422 and "too small" in r.json()["detail"]
    assert calls == []
    assert ("scans", {"status": "failed"}) in db["writes"]
    assert not any(t == "analysis_results" for t, _ in db["writes"])


def post_analyze(c, **gender_fields):
    """POST /analyze with the given gender fields only (none = the gender is left out)."""
    body = {"scan_id": "s1", "image_path": "u1/s1.jpg", "patient_age_months": 30, **gender_fields}
    return c.post("/analyze", json=body, headers={"Authorization": "Bearer user-token"})


def test_stored_image_path_and_patient_come_from_the_database(monkeypatch):
    c, db, calls = fake_analysis_app(monkeypatch, patient={"id": "p1", "user_id": "u1", "age_months": 120, "gender": "F"})
    r = post_analyze(c, patient_gender="F")
    assert r.status_code == 200, r.text
    assert db["downloads"] == ["u1/s1.jpg"]
    assert db["genders"] == ["F"]  # the model gets the gender from the patient row
    assert r.json()["chronological_age_formatted"].startswith("10y")


def test_follow_up_scan_uses_the_age_saved_on_the_scan(monkeypatch):
    """A follow-up scan reuses the patient row; the age at this scan is on the scan (migration 011)."""
    c, db, _ = fake_analysis_app(monkeypatch, patient={"id": "p1", "user_id": "u1", "age_months": 120, "gender": "F"})
    db["scans"][0]["patient_age_months"] = 126
    r = post_analyze(c, patient_gender="F")
    assert r.status_code == 200, r.text
    assert r.json()["chronological_age_formatted"] == "10y 6m"


def test_scan_without_its_own_age_uses_the_patient_age(monkeypatch):
    """Scans from older app builds have no age of their own: the patient's age is used, as before."""
    c, db, _ = fake_analysis_app(monkeypatch, patient={"id": "p1", "user_id": "u1", "age_months": 120, "gender": "F"})
    db["scans"][0]["patient_age_months"] = None
    r = post_analyze(c, patient_gender="F")
    assert r.status_code == 200, r.text
    assert r.json()["chronological_age_formatted"] == "10y 0m"


def test_male_gender_reaches_the_model(monkeypatch):
    c, db, _ = fake_analysis_app(monkeypatch, patient={"id": "p1", "user_id": "u1", "age_months": 96, "gender": "M"})
    r = post_analyze(c, patient_gender="M")
    assert r.status_code == 200, r.text
    assert db["genders"] == ["M"]


def test_female_gender_reaches_the_model(monkeypatch):
    c, db, _ = fake_analysis_app(monkeypatch, patient={"id": "p1", "user_id": "u1", "age_months": 96, "gender": "F"})
    r = post_analyze(c, patient_gender="F")
    assert r.status_code == 200, r.text
    assert db["genders"] == ["F"]


def test_old_patient_sex_field_is_still_accepted(monkeypatch):
    """Builds from before the rename send patient_sex; it is checked against the row like patient_gender."""
    for value in ("M", "F"):
        c, db, _ = fake_analysis_app(monkeypatch, patient={"id": "p1", "user_id": "u1", "age_months": 96, "gender": value})
        r = post_analyze(c, patient_sex=value)
        assert r.status_code == 200, r.text
        assert db["genders"] == [value]


def test_missing_gender_is_refused_before_anything_runs(monkeypatch):
    c, db, calls = fake_analysis_app(monkeypatch)
    r = post_analyze(c)
    assert r.status_code == 422
    assert "Patient gender is missing" in r.text and "update the app" in r.text
    assert calls == [] and db["downloads"] == [] and db["genders"] == []
    assert not any(t == "scans" for t, _ in db["writes"])
    assert not any(t == "analysis_results" for t, _ in db["writes"])


def test_gender_that_disagrees_with_the_record_is_refused(monkeypatch):
    c, db, calls = fake_analysis_app(monkeypatch, patient={"id": "p1", "user_id": "u1", "age_months": 96, "gender": "M"})
    r = post_analyze(c, patient_gender="F")
    assert r.status_code == 422 and "does not match the patient record" in r.text
    assert calls == [] and db["genders"] == []
    assert not any(t == "scans" for t, _ in db["writes"])


def test_unknown_gender_value_is_refused(monkeypatch):
    c, db, calls = fake_analysis_app(monkeypatch)
    for bad in ("X", "m", ""):
        assert post_analyze(c, patient_gender=bad).status_code == 422, bad
    assert calls == [] and db["genders"] == []


def test_invalid_patient_gender_is_422_and_nothing_runs(monkeypatch):
    c, db, calls = fake_analysis_app(monkeypatch, patient={"id": "p1", "user_id": "u1", "age_months": 96, "gender": "X"})
    r = analyze(c)
    assert r.status_code == 422 and calls == []
    assert ("scans", {"status": "analyzing", "analysis_mode": "both"}) not in db["writes"]


def test_missing_bone_age_model_is_503_not_a_silent_skip(monkeypatch):
    c, db, calls = fake_analysis_app(monkeypatch, bone_loaded=False)
    assert analyze(c, "both").status_code == 503
    assert analyze(c, "bone_age").status_code == 503
    assert calls == [] and ("scans", {"status": "analyzing", "analysis_mode": "both"}) not in db["writes"]


def test_scan_already_analysing_is_409_and_not_marked_failed(monkeypatch):
    c, db, calls = fake_analysis_app(monkeypatch, scan_status="analyzing")
    r = analyze(c)
    assert r.status_code == 409 and calls == []
    assert ("scans", {"status": "failed"}) not in db["writes"]


def test_failed_scan_can_be_retried(monkeypatch):
    c, db, calls = fake_analysis_app(monkeypatch, scan_status="failed")
    assert analyze(c).status_code == 200


def test_internal_errors_return_a_fixed_message_and_mark_failed(monkeypatch):
    c, db, calls = fake_analysis_app(monkeypatch, yolo_error="secret internal detail")
    r = analyze(c)
    assert r.status_code == 500
    assert r.json()["detail"] == "Analysis failed. Please try again."
    assert "secret internal detail" not in r.text
    assert ("scans", {"status": "failed"}) in db["writes"]


def _textured(size):
    """A greyscale image with contrast (passes the blank check), of the given size."""
    from PIL import Image
    img = Image.new("L", size)
    img.putdata([(x * 7 + y * 3) % 256 for y in range(size[1]) for x in range(size[0])])
    return img.convert("RGB")


def test_analysis_flags_an_image_that_may_not_be_an_xray(monkeypatch):
    """A milder doubt (very tall image) is accepted, analysed and flagged, not refused."""
    c, db, calls = fake_analysis_app(monkeypatch, size=(600, 3600), image=_textured((600, 3600)))
    r = analyze(c)
    assert r.status_code == 200, r.text
    assert r.json()["possibly_not_xray"] is True
    assert calls  # the models ran
    row = [w for w in db["writes"] if w[0] == "analysis_results"][0][1]
    assert "may not be a wrist X-ray" in row["clinical_disclaimer"]


def test_colour_photo_is_refused_before_any_model_runs(monkeypatch):
    from PIL import Image
    photo = Image.new("RGB", (600, 800), (200, 40, 40))  # a red picture, not an X-ray
    c, db, calls = fake_analysis_app(monkeypatch, image=photo)
    r = analyze(c)
    assert r.status_code == 415, r.text
    assert "does not look like a wrist X-ray" in r.json()["detail"]
    assert calls == []
    assert ("scans", {"status": "failed"}) in db["writes"]
    assert not any(t == "analysis_results" for t, _ in db["writes"])


def test_blank_image_is_refused_before_any_model_runs(monkeypatch):
    from PIL import Image
    c, db, calls = fake_analysis_app(monkeypatch, image=Image.new("RGB", (600, 800)))  # solid black
    r = analyze(c)
    assert r.status_code == 415, r.text
    assert "blank or almost flat" in r.json()["detail"]
    assert calls == []
    assert not any(t == "analysis_results" for t, _ in db["writes"])


def analyze_mode(c, mode):
    body = {"scan_id": "s1", "image_path": "u1/s1.jpg", "patient_age_months": 96, "patient_gender": "M", "analysis_mode": mode}
    return c.post("/analyze", json=body, headers={"Authorization": "Bearer user-token"})


def test_fusion_mode_is_refused_without_the_fusion_model(monkeypatch):
    c, db, calls = fake_analysis_app(monkeypatch, fusion_loaded=False)
    r = analyze_mode(c, "fusion")
    assert r.status_code == 503 and calls == []
    assert ("scans", {"status": "analyzing", "analysis_mode": "fusion"}) not in db["writes"]


def test_fusion_mode_reports_the_fracture_type(monkeypatch):
    from analysis_server import fusion
    seen = []
    monkeypatch.setattr(fusion, "classify_boxes", lambda model, gray, boxes, age, gender, classes:
                        seen.append((len(boxes), age, gender)) or [{"fracture_type": "shaft", "type_confidence": 0.61}] * len(boxes))
    c, db, calls = fake_analysis_app(monkeypatch, fusion_loaded=True)
    r = analyze_mode(c, "fusion")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["analysis_mode"] == "fusion" and body["fracture_detected"] is True
    assert body["fracture_type"] == "shaft"
    assert body["detections"][0]["fracture_type"] == "shaft"
    assert seen and seen[0][2] == "M"
    row = [w for w in db["writes"] if w[0] == "analysis_results"][0][1]
    assert row["fracture_type"] == "shaft" and row["analysis_mode"] == "fusion"


def test_both_mode_does_not_run_fusion(monkeypatch):
    from analysis_server import fusion
    seen = []
    monkeypatch.setattr(fusion, "classify_boxes", lambda *a, **k: seen.append(1) or [])
    c, db, calls = fake_analysis_app(monkeypatch, fusion_loaded=True)
    r = analyze_mode(c, "both")
    assert r.status_code == 200 and seen == []
    assert r.json()["fracture_type"] is None


# Test report item 6: users can delete their own account from the app (DELETE /me).
def delete_app(monkeypatch, scans, listed, fail_remove=False):
    main = load_app(monkeypatch, tokens)
    calls = {"removed": None, "deleted_user": None}

    def remove(paths):
        if fail_remove:
            raise RuntimeError("storage down")
        calls["removed"] = paths

    def delete_user(uid):
        calls["deleted_user"] = uid

    def table(name):
        if name == "profiles":
            return Q([{"id": k, "role": v} for k, v in PROFILES.items()])
        return Q(scans if name == "scans" else [])

    monkeypatch.setattr(main, "supabase", SimpleNamespace(
        auth=SimpleNamespace(get_user=tokens, admin=SimpleNamespace(delete_user=delete_user)),
        table=table,
        storage=SimpleNamespace(from_=lambda _b: SimpleNamespace(remove=remove, list=lambda *_a, **_k: listed)),
    ))
    return TestClient(main.app), calls


def test_delete_me_removes_images_then_the_account(monkeypatch):
    scans = [{"user_id": "u1", "image_path": "u1/a.jpg"}, {"user_id": "u1", "image_path": "u1/b.jpg"},
             {"user_id": "other", "image_path": "other/c.jpg"}]
    c, calls = delete_app(monkeypatch, scans, listed=[{"name": "b.jpg"}, {"name": "orphan.jpg"}])
    r = c.delete("/me", headers={"Authorization": "Bearer user-token"})
    assert r.status_code == 200
    assert calls["removed"] == ["u1/a.jpg", "u1/b.jpg", "u1/orphan.jpg"]
    assert calls["deleted_user"] == "u1"


def test_delete_me_refuses_admins(monkeypatch):
    c, calls = delete_app(monkeypatch, [], listed=[])
    r = c.delete("/me", headers={"Authorization": "Bearer admin-token"})
    assert r.status_code == 403
    assert calls["deleted_user"] is None


def test_delete_me_keeps_the_account_when_images_cannot_be_removed(monkeypatch):
    c, calls = delete_app(monkeypatch, [{"user_id": "u1", "image_path": "u1/a.jpg"}], listed=[], fail_remove=True)
    r = c.delete("/me", headers={"Authorization": "Bearer user-token"})
    assert r.status_code == 502
    assert calls["deleted_user"] is None


def test_delete_me_needs_a_valid_token(monkeypatch):
    c, calls = delete_app(monkeypatch, [], listed=[])
    assert c.delete("/me", headers={"Authorization": "Bearer nope"}).status_code == 401
    assert calls["deleted_user"] is None


# Test report items 14, 16 and 17.
def test_api_docs_are_off_by_default(monkeypatch):
    monkeypatch.delenv("ENABLE_API_DOCS", raising=False)
    c = TestClient(load_app(monkeypatch, tokens).app)
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert c.get(path).status_code == 404


def test_api_docs_can_be_turned_on_for_local_work(monkeypatch):
    monkeypatch.setenv("ENABLE_API_DOCS", "1")
    c = TestClient(load_app(monkeypatch, tokens).app)
    assert c.get("/openapi.json").status_code == 200


def test_missing_token_is_401_not_422(monkeypatch):
    c = TestClient(load_app(monkeypatch, tokens).app)
    assert c.get("/me").status_code == 401
    assert c.post("/analyze", json={"scan_id": "s", "image_path": "u1/s.jpg", "patient_gender": "M"}).status_code == 401
    assert c.get("/admin/api/users").status_code == 401


def test_patient_age_months_has_no_default(monkeypatch):
    main = load_app(monkeypatch, tokens)
    req = main.AnalyzeRequest(scan_id="s", image_path="u1/s.jpg", patient_gender="M")
    assert req.patient_age_months is None


def test_delete_me_ignores_scans_without_an_image_path(monkeypatch):
    scans = [{"user_id": "u1", "image_path": None}, {"user_id": "u1", "image_path": "u1/a.jpg"}]
    c, calls = delete_app(monkeypatch, scans, listed=[])
    r = c.delete("/me", headers={"Authorization": "Bearer user-token"})
    assert r.status_code == 200
    assert calls["removed"] == ["u1/a.jpg"]
    assert calls["deleted_user"] == "u1"
