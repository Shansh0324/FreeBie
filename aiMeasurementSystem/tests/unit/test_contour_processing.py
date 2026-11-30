import numpy as np

from src.segmentation.contour_processing import clean_mask, get_body_width_at_y


def body_mask():
    """Front silhouette: 100px torso with an arm hanging 20px away on each side."""
    mask = np.zeros((1000, 600), dtype=np.uint8)
    mask[200:800, 250:350] = 255   # torso
    mask[250:600, 200:230] = 255   # left arm
    mask[250:600, 370:400] = 255   # right arm
    return mask


def test_width_ignores_arms_beside_torso():
    assert get_body_width_at_y(body_mask(), 400) == 100


def test_width_ignores_a_single_noisy_row():
    mask = body_mask()
    mask[400, 150:450] = 255  # one row bridging arms and torso
    assert get_body_width_at_y(mask, 400) == 100


def test_clean_mask_drops_stray_blobs_and_fills_holes():
    mask = np.zeros((1000, 600), dtype=np.uint8)
    mask[200:800, 250:350] = 255   # body
    mask[50:60, 10:20] = 255       # background speck, not connected to the body
    mask[690:710, 280:320] = 0     # hole in the shirt that would split the torso row

    cleaned = clean_mask(mask)

    assert cleaned[55, 15] == 0
    assert get_body_width_at_y(cleaned, 700) == 100
