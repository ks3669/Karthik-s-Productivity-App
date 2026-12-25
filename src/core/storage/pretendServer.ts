/**
 * Only for tests: the saved rows of one account on a pretend server. Like the real database, it
 * gives a row a new version with every change. When a request names a version, it changes the row
 * only if that is still the one it has. `set` is what a device does that does not ask for it.
 */
export class ServerRows extends Map<string, unknown> {
  private readonly versions = new Map<string, string>();
  private static changes = 0;

  override set(key: string, value: unknown): this {
    ServerRows.changes += 1;
    this.versions.set(key, `2026-12-25T07:00:00.${String(ServerRows.changes).padStart(6, '0')}+00:00`);
    // What a test does with its own copy of the value later must not change the server's.
    return super.set(key, structuredClone(value));
  }

  versionOf(key: string): string | undefined {
    return this.has(key) ? this.versions.get(key) : undefined;
  }

  /** Answers a request for these rows the way PostgREST does. */
  answer(address: string, init?: RequestInit): Response {
    const { searchParams } = new URL(address);
    const prefer = new Headers(init?.headers).get('Prefer') ?? '';
    const method = init?.method ?? 'GET';
    if (method === 'GET') {
      const keys = searchParams.get('key')?.slice('in.('.length, -1).split(',');
      const isWanted = readFilter(searchParams.get('updated_at'));
      if (!isWanted) return Response.json({ code: 'PGRST100', message: 'failed to parse filter' }, { status: 400 });
      return Response.json([...this]
        .filter(([key]) => (!keys || keys.includes(key)) && isWanted(this.versionOf(key)!))
        .map(([key, value]) => ({ key, value, updated_at: this.versionOf(key) })));
    }
    const changed = (keys: string[], status: number) => prefer.includes('return=representation')
      ? Response.json(keys.map((key) => ({ key, updated_at: this.versionOf(key) })), { status })
      : new Response(null, { status: status === 200 ? 204 : status });
    const body = String(init?.body);
    // Like the real database, it only takes whole characters.
    if (/\\u(0000|d[89a-f])/.test(body.replaceAll('\\\\', ''))) {
      return Response.json({ code: '22P02', message: 'invalid input syntax for type json' }, { status: 400 });
    }
    if (method === 'PATCH') {
      const [key, version] = ['key', 'updated_at'].map((name) => searchParams.get(name)?.replace(/^eq\./, ''));
      if (!key || !this.has(key) || (version && version !== this.versionOf(key))) return changed([], 200);
      this.set(key, (JSON.parse(body) as { value: unknown }).value);
      return changed([key], 200);
    }
    const rows = [JSON.parse(body)].flat() as { key: string; value: unknown }[];
    const added = prefer.includes('ignore-duplicates') ? rows.filter(({ key }) => !this.has(key)) : rows;
    added.forEach(({ key, value }) => this.set(key, value));
    return changed(added.map(({ key }) => key), 201);
  }
}

/** Reads `gt."…"` and `not.in.("…","…")`. A filter that is something else is null, as an error. */
function readFilter(filter: string | null): ((version: string) => boolean) | null {
  if (filter === null) return () => true;
  if (filter.startsWith('gt.')) return (version) => version > filter.slice('gt.'.length);
  const list = /^not\.in\.\(("[^"]+"(?:,"[^"]+")*)\)$/.exec(filter)?.[1];
  return list ? (version) => !list.split(',').includes(`"${version}"`) : null;
}
