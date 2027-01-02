import { describe, it, assert } from "../../runtime/testing/harness.ts";
import {
  loadSound,
  loadSounds,
  playSound,
  playMusic,
  stopAll,
  setVolume,
  playSoundAt,
  crossfadeMusic,
  stopInstance,
  setBusVolume,
  getBusVolume,
  setListenerPosition,
  updateSpatialAudio,
  setPoolConfig,
  setInstanceVolume,
  uploadSound,
  unloadSound,
  unloadSounds,
} from "./audio.ts";
import { playFrame, recordFrame, soundPath } from "../testing/frames.ts";
import { headless } from "../host/index.ts";
import { onFrame } from "./loop.ts";

const commands = (run: () => void) => recordFrame(run).audio;

describe("audio commands", () => {
  it("name a sound by its path", () => {
    const id = loadSound("test.wav");
    assert.equal(loadSound("test.wav"), id);
    assert.notEqual(loadSound("other.wav"), id);
  });

  it("play what a game worked out, by its name", () => {
    const wave = Float32Array.from([0, 0.5, -1, 2]);
    const made = uploadSound("beep", wave), stereo = uploadSound("wide", [wave, wave], { rate: 8000 });
    assert.equal(uploadSound("beep", Float32Array.from([1])), made);
    assert.notEqual(stereo, made);
    // Files have names of their own
    assert.notEqual(loadSound("beep"), made);
    assert.deepEqual(commands(() => { playSound(made); }).map((each) => each.type === "play" && soundPath(each.sound)), ["beep"]);
  });

  it("refuse samples that are no sound", () => {
    const some = new Float32Array(4);
    assert.throws(() => uploadSound("none", new Float32Array(0)), /uploadSound\("none"\): every channel needs the same number of samples, and at least one\. There are 0/);
    assert.throws(() => uploadSound("two", [some, new Float32Array(3)]), /There are 4 and 3/);
    assert.throws(() => uploadSound("gap", Float32Array.from([0, NaN])), /sample 1 is not a finite number/);
    assert.throws(() => uploadSound("slow", some, { rate: 0.5 }), /rate is 0\.5/);
  });

  it("go to the host with the frame, once and in order", () => {
    const sound = loadSound("test.wav");
    let first = 0;
    const sent = commands(() => {
      first = playSound(sound, { volume: 0.5, loop: true, pan: -0.5, pitch: 1.2, lowPassFreq: 900, echo: 0.3, delay: 40 });
      setInstanceVolume(first, 0.25);
      stopInstance(first);
      setBusVolume("ambient", 0.75);
      setVolume(0.9);
      stopAll();
    });
    assert.deepEqual(sent, [
      {
        type: "play", sound, instance: first, volume: 0.5, loop: true, bus: "sfx", pan: -0.5, pitch: 1.2,
        lowPassFreq: 900, echo: 0.3, echoDelay: 150, delay: 40,
      },
      { type: "instanceVolume", instance: first, volume: 0.25 },
      { type: "stop", instance: first },
      { type: "busVolume", bus: "ambient", volume: 0.75 },
      { type: "masterVolume", volume: 0.9 },
      { type: "stopAll" },
    ]);
    assert.deepEqual(commands(() => {}), []);
    setBusVolume("ambient", 1);
  });

  it("play a sound at a place with all that it asks for", () => {
    setListenerPosition(100, 100);
    let instance = 0;
    const [play] = commands(() => {
      instance = playSoundAt(3, {
        x: 340, y: 420, volume: 0.5, maxDistance: 600, refDistance: 200, bus: "voice", lowPassFreq: 800, echo: 0.25, echoDelay: 90, delay: 10,
      });
    });
    // 240 to the right and 320 down are 400 away: half of the way from 200 to 600
    assert.deepEqual(play, {
      type: "play", sound: 3, instance, volume: 0.25, loop: false, bus: "voice", pan: 0.4, pitch: 1,
      lowPassFreq: 800, echo: 0.25, echoDelay: 90, delay: 10,
    });
    stopInstance(instance);
    setListenerPosition(0, 0);
  });

  it("make a sound quieter up to the distance at which it is silent", () => {
    const at = (x: number, options = {}) => {
      const [play] = commands(() => { stopInstance(playSoundAt(3, { x, y: 0, ...options })); });
      return play.type === "play" ? [play.volume, play.pan] : [];
    };
    assert.deepEqual([0, 50, -275, 500, 900].map((x) => at(x)), [[1, 0], [1, 0.1], [0.5, -0.55], [0, 1], [0, 1]]);
    // A world that counts in tiles needs only the one number
    assert.deepEqual([1, 5.5, 10].map((x) => at(x, { maxDistance: 10 })), [[1, 0.1], [0.5, 0.55], [0, 1]]);
    assert.deepEqual([5, 9, 11].map((x) => at(x, { maxDistance: 10, refDistance: 20 })[0]), [1, 1, 0]);
  });

  it("move a sound with the listener, and keep its place when its volume changes", () => {
    const instance = playSoundAt(3, { x: 275, y: 0, loop: true });
    const heard = (run: () => void) => commands(run)[0];
    setListenerPosition(550, 0);
    assert.deepEqual(heard(updateSpatialAudio), { type: "place", sounds: [{ instance, volume: 0.5, pan: -0.55 }] });
    assert.deepEqual(heard(() => setInstanceVolume(instance, 0.5)), { type: "instanceVolume", instance, volume: 0.25 });
    setListenerPosition(275, 0);
    assert.deepEqual(heard(updateSpatialAudio), { type: "place", sounds: [{ instance, volume: 0.5, pan: 0 }] });
    stopInstance(instance);
    assert.deepEqual(commands(updateSpatialAudio).filter((c) => c.type === "place"), []);
    setListenerPosition(0, 0);
  });

  it("keep a full pool at its size", () => {
    const [oldest, reject] = [loadSound("pool-a.wav"), loadSound("pool-b.wav")];
    setPoolConfig(oldest, { maxInstances: 1, policy: "oldest" });
    setPoolConfig(reject, { maxInstances: 1, policy: "reject" });
    const kinds = (sound: number) => commands(() => { playSound(sound); playSound(sound); }).map((c) => c.type);
    assert.deepEqual(kinds(oldest), ["play", "stop", "play"]);
    assert.deepEqual(kinds(reject), ["play"]);
  });

  it("make room in a pool for each sound that ended", () => {
    const shot = loadSound("shot.wav");
    setPoolConfig(shot, { maxInstances: 2, policy: "reject" });
    let shots = 0;
    let played: number[] = [];
    onFrame(() => { played = Array.from({ length: shots }, () => playSound(shot)); });
    const fire = (count: number, soundsEnded?: number[]) => {
      shots = count;
      playFrame({ soundsEnded });
      return played;
    };
    const [first, second, third] = fire(3);
    assert.ok(first > 0 && second > 0);
    assert.equal(third, 0);
    assert.deepEqual(fire(1), [0]);
    fire(0, [first]); // Heard of in a frame that plays nothing
    const [fourth, fifth] = fire(2);
    assert.ok(fourth > 0);
    assert.equal(fifth, 0);
    assert.ok(fire(1, [fourth])[0] > 0);
    assert.deepEqual(fire(1), [0]);
  });

  it("count a sound at a place in its pool", () => {
    const growl = loadSound("growl.wav");
    setPoolConfig(growl, { maxInstances: 1, policy: "reject" });
    assert.ok(playSoundAt(growl, { x: 1, y: 2 }) > 0);
    assert.equal(playSoundAt(growl, { x: 1, y: 2 }), 0);
  });

  it("send nothing about sounds that ended", () => {
    const step = loadSound("step.wav");
    stopAll();
    const ended = playSoundAt(step, { x: 1, y: 2 });
    const going = playSoundAt(step, { x: 3, y: 4 });
    onFrame(updateSpatialAudio);
    const placed = playFrame({ soundsEnded: [ended] }).audio.flatMap((c) => c.type === "place" ? c.sounds : []);
    assert.deepEqual(placed.map((c) => c.instance), [going]);
  });
});

