import base64
import logging
from typing import Any, Dict, NamedTuple, Optional

import cv2
import numpy as np

from ..pose.mediapipe_pose import PoseExtractor
from ..segmentation.mediapipe_segmentation import SegmentationExtractor
from ..segmentation.contour_processing import clean_mask, get_body_width_at_y, get_head_and_feet_y
from ..calibration.height_calibration import calculate_cm_per_pixel
from ..calibration.scale_conversion import pixels_to_cm, calculate_ellipse_circumference
from ..camera.quality_checks.lighting_evaluation import is_lighting_poor
from ..measurements import shoulder, arm, leg, inseam
from ..body_types.body_type_detector import BodyTypeDetector
from ..size_prediction.size_recommender import SizeRecommender

logger = logging.getLogger(__name__)

# Where each girth is read, as a fraction of the way from the shoulder line down to the hip line.
# The avatar fitter (avatar_generation/services/body_shape_mapper.py) measures at the same spots.
GIRTH_LEVELS = {"chest": 0.2, "waist": 0.7, "hip": 1.0}

# A side view whose shoulders are wider than this (relative to torso length) wasn't really turned
MAX_SIDE_SHOULDER_RATIO = 0.5
# Mask edge this close to the image border means the head or feet were cut off
CROP_MARGIN_PX = 2


class View(NamedTuple):
    landmarks: Optional[Dict[str, Dict[str, float]]]
    mask: np.ndarray
    top_y: int
    bottom_y: int
    cropped: bool


def _girth_rows(landmarks: Dict[str, Dict[str, float]]) -> Dict[str, int]:
    shoulder_y = (landmarks["LEFT_SHOULDER"]["y"] + landmarks["RIGHT_SHOULDER"]["y"]) / 2
    hip_y = (landmarks["LEFT_HIP"]["y"] + landmarks["RIGHT_HIP"]["y"]) / 2
    return {k: int(shoulder_y + (hip_y - shoulder_y) * f) for k, f in GIRTH_LEVELS.items()}


