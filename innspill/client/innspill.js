// Load this file from the agenda itself. Never include a code in script attributes.
(() => {
  'use strict';
  if (customElements.get('cph-innspill')) return;
  const script = document.currentScript;
  const meeting = script.dataset.meeting;
  const service = new URL(script.dataset.service);
  const slug = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
  const local = ['127.0.0.1','localhost'].includes(service.hostname);
  if (!slug.test(meeting || '') || service.username || service.password ||
      (service.protocol !== 'https:' && !local)) throw new Error('Kontroller møte og tjeneradresse.');
  const url = service.origin+'/api/meeting/'+meeting;
  const when = new Intl.DateTimeFormat('nb-NO',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Oslo'});
  const widgets = new Set();
  const drafts = new Map();
  let list = [], revision = null, active = false, failed = false;
  let key = '', participant = '', busy = false, queued = false, lastCheck = 0;
  const options = () => ({credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store',
    redirect:'error', signal:AbortSignal.timeout(12000)});
  const paint = () => widgets.forEach(widget => widget.update());
  async function refresh() {
    if (!widgets.size || document.hidden) return;
    if (busy) {queued = true;return;}
    busy = true;
    try {
      const load = async query => {
        const res = await fetch(url+query,options());
        if (!res.ok) throw new Error('offline');
        return res.json();
      };
      const first = await load(revision == null ? '' : '?since='+revision);
      if (!first.unchanged) {
        const rows = first.list;
        let cursor = first.next;
        while (cursor) {
          const page = await load('?after='+cursor);
          rows.push(...page.list);
          cursor = page.next;
        }
        list = rows;
        revision = first.revision;
      }
      active = first.active;
      failed = false;
      lastCheck = Date.now();
    } catch {failed = true;}
    finally {
      busy = false;
      paint();
      if (queued) {queued = false;refresh();}
    }
  }
  setInterval(refresh,20000);
  document.addEventListener('visibilitychange',() => {if (!document.hidden) refresh();});
  function forget() {
    key = participant = '';
    for (const widget of widgets) {
      widget.code.value = widget.person.value = '';
    }
    paint();
  }
  window.addEventListener('pagehide',forget);
  const css = [
    ':host{display:block;margin:12px 0;line-height:1.45;text-align:left;font-size:1rem;color:var(--ink,#1b2530)}',
    '*{box-sizing:border-box} [hidden]{display:none!important}',
    'details{border-block-start:1px solid var(--line,#dbe2ea);padding:2px 0}',
    'summary{cursor:pointer;padding:10px 0;font-weight:650;color:var(--accent,#275a8c)}',
    'article{border-left:3px solid var(--line,#dbe2ea);padding:0 0 0 12px;margin:5px 0 16px;overflow-wrap:anywhere}',
    'p{margin:4px 0 9px} article p{white-space:pre-wrap} time,small{color:var(--muted,#526274);font-size:.92em}',
    'time{margin-left:.65em;display:inline-block}form{padding:16px;border-radius:8px;background:var(--surface,#f4f7fa)}',
    '.who{display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:10px}.who label{flex:1 1 190px}',
    'label{display:block;font-weight:600} input,textarea,button{font:inherit;color:inherit;min-width:0;border-radius:6px}',
    'input,textarea{display:block;width:100%;font-weight:400;background:var(--bg,white);border:1px solid var(--muted,#647383);padding:9px;margin-top:4px}',
    'textarea{min-height:86px;resize:vertical}small{display:block;margin:7px 0 12px}button{cursor:pointer;font-weight:600;min-height:42px}',
    'button{background:var(--accent,#275a8c);color:var(--on-accent,white);border:0;padding:8px 16px}',
    'button[disabled]{opacity:.55;cursor:wait}button[type=button]{background:none;color:var(--accent,#275a8c);padding:5px 0;text-decoration:underline}',
    ':focus-visible{outline:3px solid var(--accent,#275a8c);outline-offset:3px}.notice{color:var(--danger,#a22e27)}',
    '.ok{color:var(--ok,#216441)}.notice:empty,.ok:empty,small:empty{display:none}'
  ].join('\n');

  class Innspill extends HTMLElement {
    connectedCallback() {
      const topic = this.getAttribute('sak');
      if (!slug.test(topic || '')) return;
      this.topic = topic;
      const draft = drafts.get(topic) || {body:'',name:'',open:false};
      drafts.set(topic,draft);
      this.draft = draft;
      const shadow = this.shadowRoot || this.attachShadow({mode:'open'});
      // Static template only. Names, text and dates are always inserted as text.
      shadow.innerHTML = '<style>'+css+'</style><details><summary>Innspill</summary>'+
        '<div id="rows"></div><small id="empty"></small><p id="notice" role="status" class="notice"></p>'+
        '<form autocomplete="off" hidden><div class="who"><label>Navn eller initialer'+
        '<input id="name" maxlength="60" required autocomplete="off"></label>'+
        '<label id="unlock">Møtekode<input id="code" type="password" maxlength="256" autocomplete="off"></label>'+
        '<button type="button" hidden>Glem kode og navn</button></div>'+
        '<label>Legg til innspill<textarea id="body" maxlength="1500" required rows="3" aria-describedby="privacy"></textarea></label>'+
        '<small id="privacy">Navnet og innspillet blir synlige for alle på nettet. Ikke del pasientopplysninger eller intern informasjon.</small>'+
        '<button type="submit">Publiser innspill</button></form><p id="result" role="status"></p></details>';
      const $ = selector => shadow.querySelector(selector);
      this.$ = $;
      this.person = $('#name');
      this.body = $('#body');
      this.code = $('#code');
      this.person.value = draft.name || participant;
      this.body.value = draft.body;
      $('details').open = draft.open;
      $('details').ontoggle = () => {
        if (!this.isConnected) return;
        draft.open = $('details').open;
        if (draft.open && Date.now()-lastCheck > 10000) refresh();
      };
      this.body.oninput = this.person.oninput = () => {
        draft.name = this.person.value;
        draft.body = this.body.value;
        draft.nonce = null;
        $('#result').textContent = '';
      };
      $('button[type=button]').onclick = () => {
        for (const d of drafts.values()) d.name = '';
        forget();
        this.code.focus();
      };
      $('form').onsubmit = e => {e.preventDefault();this.post();};
      this.rendered = -1;
      widgets.add(this);
      this.update();
      if (widgets.size === 1 && Date.now()-lastCheck > 5000) refresh();
    }
    disconnectedCallback() {widgets.delete(this);}
    update() {
      const $ = this.$;
      const rows = list.filter(row => row.topic === this.topic);
      if (this.rendered !== revision) {
        this.rendered = revision;
        $('summary').textContent = revision == null ? 'Innspill' : 'Innspill ('+rows.length+')';
        $('#rows').replaceChildren(...rows.map(row => {
          const article = document.createElement('article');
          const author = document.createElement('strong');
          const date = document.createElement('time');
          const text = document.createElement('p');
          author.textContent = row.name;
          date.dateTime = new Date(row.created).toISOString();
          date.textContent = when.format(row.created);
          text.textContent = row.body;
          article.append(author,date,text);
          return article;
        }));
      }
      $('#empty').textContent = revision == null ? (failed ? '' : 'Henter innspill …') :
        (rows.length ? '' : 'Ingen innspill ennå.');
      $('#notice').textContent = failed ? 'Får ikke oppdatert innspill. Prøver igjen automatisk.' :
        (revision != null && !active ? 'Dette møtet er stengt for nye innspill.' : '');
      $('form').hidden = !active;
      $('#unlock').hidden = !!key;
      this.code.required = !key;
      $('button[type=button]').hidden = !key;
      if (!this.person.value && participant && this.shadowRoot.activeElement !== this.person) this.person.value = participant;
      const sending = !!this.draft.sending;
      this.person.disabled = this.body.disabled = this.code.disabled = sending;
      $('button[type=submit]').disabled = sending;
      $('button[type=submit]').textContent = sending ? 'Publiserer …' : 'Publiser innspill';
    }
    async post() {
      const draft = this.draft;
      if (draft.sending || !active) return;
      const name = this.person.value.trim(), body = this.body.value.trim();
      const code = key || this.code.value.trim();
      if (!name || !body || !code) {
        this.$('#result').textContent = 'Fyll ut navn, innspill og møtekode.';
        return;
      }
      const id = draft.nonce ||= crypto.randomUUID();
      draft.sending = true;
      paint();
      let result, success = false;
      try {
        const res = await fetch(url,{...options(),method:'POST',headers:{'Content-Type':'application/json'},
          body: JSON.stringify({topic:this.topic,nonce:id,body,name,code})});
        if (res.ok) {
          key = code;
          participant = name;
          draft.body = draft.name = '';
          draft.nonce = null;
          success = true;
          result = 'Innspillet er publisert.';
          widgets.forEach(w => {w.code.value='';if (w.topic===this.topic) w.body.value='';});
        } else if (res.status===403) {
          key = '';
          this.code.value = '';
          result = 'Kontroller møtekoden og prøv igjen.';
        } else if (res.status===429) result = 'Vent et minutt før du prøver igjen.';
        else if (res.status===409) result = 'Møtet er stengt for nye innspill.';
        else if (res.status===400) result = 'Kontroller innlegget. Ikke ta med koder i teksten.';
        else throw new Error('offline');
      } catch {result = 'Kunne ikke bekrefte publisering. Du kan prøve igjen.';}
      draft.sending = false;
      widgets.forEach(w => {
        if (w.topic === this.topic) {
          w.$('#result').textContent = result;
          w.$('#result').className = success ? 'ok':'notice';
        }
      });
      paint();
      if (success) refresh();
    }
  }
  customElements.define('cph-innspill',Innspill);
})();