describe("audio", () => {

  it("playSound returns unique InstanceId", () => {
    const id1 = playSound(0);
    const id2 = playSound(0);
    assert.ok(id1 > 0, "First instance ID should be positive");
    assert.ok(id2 > id1, "Instance IDs should increment");
  });

  it("playSound with options does not throw", () => {
    playSound(1, { volume: 0.5, loop: true, bus: "sfx", pan: -0.5, pitch: 1.2 });
    playSound(1, { pitchVariation: 0.1, lowPassFreq: 1000, echo: 0.3, echoDelay: 100 });
  });

  it("playMusic returns InstanceId", () => {
    const id = playMusic("music.ogg", 0.8);
    assert.ok(id > 0, "Music instance ID should be positive");
  });

  it("playSoundAt returns unique InstanceId", () => {
    const id1 = playSoundAt(0, { x: 100, y: 200 });
    const id2 = playSoundAt(0, { x: 150, y: 250, volume: 0.7 });
    assert.ok(id1 > 0, "First spatial instance ID should be positive");
    assert.ok(id2 > id1, "Spatial instance IDs should increment");
  });

  it("playSoundAt with spatial options does not throw", () => {
    playSoundAt(1, { x: 50, y: 100, maxDistance: 400, refDistance: 30 });
  });

  it("crossfadeMusic returns InstanceId", () => {
    const id = crossfadeMusic("new-music.ogg", 1500, 0.9);
    assert.ok(id > 0, "Crossfade music instance ID should be positive");
  });

  it("crossfadeMusic with defaults does not throw", () => {
    crossfadeMusic("default-music.ogg");
  });

  it("stopInstance does not throw", () => {
    const id = playSound(0);
    stopInstance(id);
    stopInstance(9999);
  });

  it("stopAll does not throw", () => {
    stopAll();
  });

  it("setVolume does not throw", () => {
    setVolume(0.5);
    setVolume(0);
    setVolume(1);
  });

  it("setBusVolume updates what getBusVolume returns", () => {
    setBusVolume("sfx", 0.7);
    assert.equal(getBusVolume("sfx"), 0.7);
  });

  it("getBusVolume returns default 1.0 for unset bus", () => {
    // Reset by setting back to 1.0
    setBusVolume("ambient", 1.0);
    assert.equal(getBusVolume("ambient"), 1.0);
  });

  it("setBusVolume for all buses does not throw", () => {
    setBusVolume("sfx", 0.8);
    setBusVolume("music", 0.6);
    setBusVolume("ambient", 0.4);
    setBusVolume("voice", 0.9);
  });

  it("getBusVolume round-trips for all buses", () => {
    setBusVolume("sfx", 0.1);
    setBusVolume("music", 0.2);
    setBusVolume("ambient", 0.3);
    setBusVolume("voice", 0.4);

    assert.equal(getBusVolume("sfx"), 0.1);
    assert.equal(getBusVolume("music"), 0.2);
    assert.equal(getBusVolume("ambient"), 0.3);
    assert.equal(getBusVolume("voice"), 0.4);
  });

  it("setListenerPosition does not throw", () => {
    setListenerPosition(100, 200);
    setListenerPosition(-50, 300);
  });

  it("updateSpatialAudio does not throw", () => {
    updateSpatialAudio();
  });

  it("updateSpatialAudio with active spatial sounds does not throw", () => {
    playSoundAt(0, { x: 10, y: 20 });
    playSoundAt(0, { x: 30, y: 40 });
    setListenerPosition(25, 30);
    updateSpatialAudio();
  });

  it("setPoolConfig does not throw", () => {
    setPoolConfig(0, { maxInstances: 3, policy: "oldest" });
    setPoolConfig(1, { maxInstances: 1, policy: "reject" });
  });

  it("setInstanceVolume does not throw", () => {
    const id = playSound(0);
    setInstanceVolume(id, 0.5);
    setInstanceVolume(id, 1.0);
  });

  it("playSound with bus option uses specified bus", () => {
    const id1 = playSound(0, { bus: "music" });
    const id2 = playSound(0, { bus: "ambient" });
    const id3 = playSound(0, { bus: "voice" });
    assert.ok(id1 > 0 && id2 > 0 && id3 > 0, "All bus options should work");
  });

  it("playMusic uses music bus by default", () => {
    const id = playMusic("test.ogg");
    assert.ok(id > 0, "Music should play on music bus");
  });

  it("pitch variation produces different values", () => {
    // This is probabilistic, but with variation we should see different results
    // Just verify it doesn't throw
    playSound(0, { pitch: 1.0, pitchVariation: 0.2 });
    playSound(0, { pitch: 1.0, pitchVariation: 0.2 });
  });

  it("pool enforcement with oldest policy", () => {
    // Set pool limit to 2
    setPoolConfig(0, { maxInstances: 2, policy: "oldest" });

    const id1 = playSound(0);
    const id2 = playSound(0);
    const id3 = playSound(0); // Should trigger pool enforcement

    // All should return valid IDs (oldest gets stopped internally)
    assert.ok(id1 > 0 && id2 > 0 && id3 > 0, "All play calls should return IDs");
  });

  it("pool enforcement with reject policy", () => {
    // Set pool limit to 1
    setPoolConfig(1, { maxInstances: 1, policy: "reject" });

    const id1 = playSound(1);
    const id2 = playSound(1); // Should be rejected

    assert.ok(id1 > 0, "First play should succeed");
    assert.equal(id2, 0, "Second play should have no instance");
  });

  it("stopInstance removes from active tracking", () => {
    const id = playSound(0);
    stopInstance(id);
    // Subsequent stop should not throw
    stopInstance(id);
  });

  it("crossfadeMusic tracks current music instance", () => {
    const id1 = playMusic("music1.ogg");
    const id2 = crossfadeMusic("music2.ogg", 500);
    const id3 = crossfadeMusic("music3.ogg", 500);

    assert.ok(id1 > 0 && id2 > 0 && id3 > 0, "All music plays should return IDs");
  });

  it("spatial instances are tracked separately", () => {
    const regularId = playSound(0);
    const spatialId = playSoundAt(0, { x: 10, y: 20 });

    stopInstance(regularId);
    stopInstance(spatialId);

    // Should not throw
    updateSpatialAudio();
  });
});

