import mediapipe as mp
import numpy as np
from typing import Any, Dict, Optional, Tuple

mp_pose = mp.solutions.pose

class PoseExtractor:
    def __init__(self, static_image_mode=True, model_complexity=2):
        self.pose = mp_pose.Pose(
            static_image_mode=static_image_mode,
            model_complexity=model_complexity,
            enable_segmentation=True,
            min_detection_confidence=0.5
        )

    def extract_landmarks(self, image: np.ndarray) -> Optional[Any]:
        """
        Extracts pose landmarks from an RGB image.
        """
        return self.process(image)[0]

    def process(self, image: np.ndarray) -> Tuple[Optional[Any], Optional[np.ndarray]]:
        """
        Landmarks plus the pose model's own full-body mask (255 = body), which is far sharper
        on a standing person than the selfie segmentation model.
        """
        results = self.pose.process(image)
        mask = None
        if results.segmentation_mask is not None:
            mask = (results.segmentation_mask > 0.5).astype(np.uint8) * 255
        return results.pose_landmarks, mask

    def get_landmark_dict(self, landmarks: Any, image_width: int, image_height: int) -> Dict[str, Dict[str, float]]:
        """
        Converts normalized landmarks to pixel coordinates.
        """
        landmark_dict = {}
        for idx, landmark in enumerate(landmarks.landmark):
            # MediaPipe Pose has 33 landmarks
            name = mp_pose.PoseLandmark(idx).name
            landmark_dict[name] = {
                "x": landmark.x * image_width,
                "y": landmark.y * image_height,
                "z": landmark.z, # relative depth
                "visibility": landmark.visibility
            }
        return landmark_dict
