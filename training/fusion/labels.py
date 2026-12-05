"""Fusion AI (Module D): turn GRAZPEDWRI-DX AO/OTA codes into fracture-type labels.

The dataset's `ao_classification` column holds one or more pediatric AO codes per
radiograph, separated by ";", for example "23r-M/2.1; 23u-E/7".
The segment letter after the bone code gives the class:
    E = epiphysis (physeal / growth-plate)  -> "physeal"
    M = metaphysis                          -> "metaphyseal"
    D = diaphysis (shaft)                   -> "shaft"
Codes for other bones (for example "72B(b)") and unreadable codes return no class.

This is image-level only. Matching codes to individual boxes is story D2 and is not done here.
"""
import re

CLASS_BY_SEGMENT = {"E": "physeal", "M": "metaphyseal", "D": "shaft"}
CLASSES = ("physeal", "metaphyseal", "shaft")

# Forearm bones (22 = shaft, 23 = distal forearm), then the bone side (r/u optional),
# then "-", "/" or nothing, then the segment letter. Accepts "23r-M/2.1", "23u-E7", "23u/E/7".
_CODE = re.compile(r"^\s*2[23][ru]?\s*[-/]?\s*([EMD])(?![A-Za-z])", re.IGNORECASE)


def segments_in_code(cell):
    """Set of segment letters (E, M, D) found in one ao_classification cell."""
    found = set()
    for part in (cell or "").split(";"):
        m = _CODE.match(part)
        if m:
            found.add(m.group(1).upper())
    return found


def fracture_classes(cell):
    """Set of fracture classes ("physeal", "metaphyseal", "shaft") for one radiograph."""
    return {CLASS_BY_SEGMENT[s] for s in segments_in_code(cell)}


def primary_class(cell):
    """One label per radiograph, for the image-level baseline: the most proximal-to-distal
    priority is not clinical, so use the order physeal > metaphyseal > shaft (physeal is
    the clinically most important). Returns None when no class is readable."""
    classes = fracture_classes(cell)
    for name in CLASSES:
        if name in classes:
            return name
    return None
