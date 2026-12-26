/**
 * What is heard, by its numbers: every event that matters has a sound, none is broken or late, louder means more, near is
 * louder than far. How it sounds, only ears can say: `tools/listen.ts` writes a room into a file for them.
 */
import { museumCat } from "../assets/sounds/museum-cat.ts";
import { assert, describe, it, recordFrame } from "../../../runtime/testing/index.ts";
import { T } from "./config.ts";
import { hearAt } from "./ears.ts";
import type { Ears } from "./ears.ts";
import { playRun } from "./evidence.ts";
import { groundAt } from "./ground.ts";
import { LEVEL_IDS, levelOf, middleOf } from "./level.ts";
import { createMusic, moodOf, updateMusic } from "./music.ts";
import type { Mood } from "./music.ts";
import { robTheShelves } from "./pilot.ts";
import { playOn, withCat } from "./play.ts";
import { SOUND } from "./progress.ts";
import { createHearing, loadSounds, nameOfSound, setLoudness, soundsOf, uiSound } from "./sounds.ts";
import type { SoundName } from "./sounds.ts";
import { NOISES, startOf } from "./state.ts";
import type { Guard, State } from "./state.ts";
import { BAR, LENGTH, notesAt } from "./tune.ts";

loadSounds();
const heard = (draw: () => void) => recordFrame(draw).audio;
type Play = { name: SoundName; volume: number; pan: number; pitch: number; bus: string };
const played = (draw: () => void): Play[] => heard(draw).flatMap((command) => (command.type === "play" ? [{ ...command, name: nameOfSound(command.sound) }] : []));
const base = { tick: 1, cause: { type: "system", id: "cat" } } as const;
const EARS: Ears = { cat: middleOf([1, 8]), x0: -400, x1: 400 };
/** What a tick with these events sounds like. */
const soundsWith = (events: object[], state: State = startOf(), before = state, hearing = createHearing()): Play[] =>
  played(() => soundsOf(hearing, events.map((event) => ({ ...base, ...event })) as never, before, state, EARS));
const noise = (what: string, at = EARS.cat): Play[] => soundsWith([{ type: "noise", what, ...at, reach: 1 }]);
/** In dB, as it comes out. */
const loudOf = ({ name, volume }: Play): number => museumCat.sounds[name].loud + 20 * Math.log10(volume);
const guards = (state: State, change: Partial<Guard>): State => ({ ...state, guards: state.guards.map((guard) => ({ ...guard, ...change })) });

describe("the files", () => {
  const facts = Object.entries(SOUND_FACTS);
  it("are not cut off, do not click at their ends, and are no longer than they need to be", () => {
    for (const [name, { peak, end, middle, seconds }] of facts) {
      assert.ok(peak > 0.3 && peak < 0.95, `${name}: highest value ${peak}`);
      assert.ok(end < 0.01 && middle < 0.002, `${name}: ends at ${end}, its middle is ${middle}`);
      assert.ok(seconds <= (name === "hum" ? 3.5 : 2.5), `${name}: ${seconds} s`);
    }
  });
  it("answer a key at once", () => {
    for (const [name, { late }] of facts) if (!["purr", "snore", "fall"].includes(name)) assert.ok(late <= 20, `${name}: ${late} ms`);
  });
  it("can be heard on a phone, which plays nothing deep", () => {
    for (const [name, { phone }] of facts) assert.ok(phone > -34, `${name}: ${phone} dB`);
  });
});

