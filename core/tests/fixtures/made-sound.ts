// Sounds from numbers for core/tests/frame_ops.rs.
import { loadSound, playSound, uploadSound, onFrame } from "../../../runtime/rendering/index.ts";

const left = Float32Array.from([0, 0.5, -1]), right = Float32Array.from([1, 0, 0]);
const made = uploadSound("chime", [left, right], { rate: 8000 });
uploadSound("chime", left); // The same name is the same sound
const file = loadSound("chime");

onFrame(() => {
  playSound(made);
  playSound(file);
});
