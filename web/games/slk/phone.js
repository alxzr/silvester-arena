// Stadt, Land, Knall – Handy: drei Antworten tippen (und zünden), danach fremde Antworten bewerten.
import { esc, h } from '../../phone/ui.js';
import { liveInput, header, remember, ART } from '../../phone/kit.js';
import { icon } from '../../shared/icons.js';
import { autoCheck, cleanAnswer, MAX_LEN, POINTS } from './logic.js';

const store = {
  get(k) { try { return JSON.parse(sessionStorage.getItem(k) ?? 'null'); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* egal */ } },
};

export const views = {
  'slk.write'(el, d, api) {
    const cats = d.cats ?? [];
    const max = d.maxLength ?? MAX_LEN;
    const fields = cats.map((c, i) => `
      <label class="slk-field ${c.funny ? 'funny' : ''}">
        <span class="slk-flabel"><b>${esc(c.label)}</b><em>${c.funny ? 'Party' : 'Klassiker'}</em></span>
        <span class="slk-entry"><span aria-hidden="true">${esc(d.letter)}</span>
        <input type="text" data-i="${i}" maxlength="${max}" autocomplete="off" autocapitalize="sentences" autocorrect="on" spellcheck="true"
          enterkeyhint="${i < cats.length - 1 ? 'next' : 'done'}" placeholder="${esc(d.letter)} …"></span>
        <small class="slk-warn"></small>
      </label>`).join('');
    const wrap = h(`<div class="kit slk-phone slk-write">${header(d)}<div class="timerbar"><div></div></div>
      <div class="slk-ptop"><div class="slk-pletter"><small>Buchstabe</small><b>${esc(d.letter)}</b></div>
        <p class="slk-prule">Alle drei Felder voll?<br><b>Dann zünden!</b></p>
        <div class="slk-pknall" hidden></div></div>
      ${fields}
      <button class="kit-send slk-go"></button></div>`);
    const inputs = [...wrap.querySelectorAll('input')];
    const btn = wrap.querySelector('.slk-go');
    const banner = wrap.querySelector('.slk-pknall');
    let knaller = d.knaller ?? null;
    // Zwischenstand: übersteht Neuladen (Tab) und Gerätewechsel (der TV kennt den letzten Entwurf)
    const key = `slk-${d.seed ?? 0}-${d.round}`;
    const local = store.get(key);
    inputs.forEach((inp, i) => { inp.value = String(local?.[i] || d.values?.[i] || '').slice(0, max); });
    const texts = () => inputs.map((inp) => cleanAnswer(inp.value));

    const refresh = () => {
      const t = texts();
      inputs.forEach((inp, i) => {
        const why = autoCheck(t[i], d.letter);
        const bad = why === 'letter' || why === 'article';
        inp.classList.toggle('bad', bad);
        inp.classList.toggle('ok', !!t[i] && !bad);
        inp.closest('.slk-field').querySelector('.slk-warn').textContent = why === 'article' ? 'Nur ein Artikel – zählt so nicht' : bad ? `Beginnt nicht mit ${d.letter} – zählt so nicht` : '';
      });
      const missing = t.filter((x) => !x).length;
      banner.hidden = !knaller;
      banner.innerHTML = knaller ? `${ART.bang}<span><b>${esc(knaller)}</b> hat gezündet – schnell!</span>` : '';
      wrap.classList.toggle('knalled', !!knaller);
      if (wrap.dataset.sent) return;
      if (knaller) {
        btn.disabled = false;
        btn.innerHTML = missing ? `Abgeben (${missing} leer)` : `${icon('check')} Fertig – abgeben`;
        btn.className = 'kit-send slk-go';
      } else {
        btn.disabled = missing > 0;
        btn.innerHTML = missing ? `${icon('lock')} Noch ${missing} ${missing === 1 ? 'Feld' : 'Felder'} …` : `${ART.cracker} KNALL!`;
        btn.className = `kit-send slk-go ${missing ? '' : 'armed'}`;
      }
    };

    let draftTimer = 0;
    let lastDraft = 0;
    let sentDraft = null;
    const sendDraft = () => {
      clearTimeout(draftTimer);
      draftTimer = 0;
      const t = texts();
      const s = JSON.stringify(t);
      if (s === sentDraft) return;
      sentDraft = s;
      lastDraft = Date.now();
      api.game({ action: 'draft', round: d.round, value: t });
    };
    if (texts().some(Boolean)) sendDraft();
    inputs.forEach((inp, i) => {
      inp.addEventListener('input', () => {
        store.set(key, inputs.map((x) => x.value));
        refresh();
        // gedrosselt: auch wer bis zum Schluss tippt, hat einen frischen Stand beim TV
        if (!draftTimer) draftTimer = setTimeout(sendDraft, Math.max(0, 400 - (Date.now() - lastDraft)));
      });
      // Tastatur: aktives Feld samt Buchstabe ganz über den klebenden Knall-Knopf holen (scroll-margin in phone.css)
      inp.addEventListener('focus', () => setTimeout(() => { if (document.activeElement === inp) inp.scrollIntoView({ block: 'nearest' }); }, 60));
      inp.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        if (inputs[i + 1]) inputs[i + 1].focus();
        else inp.blur();
      });
    });

    btn.onclick = () => {
      if (wrap.dataset.sent) return;
      const t = texts();
      if (!knaller && t.some((x) => !x)) return;
      clearTimeout(draftTimer);
      draftTimer = 0;
      wrap.dataset.sent = '1';
      wrap.classList.add('sent');
      inputs.forEach((x) => { x.disabled = true; });
      btn.disabled = true;
      btn.innerHTML = knaller ? `${icon('check')} Abgegeben` : `${ART.bang} Gezündet!`;
      if (!knaller) api.attention?.([60, 40, 120]);
      remember(d, t.map((x) => x || '—').join(' · '));
      api.game({ action: 'answer', round: d.round, value: { texts: t, knall: !knaller } });
    };
    refresh();
    el.append(wrap);
    api.attention([40]);
    const live = liveInput(wrap, d, { destroy: () => { if (!wrap.dataset.sent) sendDraft(); clearTimeout(draftTimer); } });
    return {
      ...live,
      update(next) {
        if (!live.update(next)) return false;
        // TV kennt einen anderen Stand (z. B. Entwurf während einer Pause verworfen): erneut schicken
        if (!wrap.dataset.sent && JSON.stringify(next.values ?? null) !== sentDraft && texts().some(Boolean)) {
          sentDraft = null;
          sendDraft();
        }
        if ((next.knaller ?? null) !== knaller) {
          knaller = next.knaller ?? null;
          if (knaller) api.attention?.([90, 50, 90, 50, 90]);
          refresh();
        }
        return true;
      },
    };
  },

  'slk.judge'(el, d, api) {
    const items = d.items ?? [];
    const votes = { ...(d.draft?.votes ?? {}) };
    let lol = d.draft?.lol ?? null;
    const rows = items.map((it) => `
      <div class="slk-item" data-key="${esc(it.key)}">
        <div class="slk-itext">${esc(it.text)}${it.n > 1 ? `<small>${it.n}× genannt</small>` : ''}</div>
        <div class="slk-ibtns">
          <button class="slk-up" aria-label="gilt">${ART.thumbUp}<span>gilt</span></button>
          <button class="slk-down" aria-label="gilt nicht">${ART.thumbDown}<span>gilt nicht</span></button>
          ${d.funny ? `<button class="slk-lolb" aria-label="witzigste">${ART.lol}</button>` : ''}
        </div>
      </div>`).join('');
    // Zu zweit: je Runde nur ein „gilt nicht“ (vetoLeft = noch übrig; null = keine Grenze)
    const vetoLeft = Number.isInteger(d.vetoLeft) ? d.vetoLeft : null;
    const withdrawn = Number(d.withdrawn) > 0;
    const vetoHint = vetoLeft == null ? '' : withdrawn
      ? `<br><small class="slk-withdrawn">Ihr stimmt jetzt nur noch zu zweit ab – da zählt pro Runde nur ein ${ART.thumbDown}. ${Number(d.withdrawn) > 1 ? 'Die zuletzt gesetzten sind' : 'Dein zuletzt gesetztes ist'} zurückgenommen – bewerte neu.</small>`
      : vetoLeft > 0 ? `<br><small>Zu zweit hast du pro Runde nur ein ${ART.thumbDown} – setz es mit Bedacht.</small>` : `<br><small>Dein ${ART.thumbDown} für diese Runde ist verbraucht.</small>`;
    const mine = d.mine ? `Deine Antwort: <b>${esc(d.mine)}</b>${d.mineBad ? ` <span class="slk-mbad">(${esc(d.mineBad)})</span>` : ''}` : 'Du hast hier nichts eingetragen.';
    const wrap = h(`<div class="kit slk-phone slk-judge">${header(d)}<div class="timerbar"><div></div></div>
      <div class="slk-jtop"><span class="slk-pl">${esc(d.letter)}</span><b>${esc(d.cat)}</b></div>
      <p class="slk-jhint">Gilt das? Tipp bei jeder Antwort ${ART.thumbUp} oder ${ART.thumbDown}${d.funny ? `<br>${ART.lol} = witzigste Antwort (+${POINTS.lol})` : ''}${vetoHint}</p>
      <div class="slk-items">${rows}</div>
      <p class="slk-mine">${mine}</p>
      <button class="kit-send slk-vsend"></button></div>`);
    const send = wrap.querySelector('.slk-vsend');
    const refresh = () => {
      for (const row of wrap.querySelectorAll('.slk-item')) {
        const k = row.dataset.key;
        row.querySelector('.slk-up').classList.toggle('on', votes[k] === true);
        const down = row.querySelector('.slk-down');
        down.classList.toggle('on', votes[k] === false);
        // Veto aufgebraucht: weitere „gilt nicht“ sind gesperrt (das gesetzte lässt sich zurücknehmen)
        const locked = vetoLeft != null && votes[k] !== false && downs() >= vetoLeft;
        down.classList.toggle('locked', locked);
        if (!wrap.dataset.sent) down.disabled = locked;
        row.querySelector('.slk-lolb')?.classList.toggle('on', lol === k);
        for (const button of row.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.classList.contains('on')));
        row.classList.toggle('yes', votes[k] === true);
        row.classList.toggle('no', votes[k] === false);
      }
      const open = items.filter((it) => typeof votes[it.key] !== 'boolean').length;
      if (wrap.dataset.sent) return;
      send.disabled = open > 0;
      send.innerHTML = open ? `${icon('lock')} Noch ${open} bewerten …` : `Abstimmung abgeben`;
    };
    const downs = () => items.filter((it) => votes[it.key] === false).length;
    const draft = () => api.game({ action: 'draft', round: d.round, value: { votes, lol } });
    for (const row of wrap.querySelectorAll('.slk-item')) {
      const k = row.dataset.key;
      row.querySelector('.slk-up').onclick = () => { votes[k] = true; refresh(); draft(); };
      row.querySelector('.slk-down').onclick = () => {
        if (vetoLeft != null && votes[k] !== false && downs() >= vetoLeft) return;
        votes[k] = false;
        refresh();
        draft();
      };
      const l = row.querySelector('.slk-lolb');
      if (l) l.onclick = () => { lol = lol === k ? null : k; api.attention?.([15]); refresh(); draft(); };
    }
    send.onclick = () => {
      if (wrap.dataset.sent) return;
      wrap.dataset.sent = '1';
      wrap.classList.add('sent');
      wrap.querySelectorAll('button').forEach((x) => { x.disabled = true; });
      send.innerHTML = `${icon('check')} Abgegeben`;
      const up = items.filter((it) => votes[it.key]).length;
      remember(d, `${up} gilt · ${items.length - up} gilt nicht${lol != null ? ' · Lacher vergeben' : ''}`);
      api.game({ action: 'answer', round: d.round, value: { votes, lol } });
    };
    refresh();
    el.append(wrap);
    api.attention([40]);
    const live = liveInput(wrap, d);
    // Grenze geändert oder ein „gilt nicht“ zurückgenommen → neu aufbauen, damit genau der gewertete Stand zu sehen ist
    return { ...live, update: (next) => next.vetoLeft === d.vetoLeft && (next.withdrawn ?? 0) === (d.withdrawn ?? 0) && live.update(next) };
  },
};