class MeasurementOrchestrator:
    def __init__(self, pose_extractor: PoseExtractor, segmentation_extractor: SegmentationExtractor):
        self.pose_extractor = pose_extractor
        self.segmentation_extractor = segmentation_extractor
        self.body_detector = BodyTypeDetector()
        self.size_recommender = SizeRecommender()

    def decode_base64_image(self, b64_str: str) -> np.ndarray:
        if "," in b64_str:
            b64_str = b64_str.split(",")[1]
        img_data = base64.b64decode(b64_str)
        np_arr = np.frombuffer(img_data, np.uint8)
        img = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError("One of the photos couldn't be read. Please scan again.")
        # Convert BGR to RGB for MediaPipe
        return cv2.cvtColor(img, cv2.COLOR_BGR2RGB)

    def analyze_view(self, img: np.ndarray) -> View:
        h, w = img.shape[:2]
        raw_landmarks, mask = self.pose_extractor.process(img)
        if mask is None:
            mask = self.segmentation_extractor.extract_mask(img)
        mask = clean_mask(mask)
        top_y, bottom_y = get_head_and_feet_y(mask)
        landmarks = self.pose_extractor.get_landmark_dict(raw_landmarks, w, h) if raw_landmarks else None
        cropped = top_y <= CROP_MARGIN_PX or bottom_y >= h - 1 - CROP_MARGIN_PX
        return View(landmarks, mask, top_y, bottom_y, cropped)

    def side_depths_cm(self, view: View, front: View, front_rows: Dict[str, int], height_cm: float) -> Optional[Dict[str, float]]:
        """Front-to-back depth at each girth height, measured on the side photo's own scale."""
        if view.cropped or view.bottom_y <= view.top_y:
            return None
        lm = view.landmarks
        if lm:
            torso_len = abs((lm["LEFT_HIP"]["y"] + lm["RIGHT_HIP"]["y"]) - (lm["LEFT_SHOULDER"]["y"] + lm["RIGHT_SHOULDER"]["y"])) / 2
            shoulder_span = abs(lm["LEFT_SHOULDER"]["x"] - lm["RIGHT_SHOULDER"]["x"])
            if torso_len <= 0 or shoulder_span / torso_len > MAX_SIDE_SHOULDER_RATIO:
                return None  # still facing the camera
            rows = _girth_rows(lm)
        else:
            # No landmarks: place each girth at the same fraction of body height as on the front photo
            front_span = front.bottom_y - front.top_y
            side_span = view.bottom_y - view.top_y
            rows = {k: int(view.top_y + (y - front.top_y) / front_span * side_span) for k, y in front_rows.items()}

        cm_per_px = height_cm / (view.bottom_y - view.top_y)
        depths = {k: pixels_to_cm(get_body_width_at_y(view.mask, y), cm_per_px) for k, y in rows.items()}
        return depths if all(d > 0 for d in depths.values()) else None

    def process_scan(self, height_cm: float, front_b64: str, left_b64: str, right_b64: str) -> Dict[str, Any]:
        """
        Full orchestration of measurement pipeline using Front, Left, and Right views.
        """
        front_img = self.decode_base64_image(front_b64)
        h = front_img.shape[0]

        # Only reject darkness: a bright white wall behind the user is a good background, not a fault
        if is_lighting_poor(front_img, max_brightness=256):
            raise ValueError("The photo is too dark. Turn on more lights or face a window, then scan again.")

        front = self.analyze_view(front_img)
        lm = front.landmarks
        if not lm:
            raise ValueError("We couldn't find you in the front photo. Face the camera with your whole body in view.")
        if front.cropped:
            raise ValueError("Your head or feet were cut off. Step back so your whole body fits in the frame.")

        if height_cm <= 0:
            # Auto-estimate height based on head proportions: head is ~2x top-of-head-to-nose, ~23.5 cm
            head_length_px = (lm["NOSE"]["y"] - front.top_y) * 2
            estimated_cm_per_px = 23.5 / head_length_px if head_length_px > 0 else (175.0 / (front.bottom_y - front.top_y))
            height_cm = max(140.0, min((front.bottom_y - front.top_y) * estimated_cm_per_px, 210.0))

        cm_per_pixel = calculate_cm_per_pixel(height_cm, front.top_y, front.bottom_y) or height_cm / h
        front_rows = _girth_rows(lm)
        widths = {k: pixels_to_cm(get_body_width_at_y(front.mask, y), cm_per_pixel) for k, y in front_rows.items()}

        # Turned left and turned right both show the body's depth; average whichever came out usable
        side_results = [
            self.side_depths_cm(self.analyze_view(self.decode_base64_image(b64)), front, front_rows, height_cm)
            for b64 in (left_b64, right_b64)
        ]
        usable = [d for d in side_results if d]
        if not usable:
            raise ValueError("We couldn't see your side clearly. Turn fully sideways with your whole body in the frame.")
        depths = {k: sum(d[k] for d in usable) / len(usable) for k in GIRTH_LEVELS}

        measurements_cm = {
            "shoulder": round(pixels_to_cm(shoulder.calculate_shoulder_width_pixels(lm), cm_per_pixel), 1),
            "arm_length": round(pixels_to_cm(arm.calculate_arm_length_pixels(lm), cm_per_pixel), 1),
            "leg_length": round(pixels_to_cm(leg.calculate_leg_length_pixels(lm), cm_per_pixel), 1),
            "inseam": round(pixels_to_cm(inseam.calculate_inseam_pixels(lm), cm_per_pixel), 1),
            **{k: round(calculate_ellipse_circumference(widths[k], depths[k]), 1) for k in GIRTH_LEVELS},
            "height": round(height_cm, 1),
        }
        logger.info("Scan: %d side view(s) usable, widths %s, depths %s", len(usable),
                    {k: round(v, 1) for k, v in widths.items()}, {k: round(v, 1) for k, v in depths.items()})

        body_type = self.body_detector.detect(measurements_cm)
        recommended_sizes = self.size_recommender.recommend(measurements_cm)

        # Landmark visibility, lowered when only one side view could be used
        vis_scores = [p["visibility"] for p in lm.values()]
        confidence = (sum(vis_scores) / len(vis_scores)) * (1.0 if len(usable) == 2 else 0.85)

        return {
            "measurements": measurements_cm,
            "body_type": body_type,
            "recommended_sizes": recommended_sizes,
            "confidence": round(confidence, 2)
        }
