# 3D Digital Twin Assets & Licences

| Asset | File | Source | Licence | Notes |
| --- | --- | --- | --- | --- |
| Motor-Pump & Cutaway Bearing Housing Assembly | `web/public/models/motor_pump_bearing.glb` | Authored for Prognos via `scripts/generate_bearing_glb.py` | CC0 1.0 Universal (Public Domain) | Multi-part glTF 2.0 binary (`baseplate`, `motor_body`, `pump_volute`, `coupling`, `housing_back`, `housing_front`, `shaft`, `outer_race`, `inner_race`, `cage`, `roller_0..9`) supporting live cutaway, exploded assembly, and physics-driven defect/pulse animations. |
| Studio HDRI Environment Lighting | Procedural `<Environment>` + `<Lightformer>` rig in `web/components/BearingTwin.tsx` | Authored via `@react-three/drei` | MIT (library) / CC0 (rig) | Offline-safe studio HDRI cube map generated locally in WebGL so metallic PBR reflections work without external CDN calls. |

## Replacing with an external CC0 / CC-BY GLB

No external scraped or non-commercial (e.g. CC BY-NC) assets are included. If you wish to swap in a specific CC0 or CC-BY motor-pump/bearing cutaway `.glb` with matching node names (`housing_front`, `outer_race`, `inner_race`, `cage`, `roller_0..9`), place it at `web/public/models/motor_pump_bearing.glb` and add its attribution row above.
