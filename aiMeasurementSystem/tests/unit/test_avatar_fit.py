import os

import pytest
import torch

MODEL_FILE = "models/smplx/SMPLX_MALE.npz"
pytestmark = pytest.mark.skipif(not os.path.exists(MODEL_FILE), reason="SMPL-X model is licensed and not committed")


def test_fitted_avatar_matches_scan():
    from src.avatar_generation.services.smpl_service import SMPLService
    from src.avatar_generation.services.body_shape_mapper import BodyShapeMapper, measure_body

    model = SMPLService(gender="male").model
    scan = dict(height=178, chest=100, waist=88, hip=100, shoulder=39, arm_length=58, leg_length=84)

    betas = BodyShapeMapper().fit_betas(model, scan, scan["height"])
    with torch.no_grad():
        out = model(betas=betas)
        got = {k: v.item() * 100 for k, v in measure_body(out.vertices[0], out.joints[0]).items()}

    assert abs(got["height"] - 178) < 1.0
    for girth in ("chest", "waist", "hip"):
        assert abs(got[girth] - scan[girth]) < 2.5, (girth, got[girth])
