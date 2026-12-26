import { assert, describe, it } from "../testing/harness.ts";
import { mix, reportOf } from "./listen.ts";
import { bookProblems, makeSounds, moduleOf, tableOf } from "./soundbook.ts";
import type { MadeSound, Recipe } from "./soundbook.ts";
import { decodeWav, encodeWav, loudnessOf, measure, toDb } from "./wav.ts";
import { body, burst, dull, hall, noise, notes, RATE, ring, sin, slide, step, strike, swell, thin, tone, voice } from "./wave.ts";
import type { Wave } from "./wave.ts";

const play = (wave: Wave, seconds = 0.5): Float64Array => Float64Array.from({ length: seconds * RATE }, (_, i) => wave(i / RATE, i));
/** How strong a pitch is in some values: 1 for a pure tone of it. */
function strong(values: Float64Array, pitch: number): number {
  let a = 0, b = 0;
  values.forEach((value, i) => { a += value * Math.cos((2 * Math.PI * pitch * i) / RATE); b += value * Math.sin((2 * Math.PI * pitch * i) / RATE); });
  return (2 * Math.hypot(a, b)) / values.length;
}
const near = (value: number, wanted: number, by: number) => assert.ok(Math.abs(value - wanted) <= by, `${value} is not ${wanted}`);
const make = (recipe: Partial<Recipe>): MadeSound[] => makeSounds({ id: "test", sounds: { hit: { seconds: 0.4, make: () => (t) => strike(t, 0.05) * sin(800, t), ...recipe } } });

describe("blocks of a sound", () => {
  it("a tone has its pitch, also one that changes on the way", () => {
    near(strong(play(tone(440)), 440), 1, 0.01);
    const up = play(tone(slide([[0.1, 300], [0.3, 1200]])));
    near(strong(up.subarray(0, 0.1 * RATE), 300), 1, 0.05);
    near(strong(up.subarray(0.3 * RATE), 1200), 1, 0.05);
  });

  it("a square has the odd multiples, and none that are too high to hear", () => {
    const square = play(tone(1000, "square"));
    near(strong(square, 3000), 1 / 3, 0.01);
    near(strong(square, 2000), 0, 0.01);
    // 30000 cannot be in a file, and would come back as 2000
    near(strong(play(tone(5000, "saw")), 2000), 0, 0.01);
  });

  it("filters take away what their names say", () => {
    const through = (filter: (x: number) => number, pitch: number) => strong(play((t) => filter(sin(pitch, t))).subarray(RATE / 10), pitch);
    assert.ok(through(dull(500), 4000) < 0.2 && through(dull(500), 50) > 0.9, "dull");
    assert.ok(through(thin(500), 50) < 0.2 && through(thin(500), 6000) > 0.7, "thin");
    assert.ok(through(ring(1000, 100), 1000) > 5 * through(ring(1000, 100), 3000), "ring");
  });

  it("strike, swell and body are silent before and after", () => {
    assert.equal(strike(-0.1, 0.1), 0);
    near(strike(0.103, 0.1), 0.357, 0.01);
    assert.equal(swell(0.6, 0.1, 0.5, 0.1), 0);
    assert.equal(swell(0.2, 0.1, 0.5, 0.1), 1);
    assert.equal(body("metal", 500, 0.2)(-0.01), 0);
    assert.ok(Math.abs(body("wood", 200, 0.02)(0.4)) < 1e-6);
  });

  it("a thing that is hit has its lowest tone, and high ones die first", () => {
    const plate = play(body("wood", 200, 0.05)), early = plate.subarray(0, 0.05 * RATE), late = plate.subarray(0.1 * RATE, 0.15 * RATE);
    assert.ok(strong(early, 200) > 3 * strong(early, 130));
    assert.ok(measure(late).bright < measure(early).bright / 2);
    // Hit at another spot, other tones are strong
    assert.notDeepEqual(play(body("wood", 200, 0.05, 2)), plate);
  });

  it("a burst keeps to its pitches, and a boot lands twice with nothing shrill", () => {
    const blow = play(burst(300, 600, 0.05, 1)), high = play(burst(3000, 6000, 0.05, 1));
    assert.ok(measure(high).bright > 3 * measure(blow).bright);
    for (const version of [1, 2, 3, 4]) {
      const boot = play(step(version), 0.35), loud = loudnessOf(boot, 0.01);
      assert.ok(measure(boot).bright < 1200, `version ${version} is too bright`);
      // Louder again where the ball of the foot lands
      assert.ok(Math.max(...loud.slice(9, 13)) > 1.3 * Math.min(...loud.slice(6, 10)), `version ${version} has one blow`);
    }
  });

  it("the same seed gives the same hiss, and hall and voice stay finite", () => {
    const hiss = (seed: number) => { const air = noise(seed); return Array.from({ length: 5 }, air); };
    assert.deepEqual(hiss(3), hiss(3));
    assert.notDeepEqual(hiss(3), hiss(4));
    const air = noise(1), said = voice(() => 120, () => [600, 1200, 2500], () => 1, 0.05, 1);
    for (const values of [play(hall(() => air())), play(said), play(notes([[0, 440, 0.1], [0.1, 660, 0.1]]))]) {
      assert.ok(values.every(Number.isFinite) && values.some((value) => value !== 0));
    }
  });
});