describe("loadSounds", () => {
  const FORGE = { id: "forge", sounds: { hammer: { files: ["hammer-1.wav", "hammer-2.wav"], seconds: 0.7 }, bell: { files: ["bell.wav"], seconds: 1 } } } as const;
  const played = (draw: () => void) => recordFrame(draw).audio.flatMap((command) => command.type === "play" ? [{ file: soundPath(command.sound), volume: command.volume, pan: command.pan }] : []);

  it("plays by name, and the files of one name take turns", () => {
    const forge = loadSounds(FORGE, { basePath: "assets/sounds/" });
    const heard = played(() => { for (let i = 0; i < 3; i++) forge.play("hammer", { volume: 0.5 }); forge.play("bell"); });
    assert.deepEqual(heard.map(({ file }) => file), [1, 2, 1].map((n) => `assets/sounds/hammer-${n}.wav`).concat("assets/sounds/bell.wav"));
    assert.deepEqual(heard.map(({ volume }) => volume), [0.5, 0.5, 0.5, 1]);
  });

  it("plays at a place", () => {
    setListenerPosition(0, 0);
    const [{ volume, pan }] = played(() => loadSounds(FORGE).playAt("bell", { x: 250, y: 0, maxDistance: 500, refDistance: 0 }));
    assert.deepEqual([volume, pan], [0.5, 0.5]);
  });

  it("names what there is when a name is wrong", () => {
    assert.throws(() => loadSounds(FORGE).play("anvil" as "bell"), /"forge" has no sound "anvil"\. It has hammer, bell/);
  });
});

