import cv2
import numpy as np
from typing import Tuple

# Rows averaged around each measurement height, as a fraction of image height (~1.5 cm on a body)
BAND_FRACTION = 0.004


def clean_mask(mask: np.ndarray) -> np.ndarray:
    """Keeps only the largest body blob and fills holes, so stray pixels and other objects don't count."""
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not contours:
        return mask
    cleaned = np.zeros_like(mask)
    cv2.drawContours(cleaned, [max(contours, key=cv2.contourArea)], -1, 255, thickness=cv2.FILLED)
    return cleaned


def _longest_run(row: np.ndarray) -> int:
    """Length of the longest continuous stretch of body pixels: the torso, not the arms beside it."""
    padded = np.concatenate(([0], (row > 0).astype(np.int8), [0]))
    edges = np.flatnonzero(np.diff(padded))
    if len(edges) == 0:
        return 0
    return int((edges[1::2] - edges[::2]).max())


def get_body_width_at_y(mask: np.ndarray, y_coord: int) -> float:
    """
    Torso width at a given height: the longest body run in the row, median over a thin band
    of rows so a single noisy row can't skew it.
    """
    h = mask.shape[0]
    if y_coord < 0 or y_coord >= h:
        return 0.0
    band = max(1, int(h * BAND_FRACTION))
    rows = mask[max(0, y_coord - band):min(h, y_coord + band + 1)]
    return float(np.median([_longest_run(row) for row in rows]))


def get_head_and_feet_y(mask: np.ndarray) -> Tuple[int, int]:
    """
    Finds the topmost (head) and bottommost (feet) Y-coordinates of the segmented body.
    """
    body_pixels = np.where(mask > 0)
    if len(body_pixels[0]) == 0:
        return (0, 0)

    top_y = int(np.min(body_pixels[0]))
    bottom_y = int(np.max(body_pixels[0]))

    return top_y, bottom_y
