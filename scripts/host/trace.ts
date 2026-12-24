// Records a digest of every frame a host is given, so two hosts can be compared.
import type { FrameOutput, Host } from "./host.ts";

/** FNV-1a over the packed bytes, then over the JSON of the rest. */
export function digest(output: FrameOutput): string {
  let hash = 0x811c9dc5;
  const mix = (byte: number) => { hash = Math.imul(hash ^ byte, 0x01000193); };
  output.sprites.forEach(mix);
  output.geometry.forEach(mix);
  const { camera, ambient, background, lights, shaderParams } = output;
  const rest = JSON.stringify([camera, ambient, background, lights, [...shaderParams]]);
  for (let i = 0; i < rest.length; i++) mix(rest.charCodeAt(i));
  return `${output.sprites.length}:${output.geometry.length}:${(hash >>> 0).toString(16)}`;
}

export function traced(host: Host): Host {
  const digests: string[] = [];
  (globalThis as any).__report = () => digests;
  return {
    ...host,
    submitFrame(output) {
      digests.push(digest(output));
      host.submitFrame(output);
    },
  };
}
