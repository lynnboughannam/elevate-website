/* Elevate Estates — Video Studio: tiny Supabase client (REST, no SDK)
   Matches the website's style: plain fetch against Supabase REST / Auth / Storage. */
(function () {
  'use strict';
  // >>> Set these to the website's Supabase project (same values data.js uses). <<<
  var CFG = window.VS_CONFIG || {
    url: 'https://ikbwslamhyimdcduojuv.supabase.co',
    anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlrYndzbGFtaHlpbWRjZHVvanV2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY2ODk5NTUsImV4cCI6MjA5MjI2NTk1NX0.KjzD0FJw0rjkAtU7uGmNcFdQv0Fz4S8MbqMOb3vN8r0'
  };
  var KEY = 'vs_session_v1';
  var session = null;
  try { session = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}

  function save(s) {
    session = s;
    try { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); } catch (e) {}
  }
  function store(json) {
    if (!json || !json.access_token) throw new Error((json && (json.error_description || json.msg || json.message)) || 'Sign-in failed');
    save({ access_token: json.access_token, refresh_token: json.refresh_token, expires_at: Math.floor(Date.now() / 1000) + (json.expires_in || 3600), user: json.user });
    return session;
  }
  async function auth(path, body) {
    var r = await fetch(CFG.url + '/auth/v1/' + path, {
      method: 'POST', headers: { apikey: CFG.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(j.error_description || j.msg || j.message || ('Error ' + r.status));
    return j;
  }
  var refreshing = null;
  async function token() {
    if (!session) throw new Error('NOT_SIGNED_IN');
    if (session.expires_at - Date.now() / 1000 > 90) return session.access_token;
    if (!refreshing) refreshing = auth('token?grant_type=refresh_token', { refresh_token: session.refresh_token })
      .then(store).catch(function (e) { save(null); throw new Error('NOT_SIGNED_IN'); })
      .finally(function () { refreshing = null; });
    await refreshing;
    return session.access_token;
  }
  async function headers(extra) {
    var h = { apikey: CFG.anonKey, Authorization: 'Bearer ' + await token() };
    for (var k in extra) h[k] = extra[k];
    return h;
  }
  async function rest(path, o) {
    o = o || {};
    var h = await headers({ 'Content-Type': 'application/json' });
    if (o.prefer) h.Prefer = o.prefer;
    var r = await fetch(CFG.url + '/rest/v1/' + path, { method: o.method || 'GET', headers: h, body: o.body ? JSON.stringify(o.body) : undefined });
    if (r.status === 401) { save(null); throw new Error('NOT_SIGNED_IN'); }
    var txt = await r.text(), j = txt ? JSON.parse(txt) : null;
    if (!r.ok) throw new Error((j && (j.message || j.hint)) || ('Error ' + r.status));
    return j;
  }
  function enc(path) { return path.split('/').map(encodeURIComponent).join('/'); }
  async function upload(bucket, path, blob, contentType, onProgress) {
    var tk = await token();
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest();
      x.open('POST', CFG.url + '/storage/v1/object/' + bucket + '/' + enc(path));
      x.setRequestHeader('apikey', CFG.anonKey);
      x.setRequestHeader('Authorization', 'Bearer ' + tk);
      x.setRequestHeader('x-upsert', 'true');
      x.setRequestHeader('Content-Type', contentType || blob.type || 'application/octet-stream');
      x.upload.onprogress = function (e) { if (onProgress && e.lengthComputable) onProgress(e.loaded / e.total); };
      x.onload = function () {
        if (x.status >= 200 && x.status < 300) resolve(path);
        else { var m = 'Upload failed (' + x.status + ')'; try { m = JSON.parse(x.responseText).message || m; } catch (e) {} reject(new Error(m)); }
      };
      x.onerror = function () { reject(new Error('Upload failed — check your connection')); };
      x.send(blob);
    });
  }
  async function signedUrl(bucket, path, expires) {
    var r = await fetch(CFG.url + '/storage/v1/object/sign/' + bucket + '/' + enc(path), {
      method: 'POST', headers: await headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ expiresIn: expires || 3600 })
    });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok || !j.signedURL) throw new Error(j.message || 'Could not open the file');
    return CFG.url + '/storage/v1' + j.signedURL;
  }
  async function list(bucket, prefix) {
    var r = await fetch(CFG.url + '/storage/v1/object/list/' + bucket, {
      method: 'POST', headers: await headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefix: prefix || '', limit: 500, sortBy: { column: 'name', order: 'asc' } })
    });
    if (!r.ok) throw new Error('Could not list files');
    return r.json();
  }
  async function remove(bucket, paths) {
    var r = await fetch(CFG.url + '/storage/v1/object/' + bucket, {
      method: 'DELETE', headers: await headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ prefixes: paths })
    });
    if (!r.ok) throw new Error('Could not delete');
  }

  window.VSupa = {
    config: CFG,
    get session() { return session; },
    get userId() { return session && session.user && session.user.id; },
    get email() { return session && session.user && session.user.email; },
    signIn: async function (email, password) { return store(await auth('token?grant_type=password', { email: email, password: password })); },
    signOut: async function () {
      try { if (session) await fetch(CFG.url + '/auth/v1/logout', { method: 'POST', headers: await headers({}) }); } catch (e) {}
      save(null);
    },
    resetPassword: function (email) { return auth('recover', { email: email }); },
    url: CFG.url, anonKey: CFG.anonKey, token: token,
    rest: rest, upload: upload, signedUrl: signedUrl, list: list, remove: remove,
    publicUrl: function (bucket, path) { return CFG.url + '/storage/v1/object/public/' + bucket + '/' + enc(path); },
    me: async function () {
      var r = await rest('vs_agents?select=*&user_id=eq.' + window.VSupa.userId);
      return r && r[0];
    }
  };
})();
