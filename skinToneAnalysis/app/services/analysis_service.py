import cv2
import numpy as np
import logging
from typing import Dict, Any

from app.detectors.face_detector import FaceDetector
from app.segmentation.face_parser import FaceParser
from app.preprocessing.normalizer import ImageNormalizer
from app.color_analysis.analyzer import ColorAnalyzer
from app.feature_engineering.extractor import FeatureExtractor
from app.classifiers.xgboost_classifier import XGBoostClassifiers
from app.schemas.responses import AnalysisResponse, ConfidenceScore

log = logging.getLogger(__name__)

# Below this many usable pixels the color estimate is too noisy to report
MIN_SKIN_PIXELS = 200
# Share of sampled skin pixels allowed to be blown out to white before the photo is rejected
MAX_CLIPPED_RATIO = 0.25
# CIELAB L* below this means the photo is underexposed (even very deep skin measures higher in fair light)
MIN_SKIN_LIGHTNESS = 18.0

class AnalysisService:
    def __init__(self):
        self.detector = FaceDetector()
        self.parser = FaceParser()
        self.normalizer = ImageNormalizer()
        self.analyzer = ColorAnalyzer()
        self.extractor = FeatureExtractor()
        self.classifiers = XGBoostClassifiers()

    @staticmethod
    def _trim_lightness_outliers(pixels_bgr: np.ndarray, low: float = 10, high: float = 90) -> np.ndarray:
        """Drops the darkest and brightest skin pixels (shadows, shine) before measuring."""
        if len(pixels_bgr) == 0:
            return pixels_bgr
        lightness = cv2.cvtColor(pixels_bgr.reshape(-1, 1, 3), cv2.COLOR_BGR2LAB).reshape(-1, 3)[:, 0]
        lo, hi = np.percentile(lightness, [low, high])
        return pixels_bgr[(lightness >= lo) & (lightness <= hi)]

    def analyze_image(self, image: np.ndarray) -> AnalysisResponse:
        log.info("Starting complete analysis pipeline.")
        
        # 1. Face Detection
        detect_result = self.detector.detect(image)
        if not detect_result["face_detected"]:
            raise ValueError("No face detected in the image.")
            
        bbox = detect_result["bbox"]
        detection_confidence = detect_result["confidence"]

        # 2. Face Parsing (Skin Segmentation). The BiSeNet network is only trustworthy with
        # real weights; otherwise sample cheek and forehead patches located by landmarks.
        if self.parser.weights_loaded:
            skin_mask = self.parser.parse(image, bbox=bbox)
        else:
            skin_mask = self.parser.landmark_skin_mask(image, detect_result["landmarks"], bbox)
        if np.count_nonzero(skin_mask) == 0:
            raise ValueError("Could not segment valid skin pixels.")

        # 3. Light denoising only. Full normalization (CLAHE + gamma brightening) changes the
        # absolute lightness the tone rules measure, so it isn't used for color statistics.
        measure_image = cv2.bilateralFilter(image, 5, 40, 40)

        # Blown-out skin has lost its color, and what's left to measure is only the shadows
        mask_pixels = measure_image[skin_mask == 255]
        clipped_ratio = float(np.mean(np.max(mask_pixels, axis=1) >= 250)) if len(mask_pixels) else 0.0
        if clipped_ratio > MAX_CLIPPED_RATIO:
            raise ValueError("The photo is too bright or washed out to read your skin tone. Please retake it in softer, even light.")

        # 4. Skin Extraction
        skin_pixels = self.analyzer.extract_skin_pixels(measure_image, skin_mask)
        skin_pixels = self._trim_lightness_outliers(skin_pixels)
        if len(skin_pixels) < MIN_SKIN_PIXELS:
            raise ValueError("Not enough clear skin visible. Please use a well-lit, front-facing photo.")

        # 5. Color Analysis
        stats = self.analyzer.calculate_statistics(skin_pixels)
        if stats["LAB"]["median"][0] * 100.0 / 255.0 < MIN_SKIN_LIGHTNESS:
            raise ValueError("The photo is too dark to read your skin tone. Please retake it facing a window or light.")
        dom_colors = self.analyzer.get_dominant_colors(skin_pixels, k=3)

        # 6. Feature Engineering
        features_df = self.extractor.extract_features(stats, dom_colors)

        # 7. Classification
        tone, tone_conf = self.classifiers.predict_tone(features_df)
        undertone, undertone_conf = self.classifiers.predict_undertone(features_df)
        season = self.classifiers.predict_season(features_df, undertone)

        # Exact measured values, so results can be checked and explained
        stats["measurement"] = {
            **self.classifiers.measure(features_df),
            "skin_pixels": int(len(skin_pixels)),
            "mask_source": "bisenet" if self.parser.weights_loaded else "face_landmarks",
            "classifier": "xgboost" if self.classifiers.tone_loaded else "colorimetric_rules",
        }

        log.info(f"Analysis pipeline completed: {tone} / {undertone} / {season} {stats['measurement']}")
        m = stats["measurement"]
        # Plain one-line summary so results are easy to spot among the JSON logs
        print(
            f"[SkinTone] RESULT  tone={tone} ({tone_conf:.0%})  undertone={undertone} ({undertone_conf:.0%})  season={season}"
            f"  |  L*={m['L']} a*={m['a']} b*={m['b']} ITA={m['ita']}deg hue={m['hue']}deg"
            f"  |  {m['skin_pixels']} skin px, mask={m['mask_source']}, classifier={m['classifier']}",
            flush=True,
        )

        return AnalysisResponse(
            skinTone=tone,
            undertone=undertone,
            season=season,
            confidence=ConfidenceScore(
                tone=tone_conf,
                undertone=undertone_conf,
                detection=detection_confidence
            ),
            dominantColors=dom_colors.get("dominant_colors", []),
            metrics=stats
        )
