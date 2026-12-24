# Keyboard cricket

A cricket game for the browser. Bat and bowl a limited-overs match against the computer with the keyboard. No install and no build step.

## Play

Open `index.html` in a browser, or run `npm start`.

Choose the teams, overs and difficulty, then bat or bowl first.

| Batting | |
| --- | --- |
| Arrow keys | Aim: left = leg side, right = off side, up = straight, down = behind (hold, and combine for diagonals) |
| `Space` | Hit along the ground |
| `F` | Loft it over the fielders |
| `D` | Defend |
| `R` | Run (press once per run) |

| Bowling | |
| --- | --- |
| `1`–`6` | Fast, inswinger, outswinger, off break, leg break, slower ball |
| Arrow keys | Move the target on the pitch |
| `Space` | Start the run-up; press again in the green to release. Red is a no ball |
| `F` | Change the field (before the run-up) |

`P` pauses and `M` mutes.

Tips: timing decides power, and early or late swings drag the ball to leg or off. The map at top left shows the gaps. When bowling, mix up your deliveries: the computer reads a repeated ball more easily.

Rules covered: bowled, caught, run out, wides, no balls and strike rotation. LBW, stumpings, byes and free hits are not included.

## Code

- `js/engine.js` – rules, ball physics and computer players, with no browser code
- `js/render.js` – canvas drawing
- `js/main.js` – keys, sound, scoreboard and game loop
- `test/` – engine tests, run with `npm test`
