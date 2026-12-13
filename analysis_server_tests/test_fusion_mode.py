"""The "fusion" analysis mode is the same in the server, the database migration and the admin filters."""
import pathlib
import re

from analysis_server.results import MODES

ROOT = pathlib.Path(__file__).resolve().parents[1]
MIGRATION = (ROOT / "database_schema" / "schema_upgrades" / "008_fusion_mode.sql").read_text(encoding="utf-8")
EXPECTED = ["fracture", "bone_age", "both", "fusion"]


def test_server_knows_the_four_modes():
    assert sorted(MODES) == sorted(EXPECTED)


def test_only_fusion_runs_the_fusion_step():
    assert [m for m, v in MODES.items() if v["fusion"]] == ["fusion"]


def test_migration_allows_exactly_the_server_modes():
    allowed = re.findall(r"check \(analysis_mode in \(([^)]*)\)\)", MIGRATION)
    assert len(allowed) == 2  # scans and analysis_results
    for clause in allowed:
        assert sorted(x.strip().strip("'") for x in clause.split(",")) == sorted(EXPECTED)


def test_admin_model_filters_include_fusion_scans():
    from analysis_server.admin import MODEL_MODES
    assert "fusion" in MODEL_MODES["fracture"] and "fusion" in MODEL_MODES["bone_age"]
