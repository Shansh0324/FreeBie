import os
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
import logging
from ..schemas.avatar_schemas import AvatarRequest, AvatarResponse
from ...avatar_generation.storage.avatar_storage import AvatarStorage

logger = logging.getLogger(__name__)

router = APIRouter()
storage = AvatarStorage()

# Avatar generation needs PyTorch, which is large and can fail to load (for example when a
# Windows Application Control policy blocks its DLLs). It is loaded on first use so that a
# PyTorch problem only disables avatars instead of crashing the whole measurement service.
_generator = None
_generator_error = None


def get_generator():
    global _generator, _generator_error
    if _generator is None and _generator_error is None:
        try:
            from ...avatar_generation.services.avatar_generator import AvatarGenerator
            _generator = AvatarGenerator()
        except (ImportError, OSError) as e:
            _generator_error = str(e)
            logger.error("Avatar generation unavailable, PyTorch could not be loaded: %s", e)
    if _generator is None:
        raise HTTPException(
            status_code=503,
            detail="3D avatar generation is unavailable on this server because PyTorch could not be loaded.",
        )
    # The SMPL-X model file can't be redistributed, so it has to be downloaded separately
    if getattr(_generator.smpl, "model", None) is None:
        raise HTTPException(
            status_code=503,
            detail="3D avatar generation isn't set up on this server yet: the SMPL-X body model file is missing.",
        )
    return _generator


@router.post("/generate", response_model=AvatarResponse)
async def generate_avatar(request: AvatarRequest):
    generator = get_generator()
    try:
        metadata = generator.generate(
            user_id=request.user_id,
            measurements=request.measurements,
            body_type=request.body_type,
            height_cm=request.height_cm
        )
        return AvatarResponse(**metadata)
    except Exception as e:
        print(f"Avatar Generation Error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/user/{user_id}", response_model=AvatarResponse)
async def get_latest_avatar(user_id: str):
    metadata = storage.get_latest_avatar(user_id)
    if not metadata:
        raise HTTPException(status_code=404, detail="No avatar found for user")
    return AvatarResponse(**metadata)

@router.get("/static/{user_id}/{file_name}")
async def serve_avatar_file(user_id: str, file_name: str):
    file_path = os.path.join(storage._get_user_dir(user_id), file_name)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(file_path, media_type="model/gltf-binary")
