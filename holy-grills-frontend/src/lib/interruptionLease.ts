// Atomic arbitration for automatic, non-essential interruptions. User-driven
// dialogs still take precedence and are detected separately by the caller.
let owner: string | symbol | null = null;
export function claimInterruption(candidate: string | symbol) {
  if (owner !== null && owner !== candidate) return false;
  owner = candidate;
  return true;
}
export function releaseInterruption(candidate: string | symbol) {
  if (owner === candidate) owner = null;
}