describe("a recipe", () => {
  it("becomes a file as loud as it says, with silence at both ends", () => {
    const [{ file, bytes, facts, advice }] = make({ loud: 0.6 });
    const { rate, values } = decodeWav(bytes)!;
    assert.equal(file, "hit.wav");
    assert.equal(rate, RATE);
    near(Math.max(...values.map(Math.abs)), 0.6, 0.001);
    assert.equal(values[0], 0);
    assert.equal(values.at(-1), 0);
    assert.equal(facts.seconds, 0.4);
    near(facts.bright, 800, 20);
    assert.deepEqual(advice, []);
  });

  it("with versions becomes several files that differ", () => {
    const made = make({ versions: 3, make: (version) => (t) => strike(t, 0.05) * sin(700 + version * 20, t) });
    assert.deepEqual(made.map(({ file }) => file), ["hit-1.wav", "hit-2.wav", "hit-3.wav"]);
    assert.notDeepEqual(made[0].bytes, made[1].bytes);
    assert.deepEqual(make({ versions: 3, make: (version) => (t) => strike(t, 0.05) * sin(700 + version * 20, t) }), made);
  });

  it("makes its versions equally loud, although one has a higher peak", () => {
    const made = make({ versions: 2, make: (version) => (t) => strike(t, 0.05) * sin(800, t) + (version === 2 ? 3 * strike(t, 0.0005, 0.0001) : 0) });
    near(made[0].facts.loud, made[1].facts.loud, 0.11);
  });

  it("that loops has no step from its end to its beginning, and no gap", () => {
    const [{ bytes, advice }] = make({ seconds: 1, loop: true, make: () => { const air = noise(1), soft = dull(400); return () => soft(air()); } });
    const values = decodeWav(bytes)!.values, steps = values.slice(1).map((value, i) => Math.abs(value - values[i]));
    assert.ok(Math.abs(values[0] - values.at(-1)!) <= Math.max(...steps));
    const parts = loudnessOf(values);
    assert.ok(Math.min(...parts) > Math.max(...parts) / 3, `${parts}`);
    assert.deepEqual(advice, []);
  });

  const advised: [string, Partial<Recipe>, RegExp][] = [
    ["is cut off", { make: () => (t) => sin(800, t) }, /it is cut off: 0 dB below/],
    ["is longer than it is heard", { seconds: 2 }, /nothing is heard after 0\.\d+ s\. `seconds: 0\.\d+` is enough/],
    ["begins late", { make: () => (t) => strike(t - 0.1, 0.03) * sin(800, t) }, /it begins 1\d\d ms late/],
    ["is too deep for a phone", { make: () => (t) => strike(t, 0.05) * sin(60, t) }, /a phone plays almost nothing/],
  ];
  for (const [what, recipe, says] of advised) it(`that ${what} is made, and the script says so`, () => {
    const made = make(recipe);
    assert.equal(made[0].advice.length, 1, made[0].advice.join());
    assert.match(made[0].advice[0], says);
    assert.match(tableOf(made), /Look at:\n {2}hit\.wav: /);
  });

  it("that is much louder than the others is named", () => {
    const quiet: Recipe = { seconds: 0.4, loud: 0.1, make: () => (t) => strike(t, 0.05) * sin(800, t) };
    const made = makeSounds({ id: "test", sounds: { a: quiet, b: quiet, c: { ...quiet, loud: 0.9 } } });
    assert.deepEqual(made.map(({ advice }) => advice.length), [0, 0, 1]);
    assert.match(made[2].advice[0], /it is 19 dB louder than the others usually are/);
  });

  it("without a sound in it is an error that names it", () => {
    assert.throws(() => make({ make: () => () => 0 }), /sounds\.hit: it is silent/);
    assert.throws(() => make({ versions: 2, make: (version) => (t) => (version === 2 && t > 0.1 ? NaN : sin(800, t)) }), /sounds\.hit \(version 2\): make\(\) gave NaN at 0\.100 s/);
  });

  it("with a wrong name or number is refused before anything is made", () => {
    const sound: Recipe = { seconds: 0.4, make: () => () => 1 };
    const problems = (sounds: Record<string, Recipe>, id = "test") => bookProblems({ id, sounds }).join("\n");
    assert.match(problems({}), /sounds has no sound/);
    assert.match(problems({ a: sound }, "My Forge"), /The id "My Forge" must be lower case/);
    assert.match(problems({ Hit: sound }), /sounds\.Hit: a name must be lower case/);
    assert.match(problems({ a: { ...sound, seconds: 0 } }), /sounds\.a\.seconds must be from 0\.02 to 30, not 0/);
    assert.match(problems({ a: { ...sound, loud: 2 } }), /sounds\.a\.loud must be above 0 and at most 0\.95, not 2/);
    assert.match(problems({ a: { ...sound, versions: 1.5 } }), /sounds\.a\.versions must be a whole number/);
    assert.match(problems({ a: { ...sound, versions: 2 }, "a-1": sound }), /sounds\.a-1 and sounds\.a would both be a-1\.wav/);
  });

  it("gets an entry in the module that loadSounds() takes", () => {
    const book = { id: "old-forge", sounds: {} };
    const text = moduleOf(book, [...make({ versions: 2 }), ...makeSounds({ id: "test", sounds: { bell: { seconds: 1, make: () => body("metal", 700, 0.15) } } })], "forge.ts");
    assert.match(text, /export const oldForge = \{/);
    assert.match(text, /"hit": \{ files: \["hit-1\.wav", "hit-2\.wav"\], seconds: 0\.4, loud: -\d+\.\d \},/);
    assert.match(text, /"bell": \{ files: \["bell\.wav"\], seconds: 1,/);
  });
});

describe("a WAV file", () => {
  it("is read back, also with two channels, another rate and a chunk that nobody knows", () => {
    const one = Float64Array.from([0, 0.5, -0.5]), stereo = encodeWav([one, one.map(() => 0)]);
    assert.deepEqual([...decodeWav(encodeWav([one]))!.values].map((value) => Math.round(value * 100) / 100), [0, 0.5, -0.5]);
    assert.deepEqual([...decodeWav(stereo)!.values].map((value) => Math.round(value * 100) / 100), [0, 0.25, -0.25]);
    const mono = encodeWav([one]), extra = Uint8Array.from([...mono.subarray(0, 36), 76, 73, 83, 84, 3, 0, 0, 0, 1, 2, 3, 0, ...mono.subarray(36)]);
    new DataView(extra.buffer).setUint32(24, 44100, true);
    const read = decodeWav(extra)!;
    assert.deepEqual([read.rate, read.values.length], [44100, 3]);
    assert.equal(decodeWav(new Uint8Array(60).fill(79)), null);
  });

  it("is measured as an ear would", () => {
    const tones = play(tone(1000)), low = play(tone(60));
    near(measure(tones).loud, -3, 0.1);
    assert.ok(measure(low).phone < measure(low).loud - 30);
    near(toDb(0.5), -6, 0.1);
    assert.equal(loudnessOf(tones).length, 10);
  });
});

describe("listening to a game", () => {
  const files: Record<string, Uint8Array> = { "tone.wav": encodeWav([play(tone(500), 0.5).map((value) => value * 0.5)]), "song.ogg": new Uint8Array(100) };
  const names = ["", "tone.wav", "song.ogg"];
  const start = { type: "play", sound: 1, instance: 1, volume: 1, loop: false, bus: "sfx", pan: 0, pitch: 1, lowPassFreq: 0, echo: 0, echoDelay: 0, delay: 0 } as const;
  type Frames = Parameters<typeof mix>[1];
  const listen = (frame: Frames, count = 60) => mix(count, frame, (id) => names[id], (path) => files[path]);
  const at = (values: Float64Array, from: number, to: number) => values.slice(from * RATE, to * RATE);
  const loud = (values: Float64Array) => Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / values.length);

  it("puts each sound where it starts, on its side and as loud as its bus", () => {
    const { channels: [left, right] } = listen((i) => ({ audio: i === 0 ? [{ type: "busVolume", bus: "sfx", volume: 0.5 }] : i === 30 ? [{ ...start, pan: 1 }] : [] }));
    assert.equal(loud(at(right, 0, 0.5)), 0);
    near(loud(at(right, 0.5, 1)), 0.5 * 0.5 * Math.SQRT1_2, 0.002);
    assert.ok(loud(left) < 1e-9);
    assert.equal(loud(at(right, 1.01, 1.5)), 0);
  });

  it("follows pitch, delay, echo, loops, and what changes on the way", () => {
    const heard = (command: object, later: object[] = []) => listen((i) => ({ audio: (i === 0 ? [{ ...start, ...command }] : i === 6 ? later : []) as never })).channels[0];
    near(strong(at(heard({ pitch: 2 }), 0, 0.25), 1000), 0.5 * Math.SQRT1_2, 0.01);
    assert.equal(loud(at(heard({ delay: 200 }), 0, 0.2)), 0);
    const echo = heard({ echo: 0.5, echoDelay: 1000 });
    near(loud(at(echo, 1, 1.5)), loud(at(echo, 0, 0.5)) / 2, 0.002);
    assert.ok(loud(at(heard({ loop: true }), 1, 1.5)) > 0.2);
    assert.equal(loud(at(heard({ loop: true }, [{ type: "stop", instance: 1 }]), 0.11, 1)), 0);
    assert.equal(loud(at(heard({ loop: true }, [{ type: "instanceVolume", instance: 1, volume: 0 }]), 0.11, 1)), 0);
    assert.ok(loud(at(heard({ lowPassFreq: 100 }), 0.1, 0.4)) < loud(at(heard({}), 0.1, 0.4)) / 3);
  });

  it("says what was played, what is too loud, and what it cannot read", () => {
    const text = reportOf(listen((i) => ({ audio: i === 0 ? [1, 2, 3, 4].flatMap((n) => [{ ...start, instance: n }, { ...start, sound: 2, instance: n + 4 }]) : [] })));
    assert.match(text, /^8 sounds\. The loudest moment is at 0\.\d s/);
    assert.match(text, /\d+ values are cut off, which rattles/);
    assert.match(text, /tone\.wav +4/);
    assert.match(text, /song\.ogg +4 *not in the file/);
    assert.match(text, /Only WAV files with 16 bits are mixed/);
  });
});
