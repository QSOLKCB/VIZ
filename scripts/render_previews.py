# SPDX-License-Identifier: MPL-2.0
"""Render deterministic README previews from the ETQ selected-root fixtures."""

from __future__ import annotations

import itertools
import math
import os
from pathlib import Path

os.environ.setdefault("MPLCONFIGDIR", "/tmp/etq-matplotlib")

import matplotlib  # noqa: E402

matplotlib.use("Agg")

import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from matplotlib.collections import LineCollection  # noqa: E402
from mpl_toolkits.mplot3d.art3d import Line3DCollection  # noqa: E402


ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
PHI = (1 + math.sqrt(5)) / 2
TAU = math.tau
TRIALITY = np.array(
    [
        [1, 1, 1, 1],
        [1, 1, -1, -1],
        [1, -1, 1, -1],
        [-1, 1, 1, -1],
    ],
    dtype=int,
)
FIBRE_COLOURS = ("#d8a958", "#5ea49a", "#b9654a")
BACKGROUND = "#0a0d0d"
GRID = "#34403e"
BONE = "#d8d0bd"


def clean_svg(path: Path) -> None:
    """Normalize generated SVG whitespace for reviewable repository diffs."""
    source = path.read_text(encoding="utf-8")
    path.write_text(
        "\n".join(line.rstrip() for line in source.splitlines()) + "\n",
        encoding="utf-8",
    )


def e8_roots_doubled() -> list[tuple[int, ...]]:
    """Return the standard 240 E8 roots in doubled-integer coordinates."""
    roots: list[tuple[int, ...]] = []
    for first, second in itertools.combinations(range(8), 2):
        for left_sign, right_sign in itertools.product((-2, 2), repeat=2):
            vector = [0] * 8
            vector[first] = left_sign
            vector[second] = right_sign
            roots.append(tuple(vector))

    for signs in itertools.product((-1, 1), repeat=8):
        if sum(value < 0 for value in signs) % 2 == 0:
            roots.append(tuple(signs))

    roots.sort()
    assert len(roots) == 240
    assert len(set(roots)) == 240
    assert {sum(value * value for value in root) for root in roots} == {8}
    return roots


