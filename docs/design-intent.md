# Design intent (never stated in the game)

Grigory, 2026-12-02.

The infinite background grid is a huge computational brain, in the spirit
of Game of Life. The game is how the player interfaces with it: each level
asks the player to draw a picture into the machine.

Consequences for design:
- The grid is always there; levels are regions of it, not separate screens.
  Transitions pan the camera across the grid to the level's region.
- Motion is purposeful and machine-like: calm, steady, memoryless (Poisson
  twist timing), never decorative or cute.
- No UI text, tutorial or store copy states this theme outright.

## Learning a common language (2026-12-02)

The player is learning to communicate with the grid. The shared vocabulary
is two-sided: human pictograms (the picture levels made for humans) and
symbols the organism itself uses. Finding a common language is the joint
task, in the spirit of the film Arrival. Still implicit: shown through
level content and progression, never explained in text.

## The entity and its tokens (2026-12-02, rough aim; details later)

The grid is called "the entity" from now on. As in Arrival, the player
wants to communicate with it. Each 7x7 picture is a token (pictogram) in
that exchange. Some tokens are unlocked from the start; others are earned.
Sending a token means either relying on an existing solution of its puzzle
or solving the puzzle. The 7x7 window may grow later; 7x7 is fine for now.
Mechanics (unlocks, reuse, progression) are deliberately left open.
