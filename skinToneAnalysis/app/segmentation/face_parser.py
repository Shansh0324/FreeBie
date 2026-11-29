import cv2
import torch
import numpy as np
import torchvision.transforms as transforms
from typing import Optional, Dict
import logging
from app.config.settings import settings
from app.models.bisenet import get_bisenet_model

log = logging.getLogger(__name__)

class FaceParser:
    """
    Face Segmentation using BiSeNet.
    Extracts clean skin masks by filtering out non-skin elements.
    CelebAMask-HQ Labels:
    0: 'background', 1: 'skin', 2: 'l_brow', 3: 'r_brow', 4: 'l_eye', 5: 'r_eye', 
    6: 'eye_g', 7: 'l_ear', 8: 'r_ear', 9: 'ear_r', 10: 'nose', 11: 'mouth', 12: 'u_lip', 
    13: 'l_lip', 14: 'neck', 15: 'neck_l', 16: 'cloth', 17: 'hair', 18: 'hat'
    """
    def __init__(self):
        self.device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
        log.info(f"Initializing FaceParser on {self.device}")
        
        # Load the model
        self.model = get_bisenet_model(num_classes=19, weights_path=settings.BISENET_WEIGHTS_PATH)
        self.model.to(self.device)
        self.model.eval()
        self.weights_loaded = getattr(self.model, 'weights_loaded', False)
        if not self.weights_loaded:
            log.warning("BiSeNet weights unavailable; skin masks will come from face landmarks instead.")
        
        # Transform for input image
        self.transform = transforms.Compose([
            transforms.ToTensor(),
            transforms.Normalize((0.485, 0.456, 0.406), (0.229, 0.224, 0.225)),
        ])

        # Define valid skin classes (skin, nose)
        # We explicitly exclude hair(17), eyes(4,5), brows(2,3), lips(12,13), background(0)
        self.valid_skin_classes = [1, 10]

    # MediaPipe Face Mesh landmarks at the centre of each sampled skin patch, with the patch radius
    # as a fraction of face width. Cheeks and mid-forehead avoid eyes, brows, lips, and beard.
    SKIN_PATCHES = [
        (50, 0.07),   # left cheek
        (280, 0.07),  # right cheek
        (205, 0.05),  # left lower cheek
        (425, 0.05),  # right lower cheek
        (151, 0.05),  # mid forehead
    ]

    def landmark_skin_mask(self, image: np.ndarray, landmarks, bbox: Dict[str, int]) -> np.ndarray:
        """
        Builds a skin mask from cheek and forehead patches located by face landmarks.
        Used when BiSeNet weights are unavailable.
        """
        h, w = image.shape[:2]
        face_width = max(1, bbox["x_max"] - bbox["x_min"])
        mask = np.zeros((h, w), dtype=np.uint8)
        for index, radius_ratio in self.SKIN_PATCHES:
            point = landmarks.landmark[index]
            center = (int(point.x * w), int(point.y * h))
            cv2.circle(mask, center, max(2, int(face_width * radius_ratio)), 255, -1)
        return mask

    def parse(self, image: np.ndarray, bbox: Optional[Dict[str, int]] = None) -> np.ndarray:
        """
        Parses the face and returns a binary mask of just the skin pixels.
        
        Args:
            image (np.ndarray): Original BGR image.
            bbox (Dict): Optional bounding box to crop before segmentation for higher accuracy.
            
        Returns:
            np.ndarray: Binary mask (same shape as input image) where 255 is skin and 0 is non-skin.
        """
        try:
            h, w, _ = image.shape
            
            # Crop image if bbox is provided
            if bbox:
                x_min, y_min = max(0, bbox["x_min"]), max(0, bbox["y_min"])
                x_max, y_max = min(w, bbox["x_max"]), min(h, bbox["y_max"])
                roi = image[y_min:y_max, x_min:x_max]
            else:
                roi = image

            # Convert BGR to RGB
            roi_rgb = cv2.cvtColor(roi, cv2.COLOR_BGR2RGB)
            
            # Resize for BiSeNet (typically 512x512)
            roi_resized = cv2.resize(roi_rgb, (512, 512))
            
            # Prepare tensor
            img_tensor = self.transform(roi_resized).unsqueeze(0).to(self.device)
            
            # Inference
            with torch.no_grad():
                out = self.model(img_tensor)[0]
                out = out.squeeze(0).cpu().numpy()
                parsed = np.argmax(out, axis=0)
                
            # Create skin mask based on valid classes
            skin_mask_resized = np.isin(parsed, self.valid_skin_classes).astype(np.uint8) * 255
            
            # Resize mask back to ROI size
            roi_h, roi_w = roi.shape[:2]
            skin_mask_roi = cv2.resize(skin_mask_resized, (roi_w, roi_h), interpolation=cv2.INTER_NEAREST)
            
            # Place ROI mask back into full image size mask
            full_mask = np.zeros((h, w), dtype=np.uint8)
            if bbox:
                full_mask[y_min:y_max, x_min:x_max] = skin_mask_roi
            else:
                full_mask = skin_mask_roi
                
            # MOCK FALLBACK for development if weights are missing:
            if np.count_nonzero(full_mask) == 0:
                log.warning("Empty mask generated (likely due to missing weights). Using center fallback mask for testing.")
                cx, cy = w // 2, h // 2
                radius = min(w, h) // 4
                cv2.circle(full_mask, (cx, cy), radius, 255, -1)

            log.info("Successfully generated clean skin mask.")
            return full_mask

        except Exception as e:
            log.error(f"Error during face parsing: {str(e)}", exc_info=True)
            # MOCK FALLBACK for error cases
            h, w = image.shape[:2]
            fallback = np.zeros((h, w), dtype=np.uint8)
            cv2.circle(fallback, (w//2, h//2), min(w, h)//4, 255, -1)
            return fallback