def apply_triality(root: tuple[int, ...]) -> tuple[int, ...]:
    output: list[int] = []
    for offset in (0, 4):
        numerator = TRIALITY @ np.asarray(root[offset : offset + 4], dtype=int)
        assert np.all(numerator % 2 == 0)
        output.extend((numerator // 2).tolist())
    return tuple(output)


def selected_model() -> tuple[np.ndarray, list[tuple[int, int]], np.ndarray, list[int | None]]:
    """Reproduce the exact 2 + 33(3) ETQ-101 selector and graph."""
    roots = e8_roots_doubled()
    seen: set[tuple[int, ...]] = set()
    fixed: list[tuple[int, ...]] = []
    cycles: list[tuple[tuple[int, ...], ...]] = []

    for root in roots:
        if root in seen:
            continue
        tau1 = apply_triality(root)
        tau2 = apply_triality(tau1)
        assert apply_triality(tau2) == root
        if tau1 == root:
            fixed.append(root)
            seen.add(root)
        else:
            orbit = (root, tau1, tau2)
            seen.update(orbit)
            representative = min(orbit)
            cycles.append(
                (
                    representative,
                    apply_triality(representative),
                    apply_triality(apply_triality(representative)),
                )
            )

    fixed.sort()
    cycles.sort(key=lambda orbit: orbit[0])
    assert len(fixed) == 12
    assert len(cycles) == 76

    selected = [fixed[0], fixed[1]]
    internal_triality: list[int | None] = [None, None]
    for orbit in cycles[:33]:
        selected.extend(orbit)
        internal_triality.extend((0, 1, 2))

    doubled = np.asarray(selected, dtype=float)
    edges: list[tuple[int, int]] = []
    degrees = np.zeros(101, dtype=int)
    for left, right in itertools.combinations(range(101), 2):
        if int(doubled[left] @ doubled[right]) == 4:
            edges.append((left, right))
            degrees[left] += 1
            degrees[right] += 1

    assert doubled.shape == (101, 8)
    assert len(edges) == 1687
    assert int(degrees.sum()) == 3374
    assert (int(degrees.min()), int(degrees.max())) == (22, 55)
    return doubled / 2, edges, degrees, internal_triality


def golden_projection(points: np.ndarray) -> np.ndarray:
    candidates = np.asarray(
        [
            [PHI ** (-index) for index in range(8)],
            [1, -1, 2, -2, 3, -3, 5, -5],
            [
                math.sqrt(2),
                math.sqrt(3),
                math.sqrt(5),
                math.sqrt(7),
                math.sqrt(11),
                math.sqrt(13),
                math.sqrt(17),
                math.sqrt(19),
            ],
        ],
        dtype=float,
    )
    frame: list[np.ndarray] = []
    for candidate in candidates:
        vector = candidate.copy()
        for axis in frame:
            vector -= (vector @ axis) * axis
        frame.append(vector / np.linalg.norm(vector))
    projected = points @ np.asarray(frame).T
    return projected / np.abs(projected).max()


def style_axis(axis: plt.Axes) -> None:
    axis.set_facecolor(BACKGROUND)
    axis.tick_params(colors="#7f8a85", labelsize=7, pad=-1)
    for coordinate_axis in (axis.xaxis, axis.yaxis, axis.zaxis):
        coordinate_axis.pane.set_facecolor((10 / 255, 13 / 255, 13 / 255, 1))
        coordinate_axis.pane.set_edgecolor(GRID)
        coordinate_axis._axinfo["grid"]["color"] = (*matplotlib.colors.to_rgb(GRID), 0.55)
    axis.set_xlabel("projection α", color="#a5afa9", labelpad=-2)
    axis.set_ylabel("projection β", color="#a5afa9", labelpad=-2)
    axis.set_zlabel("projection γ", color="#a5afa9", labelpad=-2)
    axis.set_box_aspect((1, 1, 1))


def render_atlas(
    selected: np.ndarray,
    edges: list[tuple[int, int]],
    internal_triality: list[int | None],
) -> None:
    projected = golden_projection(selected)
    figure = plt.figure(figsize=(10.5, 6.2), facecolor=BACKGROUND)
    axis = figure.add_subplot(111, projection="3d")
    style_axis(axis)

    segments = [(projected[left], projected[right]) for left, right in edges]
    axis.add_collection3d(
        Line3DCollection(segments, colors="#b8aa88", linewidths=0.34, alpha=0.15)
    )

    for lane in (0, 1, 2):
        indices = [index for index, value in enumerate(internal_triality) if value == lane]
        axis.scatter(
            projected[indices, 0],
            projected[indices, 1],
            projected[indices, 2],
            s=25,
            c=FIBRE_COLOURS[lane],
            edgecolors=BACKGROUND,
            linewidths=0.35,
            depthshade=False,
            label=f"internal q={lane}",
        )
    axis.scatter(
        projected[:2, 0],
        projected[:2, 1],
        projected[:2, 2],
        s=45,
        marker="s",
        c=BONE,
        edgecolors=BACKGROUND,
        linewidths=0.55,
        depthshade=False,
        label="triality-fixed",
    )

    axis.view_init(elev=23, azim=-56)
    axis.set_xlim(-1.08, 1.08)
    axis.set_ylim(-1.08, 1.08)
    axis.set_zlim(-1.08, 1.08)
    axis.set_title(
        "ETQ-101 selected-root graph · golden orthonormal 8D → 3D receiver",
        color="#eee6d2",
        fontsize=13,
        loc="left",
        pad=14,
    )
    figure.text(
        0.025,
        0.022,
        "101 selected labels  •  1,687 exact adjacency edges  •  receiver projection only",
        color="#89958e",
        fontsize=8,
    )
    legend = axis.legend(
        loc="upper right",
        frameon=True,
        facecolor="#111716",
        edgecolor=GRID,
        labelcolor="#bac3bd",
        fontsize=8,
    )
    legend.get_frame().set_alpha(0.92)
    figure.subplots_adjust(left=0, right=1, top=0.94, bottom=0.075)
    output_path = ASSETS / "etq-matplotlib-3d.svg"
    figure.savefig(
        output_path,
        facecolor=figure.get_facecolor(),
        metadata={
            "Creator": "ETQ Visual Lab / Matplotlib",
            "Description": "SPDX-License-Identifier: MPL-2.0",
            "Date": None,
        },
    )
    plt.close(figure)
    clean_svg(output_path)


def render_spirograph(degrees: np.ndarray) -> None:
    potential = (101 * degrees - 3374) / 2181

    def interpolate(position: float) -> float:
        wrapped = position % 101
        left = math.floor(wrapped)
        fraction = wrapped - left
        return potential[left] * (1 - fraction) + potential[(left + 1) % 101] * fraction

    def point(position: float) -> tuple[float, float]:
        base_angle = -math.pi / 2 + TAU * position / 101
        base_radius = 1 + 0.19 * interpolate(position)
        fibre_angle = -math.pi / 2 + TAU * position / 3
        return (
            base_radius * math.cos(base_angle) + 0.47 * math.cos(fibre_angle),
            base_radius * math.sin(base_angle) + 0.47 * math.sin(fibre_angle),
        )

    segments: list[list[tuple[float, float]]] = []
    colours: list[str] = []
    for event in range(303):
        segments.append([point(event + sample / 8) for sample in range(9)])
        colours.append(FIBRE_COLOURS[event % 3])

    figure, axis = plt.subplots(figsize=(10.5, 6.2), facecolor=BACKGROUND)
    axis.set_facecolor(BACKGROUND)
    axis.add_collection(
        LineCollection(
            segments,
            colors=colours,
            linewidths=0.74,
            alpha=0.84,
            capstyle="round",
            joinstyle="round",
        )
    )
    event_points = np.asarray([point(event) for event in range(303)])
    axis.scatter(
        event_points[:, 0],
        event_points[:, 1],
        s=4,
        c=[FIBRE_COLOURS[event % 3] for event in range(303)],
        alpha=0.68,
        linewidths=0,
    )

    base_points = np.asarray(
        [
            (
                (1 + 0.19 * potential[site]) * math.cos(-math.pi / 2 + TAU * site / 101),
                (1 + 0.19 * potential[site]) * math.sin(-math.pi / 2 + TAU * site / 101),
            )
            for site in range(101)
        ]
    )
    axis.plot(
        np.r_[base_points[:, 0], base_points[0, 0]],
        np.r_[base_points[:, 1], base_points[0, 1]],
        color=GRID,
        linewidth=0.8,
        alpha=0.75,
        linestyle=(0, (2, 4)),
    )
    axis.scatter(
        base_points[:, 0],
        base_points[:, 1],
        s=4,
        c="#7f8a85",
        alpha=0.72,
        linewidths=0,
    )

    axis.set_aspect("equal")
    axis.set_xlim(-1.62, 1.62)
    axis.set_ylim(-1.52, 1.58)
    axis.axis("off")
    axis.set_title(
        "ETQ-303 Chinese-remainder spirograph",
        color="#eee6d2",
        fontsize=15,
        loc="left",
        pad=13,
    )
    figure.text(
        0.025,
        0.022,
        "n ↦ (n mod 101, n mod 3)  •  303 distinct state pairs  •  exact closure at step 303",
        color="#89958e",
        fontsize=8,
    )
    for index, label in enumerate(("fibre 0 · −i", "fibre 1 · −1", "fibre 2 · −i")):
        figure.text(
            0.70 + index * 0.095,
            0.022,
            label,
            color=FIBRE_COLOURS[index],
            fontsize=7,
            ha="left",
        )
    figure.subplots_adjust(left=0.015, right=0.985, top=0.91, bottom=0.075)
    output_path = ASSETS / "etq-303-spirograph.svg"
    figure.savefig(
        output_path,
        facecolor=figure.get_facecolor(),
        metadata={
            "Creator": "ETQ Visual Lab / Matplotlib",
            "Description": "SPDX-License-Identifier: MPL-2.0",
            "Date": None,
        },
    )
    plt.close(figure)
    clean_svg(output_path)


def main() -> None:
    ASSETS.mkdir(exist_ok=True)
    selected, edges, degrees, internal_triality = selected_model()
    render_atlas(selected, edges, internal_triality)
    render_spirograph(degrees)
    print("Rendered assets/etq-matplotlib-3d.svg")
    print("Rendered assets/etq-303-spirograph.svg")


if __name__ == "__main__":
    main()