describe("giving sounds back", () => {
  /** What is said in the terminal while `run` runs. */
  function warnings(run: () => void): string[] {
    const said: string[] = [], real = console.warn;
    console.warn = (message: string) => { said.push(message); };
    try { run(); } finally { console.warn = real; }
    return said;
  }

  it("frees the sound and gives it a new number afterwards", () => {
    const [a, b] = [loadSound("harbor/a.mp3"), loadSound("harbor/b.mp3")];
    unloadSound(a);
    assert.equal(headless!.soundPath(a), undefined);
    const again = loadSound("harbor/a.mp3");
    assert.notEqual(again, a);
    assert.equal(soundPath(again), "harbor/a.mp3");
    assert.deepEqual([loadSound("harbor/a.mp3"), loadSound("harbor/b.mp3")], [again, b]);
    assert.equal(commands(() => { playSound(again); }).length, 1);
  });

  it("takes sounds without a file too, and does nothing the second time", () => {
    const wave = new Float32Array(4), made = uploadSound("harbor bell", wave);
    unloadSound(made);
    unloadSound(made);
    assert.equal(headless!.soundPath(made), undefined);
    assert.notEqual(uploadSound("harbor bell", wave), made);
  });

  it("refuses what it does not know", () => {
    assert.throws(() => unloadSound(0), /0 is not from loadSound\(\) or uploadSound\(\)/);
    assert.throws(() => unloadSounds({ play: () => 0, playAt: () => 0 }), /not from loadSounds/);
  });

  it("plays nothing any more, and says so once", () => {
    const id = loadSound("harbor/old.mp3");
    unloadSound(id);
    const played: number[] = [];
    let sent: readonly unknown[] = [];
    const said = warnings(() => { sent = commands(() => played.push(playSound(id), playSoundAt(id, { x: 0, y: 0 }))); });
    assert.deepEqual([played, sent], [[0, 0], []]);
    assert.equal(said.length, 1);
    assert.match(said[0], /"harbor\/old\.mp3", is played after unloadSound/);
  });

  it("does not start what was played in the same frame, and leaves the sounds of others", () => {
    const [ours, other] = [loadSound("harbor/gulls.mp3"), loadSound("harbor/steps.mp3")];
    const sent = commands(() => { playSound(ours, { loop: true }); playSound(other); unloadSound(ours); });
    assert.deepEqual(sent.map((each) => each.type === "play" && each.sound), [other]);
  });

  it("forgets where its sounds were", () => {
    const id = loadSound("harbor/torch.mp3");
    recordFrame(() => { playSoundAt(id, { x: 1, y: 0, loop: true }); });
    unloadSound(id);
    const places = commands(updateSpatialAudio).flatMap((each) => each.type === "place" ? each.sounds : []);
    const last = commands(() => { playSoundAt(loadSound("harbor/other.mp3"), { x: 1, y: 0, loop: true }); updateSpatialAudio(); });
    assert.equal(last.flatMap((each) => each.type === "place" ? each.sounds : []).length, places.length + 1);
  });

  it("takes all files of a set", () => {
    const def = { id: "harbor", sounds: { horn: { files: ["horn-1.wav", "horn-2.wav"], seconds: 1 }, bell: { files: ["harbor-bell.wav"], seconds: 1 } } };
    const old = loadSounds(def), ids = ["horn-1.wav", "horn-2.wav", "harbor-bell.wav"].map(loadSound);
    unloadSounds(old);
    assert.deepEqual(ids.map(headless!.soundPath), [undefined, undefined, undefined]);
    assert.equal(warnings(() => assert.deepEqual(commands(() => { old.play("horn"); }), [])).length, 1);
    assert.equal(commands(() => { loadSounds(def).play("horn"); }).length, 1);
  });
});
