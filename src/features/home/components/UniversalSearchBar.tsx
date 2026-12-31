import { FindBar, type FindWays } from './FindBar';
import { FindRest } from './FindRest';
import type { HomeLine } from '../homeLine';

interface UniversalSearchBarProps extends FindWays {
  takenBack?: { words: string } | null;
  typed?: HomeLine;
}

/** The white line behind the number on Home, where the search is there from the start. */
export const UniversalSearchBar = (props: UniversalSearchBarProps) => <FindBar {...props} Rest={FindRest} />;
