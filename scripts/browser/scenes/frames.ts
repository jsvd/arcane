// Frames of a figure from a sheet of `arcane frames`, for scripts/check-browser.mjs. On the left as they are, and next to
// them the drawings that they were made from. Below: smaller, larger, mirrored, turned, upside down, and with a shader of
// the game that draws stripes over the whole figure, so a wrong place in one strip shows.
import { createShaderFromSource, drawSheetFrame, drawSprite, loadFrameSheet, loadTexture, setBackgroundColor, setShaderParam } from "../../../runtime/rendering/index.ts";
import { onFrame } from "../../../runtime/rendering/index.ts";

const dancer = loadFrameSheet("dancer-sheet/dancer.json");
const drawings = [0, 1, 2].map((i) => loadTexture(`dancer/step-${i}.png`));
const striped = createShaderFromSource("striped", `
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  let color = sheet_color(in.tex_coords);
  let place = in.world_position - shader_params.values[0].xy;
  let gold = to_linear(vec3<f32>(0.95, 0.7, 0.15));
  return vec4<f32>(mix(color.rgb, gold, smoothstep(-0.4, 0.4, sin((place.x + place.y) / 2.6))) * in.tint.rgb, color.a * in.tint.a);
}`);

setBackgroundColor({ r: 0.2, g: 0.3, b: 0.25 });
onFrame(() => {
  drawings.forEach((textureId, i) => {
    drawSheetFrame(dancer, "step", i, { x: 80 + i * 130, y: 236 });
    drawSprite({ textureId, x: 400 + i * 130, y: 20, w: 160, h: 220 });
  });
  drawSheetFrame(dancer, "step", 0, { x: 80, y: 420, scale: 0.5 });
  drawSheetFrame(dancer, "step", 0, { x: 180, y: 420, scale: 0.3 });
  drawSheetFrame(dancer, "step", 2, { x: 330, y: 580, scale: 1.4, flipX: true });
  drawSheetFrame(dancer, "step", 2, { x: 520, y: 480, rotation: 0.5, tint: { r: 1, g: 0.6, b: 0.6, a: 1 } });
  drawSheetFrame(dancer, "step", 1, { x: 700, y: 560, opacity: 0.5 });
  drawSheetFrame(dancer, "step", 0, { x: 80, y: 450, scale: 0.5, flipY: true });
  setShaderParam(striped, 0, 180, 570);
  drawSheetFrame(dancer, "step", 1, { x: 180, y: 570, scale: 0.6, shaderId: striped });
});
