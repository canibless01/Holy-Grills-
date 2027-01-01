/**
 * Founder identity, supplied by the owner.
 * ============================================================================
 * Owner-confirmed details:
 *   · Blessing Oluwasegun, a mechanical engineering student at FUTA.
 *   · Goes by the nickname Canibless, and is the lead designer at Canibless.
 *   · Works as a brand strategist, helping businesses build detailed plans for
 *     positioning themselves in the hearts of their prospects.
 *   · Founder and CEO of Holy Grills, and part of a team rather than a solo
 *     operation.
 *
 * Everything published about him lives in this one object, so a correction is a
 * single edit. No education claims, awards or history beyond the lines above.
 */
export const FOUNDER = {
  name: 'Blessing Oluwasegun',
  nickname: 'Canibless',
  role: 'Founder & CEO',
  shortName: 'Blessing',
  discipline: 'Mechanical engineering student, FUTA',
  /** The design brand he leads, and his role there. */
  brand: 'Canibless',
  brandRole: 'Lead designer',
  /**
   * Kept for callers that referenced the portrait path directly. The public
   * founder page reads its image from `src/config/publicImages.ts`
   * (`public/photos/founder-portrait.jpg`), which falls back to the brand panel
   * until the approved file exists.
   */
  photo: '/photos/founder-portrait.jpg',
} as const;

export default FOUNDER;
