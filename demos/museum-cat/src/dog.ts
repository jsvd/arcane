/**
 * Rules of the dog. It sleeps on its blanket and hears only what is close to it. If it wakes, it is glad: it runs to the
 * cat and barks, and barking calls guards. After some barks it is tired. It never harms anybody.
 */
import { DOG } from "./config.ts";
import type { Context } from "./game.ts";
import { levelOf, middleOf, tileOf } from "./level.ts";
import type { Level } from "./level.ts";
import { distance, towards } from "./state.ts";
import type { Clue, Dog, State } from "./state.ts";
import { turn, turnOf, walk, wayTo } from "./walking.ts";

const TURN = turnOf(DOG.turn);
const BODY = { height: DOG.height, width: DOG.width };

const sendHome = (level: Level, dog: Dog): Dog =>
  ({ ...dog, doing: "home", stir: 0, barks: 0, path: wayTo(level, BODY, dog, middleOf(level.data.dogs.find(({ id }) => id === dog.id)!.at)) });

/** What a dog does with a noise. */
export function stirDogs(state: State, noise: Clue & { readonly reach: number }): State {
  if (state.phase !== "playing" || noise.what === "cat" || state.dogs.length === 0) return state;
  const stirs = DOG.stirs[noise.what];
  return {
    ...state,
    dogs: state.dogs.map((dog): Dog => {
      if (distance(dog, noise) > DOG.ears) return dog;
      if (dog.doing === "sleeps") return { ...dog, stir: Math.min(DOG.full, dog.stir + stirs) };
      // On its way back to bed only the voice of its friend makes it turn round.
      return dog.doing === "home" && noise.what === "meow" ? { ...dog, doing: "wakes", wait: 1, path: [] } : dog;
    }),
  };
}

function play(level: Level, dog: Dog, { cat }: State, ctx: Context): Dog {
  if (cat.asleep) return sendHome(level, dog);
  const wait = Math.max(0, dog.wait - 1);
  const [column, row] = tileOf(cat);
  const goal = dog.path.at(-1);
  const path = distance(dog, cat) < DOG.near ? [] : goal && goal[0] === column && goal[1] === row ? dog.path : wayTo(level, BODY, dog, cat);
  // Where it cannot get to the cat, such as below a shelf, it barks from as near as it can.
  if (path.length > 1 || (path.length === 1 && distance(dog, middleOf(path[0])) > 1)) return walk({ ...dog, wait, path }, DOG.run, TURN);
  const looking = turn({ ...dog, wait, path: [] }, towards(dog, cat, dog), TURN);
  if (wait > 0) return looking;
  if (dog.barks === 0) return sendHome(level, dog);
  ctx.emit("noise", { what: "bark", x: dog.x, y: dog.y, reach: DOG.heard });
  return { ...looking, wait: DOG.pause, barks: dog.barks - 1 };
}

export function moveDogs(state: State, ctx: Context): State {
  if (state.phase === "caught" || state.dogs.length === 0) return state;
  const level = levelOf(state);
  const { cat } = state;
  return {
    ...state,
    dogs: state.dogs.map((dog): Dog => {
      switch (dog.doing) {
        case "sleeps": {
          const bumped = !cat.asleep && cat.z < DOG.height && distance(dog, cat) < DOG.touch;
          if (!bumped && dog.stir < DOG.full) return dog.stir === 0 ? dog : { ...dog, stir: Math.max(0, dog.stir - DOG.calm) };
          ctx.emit("woke", { dog: dog.id });
          return { ...dog, doing: "wakes", stir: DOG.full, wait: DOG.stretch };
        }
        case "wakes": return dog.wait > 0 ? { ...dog, wait: dog.wait - 1 } : { ...dog, doing: "plays", stir: 0, wait: 0, barks: DOG.barks, path: [] };
        case "plays": {
          // A guard who comes to look at the noise sends it to bed.
          const sent = state.guards.some((guard) => guard.doing === "search" && guard.path.length === 0 && guard.clue?.what === "bark" && distance(guard, dog) < 2 * DOG.near);
          return sent ? sendHome(level, dog) : play(level, dog, state, ctx);
        }
        case "home": {
          if (dog.path.length > 0) return walk(dog, DOG.stroll, TURN);
          return { ...dog, doing: "sleeps", dx: Math.SQRT1_2, dy: Math.SQRT1_2 };
        }
      }
    }),
  };
}
