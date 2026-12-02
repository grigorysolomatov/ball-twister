// One switch for optional plugins. Set to false for release (or delete
// src/plugins together with the loader in src/ui/app.js).
export const EDITOR_ENABLED = true;

// Developer "Bot" button: a neural bot (onnxruntime-web) solves the
// board on screen. See src/plugins/solver/README.md. Set to false for
// release.
export const SOLVER_ENABLED = true;

// Developer switch: every chapter open regardless of progress. Set to
// false for release.
export const UNLOCK_ALL = true;
