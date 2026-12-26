"""PediaFracture API: authentication, roles and AI analysis of wrist X-rays.

- Users sign in to the mobile app and send X-rays to POST /analyze.
- Admins sign in to the admin website (/admin) and read users and scans.
Roles live in public.profiles.role and are checked here, in code.

FLOW OF ONE SCAN (who calls what, and where each result goes):
  mobile app (app_logic/analysis.ts) -> POST /analyze -> verify_token() -> get_role()
  -> X-ray downloaded from Supabase Storage -> inference.detect_fractures() /
  inference.predict_bone_age() -> results.build_result() -> row saved in the
  analysis_results table + JSON returned to the mobile app's result screen.
The admin website reads the same saved rows through analysis_server/admin.py.
"""
import io
import logging
import os
import time

from fastapi import FastAPI, Header, HTTPException, Depends
from PIL import Image
from typing import Literal, Optional

from pydantic import BaseModel, model_validator
from supabase import create_client

from analysis_server.supabase_check import SupabaseProbe, is_api_key_error
from analysis_server.results import MODES, build_result
from analysis_server.xray_check import xray_refusal, xray_warnings
from analysis_server import fusion

# The web server object. uvicorn (see Dockerfile) serves it; every @app.get /
# @app.post below adds one URL to it.
logger = logging.getLogger("analysis_server")

# The interactive API pages (/docs, /redoc, /openapi.json) listed every route, admin ones included,
# to anyone (test report item 14). They are off unless ENABLE_API_DOCS=1, e.g. for local work.
_api_docs = os.environ.get("ENABLE_API_DOCS") == "1"
app = FastAPI(
    title="PediaFracture API",
    docs_url="/docs" if _api_docs else None,
    redoc_url="/redoc" if _api_docs else None,
    openapi_url="/openapi.json" if _api_docs else None,
)

# Supabase client with the service-role key (full database access, bypasses RLS).
# Used by every function below and passed on to the admin router at the bottom.
SUPABASE_URL = os.environ["SUPABASE_URL"]
SUPABASE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
supabase = create_client(SUPABASE_URL, SUPABASE_KEY)

# Checks that Supabase still accepts the key. Its answer is shown by GET /health.
supabase_probe = SupabaseProbe(supabase)

# Load the AI models once at start-up. `inference` is used by /analyze and /health;
# when loading fails, `inference_error` is reported by /health instead.
# The models need torch/ultralytics (installed in the Docker image only).
try:
    from analysis_server import inference
    inference_error = None
except Exception as e:  # tests and machines without the ML packages
    inference = None
    inference_error = f"{type(e).__name__}: {e}"
    print("AI models not loaded:", inference_error, flush=True)


# Smaller images (thumbnails, screenshots) lack the bone detail the models need.
MIN_SHORT_EDGE_PX = 512


class ScanNotClaimable(Exception):
    """Raised inside /analyze when the scan is not uploaded or failed (for example, a second
    request arrived while the first is still running). Returned as HTTP 409."""


class ImageTooSmall(Exception):
    """Raised inside /analyze for a tiny image. Caught there and returned to the
    mobile app as HTTP 422 with this message; the scan is marked 'failed'."""

    def __init__(self, width, height):
        super().__init__(
            f"This image is only {width} x {height} px, too small for an accurate analysis "
            f"(at least {MIN_SHORT_EDGE_PX} px on the short side is needed). Use the original X-ray."
        )


class NotAnXray(Exception):
    """Raised inside /analyze for an image that is clearly not a wrist X-ray. Caught there and
    returned as HTTP 415; no model runs and the scan is marked 'failed'."""

    def __init__(self, reason):
        super().__init__(f"This does not look like a wrist X-ray ({reason}). Use the original X-ray image.")


GENDER_MISSING_MESSAGE = (
    "Patient gender is missing. Please update the app to the latest version "
    "so the patient's gender is sent with the scan."
)
GENDER_MISMATCH_MESSAGE = (
    "The gender sent with the scan does not match the patient record. Please update the app."
)


