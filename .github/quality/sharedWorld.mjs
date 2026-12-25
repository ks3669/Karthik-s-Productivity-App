/** What the database says when it refuses something. */
class Refusal extends Error {}
const no = message => { throw new Refusal(message); };

/**
 * Stands in for the database in the checks for shared notes: a few made-up people and one shared world.
 * It gives the answers and the refusals of `supabase/contributions.sql`, so two browsers can share a note.
 * That file has its own tests. Here it only decides what the pages get to see.
 */
export function sharedWorld() {
  const mail = name => name + '@example.invalid';
  const people = ['mia', 'sam', 'ann', 'ben', 'cat', 'samira', 'kim'];
  const docs = new Map();
  const shares = new Map();
  let notices = [];
  let count = 0;
  /** Everything that was asked for: who, what for and with which words. */
  const asked = [];
  const id = kind => `${kind}-${++count}`;
  const isOn = share => share.state === 'accepted' || share.state === 'pending';
  const on = doc => [...shares.values()].filter(share => share.doc === doc.id);
  const change = (doc, more) => Object.assign(doc, { revision: doc.revision + 1, changed: ++count }, more);

  function addDoc(owner, title, bodies, more = {}) {
    const doc = { id: id('doc'), owner, title, source: null, revision: 1, edited: false, merged: null, readers: [], changed: ++count,
      lines: bodies.map((body, index) => ({ id: index + 1, body, version: 1, by: owner })), ...more };
    docs.set(doc.id, doc);
    return doc;
  }
  function addShare(doc, guest, state = 'accepted', access = 'write', attention = null) {
    const share = { id: id('share'), doc: doc.id, owner: doc.owner, guest, state, access, attention, named: true, changed: ++count };
    shares.set(share.id, share);
    return share;
  }
  /** Somebody's account ends. Every owner who shared something with them is told. */
  function removePerson(name, reason = 'deleted') {
    for (const share of [...shares.values()].filter(one => one.guest === name && isOn(one))) {
      const doc = docs.get(share.doc);
      shares.delete(share.id);
      notices.push({ id: id('notice'), share: share.id, doc: doc.id, owner: doc.owner, name, reason });
      change(doc);
    }
  }

  const listed = (share, me) => {
    const doc = docs.get(share.doc);
    const mine = share.owner === me;
    return { id: share.id, doc: doc.id, title: doc.title, owner: mine, source: mine ? doc.source : null,
      people: on(doc).filter(one => one.state === 'accepted').length + 1, state: share.state, access: share.access,
      unread: share.attention === me, name: mine ? share.guest : share.owner };
  };
  const newestFirst = (a, b) => Math.max(b.changed, docs.get(b.doc).changed) - Math.max(a.changed, docs.get(a.doc).changed);
  const mine = me => [...shares.values()].filter(share => share.owner === me || share.guest === me).sort(newestFirst);

  function text(share, me, known) {
    const doc = docs.get(share.doc);
    const isOwner = share.owner === me;
    const guests = on(doc).filter(one => one.state === 'accepted' || (isOwner && one.state === 'pending'));
    return { partial: false, revision: doc.revision, state: share.state, access: share.access, doc: doc.id, avatar: null,
      peer: isOwner ? share.guest : share.owner, told: isOwner || share.named,
      earlier: [...docs.values()].filter(old => old.merged === doc.id && (isOwner || old.readers.includes(me))).length,
      people: [
        { key: 'owner', name: doc.owner, role: 'owner', state: 'accepted', me: isOwner },
        ...guests.map(one => ({ key: one.id, name: isOwner || one.guest === me || one.named ? one.guest : null, role: one.access,
          state: one.state, me: one.guest === me }))
      ].map(person => person.me || known?.includes(person.key) ? person : { ...person, avatar: people.indexOf(person.name) + 1 }),
      lines: doc.lines.map(line => ({ id: line.id, body: line.body, version: line.version, mine: line.by === me,
        by: line.by === doc.owner ? 'owner' : guests.find(one => one.guest === line.by)?.id ?? null })) };
  }

  const answers = {
    search(me, { query }) {
      const found = people.filter(name => name !== me && (name.includes(query) || mail(name) === query));
      return found.slice(0, 5).map(name => ({ id: name, name, avatar: people.indexOf(name) + 1,
        email: query === name || query === mail(name) ? mail(name) : null }));
    },
    library(me, { known = [] }) {
      const items = mine(me).filter(share => share.state === 'accepted').map(share =>
        ({ ...listed(share, me), peer: share.owner === me ? share.guest : share.owner }));
      return { items, avatars: Object.fromEntries(items.filter(item => !known.includes(item.peer))
        .map(item => [item.peer, people.indexOf(item.peer) + 1])) };
    },
    count: (me, args) => mine(me).filter(share => share.attention === me).length +
      (args.notices ? notices.filter(notice => notice.owner === me).length : 0),
    inbox: (me, args) => ({
      items: mine(me).filter(share => share.owner === me || isOn(share) || share.attention === me).map(share => listed(share, me)),
      ...(args.notices ? { notices: notices.filter(notice => notice.owner === me).map(notice => {
        const doc = docs.get(notice.doc);
        return { ...notice, title: doc.title, source: doc.source, others: on(doc).filter(isOn).length, last: !on(doc).length,
          edited: doc.edited, earlier: [...docs.values()].filter(old => old.merged === doc.id).length };
      }) } : {})
    }),
    notice_text(me, args) {
      const notice = notices.find(one => one.id === args.id && one.owner === me) ?? no('unavailable');
      return docs.get(notice.doc).lines.map(line => line.body);
    },
    notice_done(me, args) {
      notices = notices.filter(notice => notice.owner !== me || !args.ids.includes(notice.id));
      return true;
    },
    invite(me, args) {
      const guest = people.find(name => name === args.recipient && (args.email ? mail(name) === args.email : name === args.handle));
      if (!guest || guest === me) no('invalid_invite');
      let doc = args.document ? docs.get(args.document) : undefined;
      if (args.document && doc?.owner !== me) no('unavailable');
      const before = doc && on(doc).find(share => share.guest === guest);
      if (before && isOn(before)) no('already_invited');
      if (!doc) {
        if ([...docs.values()].some(one => one.owner === me && one.source === args.source && !one.merged && on(one).some(isOn))) no('already_shared');
        doc = addDoc(me, args.title, args.lines, { source: args.source });
      } else change(doc);
      if (before) Object.assign(before, { state: 'pending', access: args.access, attention: guest, changed: ++count });
      return (before ?? addShare(doc, guest, 'pending', args.access, guest)).id;
    },
    combine(me, args) {
      const target = docs.get(args.document);
      const others = Object.keys(args.others).map(key => docs.get(key));
      if ([target, ...others].some(doc => doc?.owner !== me || doc.merged)) no('unavailable');
      if (target.revision !== args.revision || others.some(doc => doc.revision !== args.others[doc.id])) no('changed_copy');
      for (const doc of others) {
        doc.readers = on(doc).filter(share => share.state === 'accepted').map(share => share.guest);
        for (const share of on(doc)) {
          const twice = on(target).find(one => one.guest === share.guest);
          if (!twice) Object.assign(share, { doc: target.id, changed: ++count });
          else {
            if (share.access === 'read') twice.access = 'read';
            shares.delete(share.id);
          }
        }
        Object.assign(doc, { merged: target.id, source: null });
      }
      change(target, { source: target.source ?? args.source, revision: Math.max(target.revision, ...others.map(doc => doc.revision)) + 1 });
      return true;
    }
  };

  /** What can be done with one place on a note. `is` says who may do it, as the database does. */
  function onShare(me, action, args) {
    const share = shares.get(args.id);
    if (!share || (share.owner !== me && share.guest !== me)) no('unavailable');
    const doc = docs.get(share.doc);
    const isOwner = share.owner === me;
    const other = isOwner ? share.guest : share.owner;
    const becomes = state => {
      Object.assign(share, { state, attention: other, changed: ++count });
      change(doc);
      return true;
    };
    if (action === 'seen') {
      if (share.attention === me && share.state !== 'pending') share.attention = null;
      return true;
    }
    if (action === 'delete' && isOwner) {
      shares.delete(share.id);
      change(doc);
      return true;
    }
    if (action === 'delete_all' && isOwner) {
      for (const one of on(doc)) shares.delete(one.id);
      docs.delete(doc.id);
      return true;
    }
    if (/^(accept|decline)$/.test(action) && !isOwner && share.state === 'pending') {
      if (action === 'accept') share.named = args.names === true;
      return becomes(action === 'accept' ? 'accepted' : 'declined');
    }
    if (action === 'revoke' && isOwner && isOn(share)) return becomes('revoked');
    if (action === 'leave' && !isOwner && share.state === 'accepted') return becomes('left');
    if (action === 'permission' && isOwner && share.state === 'accepted') {
      Object.assign(share, { access: args.access, attention: other, changed: ++count });
      change(doc);
      return true;
    }
    if (action === 'names' && !isOwner && share.state === 'accepted') {
      share.named = true;
      change(doc);
      return true;
    }
    if (!isOwner && share.state !== 'accepted') no('unavailable');
    const old = [...docs.values()].filter(one => one.merged === doc.id && (isOwner || one.readers.includes(me)));
    if (action === 'previous') return args.copy
      ? (old.find(one => one.id === args.copy) ?? no('unavailable')).lines.map(line => line.body)
      : old.map(one => ({ id: one.id, changed: '2026-11-30T12:00:00Z', names: isOwner ? one.readers : [] }));
    if (action === 'delete_previous' && isOwner && old.some(one => one.id === args.copy)) {
      docs.delete(args.copy);
      change(doc);
      return true;
    }
    if (action === 'open') return doc.revision === args.revision ? { unchanged: true } : text(share, me, args.known);
    if (action !== 'document') no('unavailable');
    if (!isOwner && share.access !== 'write') no('read_only');
    if (args.revision !== doc.revision) return { ...text(share, me, args.known), saved: false };
    const before = doc.lines;
    change(doc, { edited: true, lines: args.lines.map((line, index) => typeof line === 'number'
      ? before[line - 1] : { id: ++count * 100 + index, body: line, version: 1, by: me }) });
    return { ...text(share, me, args.known), saved: true };
  }

  return {
    asked, addDoc, addShare, removePerson, docs, shares,
    /** Lets somebody do something without a page of their own. */
    does: (who, action, args = {}) => (answers[action] ? answers[action](who, args) : onShare(who, action, args)),
    /** Set this to keep an answer waiting, or to break the connection by giving back `false`. */
    before: undefined,
    only: action => asked.filter(call => call.action === action)
  };
}

