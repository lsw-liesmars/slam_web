#!/usr/bin/env python3
"""Convert one EchoGrid-PR ARS548 frame to a PLY point cloud for CloudCompare."""

import argparse
from pathlib import Path

import numpy as np

from submap_to_ply import write_ply


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("frame", type=Path, help="input single-frame .npy (x, y, z, RCS)")
    parser.add_argument("-o", "--output", type=Path, help="output .ply (default: next to the input)")
    args = parser.parse_args()
    output = args.output if args.output is not None else args.frame.with_suffix(".ply")
    if args.frame.suffix.lower() != ".npy" or output.suffix.lower() != ".ply":
        parser.error("expected a .npy input and a .ply output")

    points = np.load(args.frame, allow_pickle=False)
    if points.ndim != 2 or points.shape[1] != 4:
        parser.error("expected a frame with shape (N, 4) and columns x, y, z, RCS")
    if not len(points):
        parser.error("the frame contains no points to display")

    write_ply(output, points)


if __name__ == "__main__":
    main()