class AnalyzeRequest(BaseModel):
    """The JSON body the mobile app sends to POST /analyze (built in
    app_logic/analysis.ts). FastAPI validates it and hands it to analyze()."""

    scan_id: str
    image_path: str
    # Age always comes from the patient row. Older app builds still send this, so it is accepted,
    # but it has no default and is never used (test report item 17).
    patient_age_months: Optional[int] = None
    # The gender, "M" or "F". Current app builds send patient_gender; builds from before
    # the rename send the same value as patient_sex. Either name is accepted. A request
    # with neither is refused, and it must agree with the patient row.
    patient_gender: Optional[Literal["M", "F"]] = None
    patient_sex: Optional[Literal["M", "F"]] = None
    # fracture = YOLOv8 only, bone_age = EfficientNet only, both = both models.
    # Older app versions do not send it and get both.
    analysis_mode: Literal["fracture", "bone_age", "both", "fusion"] = "both"

    @model_validator(mode="after")
    def _gender_is_sent_clearly(self):
        if self.patient_gender is None and self.patient_sex is None:
            raise ValueError(GENDER_MISSING_MESSAGE)
        if (self.patient_gender is not None and self.patient_sex is not None
                and self.patient_gender != self.patient_sex):
            raise ValueError("patient_gender and patient_sex do not match. Please update the app.")
        return self

    @property
    def gender(self) -> str:
        """The gender sent with the request, "M" or "F"."""
        return self.patient_gender or self.patient_sex


def verify_token(authorization: Optional[str] = Header(None)):
    """Returns the Supabase user for a valid `Authorization: Bearer <token>`.

    Input: the sign-in token sent by the mobile app or the admin website.
    Result goes to: /me, /analyze and every /admin/api route (as `user`), which
    then pass user.id to get_role(). An invalid token stops the request with 401.
    """
    # A missing header is a missing sign-in: 401, not FastAPI's 422 (test report item 16).
    if not authorization:
        raise HTTPException(401, "Sign-in required")
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "Invalid auth header")
    try:
        res = supabase.auth.get_user(authorization.split(" ", 1)[1])
    except Exception as e:
        if is_api_key_error(e):
            # The server's own key is broken; the user's token is not the problem.
            supabase_probe.mark_key_error()
            raise HTTPException(503, "Server cannot verify sign-ins: Supabase service key rejected")
        raise HTTPException(401, "Invalid or expired token")
    if not res or not res.user:
        raise HTTPException(401, "Invalid or expired token")
    return res.user


def get_role(user_id):
    """The account's role from public.profiles ('user' when there is no row).

    Result goes to: /me (shown to the client), /analyze (only 'user' may scan)
    and admin.py's require_admin (only 'admin' may read the dashboard data).
    """
    rows = supabase.table("profiles").select("role").eq("id", user_id).limit(1).execute().data or []
    if not rows:
        return "user"
    return rows[0].get("role") or "user"


@app.get("/health")
def health():
    """Server self-check: is Supabase reachable and are the AI models loaded?

    Result goes to: Docker's health check, deploy.sh (decides keep or roll back),
    the CI smoke test and the admin website's server status.
    """
    supabase_error = supabase_probe.status()
    models = inference.status() if inference else {"device": None, "bone_age_model": False, "bone_age_error": inference_error}
    ready = supabase_error is None and inference is not None
    return {
        "status": "ready" if ready else "degraded",
        "supabase": "ok" if supabase_error is None else "error",
        "supabase_error": supabase_error,
        "models": "ok" if inference is not None else "error",
        **models,
    }


@app.get("/me")
def me(user=Depends(verify_token)):
    """Who the token belongs to, and their role.

    Result goes to: the mobile app (app_logic/account.ts getRole), which refuses
    admin accounts and lets user accounts in.
    """
    return {"id": user.id, "email": user.email, "role": get_role(user.id)}


