# Techniques from recent papers for 2D games

For [#178](https://github.com/jsvd/arcane/issues/178), 25 December 2026. Work in progress.

## The rules, written before ranking

A candidate has to pass four gates.

1. **An agent can make it.** Code and text are enough. No drawing by hand, and no trained model whose weights are missing.
2. **It is only a picture**, or it computes in exact numbers. Rules, recordings and tests stay as they are when it is off.
3. **It runs in plain WebGPU.** No optional feature.
4. **Nothing seen forbids it.** No patent or license that we saw stops a game from shipping code of our own.

Then it gets 0 to 3 points for each question.

| Question | Weight | 3 | 2 | 1 | 0 |
| --- | ---: | --- | --- | --- | --- |
| Is it seen? | 3 | Within ten seconds of play, without being told | When it is switched on and off | Only side by side | No |
| Is it new here? | 2 | Nothing in the engine gives this look | Possible today, with much work for each game | A better version of what is there | Tested and rejected here |
| What does an author do? | 2 | One call | A few numbers for each thing | New content for each figure | Draws |
| Which games? | 2 | Most games with characters | One genre | One look | One game |
| What does the engine need? | 1 | A shader or a module of TypeScript | New passes | A new pipeline | Another order of drawing |

The highest sum wins. If two are equal, the one with fewer days does. The points are the judgement of one agent.
