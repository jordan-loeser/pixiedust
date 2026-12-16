"""The pixiedust renderer on Modal.

    modal deploy deploy/modal/app.py

Runs the Express renderer (apps/renderer) unchanged, in one container that
stays warm. Configuration comes from the Modal secret "pixiedust"; see
README.md in this folder.
"""

import os
import subprocess
from pathlib import Path

import modal

# deploy/modal/app.py -> repo root. (Inside the container this file is
# /root/app.py, where this resolves to "/" and goes unused.)
REPO_ROOT = Path(__file__).resolve().parent.parent.parent
APP_DIR = "/app"
PORT = 3000

image = (
    modal.Image.from_registry("node:22.12.0-slim", add_python="3.12")
    .add_local_dir(
        REPO_ROOT,
        APP_DIR,
        copy=True,
        # Never bake local secrets (.env files, firmware/src/secrets.h) or
        # build output into the image.
        ignore=[
            ".git",
            "**/node_modules",
            "**/dist",
            "**/.turbo",
            "**/.env*",
            "**/.wrangler",
            "deploy",  # not needed at runtime; editing app.py shouldn't rebuild
            "firmware",
            "references",
        ],
    )
    .run_commands(
        f"cd {APP_DIR} && yarn install --frozen-lockfile && yarn build --filter=renderer"
    )
)

app = modal.App("pixiedust", image=image)


@app.function(
    secrets=[modal.Secret.from_name("pixiedust")],
    # One container, always warm: no cold starts for the sign, and the applet
    # rotation and Spotify token (held in memory for now) stay consistent.
    min_containers=1,
    max_containers=1,
    cpu=0.25,
    memory=512,
)
@modal.concurrent(max_inputs=10)
@modal.web_server(PORT, startup_timeout=60, label="pixiedust")
def renderer():
    subprocess.Popen(
        ["node", "apps/renderer/dist/index.js"],
        cwd=APP_DIR,
        env={**os.environ, "PORT": str(PORT)},
    )