/** Signs a browser in as one of these people. Everything stays on this computer. */
export async function signIn(context, origin, world, who, saved = {}) {
  const rows = new Map(Object.entries(saved));
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/auth') return route.fulfill({ json: { ok: true, access_token: 'token-' + who,
      expires_at: Date.now() / 1000 + 3600, user: { id: who, email: who + '@example.invalid', user_metadata: { username: who } } } });
    if (url.pathname.endsWith('/rpc/account_device_key')) return route.fulfill({ json: Buffer.alloc(32, 1).toString('base64') });
    if (url.pathname.includes('/rpc/smart_search_')) return route.fulfill({ status: 404, json: {} });
    if (url.pathname.endsWith('/playground_kv')) {
      if (request.method() === 'GET') return route.fulfill({ json: [...rows].map(([key, value]) =>
        ({ key, value, updated_at: '2026-01-01T12:00:00+00:00' })) });
      for (const row of [request.postDataJSON()].flat()) rows.set(row.key, row.value);
      return route.fulfill({ status: 201 });
    }
    if (url.pathname.endsWith('/rpc/contribution')) {
      // The database knows from the signed session who asks. Nothing in the request can say it.
      const me = request.headers().authorization?.replace('Bearer token-', '');
      const { action, args } = request.postDataJSON();
      world.asked.push({ who: me, action, args });
      if (await world.before?.({ who: me, action, args }) === false) return route.abort();
      try {
        return await route.fulfill({ json: world.does(me, action, args) });
      } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        return route.fulfill({ status: 400, json: { message: error.message } });
      }
    }
    if (url.origin === origin) return route.fulfill({ json: { available: false } });
    return url.hostname === 'mock.supabase.co' ? route.fulfill({ json: [] }) : route.abort();
  });
  return rows;
}
