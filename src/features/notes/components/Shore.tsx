import { useOptionalAppTheme } from '../../../core/theme/ThemeContext';
import { Sky } from '../../../core/ui/Sky';

/**
 * All the room that a short list leaves free, with the sea of Home in it. Below a long list it is only the room
 * that the last notes need to come to rest. Whoever has turned the picture off has a plain page.
 */
export function Shore({ isEmpty }: { isEmpty: boolean }) {
  const hasPicture = (useOptionalAppTheme()?.settings.backdrop ?? 'picture') === 'picture';
  return <div className="note-shore">{hasPicture && !isEmpty && <Sky sailed={0} />}</div>;
}
