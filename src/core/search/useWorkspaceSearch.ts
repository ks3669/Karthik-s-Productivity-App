import { useEffect, useMemo, useState } from 'react';
import { createWorkspaceSearch } from './searchEngine';
import { useSearchScope, useSemanticMatches } from './useSemanticMatches';
import { loadWorkspaceSearchData, readInitialWorkspaceSearchDataSync } from './workspaceSearchData';

const empty = { notes: [], reminders: [] };

export function useWorkspaceSearch(query: string, limit: number, open = true) {
  const context = useSearchScope();
  const [snapshot, setSnapshot] = useState(() => ({
    context, data: open && !context.locked ? readInitialWorkspaceSearchDataSync() : empty
  }));

  useEffect(() => {
    if (!open || context.locked) {
      setSnapshot({ context, data: empty });
      return;
    }
    let ticket = 0;
    const load = () => {
      const id = ++ticket;
      void loadWorkspaceSearchData().then(data => {
        if (id === ticket) setSnapshot({ context, data });
      });
    };
    load();
    window.addEventListener('playground:notes-updated', load);
    window.addEventListener('playground:reminders-updated', load);
    return () => {
      ticket++;
      window.removeEventListener('playground:notes-updated', load);
      window.removeEventListener('playground:reminders-updated', load);
    };
  }, [context, open]);

  const data = open && context === snapshot.context ? snapshot.data : empty;
  const active = !!query.trim() && data !== empty;
  const search = useMemo(() => active ? createWorkspaceSearch(data.notes, data.reminders) : null,
    [active, data]);
  const keywords = useMemo(() => search?.(query, limit) ?? empty, [search, query, limit]);
  const matches = useSemanticMatches(query, data.reminders, data.notes, active);
  return useMemo(() => search && matches.length ? search.enrich(keywords, matches, limit) : keywords,
    [search, keywords, matches, limit]);
}
