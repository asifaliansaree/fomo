/* Every call to the server goes through here. */

export const API = {
  async req(method, url, body) {
    const opt = { method, headers: { Accept: 'application/json' }, credentials: 'same-origin' };
    if (method !== 'GET') opt.headers['X-Fomo-Client'] = 'web';
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    let res;
    try { res = await fetch(url, opt); } catch (e) {
      throw { status: 0, code: 'network', message: 'Can’t reach the fomo server. Check it is running (npm start).' };
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* empty body */ }
    if (!res.ok) throw Object.assign({ status: res.status }, (data && data.error) || { code: 'http_' + res.status, message: `Something went wrong (${res.status}).` });
    return data;
  },
  get(u) { return this.req('GET', u); },
  post(u, b) { return this.req('POST', u, b || {}); },
  put(u, b) { return this.req('PUT', u, b || {}); },
  patch(u, b) { return this.req('PATCH', u, b || {}); },
  del(u) { return this.req('DELETE', u); }
};
