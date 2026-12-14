# Golden image test

`analysis_server_tests/test_golden.py` runs the real models on one de-identified X-ray and checks the result
against `golden/expected.json`. It catches a wrong or swapped weights file before a release.

It is skipped unless the image and the weights are provided (see the test's docstring). Skipped is not passed.

To set it up (needs a de-identified X-ray with no patient data, and the real weights):

1. Run the model on the image once and record the output in `golden/expected.json`:
   `{"gender": "M", "fracture_detected": true, "top_confidence": 0.39, "bone_age_months": 97.4}`
2. In CI, provide `GOLDEN_IMAGE` (an image from a secret or a private artifact), and put the weights in `models/`.

Do not commit the image itself.