@app.delete("/me")
def delete_me(user=Depends(verify_token)):
    """Deletes the signed-in user's account and everything it holds (test report item 6).

    Order: the X-ray files in storage first (the database does not remove them), then the auth
    user, whose deletion cascades to profiles, patients, scans, analysis_results and detections.
    Admin accounts are refused here so the dashboard cannot lose its only admin by mistake.
    Result goes to: the mobile app's Profile screen ("Delete account"), which then signs out.
    """
    if get_role(user.id) == "admin":
        raise HTTPException(403, "Administrator accounts cannot be deleted from the app.")
    prefix = f"{user.id}/"
    rows = supabase.table("scans").select("image_path").eq("user_id", user.id).execute().data or []
    paths = {r["image_path"] for r in rows if (r.get("image_path") or "").startswith(prefix)}
    try:
        listed = supabase.storage.from_("wrist-xrays").list(user.id, {"limit": 1000}) or []
        paths |= {prefix + o["name"] for o in listed if o.get("name")}
    except Exception:
        logger.warning("Could not list stored X-rays for %s; removing the ones the scans name", user.id)
    if paths:
        try:
            supabase.storage.from_("wrist-xrays").remove(sorted(paths))
        except Exception:
            logger.exception("Could not remove stored X-rays for %s", user.id)
            raise HTTPException(502, "Could not delete your X-ray images. Nothing was deleted; please try again.")
    try:
        supabase.auth.admin.delete_user(user.id)
    except Exception:
        logger.exception("Could not delete auth user %s", user.id)
        raise HTTPException(502, "Your images were deleted, but the account could not be. Please try again.")
    return {"deleted": True, "images_removed": len(paths)}


