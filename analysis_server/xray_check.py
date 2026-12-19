"""Stage 1 check: does the upload look like a wrist X-ray? (Pillow only: no numpy, no ML, no network)

Wrist X-rays are greyscale, have a plausible shape and have real contrast. This check looks for the
obvious non-X-rays: colour photos, screenshots, flat or blank images and extreme strips.

Two levels:
- xray_refusal(): a clear non-X-ray (strongly coloured, or blank or flat). main.py refuses
  the scan with HTTP 415 before any model runs.
- xray_warnings(): milder doubts (lighter colour, unusual shape). main.py accepts the scan and
  flags the result as possibly not a wrist X-ray (see build_result).
A learned X-ray classifier comes later.
"""
from PIL import Image, ImageChops, ImageStat

COLOUR_LIMIT = 12.0      # mean |R-G| + |G-B| above this = colour (X-rays are grey): warn
REFUSE_COLOUR_LIMIT = 40.0  # far above any grey X-ray: refuse. Kept well apart from COLOUR_LIMIT on purpose.
MIN_STD = 12.0           # flat or nearly blank images
ASPECT_MIN, ASPECT_MAX = 0.2, 5.0  # height/width; real X-rays here are 1.0-3.2, so only extreme strips are flagged


def _measure(img: Image.Image) -> tuple[float, float, float]:
    """(colour, contrast, height/width). colour is the mean channel difference; 0 for a grey image."""
    rgb = img.convert("RGB")
    r, g, b = rgb.split()
    colour = (ImageStat.Stat(ImageChops.difference(r, g)).mean[0]
              + ImageStat.Stat(ImageChops.difference(g, b)).mean[0])
    contrast = ImageStat.Stat(rgb.convert("L")).stddev[0]
    w, h = img.size
    return colour, contrast, (h / w if w else 0.0)


def xray_refusal(img: Image.Image) -> str | None:
    """The reason to refuse the scan (it is clearly not a wrist X-ray), or None."""
    colour, contrast, _ = _measure(img)
    if colour > REFUSE_COLOUR_LIMIT:
        return "the image is in colour (X-rays are greyscale)"
    if contrast < MIN_STD:
        return "the image is blank or almost flat"
    return None


def xray_warnings(img: Image.Image) -> list[str]:
    """Returns the reasons the image may not be a wrist X-ray. An empty list means it passes."""
    colour, contrast, ratio = _measure(img)
    reasons = []
    if colour > COLOUR_LIMIT:
        reasons.append("the image is in colour (X-rays are greyscale)")
    if contrast < MIN_STD:
        reasons.append("the image is almost flat (very little contrast)")
    if not (ASPECT_MIN <= ratio <= ASPECT_MAX):
        reasons.append("the image shape is unusual for a wrist X-ray")
    return reasons


WARNING_TEXT = ("Warning: this image may not be a wrist X-ray ({reasons}). "
                "Check the image before relying on this result.")
