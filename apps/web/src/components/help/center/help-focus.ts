/**
 * Focus ring shared by the help center. Its own module so `mdx-components`
 * can use it without importing the shell (which imports the MDX map's types).
 */
import { RECORD_TITLE_LINK } from '@propertypro/ui/components/shared/record-row';

export const HELP_FOCUS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2';

/**
 * The record title link, with ONE ring. `RECORD_TITLE_LINK` carries an inset
 * ring (`ring-inset`) that `HELP_FOCUS`'s offset ring does not replace, so the
 * two merged drew over the text. Help rows take the outset ring from
 * `HELP_FOCUS`; the inset class is stripped from the shared string rather than
 * copied, so the rest of the look still follows it.
 */
export const HELP_TITLE_LINK = `${RECORD_TITLE_LINK.replace('focus-visible:ring-inset ', '')} ${HELP_FOCUS}`;
