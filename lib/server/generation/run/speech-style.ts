/**
 * Deterministic guard against canned opening lines.
 *
 * Models occasionally open a lesson with 「各位同学好」「我是李老师」 even when
 * the prompt forbids it. Task decks are per-chapter clips, not the first
 * meeting of a class, so these openings read as filler. Removing the opening
 * clause is safe: nothing after it depends on it.
 */

const GREETING_PREFIX =
  /^(?:各位同学好|各位老师好|同学们好|各位好|大家好|各位同事好|欢迎来到本节(?:课)?|欢迎来到本节课)(?=\s*[，,。.!！~～]|\s*$)\s*[，,。.!！~～]*/u;

const SELF_INTRO_PREFIX =
  /^(?:我是[^，,。.！!]{1,10}(?:老师|讲师)|我是本节(?:课)?的讲师|这节课由我(?:来)?(?:主讲|讲解)|作为(?:本节(?:课)?的)?讲师)\s*[，,。.!！~～]*/u;

export function stripOpeningGreeting(text: string): string {
  let next = text.trimStart();
  for (;;) {
    const stripped = next.replace(GREETING_PREFIX, '').replace(SELF_INTRO_PREFIX, '');
    if (stripped === next) break;
    next = stripped.trimStart();
  }
  return next.length > 0 ? next : text.trimStart();
}
