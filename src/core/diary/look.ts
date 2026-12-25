import type { AccountSettings } from '../theme/ThemeContext';
import { record, safely } from './record';

/** Writes in the action diary that they changed how the app looks. */
export const recordLook = safely(({ palette, homeMode, snowEffect }: Partial<AccountSettings>) => {
  if (palette) record('app.look', null, { look: 'colors' });
  if (homeMode) record('app.look', null, { look: homeMode });
  if (snowEffect !== undefined) record('app.look', null, { look: 'snow', to: snowEffect ? 'on' : 'off' });
});
