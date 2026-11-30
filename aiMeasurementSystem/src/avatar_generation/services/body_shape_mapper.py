import math
import logging
from typing import Dict

import torch

logger = logging.getLogger(__name__)

# SMPL-X joint indices (kinematic order of output.joints)
L_HIP, R_HIP, L_KNEE, R_KNEE, L_ANKLE, R_ANKLE = 1, 2, 4, 5, 7, 8
L_SHOULDER, R_SHOULDER, L_ELBOW, R_ELBOW, L_WRIST, R_WRIST = 16, 17, 18, 19, 20, 21

NUM_BETAS = 16
SLICE_HALF_THICKNESS_M = 0.015
# Keeps the shape anatomically plausible when scan measurements disagree with each other
BETA_REGULARIZATION = 2e-4
# How much each measurement steers the fit. Height is typed by the user, girths come from
# silhouettes; shoulder/arm/leg are 2D landmark distances whose points sit a little off the
# SMPL-X joints, so they only nudge proportions.
FIT_WEIGHTS = {"height": 10.0, "chest": 1.0, "waist": 1.0, "hip": 1.0,
               "shoulder": 0.25, "arm_length": 0.25, "leg_length": 0.25}


def _ellipse_circumference(width: torch.Tensor, depth: torch.Tensor) -> torch.Tensor:
    # Ramanujan, the same formula the scanner uses (calibration/scale_conversion.py)
    a, b = width / 2, depth / 2
    return math.pi * (3 * (a + b) - torch.sqrt((3 * a + b) * (a + 3 * b)))


def _girth(verts: torch.Tensor, y: torch.Tensor, max_abs_x: torch.Tensor) -> torch.Tensor:
    """Width x depth of the torso slice at height y, turned into a girth like the scanner does."""
    band = verts[(verts[:, 1] - y).abs() < SLICE_HALF_THICKNESS_M]
    band = band[band[:, 0].abs() < max_abs_x]  # the T-pose arms stick out past the shoulder joints
    width = band[:, 0].max() - band[:, 0].min()
    depth = band[:, 2].max() - band[:, 2].min()
    return _ellipse_circumference(width, depth)


def measure_body(verts: torch.Tensor, joints: torch.Tensor) -> Dict[str, torch.Tensor]:
    """
    Measures an SMPL-X mesh (metres) the way measurement_orchestrator measures a person:
    joints stand in for the MediaPipe landmarks, girths are read at the same shoulder-to-hip fractions.
    """
    j = joints
    shoulder_y = (j[L_SHOULDER, 1] + j[R_SHOULDER, 1]) / 2
    hip_y = (j[L_HIP, 1] + j[R_HIP, 1]) / 2
    torso_half_width = (j[L_SHOULDER, 0] - j[R_SHOULDER, 0]).abs() / 2

    def chain(*idx):
        return sum(torch.linalg.norm(j[a] - j[b]) for a, b in zip(idx, idx[1:]))

    return {
        "height": verts[:, 1].max() - verts[:, 1].min(),
        "shoulder": torch.linalg.norm(j[L_SHOULDER] - j[R_SHOULDER]),
        "arm_length": (chain(L_SHOULDER, L_ELBOW, L_WRIST) + chain(R_SHOULDER, R_ELBOW, R_WRIST)) / 2,
        "leg_length": (chain(L_HIP, L_KNEE, L_ANKLE) + chain(R_HIP, R_KNEE, R_ANKLE)) / 2,
        "chest": _girth(verts, shoulder_y + (hip_y - shoulder_y) * 0.2, torso_half_width),
        "waist": _girth(verts, shoulder_y + (hip_y - shoulder_y) * 0.7, torso_half_width),
        "hip": _girth(verts, hip_y, torso_half_width),
    }


class BodyShapeMapper:
    """
    Fits SMPL-X shape parameters (betas) so the mesh measures the same as the user's scan.
    """

    def fit_betas(self, model, measurements: Dict[str, float], height_cm: float = 0.0) -> torch.Tensor:
        targets = {k: float(measurements[k]) / 100 for k in FIT_WEIGHTS if (measurements.get(k) or 0) > 0}
        if height_cm > 0:
            targets["height"] = height_cm / 100  # the user typed this, so it beats the scan's estimate

        betas = torch.zeros(1, NUM_BETAS, requires_grad=True)
        if not targets:
            return betas.detach()

        optimizer = torch.optim.LBFGS([betas], lr=1, max_iter=60, line_search_fn="strong_wolfe")

        def loss_fn():
            out = model(betas=betas)
            measured = measure_body(out.vertices[0], out.joints[0])
            # Relative error, so a 1 cm miss on the shoulders counts more than on the hips
            loss = sum(FIT_WEIGHTS[k] * ((measured[k] - t) / t) ** 2 for k, t in targets.items())
            return loss + BETA_REGULARIZATION * (betas ** 2).sum(), measured

        def closure():
            optimizer.zero_grad()
            loss, _ = loss_fn()
            loss.backward()
            return loss

        optimizer.step(closure)

        with torch.no_grad():
            _, measured = loss_fn()
        logger.info("Avatar fit (target -> mesh, cm): %s", ", ".join(
            f"{k} {t * 100:.1f}->{measured[k].item() * 100:.1f}" for k, t in targets.items()))
        return betas.detach()