describe("sounds", () => {
  it("are there for every noise that a guard can hear, each its own", () => {
    const names = NOISES.map((what) => { const list = noise(what); assert.equal(list.length, 1, what); return list[0].name; });
    assert.equal(new Set(names).size, NOISES.length);
  });

  it("are there for all else that happens in a room, once for each time", () => {
    const state = startOf("sleeping-dog"), guard = state.guards[0].id;
    const events = [
      { type: "heard", guard, what: "meow" }, { type: "spotted", guard }, { type: "lifted", guard }, { type: "won", ticks: 1 }, { type: "jumped", x: 0, y: 0, z: 0 }, { type: "fell", vase: state.vases[0].id },
      { type: "switched", light: "right-light", on: true }, { type: "woke", dog: "dog" },
    ];
    for (const event of events) assert.equal(soundsWith([event], state).length, 1, event.type);
    assert.equal(soundsWith([{ type: "landed", x: 0, y: 0, z: 0 }], state).length, 2, "the cat, and what it lands on");
    assert.equal(soundsWith([{ type: "caught", guard, why: "seen" }], state).length, 2, "what he says, and what it means");
    // The click of the cat is a noise already.
    assert.equal(soundsWith([{ type: "switched", light: "right-light", on: false }, { type: "noise", what: "click", x: 0, y: 0, reach: 1 }], state).length, 1);
  });

  it("are louder for what guards hear from further away", () => {
    const [crash, meow, scrape, steps] = ["crash", "meow", "scrape", "steps"].map((what) => loudOf(noise(what)[0]));
    assert.ok(crash > meow && meow > scrape && scrape > steps, `${[crash, meow, scrape, steps]}`);
  });

  it("take turns, so that no two steps are the same", () => {
    const names = [1, 2, 3, 4, 5].map(() => noise("steps")[0].name);
    for (let i = 1; i < names.length; i++) assert.notEqual(names[i], names[i - 1]);
  });

  it("of the paws say what the cat walks on, and a guard hears the same step on all of it", () => {
    const { state } = playRun(robTheShelves, "shelves").world, level = levelOf(state);
    const on = (id: string): string => { const { area, top } = level.things[id].solid; return groundAt(level, { x: (area.x0 + area.x1) / 2, y: (area.y0 + area.y1) / 2, z: top }); };
    const looks = Object.fromEntries(level.data.things.map(({ id, look }) => [look, on(id)]));
    assert.deepEqual([looks.shelf, looks.case, looks.stool, looks.stand], ["wood", "glass", "soft", "stone"]);
    assert.equal(groundAt(level, { ...level.cushion, z: 0 }), "soft");
    assert.equal(groundAt(level, { x: level.cushion.x + 3 * T, y: level.cushion.y, z: 0 }), "stone");
  });

  it("come from where they happen: louder near the cat, and from the side of the screen", () => {
    const near = hearAt(EARS, { x: EARS.cat.x + T, y: EARS.cat.y }), far = hearAt(EARS, { x: EARS.cat.x + 8 * T, y: EARS.cat.y });
    assert.ok(near.volume === 1 && far.volume < 0.4 && far.volume > 0.2);
    assert.ok(hearAt(EARS, { x: 9 * T, y: T }).pan > 0.3 && hearAt(EARS, { x: T, y: 9 * T }).pan < -0.3);
    for (const at of [{ x: -5000, y: 0 }, { x: 5000, y: 0 }]) assert.ok(Math.abs(hearAt(EARS, at).pan) <= 0.65);
  });

  it("let a guard speak one sentence at a time, and only of what he knows", () => {
    const hearing = createHearing(), round = guards(startOf(), { doing: "round", clue: null }), id = round.guards[0].id;
    const listens = guards(round, { doing: "listen", clue: { x: 0, y: 0, what: "meow" } });
    assert.ok(soundsWith([{ type: "heard", guard: id, what: "meow" }], listens, round, hearing)[0].name.startsWith("hm"));
    // While he still says it, he sees the cat well enough.
    const commands = heard(() => soundsOf(hearing, [{ ...base, type: "caught", guard: id, why: "seen" }] as never, listens, listens, EARS));
    assert.equal(commands.filter(({ type }) => type === "stop").length, 1);
    const search = guards(round, { doing: "search", clue: { x: 0, y: 0, what: "meow" }, path: [] });
    assert.ok(soundsWith([], round, search)[0].name.startsWith("nothing"), "he has found nothing");
    const crash = { x: 0, y: 0, what: "crash" } as const;
    assert.ok(soundsWith([], guards(round, { doing: "search", clue: crash, path: [] }), guards(round, { doing: "search", clue: crash, path: [[1, 1]] }))[0].name.startsWith("oh"), "he stands before the pieces");
  });

  it("of boots go with the way that he walks, and nobody who stands makes any", () => {
    for (const level of LEVEL_IDS) {
      let state = startOf(level), way = 0, boots = 0;
      const hearing = createHearing();
      for (let i = 0; i < 600; i++) {
        const { state: after } = playOn(state, 1);
        way += Math.hypot(after.guards[0].x - state.guards[0].x, after.guards[0].y - state.guards[0].y);
        boots += soundsWith([], { ...after, guards: after.guards.slice(0, 1), dogs: [] }, { ...state, guards: state.guards.slice(0, 1), dogs: [] }, hearing).filter(({ name }) => name.startsWith("boot")).length;
        state = after;
      }
      assert.ok(Math.abs(boots - way / 26) <= 1, `${level}: ${boots} steps on ${way} units`);
    }
  });

  it("do not tell of a cat that sneaks", () => {
    const state = withCat(startOf(), { x: 300, y: 300 });
    let quiet = state;
    for (let i = 0; i < 60; i++) {
      const { state: after, events } = playOn(quiet, 1, () => [{ type: "walk", x: 100, y: 0, pace: "sneak" }]);
      assert.deepEqual(soundsWith([...events], { ...after, guards: [] }, { ...quiet, guards: [] }), []);
      quiet = after;
    }
    assert.ok(quiet.cat.x > state.cat.x + 30);
  });

  it("get louder with every step of the options, and 0 is silent", () => {
    let before = [-1, -1];
    for (let step = 0; step <= 10; step++) {
      const volumes = heard(() => setLoudness(step, step)).map((command) => (command.type === "masterVolume" || command.type === "busVolume" ? command.volume : NaN));
      assert.equal(volumes.length, 2);
      volumes.forEach((volume, i) => assert.ok(volume > before[i], `${step}`));
      if (step === 0) assert.deepEqual(volumes, [0, 0]);
      if (step === 10) assert.deepEqual(volumes, [0.85, 1]);
      before = volumes;
    }
  });

  it("answer in the menus", () => assert.equal(played(() => uiSound("choose")).length, 1));
});

