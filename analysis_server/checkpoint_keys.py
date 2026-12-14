"""Key names in saved model weights. No heavy imports, so it can be tested without the models."""


def remap_legacy_gender_keys(state):
    """Trained weights saved before the rename name the layer "sex". Map those keys to "gender"."""
    return {("gender." + k[len("sex."):] if k.startswith("sex.") else k): v for k, v in state.items()}
