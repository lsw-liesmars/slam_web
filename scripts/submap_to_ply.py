#!/usr/bin/env python3
"""Convert one EchoGrid-PR submap to a PLY point cloud for CloudCompare."""

import argparse
from pathlib import Path

import numpy as np


def write_ply(output, points, source_frames=None):
    # CloudCompare recognizes the scalar_ prefix when it maps PLY properties.
    scalar_properties = "property float scalar_RCS\n"
    if source_frames is None:
        vertices = np.asarray(points, dtype="<f4")
    else:
        vertices = np.empty((len(points), 5), dtype="<f4")
        vertices[:, :4] = points
        vertices[:, 4] = source_frames
        scalar_properties += "property float scalar_source_frame\n"

    header = (
        "ply\nformat binary_little_endian 1.0\n"
        f"element vertex {len(vertices)}\n"
        "property float x\nproperty float y\nproperty float z\n"
        f"{scalar_properties}end_header\n"
    )
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("wb") as stream:
        stream.write(header.encode("ascii"))
        vertices.tofile(stream)
    print(f"{output}: {len(vertices)} points")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("submap", type=Path, help="input submap .npz")
    parser.add_argument("-o", "--output", type=Path, help="output .ply (default: next to the input)")
    args = parser.parse_args()
    output = args.output if args.output is not None else args.submap.with_suffix(".ply")
    if args.submap.suffix.lower() != ".npz" or output.suffix.lower() != ".ply":
        parser.error("expected a .npz input and a .ply output")

    with np.load(args.submap, allow_pickle=False) as submap:
        if not {"xyz_rcs", "source_frame"}.issubset(submap.files):
            parser.error("the submap must contain xyz_rcs and source_frame arrays")
        points = submap["xyz_rcs"]
        source_frames = submap["source_frame"]
    if points.ndim != 2 or points.shape[1] != 4 or source_frames.shape != (len(points),):
        parser.error("expected xyz_rcs with shape (N, 4) and source_frame with shape (N,)")

    write_ply(output, points, source_frames)


if __name__ == "__main__":
    main()
