/**
 * Founder identity — ONE constant, one place to correct.
 * ============================================================================
 * The owner supplied the name with its parts labelled:
 *
 *     Oluwasegun   → surname
 *     Blessing     → first name
 *     Nifemi       → middle name
 *
 * The brief says the exact spelling and ORDER must be confirmed by the owner and
 * must never be guessed or reordered. `name` below therefore publishes the parts
 * exactly as supplied (surname first), and nothing else in the codebase spells
 * the name. If the owner confirms a different display order, change this one
 * string — no page, meta tag or structured-data block needs to be touched.
 *
 * Nothing here may claim education, awards, credentials, personal history or
 * achievements: none have been verified.
 */
export const FOUNDER = {
  /** Published verbatim in the order supplied. */
  name: 'Oluwasegun Blessing Nifemi',
  role: 'Founder & CEO',
  /** Used by copy that prefers a lighter reference instead of the full name. */
  shortName: 'Oluwasegun',
  /**
   * Kept for callers that referenced the portrait path directly. The public
   * founder page now reads its image from `src/config/publicImages.ts`
   * (`public/photos/founder-portrait.jpg`), which falls back to the brand mark
   * until the approved file exists.
   */
  photo: '/photos/founder-portrait.jpg',
} as const;

export default FOUNDER;
