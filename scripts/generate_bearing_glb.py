#!/usr/bin/env python3
"""Generate a detailed, multi-part CC0 glTF 2.0 (.glb) industrial motor-pump & cutaway bearing assembly."""
from __future__ import annotations

import json
import struct
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT_PATH = ROOT / "web" / "public" / "models" / "motor_pump_bearing.glb"


def _make_cylinder(
    radius_top: float,
    radius_bottom: float,
    height: float,
    radial_segments: int = 32,
    axis: str = "x",
    center: tuple[float, float, float] = (0.0, 0.0, 0.0),
    theta_start: float = 0.0,
    theta_length: float = 2 * np.pi,
    open_ended: bool = False,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    angles = np.linspace(theta_start, theta_start + theta_length, radial_segments + 1)
    cos_a = np.cos(angles)
    sin_a = np.sin(angles)
    half_h = height / 2.0
    verts, norms, indices = [], [], []
    slope = (radius_bottom - radius_top) / max(height, 1e-6)
    for i in range(radial_segments + 1):
        ca, sa = float(cos_a[i]), float(sin_a[i])
        nx, ny, nz = slope, ca, sa
        n_len = float(np.sqrt(nx * nx + ny * ny + nz * nz)) or 1.0
        nx, ny, nz = nx / n_len, ny / n_len, nz / n_len
        verts.append([half_h, radius_top * ca, radius_top * sa])
        norms.append([nx, ny, nz])
        verts.append([-half_h, radius_bottom * ca, radius_bottom * sa])
        norms.append([nx, ny, nz])
    for i in range(radial_segments):
        a = 2 * i
        indices.extend([a, a + 1, a + 2, a + 2, a + 1, a + 3])

    if not open_ended and theta_length >= 2 * np.pi - 1e-3:
        top_c = len(verts)
        verts.append([half_h, 0.0, 0.0])
        norms.append([1.0, 0.0, 0.0])
        rs = len(verts)
        for i in range(radial_segments + 1):
            verts.append([half_h, radius_top * float(cos_a[i]), radius_top * float(sin_a[i])])
            norms.append([1.0, 0.0, 0.0])
        for i in range(radial_segments):
            indices.extend([top_c, rs + i + 1, rs + i])

        bot_c = len(verts)
        verts.append([-half_h, 0.0, 0.0])
        norms.append([-1.0, 0.0, 0.0])
        rs = len(verts)
        for i in range(radial_segments + 1):
            verts.append([-half_h, radius_bottom * float(cos_a[i]), radius_bottom * float(sin_a[i])])
            norms.append([-1.0, 0.0, 0.0])
        for i in range(radial_segments):
            indices.extend([bot_c, rs + i, rs + i + 1])

    v = np.asarray(verts, dtype=np.float32)
    n = np.asarray(norms, dtype=np.float32)
    if axis == "y":
        v, n = v[:, [1, 0, 2]], n[:, [1, 0, 2]]
    elif axis == "z":
        v, n = v[:, [1, 2, 0]], n[:, [1, 2, 0]]
    v += np.asarray(center, dtype=np.float32)
    return v, n, np.asarray(indices, dtype=np.uint32)


def _make_box(sx: float, sy: float, sz: float, center: tuple[float, float, float] = (0.0, 0.0, 0.0)) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    hx, hy, hz = sx / 2.0, sy / 2.0, sz / 2.0
    faces = [
        ((1, 0, 0), [(hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz), (hx, -hy, hz)]),
        ((-1, 0, 0), [(-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz), (-hx, -hy, -hz)]),
        ((0, 1, 0), [(-hx, hy, hz), (hx, hy, hz), (hx, hy, -hz), (-hx, hy, -hz)]),
        ((0, -1, 0), [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz), (-hx, -hy, hz)]),
        ((0, 0, 1), [(-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)]),
        ((0, 0, -1), [(hx, -hy, -hz), (-hx, -hy, -hz), (-hx, hy, -hz), (hx, hy, -hz)]),
    ]
    verts, norms, idx = [], [], []
    for norm, corners in faces:
        base = len(verts)
        for c in corners:
            verts.append([c[0] + center[0], c[1] + center[1], c[2] + center[2]])
            norms.append(list(norm))
        idx.extend([base, base + 1, base + 2, base, base + 2, base + 3])
    return np.asarray(verts, dtype=np.float32), np.asarray(norms, dtype=np.float32), np.asarray(idx, dtype=np.uint32)


