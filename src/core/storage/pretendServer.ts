/**
 * Only for tests: the saved rows of one account on a pretend server. Like the real database, it
 * gives a row a new version with every change. When a request names a version, it changes the row
 * only if that is still the one it has. `set` is what a device does that does not ask for it.
 */
export class ServerRows extends Map<string, unknown> {
  /** Two things that every device counts on. A test can take them away. */
  knowsItsVersions = true;
  canLeaveOut = true;
  /** Rows with a new time that nobody else can see yet, because the database is not done with them. */
  readonly unseen = new Set<string>();
  /** What the database does after every change. */
  afterSave: (row: SavedRow) => void = () => {};
  private readonly versions = new Map<string, string>();
  private static changes = 0;

  override set(key: string, value: unknown): this {
    ServerRows.changes += 1;
    // One millisecond after another, written the way the database does it.
    this.versions.set(key, new Date(Date.UTC(2026, 11, 25, 7) + ServerRows.changes).toISOString().replace('Z', '000+00:00'));
    // What a test does with its own copy of the value later must not change the server's.
    super.set(key, structuredClone(value));
    this.afterSave({ key, version: this.versionOf(key)!, size: JSON.stringify(value)?.length ?? 0 });
    return this;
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
      if (!isWanted || (!this.canLeaveOut && searchParams.get('updated_at')?.startsWith('not.'))) return Response.json({ code: 'PGRST100', message: 'failed to parse filter' }, { status: 400 });
      return Response.json([...this]
        .filter(([key]) => (!keys || keys.includes(key)) && !this.unseen.has(key) && isWanted(this.versionOf(key)!))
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
      if (!key || !this.has(key) || (version && !(this.knowsItsVersions && version === this.versionOf(key)))) return changed([], 200);
      this.set(key, (JSON.parse(body) as { value: unknown }).value);
      return changed([key], 200);
    }
    const rows = [JSON.parse(body)].flat() as { key: string; value: unknown }[];
    const added = prefer.includes('ignore-duplicates') ? rows.filter(({ key }) => !this.has(key)) : rows;
    added.forEach(({ key, value }) => this.set(key, value));
    return changed(added.map(({ key }) => key), 201);
  }
}

interface SavedRow { key: string; version: string; size: number }
type Answer = (text: string) => void;

/**
 * Only for tests: what Supabase Realtime does for this app. It tells every device that listens to an account when a
 * row was saved (`supabase/instant-devices.sql`). It speaks version 2.0.0 of the protocol. An account that it does
 * not know is refused, like somebody else's, or like all of them before the SQL was run.
 */
export class Signals {
  private readonly accounts = new Set<string>();
  private readonly listeners = new Map<Answer, string>();
  /** Every try to listen, with the name of the channel. */
  readonly joins: string[] = [];

  follow(uid: string, rows: ServerRows): void {
    this.accounts.add(topicOf(uid));
    rows.afterSave = (row) => this.tell(uid, row);
  }

  tell(uid: string, payload: unknown): void {
    for (const [answer, topic] of this.listeners) {
      if (topic === topicOf(uid)) answer(JSON.stringify([null, null, topic, 'broadcast', { event: 'saved', type: 'broadcast', payload }]));
    }
  }

  listening = (uid: string) => [...this.listeners.values()].filter((topic) => topic === topicOf(uid)).length;

  /** A device connects. Gives back what to do with its messages, and when it is gone. */
  open(answer: Answer): { hear: (text: string) => void; leave: () => void } {
    return {
      leave: () => void this.listeners.delete(answer),
      hear: (text) => {
        const [joinRef, ref, topic, event, payload] = JSON.parse(text) as [string, string, string, string, Join];
        const reply = (status: string, response: object) => answer(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status, response }]));
        if (event === 'phx_join') {
          this.joins.push(topic);
          if (!this.accounts.has(topic) || !payload.config?.private || !payload.access_token) {
            return reply('error', { reason: `Unauthorized: You do not have permissions to read from this Channel topic: ${topic}` });
          }
          this.listeners.set(answer, topic);
        }
        if (event === 'phx_leave') this.listeners.delete(answer);
        reply('ok', event === 'phx_join' ? { postgres_changes: [] } : {});
      }
    };
  }
}
interface Join { access_token?: string; config?: { private?: boolean } }
const topicOf = (uid: string) => `realtime:account:${uid}`;

/** Reads `gt."…"` and `not.in.("…","…")`. A filter that is something else is null, as an error. */
function readFilter(filter: string | null): ((version: string) => boolean) | null {
  if (filter === null) return () => true;
  if (filter.startsWith('gt.')) return (version) => version > filter.slice('gt.'.length);
  const list = /^not\.in\.\(("[^"]+"(?:,"[^"]+")*)\)$/.exec(filter)?.[1];
  return list ? (version) => !list.split(',').includes(`"${version}"`) : null;
}
