'use strict';
const el = id => document.getElementById(id);
const format = new Intl.DateTimeFormat('nb-NO',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Oslo'});
let meeting, key = '', session = 0;
const message = (id, text, ok = false) => {
  el(id).textContent = text;
  el(id).className = 'msg ' + (ok ? 'ok':'bad');
};

async function call(path, data) {
  const res = await fetch('/api/'+path, {
    cache:'no-store', redirect:'error', credentials:'omit', signal:AbortSignal.timeout(12000),
    ...(data ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)} : {})
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}
function why(e) {
  if (e.message === '403') return 'Koden stemmer ikke. Prøv igjen.';
  if (e.message === '429') return 'Mange forsøk på kort tid. Prøv igjen om et minutt.';
  return 'Fikk ikke kontakt med tjenesten. Prøv igjen.';
}
function status(title, hint, ok) {
  el('status').textContent = title;
  el('hint').textContent = hint;
  el('status').parentElement.dataset.state = ok ? 'ok':'error';
}
async function start() {
  el('address').textContent = location.origin;
  try {
    const info = await call('status');
    if (!info.database) return status('Databasen er ikke klar', 'Kontroller at D1 er koblet til som DB og at migreringen er kjørt.');
    if (!info.ready) return status('Kontroller oppsettet', 'Velg to ulike hemmelige koder i Cloudflare. Møtekoden må ha minst 12 tegn og administratorkoden minst 20. Kontroller også møte-ID.');
    meeting = info.meeting;
    el('meeting').textContent = ' · '+meeting;
    status('Tjenesten er klar', 'Kopier adressen nedenfor når du skal koble innspill til møteprogrammet. Hold kodene adskilt fra adressen.', true);
    document.querySelectorAll('form input,form button').forEach(c => c.disabled = false);
  } catch { status('Fikk ikke kontakt', 'Prøv å laste siden på nytt.'); }
}
el('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(location.origin); message('copied','Adressen er kopiert.',true); }
  catch { message('copied','Marker og kopier adressen over.'); }
};
el('check').onsubmit = async event => {
  event.preventDefault();
  const code = el('key').value.trim();
  el('key').value = '';
  message('checked','');
  try {
    await call('check',{role:'member',code});
    message('checked','Møtekoden virker. Ingenting ble publisert.',true);
  } catch (e) { message('checked',why(e)); }
};
function logout() {
  session++;
  key = '';
  el('admin').value = '';
  el('key').value = '';
  el('login').hidden = false;
  el('controls').hidden = el('moderation').hidden = true;
  el('entries').replaceChildren();
  message('logged','');
  message('alert','');
}
async function refresh() {
  const token = session;
  const list = [];
  try {
    let after = 0;
    do {
      const page = await call('admin/'+meeting+'?after='+after,{action:'list',code:key});
      if (token !== session) return;
      list.push(...page.list);
      after = page.next;
    } while (after);
    el('entries').replaceChildren(...list.reverse().map(entry));
    const hidden = list.filter(i=>i.hidden).length;
    el('total').textContent = list.length ? 'Innspill · '+(list.length-hidden)+' synlige og '+hidden+' skjulte' : 'Ingen innspill ennå';
    el('controls').hidden = el('moderation').hidden = false;
    el('login').hidden = true;
    message('alert','');
  } catch (e) {
    if (token !== session) return;
    logout();
    message('logged',why(e));
  }
}
function entry(row) {
  const article = document.createElement('article');
  if (row.hidden) article.className = 'hidden';
  const title = document.createElement('strong');
  title.textContent = row.name + ' · ' + row.topic + (row.hidden?' · Skjult':'');
  const time = document.createElement('time');
  time.dateTime = new Date(row.created).toISOString();
  time.textContent = format.format(row.created);
  const p = document.createElement('p');
  p.textContent = row.body;
  const action = document.createElement('button');
  action.type = 'button';
  action.textContent = row.hidden ? 'Vis offentlig igjen' : 'Skjul innspill';
  action.onclick = async () => {
    const token = session;
    action.disabled = true;
    try {
      await call('admin/'+meeting, {action:'visibility',id:row.id,hidden:!row.hidden,code:key});
      if (token === session) await refresh();
    } catch(e) {
      if (token === session) { message('alert',why(e)); action.disabled = false; }
    }
  };
  article.append(title,time,p,action);
  return article;
}
el('login').onsubmit = event => {
  event.preventDefault();
  session++;
  key = el('admin').value.trim();
  el('admin').value = '';
  refresh();
};
el('refresh').onclick = refresh;
el('logout').onclick = logout;
window.addEventListener('pagehide',logout);
start();