describe("the music", () => {
  /** The notes of so many seconds. */
  const listen = (seconds: number, mood: Mood, music = createMusic()): Play[] => Array.from({ length: seconds * 60 }, () => played(() => updateMusic(music, 1 / 60, mood))).flat();
  const isNote = ({ name }: Play): boolean => name === "high" || name === "low";

  it("is a waltz in whole bars that ends where it begins, at pitches that the two sounds can carry", () => {
    assert.equal(LENGTH % BAR, 0);
    for (let i = 0; i < LENGTH; i++) for (const { pitch, loud } of notesAt(i)) assert.ok(pitch > 0.4 && pitch < 2.1 && loud > 0 && loud <= 1, `${i}: ${pitch}`);
    for (let bar = 0; bar < LENGTH; bar += BAR) assert.ok(notesAt(bar).some(({ sound }) => sound === "low"), `bar ${bar / BAR}`);
    assert.deepEqual(notesAt(LENGTH), notesAt(0));
  });

  it("is quieter than the steps of the cat, unless the player wants more of it", () => {
    const usual = heard(() => setLoudness(SOUND.usual, SOUND.usual)).flatMap((command) => (command.type === "busVolume" ? [command.volume] : []))[0];
    const loudest = Math.max(...listen(60, { kind: "night" }).filter(isNote).map(loudOf)) + 20 * Math.log10(usual);
    assert.ok(loudest < loudOf(noise("steps")[0]), `${loudest} dB`);
    assert.ok(listen(60, { kind: "night" }).every(({ bus }) => bus === "music"));
  });

  it("holds its breath when a guard does: the clock is quicker, and nothing else but a low beat is left", () => {
    const night = listen(10, { kind: "night" }), alert = listen(10, { kind: "alert", danger: 0.5 });
    const clock = (list: Play[]): number => list.filter((sound) => !isNote(sound)).length;
    assert.ok(clock(alert) >= 2 * clock(night) - 1 && clock(night) >= 10);
    assert.ok(!alert.some(({ name }) => name === "high") && night.some(({ name }) => name === "high"));
    assert.deepEqual(listen(3, { kind: "hush" }), []);
  });

  it("goes on with the bar in which it stopped, and never plays at once what it has missed", () => {
    const music = createMusic();
    listen(10, { kind: "night" }, music);
    const bar = Math.floor(music.at / BAR);
    updateMusic(music, 1 / 60, { kind: "alert", danger: 1 });
    updateMusic(music, 1 / 60, { kind: "night" });
    assert.equal(music.at, bar * BAR);
    assert.ok(played(() => updateMusic(music, 40, { kind: "night" })).length <= 4);
  });

  it("knows from the room how things are", () => {
    const quiet = startOf();
    assert.equal(moodOf(quiet).kind, "night");
    assert.equal(moodOf(guards(quiet, { notice: 10 })).kind, "alert");
    assert.equal(moodOf(guards(quiet, { doing: "search" })).kind, "alert");
    assert.equal(moodOf({ ...quiet, phase: "caught" }).kind, "hush");
    assert.deepEqual([moodOf({ ...quiet, phase: "won", after: 10 }).kind, moodOf({ ...quiet, phase: "won", after: 400 }).kind], ["hush", "night"]);
  });
});