def _make_annular_ring(
    inner_r: float,
    outer_r: float,
    width: float,
    segments: int = 48,
    theta_start: float = 0.0,
    theta_length: float = 2 * np.pi,
    center: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    hw = width / 2.0
    angles = np.linspace(theta_start, theta_start + theta_length, segments + 1)
    verts, norms, idx = [], [], []

    def add_quad(p0, p1, p2, p3, nrm):
        base = len(verts)
        verts.extend([p0, p1, p2, p3])
        norms.extend([nrm, nrm, nrm, nrm])
        idx.extend([base, base + 1, base + 2, base, base + 2, base + 3])

    for i in range(segments):
        c0, s0 = float(np.cos(angles[i])), float(np.sin(angles[i]))
        c1, s1 = float(np.cos(angles[i + 1])), float(np.sin(angles[i + 1]))
        cm, sm = float(np.cos(0.5 * (angles[i] + angles[i + 1]))), float(np.sin(0.5 * (angles[i] + angles[i + 1])))
        add_quad((hw, outer_r * c0, outer_r * s0), (-hw, outer_r * c0, outer_r * s0), (-hw, outer_r * c1, outer_r * s1), (hw, outer_r * c1, outer_r * s1), (0.0, cm, sm))
        add_quad((-hw, inner_r * c0, inner_r * s0), (hw, inner_r * c0, inner_r * s0), (hw, inner_r * c1, inner_r * s1), (-hw, inner_r * c1, inner_r * s1), (0.0, -cm, -sm))
        add_quad((hw, inner_r * c0, inner_r * s0), (hw, outer_r * c0, outer_r * s0), (hw, outer_r * c1, outer_r * s1), (hw, inner_r * c1, inner_r * s1), (1.0, 0.0, 0.0))
        add_quad((-hw, outer_r * c0, outer_r * s0), (-hw, inner_r * c0, inner_r * s0), (-hw, inner_r * c1, inner_r * s1), (-hw, outer_r * c1, outer_r * s1), (-1.0, 0.0, 0.0))

    if theta_length < 2 * np.pi - 1e-3:
        for a, sign in ((angles[0], -1.0), (angles[-1], 1.0)):
            ca, sa = float(np.cos(a)), float(np.sin(a))
            nrm = (0.0, -sa * sign, ca * sign)
            add_quad((-hw, inner_r * ca, inner_r * sa), (hw, inner_r * ca, inner_r * sa), (hw, outer_r * ca, outer_r * sa), (-hw, outer_r * ca, outer_r * sa), nrm)

    v = np.asarray(verts, dtype=np.float32) + np.asarray(center, dtype=np.float32)
    return v, np.asarray(norms, dtype=np.float32), np.asarray(idx, dtype=np.uint32)


def _make_sphere(radius: float, lat: int = 16, lon: int = 24, center: tuple[float, float, float] = (0.0, 0.0, 0.0)) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    verts, norms, idx = [], [], []
    for i in range(lat + 1):
        theta = np.pi * i / lat
        st, ct = float(np.sin(theta)), float(np.cos(theta))
        for j in range(lon + 1):
            phi = 2 * np.pi * j / lon
            sp, cp = float(np.sin(phi)), float(np.cos(phi))
            nx, ny, nz = cp * st, ct, sp * st
            verts.append([radius * nx + center[0], radius * ny + center[1], radius * nz + center[2]])
            norms.append([nx, ny, nz])
    stride = lon + 1
    for i in range(lat):
        for j in range(lon):
            a = i * stride + j
            b = a + stride
            idx.extend([a, b, a + 1, a + 1, b, b + 1])
    return np.asarray(verts, dtype=np.float32), np.asarray(norms, dtype=np.float32), np.asarray(idx, dtype=np.uint32)


def _merge(parts: list[tuple[np.ndarray, np.ndarray, np.ndarray]]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    all_v, all_n, all_i = [], [], []
    offset = 0
    for v, n, i in parts:
        all_v.append(v)
        all_n.append(n)
        all_i.append(i + offset)
        offset += len(v)
    return np.vstack(all_v), np.vstack(all_n), np.concatenate(all_i)


def build_glb() -> bytes:
    materials = [
        {"name": "MotorCastIron", "pbrMetallicRoughness": {"baseColorFactor": [0.19, 0.25, 0.29, 1.0], "metallicFactor": 0.68, "roughnessFactor": 0.42}},
        {"name": "SkidSteel", "pbrMetallicRoughness": {"baseColorFactor": [0.11, 0.14, 0.16, 1.0], "metallicFactor": 0.52, "roughnessFactor": 0.56}},
        {"name": "MachinedSteel", "pbrMetallicRoughness": {"baseColorFactor": [0.78, 0.82, 0.85, 1.0], "metallicFactor": 0.94, "roughnessFactor": 0.16}},
        {"name": "BearingChrome", "pbrMetallicRoughness": {"baseColorFactor": [0.88, 0.91, 0.93, 1.0], "metallicFactor": 0.97, "roughnessFactor": 0.10}},
        {"name": "BrassCage", "pbrMetallicRoughness": {"baseColorFactor": [0.78, 0.61, 0.26, 1.0], "metallicFactor": 0.88, "roughnessFactor": 0.26}},
        {"name": "PumpTeal", "pbrMetallicRoughness": {"baseColorFactor": [0.08, 0.39, 0.41, 1.0], "metallicFactor": 0.58, "roughnessFactor": 0.34}},
        {"name": "ElastomerRed", "pbrMetallicRoughness": {"baseColorFactor": [0.68, 0.22, 0.18, 1.0], "metallicFactor": 0.10, "roughnessFactor": 0.68}},
        {"name": "BronzeImpeller", "pbrMetallicRoughness": {"baseColorFactor": [0.72, 0.52, 0.24, 1.0], "metallicFactor": 0.90, "roughnessFactor": 0.22}},
    ]

    # Heavy structural steel skid baseplate with channels and anchor bolts
    baseplate_parts = [
        _make_box(4.85, 0.12, 1.65, (-0.30, -0.96, 0.0)),
        _make_box(4.85, 0.08, 0.14, (-0.30, -0.86, 0.75)),
        _make_box(4.85, 0.08, 0.14, (-0.30, -0.86, -0.75)),
        _make_box(0.95, 0.26, 1.18, (-1.75, -0.77, 0.0)),
        _make_box(0.68, 0.26, 1.12, (0.0, -0.77, 0.0)),
        _make_box(0.86, 0.26, 1.10, (1.22, -0.77, 0.0)),
    ]
    for bx in (-2.48, -0.95, 0.55, 1.88):
        for bz in (-0.68, 0.68):
            baseplate_parts.append(_make_cylinder(0.055, 0.055, 0.10, 6, "y", (bx, -0.86, bz)))

    # Induction motor stator with 24 radial cooling fins, terminal box, lifting lug
    motor_parts = [
        _make_cylinder(0.62, 0.62, 1.28, 36, "x", (-1.75, 0.0, 0.0)),
        _make_cylinder(0.56, 0.62, 0.16, 32, "x", (-1.03, 0.0, 0.0)),
        _make_box(0.46, 0.32, 0.40, (-1.62, 0.74, 0.0)),
        _make_cylinder(0.09, 0.09, 0.16, 16, "z", (-1.62, 0.74, 0.24)),  # conduit gland
        _make_annular_ring(0.06, 0.12, 0.06, 20, center=(-1.88, 0.76, 0.0)),  # lifting eye
    ]
    for fin in range(24):
        ang = 2 * np.pi * fin / 24
        motor_parts.append(_make_box(1.18, 0.028, 0.11, (-1.75, 0.65 * float(np.cos(ang)), 0.65 * float(np.sin(ang)))))

    fan_cowl_parts = [
        _make_cylinder(0.48, 0.61, 0.30, 32, "x", (-2.54, 0.0, 0.0)),
        _make_cylinder(0.45, 0.45, 0.05, 24, "x", (-2.70, 0.0, 0.0)),
    ]

    # Split jaw coupling (motor hub, elastomer spider, pump hub)
    coupling_left_parts = [_make_cylinder(0.28, 0.28, 0.15, 28, "x", (-0.84, 0.0, 0.0))]
    coupling_spider_parts = [_make_cylinder(0.26, 0.26, 0.09, 12, "x", (-0.71, 0.0, 0.0))]
    coupling_right_parts = [_make_cylinder(0.28, 0.28, 0.15, 28, "x", (-0.58, 0.0, 0.0))]
    for b in range(6):
        ang = 2 * np.pi * b / 6
        coupling_left_parts.append(_make_cylinder(0.028, 0.028, 0.18, 8, "x", (-0.84, 0.21 * float(np.cos(ang)), 0.21 * float(np.sin(ang)))))
        coupling_right_parts.append(_make_cylinder(0.028, 0.028, 0.18, 8, "x", (-0.58, 0.21 * float(np.cos(ang)), 0.21 * float(np.sin(ang)))))

    # Pillow-block bearing housing (lower saddle + removable cutaway upper cap + bolts + seals)
    housing_back_parts = [
        _make_annular_ring(0.56, 0.72, 0.56, 40, theta_start=0.52 * np.pi, theta_length=1.28 * np.pi, center=(0.0, 0.0, 0.0)),
        _make_box(0.56, 0.22, 1.02, (0.0, -0.52, 0.0)),
    ]
    housing_front_parts = [
        _make_annular_ring(0.56, 0.72, 0.56, 32, theta_start=-0.20 * np.pi, theta_length=0.72 * np.pi, center=(0.0, 0.0, 0.0)),
        _make_cylinder(0.05, 0.05, 0.12, 12, "y", (0.0, 0.76, 0.0)),  # grease fitting
    ]
    housing_bolts_parts = []
    for bx in (-0.20, 0.20):
        for bz in (-0.58, 0.58):
            housing_bolts_parts.append(_make_cylinder(0.042, 0.042, 0.16, 6, "y", (bx, 0.22, bz)))

    seal_left = _make_annular_ring(0.17, 0.52, 0.07, 36, center=(-0.26, 0.0, 0.0))
    seal_right = _make_annular_ring(0.17, 0.52, 0.07, 36, center=(0.26, 0.0, 0.0))

    shaft = _make_cylinder(0.155, 0.155, 2.88, 28, "x", (0.20, 0.0, 0.0))
    outer_race = _make_annular_ring(0.47, 0.55, 0.36, 48, theta_start=0.35 * np.pi, theta_length=1.50 * np.pi, center=(0.0, 0.0, 0.0))
    inner_race = _make_annular_ring(0.16, 0.27, 0.36, 48, theta_start=0.0, theta_length=2.0 * np.pi, center=(0.0, 0.0, 0.0))

    # Detailed brass cage (two side rings + crossbars)
    cage_parts = [
        _make_annular_ring(0.34, 0.39, 0.05, 48, center=(-0.10, 0.0, 0.0)),
        _make_annular_ring(0.34, 0.39, 0.05, 48, center=(0.10, 0.0, 0.0)),
    ]
    for bar in range(10):
        ang = 2 * np.pi * (bar + 0.5) / 10
        cage_parts.append(_make_box(0.20, 0.04, 0.04, (0.0, 0.365 * float(np.cos(ang)), 0.365 * float(np.sin(ang)))))

    # Centrifugal pump volute + removable front suction cover + 6-vane bronze impeller
    pump_volute_parts = [
        _make_cylinder(0.70, 0.70, 0.44, 40, "x", (1.16, 0.0, 0.0)),
        _make_cylinder(0.23, 0.23, 0.58, 28, "y", (1.16, 0.88, 0.0)),  # discharge pipe
        _make_cylinder(0.33, 0.33, 0.10, 28, "y", (1.16, 1.18, 0.0)),  # discharge flange
    ]
    pump_cover_parts = [
        _make_cylinder(0.70, 0.70, 0.12, 40, "x", (1.44, 0.0, 0.0)),
        _make_cylinder(0.24, 0.24, 0.42, 28, "x", (1.68, 0.0, 0.0)),   # suction pipe
        _make_cylinder(0.34, 0.34, 0.10, 28, "x", (1.90, 0.0, 0.0)),   # suction flange
    ]
    impeller_parts = [
        _make_cylinder(0.46, 0.46, 0.06, 32, "x", (1.10, 0.0, 0.0)),   # back shroud
        _make_cylinder(0.20, 0.22, 0.22, 24, "x", (1.18, 0.0, 0.0)),   # hub
    ]
    for vane in range(6):
        ang = 2 * np.pi * vane / 6
        impeller_parts.append(_make_box(0.16, 0.34, 0.035, (1.17, 0.27 * float(np.cos(ang)), 0.27 * float(np.sin(ang)))))

    node_defs: list[tuple[str, tuple[np.ndarray, np.ndarray, np.ndarray], int]] = [
        ("baseplate", _merge(baseplate_parts), 1),
        ("motor_body", _merge(motor_parts), 0),
        ("fan_cowl", _merge(fan_cowl_parts), 0),
        ("coupling_left", _merge(coupling_left_parts), 2),
        ("coupling_spider", _merge(coupling_spider_parts), 6),
        ("coupling_right", _merge(coupling_right_parts), 2),
        ("housing_back", _merge(housing_back_parts), 0),
        ("housing_front", _merge(housing_front_parts), 0),
        ("housing_bolts", _merge(housing_bolts_parts), 2),
        ("seal_left", seal_left, 1),
        ("seal_right", seal_right, 1),
        ("shaft", shaft, 2),
        ("outer_race", outer_race, 3),
        ("inner_race", inner_race, 3),
        ("cage", _merge(cage_parts), 4),
        ("impeller", _merge(impeller_parts), 7),
        ("pump_volute", _merge(pump_volute_parts), 5),
        ("pump_cover", _merge(pump_cover_parts), 5),
    ]
    for r in range(10):
        node_defs.append((f"roller_{r}", _make_sphere(0.092, 16, 20, (0.0, 0.0, 0.0)), 3))

    bin_buf = bytearray()
    buffer_views, accessors, meshes, nodes = [], [], [], []

    def append_bytes(arr: np.ndarray, target: int) -> tuple[int, int]:
        raw = arr.tobytes()
        while len(bin_buf) % 4 != 0:
            bin_buf.append(0)
        offset = len(bin_buf)
        bin_buf.extend(raw)
        bv_idx = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(raw), "target": target})
        return bv_idx, len(arr)

    for name, (verts, norms, indices), mat_idx in node_defs:
        bv_pos, count_v = append_bytes(verts.astype(np.float32), 34962)
        acc_pos = len(accessors)
        accessors.append({
            "bufferView": bv_pos, "componentType": 5126, "count": count_v, "type": "VEC3",
            "min": verts.min(axis=0).tolist(), "max": verts.max(axis=0).tolist(),
        })
        bv_nrm, _ = append_bytes(norms.astype(np.float32), 34962)
        acc_nrm = len(accessors)
        accessors.append({"bufferView": bv_nrm, "componentType": 5126, "count": count_v, "type": "VEC3"})
        bv_idx, count_i = append_bytes(indices.astype(np.uint32), 34963)
        acc_idx = len(accessors)
        accessors.append({"bufferView": bv_idx, "componentType": 5125, "count": count_i, "type": "SCALAR"})

        mesh_idx = len(meshes)
        meshes.append({
            "name": name,
            "primitives": [{"attributes": {"POSITION": acc_pos, "NORMAL": acc_nrm}, "indices": acc_idx, "material": mat_idx}],
        })
        nodes.append({"name": name, "mesh": mesh_idx})

    while len(bin_buf) % 4 != 0:
        bin_buf.append(0)

    gltf = {
        "asset": {"version": "2.0", "generator": "Prognos CC0 CAD Geometry Generator v2"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes)))}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": materials,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_buf)}],
    }
    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_buf)
    return (
        struct.pack("<III", 0x46546C67, 2, total_len)
        + struct.pack("<II", len(json_bytes), 0x4E4F534A)
        + json_bytes
        + struct.pack("<II", len(bin_buf), 0x004E4942)
        + bytes(bin_buf)
    )


def main() -> None:
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    data = build_glb()
    OUT_PATH.write_bytes(data)
    print(f"Wrote {OUT_PATH} ({len(data)} bytes)")


if __name__ == "__main__":
    main()
