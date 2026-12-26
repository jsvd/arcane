/** Meshes: at rest and deformed, mirrored, lit, with a material, a shader and a depth, and as the area of a mask. */
import {
  addPointLight, createMaterial, createShaderFromSource, drawMesh, drawSprite, onFrame, setAmbientLight, setBackgroundColor, setCamera,
  uploadRgbaTexture, withMask,
} from "../../../runtime/rendering/index.ts";
import { rgb } from "../../../runtime/ui/index.ts";

const COLUMNS = 6;
/**
 * A strip of 96 by 48 with two rows of vertices, and an odd number of indices, which take a multiple of four bytes. No edge
 * of a pixel of the texture lies in the middle of one on the screen, because drivers would differ there.
 */
const strip = {
  positions: new Float32Array(Array.from({ length: (COLUMNS + 1) * 2 }, (_, i) => [(i >> 1) * 96 / COLUMNS, (i & 1) * 48]).flat()),
  uvs: new Float32Array(Array.from({ length: (COLUMNS + 1) * 2 }, (_, i) => [(i >> 1) / COLUMNS, i & 1]).flat()),
  indices: new Uint16Array([...Array.from({ length: COLUMNS }, (_, i) => [0, 1, 2, 2, 1, 3].map((n) => n + i * 2)).flat(), 0, 2, 13]),
};
const arrow = { positions: new Float32Array([0, 0, 64, 32, 0, 64]), uvs: new Float32Array([0, 0, 1, 0.5, 0, 1]), indices: new Uint16Array([0, 1, 2]) };
/** The strip as a wave. */
const wave = (phase: number) => strip.positions.map((value, i) => i % 2 ? value + 25 * Math.sin(phase + strip.positions[i - 1] / 25) : value);

const rainbow = new Float32Array(Array.from({ length: (COLUMNS + 1) * 2 }, (_, i) => [i % 3 === 0 ? 1 : 0.3, i % 3 === 1 ? 1 : 0.3, (i >> 1) / COLUMNS, i & 1 ? 0.5 : 1]).flat());

const checks = uploadRgbaTexture("checks", 8, 8, new Uint8Array(Array.from({ length: 64 }, (_, i) =>
  (i + (i >> 3)) % 2 ? [240, 200, 90, 255] : [90, 60, 160, i < 8 ? 100 : 255]).flat()));
const slope = { name: "slope", width: 1, height: 1, pixels: new Uint8Array([200, 160, 220, 255]) };
const tilted = createMaterial({ normal: slope, emissive: { name: "ember", width: 1, height: 1, pixels: new Uint8Array([60, 10, 0, 255]) } });
const flash = createShaderFromSource("flash", `
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  return vec4<f32>(in.tex_coords, 0.5, 1.0) * in.tint;
}`);

onFrame(() => {
  setBackgroundColor(rgb(30, 40, 40));
  setAmbientLight(0.4, 0.4, 0.5);
  setCamera(-30, -30, 1.5);
  addPointLight(150, 150, 200, 1, 0.9, 0.7, 0.9);

  const skin = { textureId: checks };
  drawMesh(strip, { ...skin, x: 0, y: 0 });
  drawMesh(strip, { ...skin, x: 120, y: 0, vertices: wave(0) });
  drawMesh(strip, { ...skin, x: 340, y: 0, vertices: wave(1), flipX: true, tint: { r: 1, g: 0.6, b: 0.6, a: 1 } });
  drawMesh(strip, { ...skin, x: 370, y: 40, scale: 0.8, rotation: -0.6, opacity: 0.6 });

  // One relief, seen from three sides
  drawMesh(strip, { ...skin, x: 0, y: 100, vertices: wave(0), materialId: tilted });
  drawMesh(strip, { ...skin, x: 220, y: 100, vertices: wave(0), materialId: tilted, flipX: true });
  drawMesh(strip, { ...skin, x: 260, y: 80, vertices: wave(2), materialId: tilted, rotation: 0.7 });
  drawMesh(strip, { ...skin, x: 380, y: 100, scale: 0.7, vertices: wave(2), shaderId: flash });

  // A color for each vertex, and only a part of the triangles
  drawMesh(strip, { ...skin, x: 480, y: 220, colors: rainbow, vertices: wave(1) });
  drawMesh(strip, { ...skin, x: 480, y: 280, colors: rainbow.subarray(0, 8 * 4), triangles: 6, materialId: tilted });
  drawMesh(strip, { ...skin, x: 540, y: 280, colors: rainbow, shaderId: flash, triangles: 4 });
  drawMesh(strip, { ...skin, x: 480, y: 160, scale: 0.8, vertices: wave(0).subarray(0, 6 * 2), triangles: 4, blendMode: "additive" });

  // Depth goes against the order of drawing, and mixes with sprites
  drawMesh(arrow, { ...skin, x: 0, y: 200, depth: 3 });
  drawSprite({ color: rgb(80, 200, 120), x: 20, y: 210, w: 60, h: 20, depth: 2 });
  drawMesh(strip, { ...skin, x: 0, y: 224, depth: 1, vertices: wave(3), materialId: tilted });
  drawMesh(arrow, { ...skin, x: 90, y: 200, depth: 4, blendMode: "additive" });

  withMask(() => drawMesh(strip, { ...skin, x: 200, y: 200, scale: 1.5, vertices: wave(0) }), () => {
    drawSprite({ color: rgb(230, 230, 240), x: 190, y: 150, w: 200, h: 150 });
    for (let i = 0; i < 5; i++) drawMesh(arrow, { ...skin, x: 200 + i * 35, y: 190 + i * 8 });
  });
  drawMesh(arrow, { ...skin, x: 40, y: 480, scale: 1.5, screenSpace: true });
});
