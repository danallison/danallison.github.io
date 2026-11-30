#!/usr/bin/env python3
"""Generate web thumbnails for photo galleries using ImageMagick.

Usage:
    python scripts/generate_thumbs.py --input stereoscopic-images [--output stereoscopic-images/thumbs] [--max-size 400]
"""

import argparse
import concurrent.futures
import os
import shutil
import subprocess
from pathlib import Path

IMAGE_EXTS = {'.jpg', '.jpeg', '.png', '.webp'}


def find_magick() -> str:
    """Find ImageMagick binary."""
    for candidate in ['magick', 'convert', '/opt/homebrew/bin/magick', '/usr/local/bin/magick']:
        if shutil.which(candidate) or Path(candidate).is_file():
            return candidate
    raise RuntimeError("ImageMagick not found. Install it and ensure 'magick' or 'convert' is on PATH.")


def discover_images(input_dir: Path) -> list[Path]:
    """Return top-level raster image files in input_dir (ignoring subdirectories like thumbs/)."""
    if not input_dir.is_dir():
        return []
    return sorted(
        p for p in input_dir.iterdir()
        if p.is_file() and p.suffix.lower() in IMAGE_EXTS
    )


def generate_one(src: Path, output_dir: Path, max_size: int = 400, quality: int = 80,
                 overwrite: bool = False, magick: str | None = None) -> str:
    """Generate a single JPEG thumbnail for src."""
    dest = output_dir / f"{src.stem}.jpg"
    if dest.exists() and not overwrite:
        return f"skip  {src.name}"

    bin_path = magick or find_magick()
    cmd = [
        bin_path,
        str(src),
        '-auto-orient',
        '-strip',
        '-resize', f'{max_size}x{max_size}>',
        '-background', 'white',
        '-alpha', 'remove',
        '-alpha', 'off',
        '-quality', str(quality),
        str(dest),
    ]
    subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
    return f"done  {src.name} -> {dest.name}"


def generate_thumbs(input_dir: str | Path, output_dir: str | Path | None = None,
                    max_size: int = 400, quality: int = 80, overwrite: bool = False,
                    jobs: int = os.cpu_count() or 4) -> int:
    """Batch-generate thumbnails for all top-level images in input_dir. Returns count generated."""
    src_dir = Path(input_dir)
    out_dir = Path(output_dir) if output_dir else src_dir / 'thumbs'
    images = discover_images(src_dir)
    if not images:
        return 0

    magick = find_magick()
    out_dir.mkdir(parents=True, exist_ok=True)

    created = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=jobs) as ex:
        futures = {
            ex.submit(generate_one, img, out_dir, max_size, quality, overwrite, magick): img
            for img in images
        }
        for fut in concurrent.futures.as_completed(futures):
            msg = fut.result()
            if msg.startswith('done'):
                created += 1
    return created


def main():
    parser = argparse.ArgumentParser(description='Generate JPEG gallery thumbnails')
    parser.add_argument('--input', required=True, help='Input image directory (e.g. stereoscopic-images)')
    parser.add_argument('--output', help='Output directory (default: <input>/thumbs)')
    parser.add_argument('--max-size', type=int, default=400, help='Max width/height in pixels (default: 400)')
    parser.add_argument('--quality', type=int, default=80, help='JPEG quality 1-100 (default: 80)')
    parser.add_argument('--overwrite', action='store_true', help='Overwrite existing thumbnails')
    parser.add_argument('--jobs', type=int, default=os.cpu_count() or 4, help='Parallel jobs')
    args = parser.parse_args()

    created = generate_thumbs(
        args.input, args.output, args.max_size, args.quality, args.overwrite, args.jobs
    )
    print(f"Generated {created} thumbnails.")


if __name__ == '__main__':
    main()
