import xgboost as xgb
import pandas as pd
from typing import Dict, Any, Tuple
import logging
from app.config.settings import settings
import os
import math

log = logging.getLogger(__name__)

class XGBoostClassifiers:
    """
    Wrappers for the 3 distinct XGBoost classifiers:
    1. Skin Tone Classification (7 classes)
    2. Undertone Classification (3 classes)
    3. Seasonal Color Analysis (4 classes)

    Any model that isn't trained/available falls back to colorimetric rules
    computed from the measured CIELAB skin color.
    """

    # Individual Typology Angle bands (Chardon et al.), lower bound in degrees, lightest first
    TONE_ITA_BANDS = [
        (55.0, "Very Fair"),
        (48.0, "Fair"),
        (41.0, "Light"),
        (28.0, "Medium"),
        (19.0, "Olive"),
        (10.0, "Brown"),
        (-30.0, "Deep Brown"),
        (-math.inf, "Deep"),
    ]

    # Skin hue angle h = atan2(b*, a*): yellower skin reads warm, pinker skin reads cool
    WARM_HUE_MIN = 58.0
    COOL_HUE_MAX = 52.0

    # ITA at or above this reads as a light/clear coloring, below as deep/muted
    LIGHT_ITA_MIN = 35.0

    # Rule-based results are never reported as certain
    MAX_RULE_CONFIDENCE = 0.95

    def __init__(self):
        self.tone_model = xgb.XGBClassifier()
        self.undertone_model = xgb.XGBClassifier()
        self.season_model = xgb.XGBClassifier()

        # Which trained models are available; anything missing uses the colorimetric rules
        self.tone_loaded = False
        self.undertone_loaded = False
        self.season_loaded = False

        self._load_models()

        # Class Mapping Definitions
        self.tone_classes = ["Very Fair", "Fair", "Light", "Medium", "Olive", "Brown", "Deep Brown", "Deep"]
        self.undertone_classes = ["Warm", "Cool", "Neutral"]
        self.season_classes = ["Spring", "Summer", "Autumn", "Winter"]

    def _load_models(self):
        """Loads models if they exist, otherwise logs a warning."""
        try:
            if os.path.exists(settings.XGB_TONE_MODEL_PATH):
                self.tone_model.load_model(settings.XGB_TONE_MODEL_PATH)
                self.tone_loaded = True
            else:
                log.warning(f"Tone model not found at {settings.XGB_TONE_MODEL_PATH}; using ITA rules")

            if os.path.exists(settings.XGB_UNDERTONE_MODEL_PATH):
                self.undertone_model.load_model(settings.XGB_UNDERTONE_MODEL_PATH)
                self.undertone_loaded = True
            else:
                log.warning(f"Undertone model not found at {settings.XGB_UNDERTONE_MODEL_PATH}; using hue-angle rules")

            if os.path.exists(settings.XGB_SEASON_MODEL_PATH):
                self.season_model.load_model(settings.XGB_SEASON_MODEL_PATH)
                self.season_loaded = True
            else:
                log.warning(f"Season model not found at {settings.XGB_SEASON_MODEL_PATH}; using undertone/depth rules")

        except Exception as e:
            log.error(f"Error loading XGBoost models: {e}", exc_info=True)

    @staticmethod
    def measure(features: pd.DataFrame) -> Dict[str, float]:
        """
        Converts OpenCV 8-bit LAB (L scaled to 0-255, a/b offset by 128) to CIELAB
        and derives the skin measurements the rules use.
        """
        l_star = float(features['lab_l_median'].values[0]) * 100.0 / 255.0
        a_star = float(features['lab_a_median'].values[0]) - 128.0
        b_star = float(features['lab_b_median'].values[0]) - 128.0
        return {
            "L": round(l_star, 2),
            "a": round(a_star, 2),
            "b": round(b_star, 2),
            "ita": round(math.degrees(math.atan2(l_star - 50.0, b_star)), 2),
            "hue": round(math.degrees(math.atan2(b_star, a_star)), 2),
            "chroma": round(math.hypot(a_star, b_star), 2),
        }

    @classmethod
    def _boundary_confidence(cls, distance: float, scale: float) -> float:
        """0.5 on a class boundary, rising to the cap once `scale` units inside the class."""
        return round(min(cls.MAX_RULE_CONFIDENCE, 0.5 + 0.5 * min(1.0, distance / scale)), 2)

    def _rule_tone(self, m: Dict[str, float]) -> Tuple[str, float]:
        ita = m["ita"]
        for i, (lower, label) in enumerate(self.TONE_ITA_BANDS):
            if ita >= lower:
                upper = self.TONE_ITA_BANDS[i - 1][0] if i > 0 else math.inf
                distance = min(ita - lower, upper - ita)
                return label, self._boundary_confidence(distance, 4.0)
        return "Unknown", 0.0

    def _rule_undertone(self, m: Dict[str, float]) -> Tuple[str, float]:
        hue = m["hue"]
        if hue >= self.WARM_HUE_MIN:
            return "Warm", self._boundary_confidence(hue - self.WARM_HUE_MIN, 6.0)
        if hue <= self.COOL_HUE_MAX:
            return "Cool", self._boundary_confidence(self.COOL_HUE_MAX - hue, 6.0)
        distance = min(hue - self.COOL_HUE_MAX, self.WARM_HUE_MIN - hue)
        return "Neutral", self._boundary_confidence(distance, 3.0)

    def _rule_season(self, m: Dict[str, float], undertone: str) -> str:
        # Neutral undertones lean toward whichever side of the neutral band's midpoint they sit on
        is_warm = undertone == "Warm" or (
            undertone == "Neutral" and m["hue"] >= (self.WARM_HUE_MIN + self.COOL_HUE_MAX) / 2
        )
        is_light = m["ita"] >= self.LIGHT_ITA_MIN
        if is_warm:
            return "Spring" if is_light else "Autumn"
        return "Summer" if is_light else "Winter"

    def predict_tone(self, features: pd.DataFrame) -> Tuple[str, float]:
        """Predicts Skin Tone (8 Classes mapping to Monk/Fitzpatrick scaled)"""
        if self.tone_loaded:
            try:
                pred_idx = self.tone_model.predict(features)[0]
                probs = self.tone_model.predict_proba(features)[0]
                return self.tone_classes[pred_idx], float(probs[pred_idx])
            except Exception as e:
                log.warning(f"XGBoost tone failed, using ITA rules: {e}")
        try:
            return self._rule_tone(self.measure(features))
        except Exception as e:
            log.error(f"Tone rules failed: {e}", exc_info=True)
            return "Unknown", 0.0

    def predict_undertone(self, features: pd.DataFrame) -> Tuple[str, float]:
        """Predicts Undertone (Warm, Cool, Neutral)"""
        if self.undertone_loaded:
            try:
                pred_idx = self.undertone_model.predict(features)[0]
                probs = self.undertone_model.predict_proba(features)[0]
                return self.undertone_classes[pred_idx], float(probs[pred_idx])
            except Exception as e:
                log.warning(f"XGBoost undertone failed, using hue-angle rules: {e}")
        try:
            return self._rule_undertone(self.measure(features))
        except Exception as e:
            log.error(f"Undertone rules failed: {e}", exc_info=True)
            return "Unknown", 0.0

    def predict_season(self, features: pd.DataFrame, undertone: str = "Neutral") -> str:
        """Predicts Seasonal Color (Spring, Summer, Autumn, Winter)"""
        if self.season_loaded:
            try:
                pred_idx = self.season_model.predict(features)[0]
                return self.season_classes[pred_idx]
            except Exception as e:
                log.warning(f"XGBoost season failed, using undertone/depth rules: {e}")
        try:
            return self._rule_season(self.measure(features), undertone)
        except Exception as e:
            log.error(f"Season rules failed: {e}", exc_info=True)
            return "Unknown"
