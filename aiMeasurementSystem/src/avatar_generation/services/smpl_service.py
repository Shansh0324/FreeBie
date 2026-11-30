import os
import torch
import numpy as np

# SMPL-X requires the model files to be downloaded manually due to licensing.
# We will gracefully handle missing files by warning the user and failing cleanly.
try:
    import smplx
    SMPLX_AVAILABLE = True
except ImportError:
    SMPLX_AVAILABLE = False

class SMPLService:
    def __init__(self, model_path: str = "models", gender: str = "neutral", ext: str = "npz"):
        """
        Initializes the SMPL-X model wrapper.
        Expects the model files to be located at `model_path` (e.g., models/smplx/SMPLX_NEUTRAL.npz)
        """
        self.model_path = model_path
        self.gender = gender
        self.ext = ext
        self.model = None
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        
        if not SMPLX_AVAILABLE:
            print("WARNING: smplx package is not installed. Avatar generation will fail.")
            return
            
        self._load_model()
        
    def _load_model(self):
        """Loads the SMPL-X model from disk."""
        if not os.path.exists(self.model_path):
            os.makedirs(self.model_path, exist_ok=True)
            print(f"WARNING: SMPL-X model directory {self.model_path} created, but files are missing.")
            print("Please download SMPLX_NEUTRAL.npz from https://smpl-x.is.tue.mpg.de/ and place it there.")
            return

        try:
            # Check if specific model file exists
            # smplx package appends the model_type ('smplx') to the path
            model_file = os.path.join(self.model_path, "smplx", f"SMPLX_{self.gender.upper()}.{self.ext}")
            if not os.path.exists(model_file):
                print(f"WARNING: SMPL-X model file {model_file} not found.")
                return

            self.model = smplx.create(
                model_path=self.model_path,
                model_type="smplx",
                gender=self.gender,
                ext=self.ext,
                num_betas=16,  # must match NUM_BETAS in body_shape_mapper
                use_pca=False,
                flat_hand_mean=True
            ).to(self.device)
            print(f"SMPL-X model loaded successfully on {self.device}.")
        except Exception as e:
            print(f"Error loading SMPL-X model: {e}")
            
    def generate_mesh(self, betas: torch.Tensor, scale_factor: float = 1.0) -> tuple[np.ndarray, np.ndarray]:
        """
        Generates a 3D mesh from shape parameters (betas).
        
        Args:
            betas: Shape parameters, tensor of shape (1, 10)
            scale_factor: Overall scale multiplier (default 1.0)
            
        Returns:
            vertices (np.ndarray): Mesh vertices
            faces (np.ndarray): Mesh faces
        """
        if self.model is None:
            raise RuntimeError("SMPL-X model is not loaded. Cannot generate mesh.")
            
        # Ensure betas are on correct device
        betas = betas.to(self.device)
        if betas.dim() == 1:
            betas = betas.unsqueeze(0)
            
        # Generate mesh using SMPL-X
        with torch.no_grad():
            output = self.model(betas=betas, return_verts=True)
            vertices = output.vertices.detach().cpu().numpy()[0]
            
        # Scale vertices (e.g. to match estimated height)
        if scale_factor != 1.0:
            vertices = vertices * scale_factor
            
        faces = self.model.faces
        return vertices, faces