@app.post("/analyze")
def analyze(req: AnalyzeRequest, user=Depends(verify_token)):
    """Runs the chosen AI model(s) on one uploaded X-ray.

    Input: scan id + image path from the mobile app, the signed-in user from
    verify_token(). Result goes to: (1) the analysis_results table, read later by
    the app's result and history screens and by the admin website; (2) the JSON
    response, which tells the app's scan form the analysis finished so it opens
    the result screen (app/(app)/scan/[id].tsx).
    """
    # STEP 1 - permission checks. Any failure ends the request with an error code.
    # Role check in code: only users analyse X-rays; admins use the website.
    if get_role(user.id) != "user":
        raise HTTPException(403, "Only user accounts can analyse X-rays")
    if inference is None:
        raise HTTPException(503, "AI models are not available on this server")
    run = MODES[req.analysis_mode]
    # A requested model that is not loaded is an error, never a silent skip.
    if run["bone_age"] and inference.bone_model is None:
        raise HTTPException(503, "The bone age model is not available on this server")
    if run["fusion"] and getattr(inference, "fusion_model", None) is None:
        raise HTTPException(503, "The Fusion AI model is not available on this server")
    # Ownership checks (the service role key bypasses RLS, so we must check ourselves)
    if not req.image_path.startswith(f"{user.id}/"):
        raise HTTPException(403, "Not your image")
    scan = (
        supabase.table("scans").select("id, image_path, patient_id, status, patient_age_months")
        .eq("id", req.scan_id).eq("user_id", user.id).execute()
    )
    if not scan.data:
        raise HTTPException(403, "Scan not found")
    scan_row = scan.data[0]
    # Age and gender come from the patient row, never from the request.
    patient = (
        supabase.table("patients").select("age_months, gender")
        .eq("id", scan_row["patient_id"]).eq("user_id", user.id).execute()
    )
    if not patient.data:
        raise HTTPException(422, "The scan has no patient record")
    patient_row = patient.data[0]
    if patient_row.get("gender") not in ("M", "F"):
        raise HTTPException(422, "The patient's gender must be M or F")
    if req.gender != patient_row["gender"]:
        raise HTTPException(422, GENDER_MISMATCH_MESSAGE)
    # Age at the time of this scan (follow-up scans reuse one patient row, migration 011).
    # Scans from older app builds have none: use the patient's age, as before.
    age_months = scan_row.get("patient_age_months") or patient_row["age_months"]
    image_path = scan_row["image_path"]  # the stored path, not the one in the request
    if not image_path or not image_path.startswith(f"{user.id}/"):
        raise HTTPException(403, "Not your image")

    started = time.monotonic()
    try:
        # STEP 2 - claim the scan: only one request may move it from uploaded/failed to analyzing.
        claimed = (
            supabase.table("scans")
            .update({"status": "analyzing", "analysis_mode": req.analysis_mode})
            .eq("id", req.scan_id).eq("user_id", user.id)
            .in_("status", ["uploaded", "failed"])
            .execute()
        )
        if not claimed.data:
            raise ScanNotClaimable()

        # STEP 3 - download the X-ray the app uploaded and open it as an RGB image.
        data = supabase.storage.from_("wrist-xrays").download(image_path)
        image = Image.open(io.BytesIO(data)).convert("RGB")
        w, h = image.size
        if min(w, h) < MIN_SHORT_EDGE_PX:
            raise ImageTooSmall(w, h)
        # Refuse a clear non-X-ray before any model runs (a colour photo, a blank image).
        refusal = xray_refusal(image)
        if refusal:
            raise NotAnXray(refusal)
        # Otherwise accept the upload, but flag the result if it may not be a wrist X-ray.
        image_warnings = xray_warnings(image)
        if image_warnings:
            logger.warning("scan %s may not be a wrist X-ray: %s", req.scan_id, "; ".join(image_warnings))

        # STEP 4 - run the AI. raw_boxes and bone_age are passed to build_result() below.
        # Only the models the user chose are run.
        raw_boxes = inference.detect_fractures(image) if run["fracture"] else None
        bone_age = (
            inference.predict_bone_age(image, patient_row["gender"])
            if run["bone_age"] else None
        )

        # STEP 4b - Fusion AI (mode "fusion" only): the fracture type of each box. It needs the boxes
        # and the bone age; otherwise fracture_type stays empty.
        box_types = None
        fusion_model = getattr(inference, "fusion_model", None)
        if run["fusion"] and raw_boxes and bone_age is not None and fusion_model is not None:
            box_types = fusion.classify_boxes(
                fusion_model, image.convert("L"),
                [(x1, y1, x2, y2) for _, x1, y1, x2, y2 in raw_boxes],
                bone_age, patient_row["gender"], inference.FUSION_CLASSES,
            )

        # STEP 5 - shape the raw numbers: `payload` is saved to the database,
        # `response` is sent back to the mobile app.
        payload, response = build_result(
            req.scan_id, raw_boxes, w, h, bone_age, age_months, req.analysis_mode,
            model_version=getattr(inference, "MODEL_VERSION", None),
            image_warnings=image_warnings,
            box_types=box_types,
        )
        # Also fill the table's original columns (user_id, fracture_confidence).
        row = {**payload, "user_id": user.id, "fracture_confidence": payload["confidence"]}
        supabase.table("analysis_results").upsert(row, on_conflict="scan_id").execute()
    except ScanNotClaimable:
        # Another request is already analysing this scan, or it is complete. Do not mark it failed.
        raise HTTPException(409, "This scan is already being analysed or is complete")
    except ImageTooSmall as e:
        # Same rule as the app (older app versions do not check): a clear 422, not a crash.
        supabase.table("scans").update({"status": "failed"}).eq("id", req.scan_id).execute()
        raise HTTPException(422, str(e))
    except NotAnXray as e:
        supabase.table("scans").update({"status": "failed"}).eq("id", req.scan_id).execute()
        raise HTTPException(415, str(e))
    except Exception as e:
        # Full details go to the server log only; the app gets a fixed message.
        logger.exception("/analyze failed for scan %s after %.1fs", req.scan_id, time.monotonic() - started)
        supabase.table("scans").update({"status": "failed"}).eq("id", req.scan_id).execute()
        raise HTTPException(500, "Analysis failed. Please try again.")

    # STEP 6 - mark the scan completed and return the result to the mobile app.
    # The result is saved: the analysis succeeded even if the status update fails
    # (the apps treat a scan with a saved result as completed).
    try:
        supabase.table("scans").update({"status": "completed"}).eq("id", req.scan_id).execute()
    except Exception as e:
        print(f"/analyze: result saved but status update failed for scan {req.scan_id}: "
              f"{type(e).__name__}: {e}", flush=True)
    print(f"/analyze ({req.analysis_mode}) ok for scan {req.scan_id} in {time.monotonic() - started:.1f}s", flush=True)
    return response


# ---------------------------------------------------------------------------
# Admin: JSON API under /admin/api, website under /admin.
# ---------------------------------------------------------------------------
# The admin routes reuse this file's supabase client, verify_token and get_role.
# Their results go to the admin website (admin_website/src/api.ts).
from analysis_server.admin import build_admin_router, mount_admin_site

app.include_router(build_admin_router(supabase, verify_token, get_role))
mount_admin_site(app, os.environ.get("ADMIN_SITE_DIR", "/srv/admin_site"))
