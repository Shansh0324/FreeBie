from fastapi import APIRouter, UploadFile, File, HTTPException
import cv2
import numpy as np
import logging

from app.schemas.responses import AnalysisResponse
from app.services.analysis_service import AnalysisService

log = logging.getLogger(__name__)
router = APIRouter()

# In a true production environment with high loads, the service instantiation 
# would be managed by dependency injection (Depends) rather than globally.
analysis_service = AnalysisService()

@router.post("/analyze", response_model=AnalysisResponse)
async def analyze_skin_tone(file: UploadFile = File(...)):
    """
    Analyzes an uploaded image to determine Skin Tone, Undertone, and Seasonal Color.
    Returns highly detailed structured JSON.
    """
    if not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Invalid file type. Must be an image.")

    try:
        contents = await file.read()
        nparr = np.frombuffer(contents, np.uint8)
        image = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        
        if image is None:
            raise ValueError("Could not decode image.")

        response = analysis_service.analyze_image(image)
        return response

    except ValueError as ve:
        log.warning(f"Validation/Processing Error: {ve}")
        print(f"[SkinTone] REJECTED  {ve}", flush=True)
        raise HTTPException(status_code=422, detail=str(ve))
    except Exception as e:
        log.error(f"Internal Server Error: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="An error occurred during analysis.")

