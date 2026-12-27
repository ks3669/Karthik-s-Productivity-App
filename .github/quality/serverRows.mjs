import { ServerRows, Signals } from '../../src/core/storage/pretendServer.ts';

/** Tells open devices what another one saved. It refuses everybody whose account no walk has added with `follow`. */
export const signals = new Signals();

/** The saved rows of one account, as the pretend server of the unit tests has them. */
export function serverRows(saved = {}) {
  const rows = new ServerRows();
  for (const [key, value] of Object.entries(saved)) rows.set(key, value);
  return rows;
}

/** Answers a page that reads or saves these rows. */
export async function answerRows(route, rows) {
  const request = route.request();
  const response = rows.answer(request.url(), { method: request.method(), headers: request.headers(), body: request.postData() });
  return route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() });
}
