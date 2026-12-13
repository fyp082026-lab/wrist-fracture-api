"""One fracture-type list everywhere: the shared contract file must match the database migration.

The app's own list is checked against the same file in clinician_mobile_app/app_logic_tests.
"""
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[1]
CONTRACT = json.loads((ROOT / "contracts" / "fracture_classes.json").read_text(encoding="utf-8"))
MIGRATION = (ROOT / "database_schema" / "schema_upgrades" / "007_fracture_classes.sql").read_text(encoding="utf-8")


def test_shared_list_is_the_three_fusion_classes():
    assert CONTRACT["classes"] == ["physeal", "metaphyseal", "shaft"]


def test_every_class_has_a_label():
    assert sorted(CONTRACT["labels"]) == sorted(CONTRACT["classes"])


def test_migration_checks_exactly_the_shared_classes():
    quoted = ", ".join(f"'{c}'" for c in CONTRACT["classes"])
    assert MIGRATION.count(f"in ({quoted})") == 2  # detections and analysis_results
    for old in ("growth_plate", "Growth-Plate", "'Shaft'"):
        assert old not in MIGRATION
