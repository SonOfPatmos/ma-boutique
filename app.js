/* Ma Boutique — application de gestion pour la boutique de Mathias.
   Fonctionne hors ligne. Les saisies sont gardées dans le téléphone et
   envoyées vers Google Sheets quand il y a du réseau. */
(function () {
  'use strict';
  var VERSION = '1.10.1';
  var E = window.BM_ENGINE;
  var MODES = ['Espèces', 'Wave', 'OM'];
  var UNITES = ['Pièce', 'Sachet', 'Paquet', 'Bouteille', 'Cannette', 'Boîte', 'Tas', 'Kg', 'Litre', 'Plateau'];
  var CATS = ['Alimentation', 'Boisson', 'Épicerie', 'Hygiène / Entretien', 'Fruits & Légumes', 'Divers'];
  var DEPENSES = ['Transport', 'Sachets / emballages', 'Électricité', 'Eau', 'Loyer', 'Taxe / patente', 'Crédit téléphone', 'Réparation', 'Autre'];

  // ---------- Stockage ----------
  function load(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { alert('Mémoire du téléphone pleine : impossible d\'enregistrer.'); return false; } }
  var events = load('bm_events', null);
  if (!events || !events.length) { events = [window.BM_SEED]; save('bm_events', events); }
  var R = load('bm_reglages', { syncUrl: '', token: '', depart: false });
  var synced = load('bm_synced', {});
  var S = E.compute(events);
  if (navigator.storage && navigator.storage.persist) { try { navigator.storage.persist(); } catch (e) { } }

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function nowTime() { var d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
  function addEvent(ev, jour) {
    ev.id = uid(); ev.jour = jour || today(); ev.ts = ev.jour + 'T' + nowTime() + '.' + String(Date.now() % 1000).padStart(3, '0');
    if (R.appareil) ev.par = R.appareil;
    events.push(ev); save('bm_events', events); S = E.compute(events); syncSoon(); return ev;
  }

  // ---------- Format ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { n = Math.round(n || 0); var s = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' '); return (n < 0 ? '−' : '') + s + ' F'; }
  function num(v) { v = String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.'); var n = parseFloat(v); return isNaN(n) ? null : n; }
  var JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  var MOIS = ['janv.', 'févr.', 'mars', 'avril', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  function dlong(j) { var d = new Date(j + 'T12:00:00'); var w = JOURS[d.getDay()]; return w.charAt(0).toUpperCase() + w.slice(1) + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()]; }
  function dshort(j) { if (!j) return ''; if (j === today()) return 'aujourd\'hui'; var d = new Date(j + 'T12:00:00'); return d.getDate() + ' ' + MOIS[d.getMonth()]; }
  function A(id) { return S.articles[id] || { nom: '?', unite: '', prix: 0, cmup: 0, stock: 0 }; }
  function P(id) { return S.personnes[id] || { nom: '?', solde: 0, histo: [] }; }
  function F(id) { return S.fournisseurs[id] || { nom: '' }; }

  function describe(e) {
    var m = e.mode ? ' (' + e.mode + ')' : '';
    function lignes(ls, prixKey) { return ls.map(function (l) { return l.qte + ' ' + A(l.art).nom; }).join(', '); }
    switch (e.type) {
      case 'init': return ['📂', 'Départ : données reprises du fichier Excel', ''];
      case 'credit': return ['📝', 'Crédit — ' + P(e.personne).nom + ' : ' + lignes(e.lignes), fmt(e.lignes.reduce(function (s, l) { return s + l.qte * l.prix; }, 0))];
      case 'paiement': return ['💵', P(e.personne).nom + (e.payeur && e.payeur !== e.personne ? ' — payé par ' + P(e.payeur).nom : ' a payé') + m, fmt(e.montant)];
      case 'groupe': return ['👥', 'Groupe « ' + (e.g.nom || '') + ' »' + (e.g.archive ? ' supprimé' : ''), ''];
      case 'achat': return ['🛒', 'Achat' + (e.fournisseur ? ' chez ' + F(e.fournisseur).nom : '') + ' : ' + lignes(e.lignes), fmt(e.lignes.reduce(function (s, l) { return s + l.montant; }, 0))];
      case 'comptageStock': return ['🔢', (e.depart ? 'Comptage de départ' : 'Comptage du stock') + ' (' + Object.keys(e.comptes).length + ' articles)', ''];
      case 'comptageCaisse': return ['💰', 'Comptage de l\'argent', fmt((e.esp || 0) + (e.wave || 0) + (e.om || 0))];
      case 'depense': return ['🚚', 'Dépense : ' + e.cat + (e.note ? ' — ' + e.note : '') + m, fmt(e.montant)];
      case 'perte': return ['💔', e.raison + ' : ' + lignes(e.lignes), ''];
      case 'pret': return ['🤝', 'Prêté à ' + P(e.personne).nom + m, fmt(e.montant)];
      case 'garde': return ['📥', 'Reçu de ' + P(e.personne).nom + ' (à rendre)' + m, fmt(e.montant)];
      case 'rendu': return ['📤', 'Rendu à ' + P(e.personne).nom + m, fmt(e.montant)];
      case 'soldePersonne': return ['✏️', 'Solde corrigé : ' + P(e.personne).nom, fmt(e.solde)];
      case 'paiementFournisseur': return ['🏭', 'Payé au fournisseur ' + F(e.fournisseur).nom + m, fmt(e.montant)];
      case 'prelevement': return ['👛', 'Pris pour moi' + (e.note ? ' — ' + e.note : '') + m, fmt(e.montant)];
      case 'apport': return ['➕', 'Ajouté mon argent' + m, fmt(e.montant)];
      case 'epargne': return ['🏦', (e.sens > 0 ? 'Mis de côté (épargne)' : 'Repris de l\'épargne') + m, fmt(e.montant)];
      case 'dime': return ['🙏', 'Dîme versée' + m, fmt(e.montant)];
      case 'fusion': return ['🔗', 'Doublon fusionné : « ' + (e.nomDe || '?') + ' » → « ' + A(e.vers).nom + ' »', ''];
      case 'dimeAjust': return ['✏️', 'Dîme à verser corrigée (' + (e.montant >= 0 ? '+' : '') + fmt(e.montant) + ')' + (e.note ? ' — ' + e.note : ''), ''];
      case 'article': return ['📦', 'Article : ' + (e.art.nom || A(e.art.id).nom), e.art.prix != null ? fmt(e.art.prix) : ''];
      case 'personne': return ['👤', 'Personne : ' + (e.p.nom || P(e.p.id).nom), ''];
      case 'fournisseur': return ['🏭', 'Fournisseur : ' + e.f.nom, ''];
      case 'reglages': return ['⚙︎', 'Réglages modifiés', ''];
      case 'annule': var r = events.filter(function (x) { return x.id === e.ref; })[0]; return ['↩︎', 'Annulation de : ' + (r && r.type !== 'annule' ? describe(r).slice(1).join(' ') + (r.par ? ' (saisi par ' + r.par + ')' : '') : '?'), ''];
    }
    return ['•', e.type, ''];
  }

  // ---------- Navigation ----------
  var view = document.getElementById('view');
  var cur = { name: 'home', p: {} };
  var form = {};
  var TITLES = { home: 'Ma Boutique', credit: 'Vente à crédit', paiement: 'On m\'a payé', achat: 'J\'ai acheté', compter: 'Je compte', autre: 'Autre', money: '', perte: 'Casse / maison', carnet: 'Carnet', personne: '', articles: 'Articles', article: 'Article', bilan: 'Bilan et dîme', dime: 'Verser la dîme', histo: 'Mes saisies', reglages: 'Réglages', caisse: 'Argent attendu', ventes: 'Ventes au comptant', multi: '' };
  var TAB = { home: 'home', carnet: 'carnet', personne: 'carnet', articles: 'articles', article: 'articles', bilan: 'bilan', dime: 'bilan', caisse: 'home', ventes: 'bilan', multi: 'carnet' };
  function go(name, p, replace) {
    cur = { name: name, p: p || {} }; form = {};
    var st = { name: name, p: cur.p };
    if (replace) history.replaceState(st, ''); else history.pushState(st, '');
    render(); window.scrollTo(0, 0);
  }
  window.addEventListener('popstate', function (ev) {
    closeSheet();
    var st = ev.state || { name: 'home', p: {} };
    cur = { name: st.name, p: st.p || {} }; form = {}; render();
  });
  function back() { if (history.state && history.state.name !== 'home') history.back(); else go('home', {}, true); }
  document.getElementById('btnBack').onclick = back;
  document.getElementById('btnGear').onclick = function () { go('reglages'); };
  Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) {
    b.onclick = function () { go(b.dataset.tab); };
  });

  function render() {
    var t = TITLES[cur.name];
    if (cur.name === 'personne') t = P(cur.p.id).nom;
    if (cur.name === 'money') t = MONEY[cur.p.kind].titre;
    if (cur.name === 'multi') t = cur.p.mode === 'rappel' ? 'Rappel pour plusieurs' : 'Paiement pour plusieurs';
    document.getElementById('title').textContent = t || 'Ma Boutique';
    document.getElementById('btnBack').style.visibility = cur.name === 'home' ? 'hidden' : 'visible';
    var tab = TAB[cur.name];
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) { b.classList.toggle('on', b.dataset.tab === tab); });
    SCREENS[cur.name]();
    renderSync();
  }
  function html(s) { view.innerHTML = s; }
  function $(sel) { return view.querySelector(sel); }
  function $$(sel) { return Array.prototype.slice.call(view.querySelectorAll(sel)); }
  function on(sel, evn, fn) { $$(sel).forEach(function (el) { el.addEventListener(evn, function (ev) { fn(el, ev); }); }); }

  var toastT;
  function toast(msg) {
    var t = document.getElementById('toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.add('hidden'); }, 2600);
  }
  var sheet = document.getElementById('sheet');
  function openSheet(inner, bind) {
    sheet.innerHTML = '<div>' + inner + '</div>'; sheet.classList.remove('hidden');
    sheet.onclick = function (ev) { if (ev.target === sheet) closeSheet(); };
    if (bind) bind(sheet);
  }
  function closeSheet() { sheet.classList.add('hidden'); sheet.innerHTML = ''; }
  function confirmBox(msg, okTxt, fn, danger) {
    openSheet('<h3>' + msg + '</h3><button class="btn ' + (danger ? 'danger' : '') + '" id="cOk">' + okTxt + '</button><button class="btn sec" id="cNo">Non, retour</button>', function (s) {
      s.querySelector('#cOk').onclick = function () { closeSheet(); fn(); };
      s.querySelector('#cNo').onclick = closeSheet;
    });
  }

  // ---------- Morceaux réutilisables ----------
  function dateChip() {
    var j = form.jour || today();
    return '<div class="row between" style="margin-bottom:8px"><span class="muted">Date</span>' +
      (form.jourEdit ? '<input type="date" class="inp" id="jourInp" style="max-width:210px;font-size:18px" value="' + j + '" max="' + today() + '">' :
        '<button class="datechip" id="jourBtn">📅 ' + (j === today() ? 'Aujourd\'hui' : dlong(j)) + ' ✎</button>') + '</div>';
  }
  function bindDate() {
    on('#jourBtn', 'click', function () { form.jourEdit = true; render(); });
    on('#jourInp', 'change', function (el) { if (el.value) form.jour = el.value > today() ? today() : el.value; });
  }
  function modeChips(key) {
    form[key] = form[key] || 'Espèces';
    return '<div class="chips" data-mode="' + key + '">' + MODES.map(function (m) {
      return '<button class="chip ' + (form[key] === m ? 'on' : '') + '" data-m="' + m + '">' + (m === 'Espèces' ? '💵 Espèces' : m === 'Wave' ? '🌊 Wave' : '🟠 Orange Money') + '</button>';
    }).join('') + '</div>';
  }
  function bindModes() {
    $$('[data-mode]').forEach(function (box) {
      Array.prototype.forEach.call(box.querySelectorAll('.chip'), function (c) {
        c.onclick = function () { form[box.dataset.mode] = c.dataset.m; Array.prototype.forEach.call(box.querySelectorAll('.chip'), function (x) { x.classList.toggle('on', x === c); }); };
      });
    });
  }
  function filterBind(inputSel, itemSel) {
    on(inputSel, 'input', function (el) {
      var q = norm(el.value);
      $$(itemSel).forEach(function (it) { it.style.display = !q || norm(it.dataset.q).indexOf(q) >= 0 ? '' : 'none'; });
    });
  }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

  function articlesTries(avecArchives) {
    return S.ordreArticles.map(A).filter(function (a) { return avecArchives || !a.archive; })
      .sort(function (a, b) { return (S.usage[b.id] || 0) - (S.usage[a.id] || 0) || a.nom.localeCompare(b.nom); });
  }
  function personnesTries() {
    return Object.keys(S.personnes).map(P).filter(function (p) { return !p.archive; })
      .sort(function (a, b) { return (S.usagePers[b.id] || 0) - (S.usagePers[a.id] || 0) || a.nom.localeCompare(b.nom); });
  }

  // Choix d'une personne
  function personPicker(key, filtre) {
    if (form[key]) {
      var p = P(form[key]);
      return '<div class="sel"><span style="font-size:26px">👤</span><span class="grow">' + esc(p.nom) +
        '<div class="small" style="font-weight:400">' + soldeTxt(p.solde) + '</div></span><button class="chip" id="chg_' + key + '">Changer</button></div>';
    }
    var list = personnesTries().filter(filtre || function () { return true; });
    return '<input class="inp search" id="ps_' + key + '" placeholder="🔎 Chercher un nom…" autocomplete="off">' +
      '<div class="tiles" style="max-height:38vh">' + list.map(function (p) {
        return '<button class="tile" data-pick="' + p.id + '" data-q="' + esc(p.nom) + '"><b>' + esc(p.nom) + '</b><span class="muted">' + soldeTxt(p.solde, true) + '</span></button>';
      }).join('') + '<button class="tile" id="newP_' + key + '" data-q="" style="border-style:dashed;color:var(--vert)"><b>＋ Nouvelle personne</b></button></div>';
  }
  function bindPersonPicker(key) {
    on('#chg_' + key, 'click', function () { form[key] = null; render(); });
    filterBind('#ps_' + key, '[data-pick]');
    on('[data-pick]', 'click', function (el) { form[key] = el.dataset.pick; render(); });
    on('#newP_' + key, 'click', function () {
      var q = ($('#ps_' + key) || {}).value || '';
      newPersonSheet(q, function (id) { form[key] = id; render(); });
    });
  }
  function newPersonSheet(nom, cb) {
    openSheet('<h3>Nouvelle personne</h3><label class="lab">Nom</label><input class="inp" id="npNom" value="' + esc(nom) + '" autocomplete="off">' +
      '<label class="lab">Téléphone (pas obligatoire)</label><input class="inp" id="npTel" inputmode="tel">' +
      '<button class="btn" id="npOk">Ajouter</button>', function (s) {
        var i = s.querySelector('#npNom'); i.focus();
        s.querySelector('#npOk').onclick = function () {
          var n = i.value.trim(); if (!n) return i.focus();
          var ex = Object.keys(S.personnes).map(P).filter(function (p) { return norm(p.nom) === norm(n); })[0];
          if (ex) { closeSheet(); toast('Cette personne existe déjà'); return cb(ex.id); }
          var id = 'p' + uid(); addEvent({ type: 'personne', p: { id: id, nom: n, tel: s.querySelector('#npTel').value.trim() } });
          closeSheet(); cb(id);
        };
      });
  }
  function soldeTxt(s, court) {
    if (Math.round(s) > 0) return '<span class="rouge">' + (court ? 'doit ' : 'Doit à la boutique ') + fmt(s) + '</span>';
    if (Math.round(s) < 0) return '<span class="orange">' + (court ? 'boutique lui doit ' : 'La boutique lui doit ') + fmt(-s) + '</span>';
    return '<span class="vert">À jour</span>';
  }

  // Choix des articles + panier
  function articlePicker(opts) {
    var arts = articlesTries();
    return '<input class="inp search" id="artSearch" placeholder="🔎 Chercher un article…" autocomplete="off">' +
      '<div class="tiles">' + arts.map(function (a) {
        return '<button class="tile" data-art="' + a.id + '" data-q="' + esc(a.nom) + '"><b>' + esc(a.nom) + '</b><span class="muted">' +
          fmt(a.prix) + ' · reste ' + Math.round(a.stock) + '</span></button>';
      }).join('') + (opts && opts.nouveau ? '<button class="tile" id="newArt" data-q="" style="border-style:dashed;color:var(--vert)"><b>＋ Nouvel article</b></button>' : '') + '</div>';
  }
  function cartHtml(lignes, kind) {
    if (!lignes.length) return '<div class="muted" style="text-align:center;padding:10px">Aucun article pour l\'instant. Touchez un article ci-dessus.</div>';
    var tot = 0;
    var s = '<div class="list cart">' + lignes.map(function (l, i) {
      var mt = kind === 'achat' ? l.montant : kind === 'perte' ? l.qte * A(l.art).cmup : l.qte * l.prix; tot += mt;
      return '<div class="li"><span class="grow"><b>' + l.qte + ' × ' + esc(A(l.art).nom) + '</b>' +
        (kind === 'credit' ? '<div class="muted">' + fmt(l.prix) + ' l\'unité</div>' : '') + '</span><span class="amt">' + (kind === 'perte' ? '' : fmt(mt)) + '</span>' +
        '<button class="x" data-del="' + i + '">✕</button></div>';
    }).join('') + '</div>';
    if (kind !== 'perte') s += '<div class="row between card"><b>TOTAL</b><span class="mid">' + fmt(tot) + '</span></div>';
    return s;
  }
  function bindCart(lignes, kind, sheetFn) {
    filterBind('#artSearch', '[data-art]');
    on('[data-art]', 'click', function (el) { sheetFn(el.dataset.art); });
    on('[data-del]', 'click', function (el) { lignes.splice(+el.dataset.del, 1); render(); });
  }
  function qtySheet(artId, opts, cb) {
    var a = A(artId);
    var dernier = a.dernierPA || a.cmup || 0;
    var h = '<h3>' + esc(a.nom) + '</h3><div class="muted">Il en reste ' + Math.round(a.stock) + ' · prix habituel ' + fmt(a.prix) + '</div>' +
      '<label class="lab">Combien ? (' + esc(a.unite || 'unités') + ')</label>' +
      '<div class="stepper"><button id="qm">−</button><input id="qv" inputmode="numeric" value="1"><button id="qp">+</button></div>' +
      (opts.achat ? '<div class="quick">' + [6, 10, 12, 24, 30].map(function (n) { return '<button data-q="' + n + '">' + n + '</button>'; }).join('') + '</div>' : '');
    if (opts.prix) h += '<label class="lab">Prix de l\'unité</label><input class="inp" id="pv" inputmode="numeric" value="' + Math.round(a.prix) + '">';
    if (opts.achat) h += '<label class="lab">Montant total payé pour tout ça</label><input class="inp" id="mv" inputmode="numeric" placeholder="ex : 2 400">' +
      '<div class="muted" id="mHint">Dernier prix : ' + fmt(dernier) + ' l\'unité</div>';
    h += '<button class="btn" id="qOk">Ajouter</button><button class="btn sec" id="qNo">Annuler</button>';
    openSheet(h, function (s) {
      var qv = s.querySelector('#qv'), mv = s.querySelector('#mv');
      function q() { return Math.max(num(qv.value) || 0, 0); }
      function hint() { if (mv && !mv.dataset.touched) mv.placeholder = 'environ ' + fmt(q() * dernier); }
      s.querySelector('#qm').onclick = function () { qv.value = Math.max(q() - 1, 0); hint(); };
      s.querySelector('#qp').onclick = function () { qv.value = q() + 1; hint(); };
      Array.prototype.forEach.call(s.querySelectorAll('[data-q]'), function (b) { b.onclick = function () { qv.value = b.dataset.q; hint(); }; });
      qv.oninput = hint; if (mv) mv.oninput = function () { mv.dataset.touched = 1; };
      qv.onfocus = function () { qv.select(); };
      hint();
      s.querySelector('#qNo').onclick = closeSheet;
      s.querySelector('#qOk').onclick = function () {
        var n = q(); if (!n) { qv.focus(); return; }
        var l = { art: artId, qte: n };
        if (opts.prix) { var p = num(s.querySelector('#pv').value); if (p == null) return s.querySelector('#pv').focus(); l.prix = p; }
        if (opts.achat) { var m = num(mv.value); if (m == null) { if (!dernier) return mv.focus(); m = Math.round(n * dernier); } l.montant = m; }
        closeSheet(); cb(l);
      };
    });
  }
  function newArticleSheet(cb) {
    var f = { unite: 'Pièce', cat: 'Alimentation' };
    function chips(list, key) { return '<div class="chips" data-k="' + key + '">' + list.map(function (u) { return '<button class="chip ' + (f[key] === u ? 'on' : '') + '" data-v="' + esc(u) + '">' + esc(u) + '</button>'; }).join('') + '</div>'; }
    openSheet('<h3>Nouvel article</h3><label class="lab">Nom de l\'article</label><input class="inp" id="naNom" placeholder="ex : Lait Bonnet Rouge 15g" autocomplete="off">' +
      '<label class="lab">Se vend à</label>' + chips(UNITES, 'unite') +
      '<label class="lab">Prix de vente (1 unité)</label><input class="inp" id="naPrix" inputmode="numeric">' +
      '<label class="lab">Type</label>' + chips(CATS, 'cat') +
      '<button class="btn" id="naOk">Créer l\'article</button><button class="btn sec" id="naNo">Annuler</button>', function (s) {
        Array.prototype.forEach.call(s.querySelectorAll('[data-k]'), function (box) {
          Array.prototype.forEach.call(box.querySelectorAll('.chip'), function (c) {
            c.onclick = function () { f[box.dataset.k] = c.dataset.v; Array.prototype.forEach.call(box.querySelectorAll('.chip'), function (x) { x.classList.toggle('on', x === c); }); };
          });
        });
        s.querySelector('#naNo').onclick = closeSheet;
        s.querySelector('#naOk').onclick = function () {
          var n = s.querySelector('#naNom').value.trim(), p = num(s.querySelector('#naPrix').value);
          if (!n) return s.querySelector('#naNom').focus();
          if (p == null) return s.querySelector('#naPrix').focus();
          var id = 'a' + uid();
          addEvent({ type: 'article', art: { id: id, nom: n, unite: f.unite, cat: f.cat, prix: p } });
          closeSheet(); cb(id);
        };
        s.querySelector('#naNom').focus();
      });
  }
  function saved(msg, dest, p) { toast('✅ ' + (msg || 'Enregistré')); go(dest || 'home', p || {}, true); }

  // ---------- Écrans ----------
  var SCREENS = {};

  SCREENS.home = function () {
    var dc = S.caisse.dernier;
    var dejaCompte = dc && dc.jour === today();
    var recents = events.filter(function (e) { return ['annule', 'init', 'reglages'].indexOf(e.type) < 0 && !S.annules[e.id]; }).slice(-4).reverse();
    var vierge = !S.ordreArticles.length;
    if (vierge) {
      html('<div class="card" style="text-align:center"><div style="font-size:56px">🏪</div><div class="mid">Bienvenue dans Ma Boutique</div>' +
        '<p class="muted">Pour commencer, chargez le fichier <b>donnees_depart_Mathias.json</b> (articles, prix, carnet des crédits).</p>' +
        '<button class="btn" id="hStart">Charger les données de départ</button></div>');
      on('#hStart', 'click', function () { go('reglages'); });
      return;
    }
    html(
      (vierge ? '<div class="info" style="font-size:17px"><b>Bienvenue !</b> Pour commencer, chargez les données de départ : ⚙︎ en haut à droite → « Charger une copie » → choisir le fichier <b>donnees_depart_Mathias.json</b>.<br><button class="btn" id="hStart">Charger les données de départ</button></div>' : '') +
      dimeCard('🙏 Dîme à verser') +
      '<div class="grid2">' +
      '<button class="card action" id="hCarnet" style="min-height:0;align-items:flex-start"><span class="muted">Les clients doivent</span><span class="mid rouge">' + fmt(S.aEncaisser) + '</span></button>' +
      '<button class="card action" id="hCaisse" style="min-height:0;align-items:flex-start"><span class="muted">Argent attendu ›</span><span class="mid">' + fmt(S.caisse.attendu) + '</span><span class="muted small">touchez pour le détail</span></button></div>' +
      (!dejaCompte ? '<div class="note">⏰ Dernier comptage de l\'argent : ' + (dc ? dlong(dc.jour) : '—') + '. Pensez à compter ce soir.</div>' : '') +
      (R.depart ? '<div class="info">Le prochain comptage du stock sera un <b>comptage de départ</b> (aucune vente calculée).</div>' : '') +
      '<div class="grid2" style="margin-top:4px">' +
      '<button class="action main" data-go="compter"><span class="ico">🔢</span>Je compte<br><span class="small" style="font-weight:400">le stock et l\'argent</span></button>' +
      '<button class="action" data-go="credit"><span class="ico">📝</span>Vente à crédit</button>' +
      '<button class="action" data-go="paiement"><span class="ico">💵</span>On m\'a payé</button>' +
      '<button class="action" data-go="achat"><span class="ico">🛒</span>J\'ai acheté</button>' +
      '<button class="action" data-go="autre"><span class="ico">➕</span>Autre<br><span class="small" style="font-weight:400">dépense, prêt, casse…</span></button></div>' +
      '<div class="row between" style="margin:18px 4px 6px"><b>Dernières saisies</b><button class="chip" data-go="histo">Tout voir</button></div>' +
      '<div class="list">' + (recents.length ? recents.map(evRow).join('') : '<div class="li muted">Rien pour l\'instant</div>') + '</div>'
    );
    on('[data-go]', 'click', function (el) { go(el.dataset.go); });
    on('[data-voir]', 'click', function (el) { showDetail(el.dataset.voir); });
    bindDimeCard();
    on('#hStart', 'click', function () { go('reglages'); });
    on('#hCarnet', 'click', function () { go('carnet'); });
    on('#hCaisse', 'click', function () { go('caisse'); });
  };
  function annTxt(ann) { return ann ? '<div class="small" style="color:var(--rouge);text-decoration:none;opacity:1">↩︎ Annulé' + (ann.par ? ' par ' + esc(ann.par) : '') + ' ' + (ann.jour === today() ? 'aujourd\'hui' : 'le ' + dshort(ann.jour)) + '</div>' : ''; }
  function dimeCard(titre) {
    var cache = !!R.cacheDime;
    return '<div class="card dime"><div class="row between"><h2 style="margin:0">' + titre + '</h2>' +
      '<button class="chip" id="eyeDime" style="background:rgba(255,255,255,.18);border:0;color:#fff;padding:6px 12px;white-space:nowrap">' + (cache ? '👁 Afficher' : '🙈 Masquer') + '</button></div>' +
      '<div class="row between" style="margin-top:6px"><span class="big">' + (cache ? '••••• F' : fmt(Math.max(S.dimeDue, 0))) + '</span>' +
      '<button class="btn inline" style="background:#fff;color:var(--vert)" id="hDime">J\'ai versé</button></div>' +
      (!cache && S.dimeDue < 0 ? '<div class="small">Vous avez versé ' + fmt(-S.dimeDue) + ' d\'avance.</div>' : '') + '</div>';
  }
  function bindDimeCard() {
    on('#eyeDime', 'click', function () { R.cacheDime = !R.cacheDime; save('bm_reglages', R); render(); });
    on('#hDime', 'click', function () { go('dime'); });
  }
  function kv(k, v, cls) { return '<div class="kv"><span>' + k + '</span><b class="' + (cls || '') + '">' + v + '</b></div>'; }
  function showDetail(id) {
    var e = events.filter(function (x) { return x.id === id; })[0]; if (!e) return;
    var d = describe(e), ann = S.annules[e.id], h = '';
    var tot = 0;
    h += '<h3>' + d[0] + ' ' + esc(d[1]) + '</h3>';
    h += '<div class="muted">' + dlong(e.jour) + ' à ' + (e.ts || '').slice(11, 16) + (e.par ? ' · saisi par ' + esc(e.par) : '') + '</div>';
    if (ann) h += '<div class="bad">↩︎ Saisie annulée' + (ann.par ? ' par ' + esc(ann.par) : '') + ' ' + (ann.jour === today() ? 'aujourd\'hui' : 'le ' + dshort(ann.jour)) + '. Elle ne compte plus dans les calculs.</div>';
    h += '<div class="card" style="margin-top:10px">';
    switch (e.type) {
      case 'comptageStock':
        var det = S.details[e.id] || [];
        if (e.depart) h += '<div class="info">Comptage de départ : le stock a été remis à jour, sans calcul de ventes.</div>';
        h += '<table class="t"><tr><th>Article</th><th class="n">Prévu</th><th class="n">Compté</th><th class="n">Vendu</th><th class="n">Montant</th></tr>' +
          det.map(function (x) {
            tot += x.montant;
            return '<tr><td>' + esc(A(x.art).nom) + '</td><td class="n">' + Math.round(x.avant) + '</td><td class="n"><b>' + x.compte + '</b></td><td class="n">' +
              (x.vendu ? x.vendu : x.surplus ? '<span class="orange">+' + x.surplus + '</span>' : '0') + '</td><td class="n">' + (x.montant ? fmt(x.montant) : '') + '</td></tr>';
          }).join('') + '</table>';
        if (!ann && !e.depart) {
          var marge = det.reduce(function (s2, x) { return s2 + x.marge; }, 0);
          h += kv('Ventes au comptant trouvées', fmt(tot)) + kv('Bénéfice', fmt(marge), 'vert') + kv('Dîme sur ces ventes', fmt(Math.max(marge, 0) * S.taux));
          if (det.some(function (x) { return x.surplus; })) h += '<div class="muted small">« +N » en orange : plus de stock que prévu (achat ou retour oublié ?).</div>';
        }
        h += '<div class="muted small" style="margin-top:6px">' + det.length + ' article(s) compté(s).</div>';
        break;
      case 'comptageCaisse':
        var c = S.details[e.id];
        h += kv('💵 Espèces', fmt(e.esp)) + kv('🌊 Wave', fmt(e.wave)) + kv('🟠 Orange Money', fmt(e.om)) + kv('Total compté', fmt((e.esp || 0) + (e.wave || 0) + (e.om || 0)));
        if (c) h += kv('Attendu', fmt(c.attendu)) + kv('Écart', (c.ecart > 0 ? '+' : '') + fmt(c.ecart), Math.round(c.ecart) < 0 ? 'rouge' : Math.round(c.ecart) > 0 ? 'orange' : 'vert');
        if (e.note) h += kv('Explication', esc(e.note));
        break;
      case 'credit':
        h += kv('Client', esc(P(e.personne).nom));
        h += '<table class="t"><tr><th>Article</th><th class="n">Qté</th><th class="n">Prix</th><th class="n">Total</th></tr>' + e.lignes.map(function (l) {
          tot += l.qte * l.prix; return '<tr><td>' + esc(A(l.art).nom) + '</td><td class="n">' + l.qte + '</td><td class="n">' + fmt(l.prix) + '</td><td class="n">' + fmt(l.qte * l.prix) + '</td></tr>';
        }).join('') + '</table>' + kv('Total', fmt(tot));
        break;
      case 'achat':
        if (e.fournisseur) h += kv('Fournisseur', esc(F(e.fournisseur).nom));
        h += '<table class="t"><tr><th>Article</th><th class="n">Qté</th><th class="n">Prix unité</th><th class="n">Total</th></tr>' + e.lignes.map(function (l) {
          tot += l.montant; return '<tr><td>' + esc(A(l.art).nom) + '</td><td class="n">' + l.qte + '</td><td class="n">' + fmt(l.qte ? l.montant / l.qte : 0) + '</td><td class="n">' + fmt(l.montant) + '</td></tr>';
        }).join('') + '</table>' + kv('Total', fmt(tot));
        var py = e.paye == null ? tot : e.paye;
        h += kv('Payé', fmt(py) + (e.mode && py ? ' (' + esc(e.mode) + ')' : '')) + (tot - py ? kv('Reste à payer au fournisseur', fmt(tot - py), 'orange') : '');
        break;
      case 'perte':
        h += kv('Raison', esc(e.raison));
        h += '<table class="t"><tr><th>Article</th><th class="n">Qté</th></tr>' + e.lignes.map(function (l) { return '<tr><td>' + esc(A(l.art).nom) + '</td><td class="n">' + l.qte + '</td></tr>'; }).join('') + '</table>';
        break;
      case 'comptageStock_': break;
      case 'paiement':
      case 'rendu':
        var dp = S.details[e.id] || { regle: [] };
        h += kv('Personne', esc(P(e.personne).nom)) + kv('Montant', fmt(e.montant)) + kv(e.type === 'rendu' ? 'Rendu en' : 'Payé en', esc(e.mode || 'Espèces'));
        if (!ann) {
          h += '<div style="margin-top:8px"><b>' + (e.type === 'rendu' ? 'Ce que cet argent a soldé :' : 'Ce paiement a réglé :') + '</b></div>';
          h += dp.regle.length ? dp.regle.map(function (r) {
            return '<div class="kv"><span>' + esc(r.lignes ? 'Crédit : ' + lignesTxt(r.lignes) : r.txt) + ' <span class="muted small">' + dDu(r.jour) + (r.montant < r.total - 0.5 ? ' (en partie, sur ' + fmt(r.total) + ')' : '') + '</span></span><b>' + fmt(r.montant) + '</b></div>';
          }).join('') : '<div class="muted small">Rien n\'était dû à ce moment-là.</div>';
          if (dp.surplus > 0.5) h += '<div class="kv"><span>' + (e.type === 'rendu' ? 'Donné en plus' : (dp.surplusType === 'rendre' ? 'Surplus à lui rendre' : 'Surplus gardé en avance')) + '</span><b class="orange">' + fmt(dp.surplus) + '</b></div>';
        }
        if (e.note) h += kv('Note', esc(e.note));
        break;
      case 'init':
        h += '<div class="muted">Situation reprise du fichier Excel au 03/11/2026 : articles, carnet, caisse, dîme et épargne de départ.</div>';
        break;
      default:
        if (e.personne) h += kv('Personne', esc(P(e.personne).nom));
        if (e.fournisseur) h += kv('Fournisseur', esc(F(e.fournisseur).nom));
        if (e.cat) h += kv('Pour', esc(e.cat));
        if (e.montant != null && e.type !== 'epargne') h += kv('Montant', fmt(e.montant));
        if (e.type === 'epargne') h += kv('Montant', fmt(e.montant));
        if (e.solde != null) h += kv('Nouveau solde', fmt(e.solde));
        if (e.mode) h += kv('Payé / reçu en', esc(e.mode));
        if (e.note) h += kv('Note', esc(e.note));
        if (e.type === 'article') { var ar = e.art; ['nom', 'prix', 'unite', 'cat', 'seuil'].forEach(function (k) { if (ar[k] != null) h += kv(k === 'unite' ? 'Unité' : k === 'cat' ? 'Type' : k === 'seuil' ? 'Seuil d\'alerte' : k === 'prix' ? 'Prix de vente' : 'Nom', k === 'prix' ? fmt(ar[k]) : esc(ar[k])); }); if (ar.archive) h += kv('Retiré de la liste', 'oui'); }
        if (e.type === 'personne') { if (e.p.nom) h += kv('Nom', esc(e.p.nom)); if (e.p.tel) h += kv('Téléphone', esc(e.p.tel)); if (e.p.archive) h += kv('Retiré du carnet', 'oui'); }
    }
    h += '</div>';
    if (!ann && e.type !== 'init' && e.type !== 'annule') h += '<button class="btn sec" id="dAnn" style="color:var(--rouge);border-color:var(--rouge)">↩︎ Annuler cette saisie</button>';
    h += '<button class="btn" id="dOk">Fermer</button>';
    openSheet(h, function (s) {
      s.querySelector('#dOk').onclick = closeSheet;
      var b = s.querySelector('#dAnn');
      if (b) b.onclick = function () { closeSheet(); askAnnule(e); };
    });
  }
  function askAnnule(e) {
    confirmBox('Annuler : « ' + esc(describe(e)[1]) + ' » ?', 'Oui, annuler cette saisie', function () { addEvent({ type: 'annule', ref: e.id }); toast('Saisie annulée'); render(); }, true);
  }
  function evRow(e) {
    var d = describe(e), ann = S.annules[e.id];
    return '<button class="li ' + (ann ? 'struck' : '') + '" data-voir="' + e.id + '"><span class="ico">' + d[0] + '</span><span class="grow">' + esc(d[1]) +
      '<div class="muted">' + dshort(e.jour) + '</div>' + annTxt(ann) + '</span><span class="amt">' + d[2] + '</span><span class="muted">›</span></button>';
  }

  // Vente à crédit
  SCREENS.credit = function () {
    form.lignes = form.lignes || [];
    if (!form.p && cur.p.personne) form.p = cur.p.personne;
    var ok = form.p && form.lignes.length;
    html(dateChip() + '<label class="lab" style="margin-top:0">1. Qui prend à crédit ?</label>' + personPicker('p') +
      (form.p ? '<label class="lab">2. Qu\'est-ce qu\'il prend ?</label>' + articlePicker() + '<div style="margin-top:10px">' + cartHtml(form.lignes, 'credit') + '</div>' : '') +
      '<div class="sticky"><button class="btn" id="ok" ' + (ok ? '' : 'disabled') + '>Enregistrer le crédit</button></div>');
    bindDate(); bindPersonPicker('p');
    bindCart(form.lignes, 'credit', function (id) { qtySheet(id, { prix: true }, function (l) { form.lignes.push(l); render(); }); });
    on('#ok', 'click', function () {
      var tot = form.lignes.reduce(function (s, l) { return s + l.qte * l.prix; }, 0);
      addEvent({ type: 'credit', personne: form.p, lignes: form.lignes }, form.jour);
      saved(P(form.p).nom + ' : ' + fmt(tot) + ' à crédit');
    });
  };

  // Paiement d'un client
  SCREENS.paiement = function () {
    if (!form.p && cur.p.personne) form.p = cur.p.personne;
    var p = form.p ? P(form.p) : null;
    form.surplus = form.surplus || 'avance';
    var du = p ? Math.max(Math.round(p.solde), 0) : 0;
    html(dateChip() + '<label class="lab" style="margin-top:0">Qui a payé ?</label>' + personPicker('p', function (x) { return x.solde > 0; }) +
      (p ? '<label class="lab">Combien ?</label><div class="row"><input class="inp grow" id="mt" inputmode="numeric" placeholder="Montant">' +
        (du > 0 ? '<button class="chip" id="tout">Tout : ' + fmt(du) + '</button>' : '') + '</div>' +
        '<div id="surplusBox" class="note hidden"><b id="surplusTxt"></b><div class="chips" style="margin-top:8px">' +
        '<button class="chip ' + (form.surplus === 'avance' ? 'on' : '') + '" data-sur="avance">C\'est une avance (déduite de ses prochains achats)</button>' +
        '<button class="chip ' + (form.surplus === 'rendre' ? 'on' : '') + '" data-sur="rendre">La boutique doit le lui rendre</button></div></div>' +
        '<label class="lab">Payé comment ?</label>' + modeChips('mode') +
        '<div class="sticky"><button class="btn" id="ok">Enregistrer le paiement</button></div>' : ''));
    bindDate(); bindPersonPicker('p'); bindModes();
    function majSurplus() {
      var m = num(($('#mt') || {}).value), box = $('#surplusBox'); if (!box) return;
      var sur = m ? Math.round(m - du) : 0;
      box.classList.toggle('hidden', !(sur > 0));
      if (sur > 0) $('#surplusTxt').textContent = 'C\'est ' + fmt(sur) + ' de plus que ce que ' + p.nom + ' doit' + (du ? ' (' + fmt(du) + ')' : '') + '. Ce surplus :';
    }
    on('#mt', 'input', majSurplus);
    on('[data-sur]', 'click', function (el) { form.surplus = el.dataset.sur; $$('[data-sur]').forEach(function (x) { x.classList.toggle('on', x === el); }); });
    on('#tout', 'click', function () { $('#mt').value = du; majSurplus(); });
    on('#ok', 'click', function () {
      var m = num($('#mt').value); if (!m || m <= 0) return $('#mt').focus();
      var ev = { type: 'paiement', personne: form.p, montant: m, mode: form.mode };
      if (m > du + 0.5) ev.surplus = form.surplus;
      addEvent(ev, form.jour);
      var reste = P(form.p).solde;
      saved(p.nom + ' a payé ' + fmt(m) + (reste > 0.5 ? ' — reste ' + fmt(reste) : reste < -0.5 ? ' — ' + (ev.surplus === 'rendre' ? 'à lui rendre ' : 'avance ') + fmt(-reste) : ' — à jour'));
    });
  };

  // Achat
  SCREENS.achat = function () {
    form.lignes = form.lignes || []; form.paye = form.paye || 'tout';
    var fs = Object.keys(S.fournisseurs).map(F);
    var tot = form.lignes.reduce(function (s, l) { return s + l.montant; }, 0);
    html(dateChip() + '<label class="lab" style="margin-top:0">Où ? (pas obligatoire)</label><div class="chips">' +
      fs.map(function (f) { return '<button class="chip ' + (form.f === f.id ? 'on' : '') + '" data-f="' + f.id + '">' + esc(f.nom) + '</button>'; }).join('') +
      '<button class="chip" id="newF">＋</button></div>' +
      '<label class="lab">Qu\'avez-vous acheté ?</label>' + articlePicker({ nouveau: true }) +
      '<div style="margin-top:10px">' + cartHtml(form.lignes, 'achat') + '</div>' +
      (form.lignes.length ? '<label class="lab">Payé ?</label><div class="chips" id="payeBox">' +
        [['tout', 'Tout payé'], ['partie', 'Une partie'], ['rien', 'Rien (à crédit)']].map(function (o) { return '<button class="chip ' + (form.paye === o[0] ? 'on' : '') + '" data-p="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>' +
        (form.paye === 'partie' ? '<input class="inp" id="payeMt" inputmode="numeric" placeholder="Montant payé" style="margin-top:8px" value="' + (form.payeMt || '') + '">' : '') +
        (form.paye !== 'rien' ? '<label class="lab">Payé comment ?</label>' + modeChips('mode') : '') +
        (form.paye !== 'tout' && !form.f ? '<div class="note">Choisissez le fournisseur en haut pour suivre ce que vous lui devez.</div>' : '') : '') +
      '<div class="sticky"><button class="btn" id="ok" ' + (form.lignes.length ? '' : 'disabled') + '>Enregistrer l\'achat</button></div>');
    bindDate(); bindModes();
    on('[data-f]', 'click', function (el) { form.f = form.f === el.dataset.f ? null : el.dataset.f; render(); });
    on('#newF', 'click', function () {
      openSheet('<h3>Nouveau fournisseur</h3><input class="inp" id="nf" autocomplete="off"><button class="btn" id="nfOk">Ajouter</button>', function (s) {
        s.querySelector('#nf').focus();
        s.querySelector('#nfOk').onclick = function () { var n = s.querySelector('#nf').value.trim(); if (!n) return; var id = 'f' + uid(); addEvent({ type: 'fournisseur', f: { id: id, nom: n } }); form.f = id; closeSheet(); render(); };
      });
    });
    on('[data-p]', 'click', function (el) { form.paye = el.dataset.p; render(); });
    on('#payeMt', 'input', function (el) { form.payeMt = el.value; });
    bindCart(form.lignes, 'achat', function (id) { qtySheet(id, { achat: true }, function (l) { form.lignes.push(l); render(); }); });
    on('#newArt', 'click', function () { newArticleSheet(function (id) { render(); qtySheet(id, { achat: true }, function (l) { form.lignes.push(l); render(); }); }); });
    on('#ok', 'click', function () {
      var paye = form.paye === 'tout' ? tot : form.paye === 'rien' ? 0 : num(form.payeMt);
      if (paye == null) return $('#payeMt').focus();
      addEvent({ type: 'achat', fournisseur: form.f || null, lignes: form.lignes, paye: Math.min(paye, tot), mode: form.paye === 'rien' ? null : form.mode }, form.jour);
      saved('Achat de ' + fmt(tot) + ' enregistré');
    });
  };

  // Je compte
  SCREENS.compter = function () {
    if (form.step == null) { form.step = cur.p.argent ? 2 : 1; form.comptes = {}; form.tous = false; }
    var steps = '<div class="steps"><div class="' + (form.step >= 1 ? 'on' : '') + '"></div><div class="' + (form.step >= 2 ? 'on' : '') + '"></div><div class="' + (form.step >= 3 ? 'on' : '') + '"></div></div>';
    if (form.step === 1) {
      var arts = S.ordreArticles.map(A).filter(function (a) { return !a.archive && (form.tous || a.stock > 0 || form.comptes[a.id] != null); })
        .sort(function (a, b) { return (S.usage[b.id] || 0) - (S.usage[a.id] || 0) || a.nom.localeCompare(b.nom); });
      var n = Object.keys(form.comptes).length;
      html(steps + '<div class="card"><b>1. Le stock</b><div class="muted">Comptez ce qui reste dans la boutique et écrivez le nombre. Les articles que vous ne comptez pas aujourd\'hui, laissez-les vides.</div></div>' +
        (R.depart ? '<div class="info"><b>Comptage de départ</b> : on note juste le stock, sans calculer de ventes.</div>' : '') +
        '<input class="inp search" id="cs" placeholder="🔎 Chercher…" autocomplete="off">' +
        '<div class="chips" style="margin-bottom:8px"><button class="chip ' + (!form.tous ? 'on' : '') + '" id="fStock">Ceux qui ont du stock</button><button class="chip ' + (form.tous ? 'on' : '') + '" id="fTous">Tous</button></div>' +
        '<div class="list">' + arts.map(function (a) {
          var v = form.comptes[a.id];
          return '<div class="countrow" data-q="' + esc(a.nom) + '"><span class="grow"><b>' + esc(a.nom) + '</b><span class="muted">Il devrait y avoir <b style="display:inline">' + Math.round(a.stock) + '</b></span></span>' +
            '<button class="same" data-same="' + a.id + '">= ' + Math.round(a.stock) + '</button>' +
            '<input inputmode="numeric" data-c="' + a.id + '" class="' + (v != null ? 'filled' : '') + '" value="' + (v != null ? v : '') + '" placeholder="?"></div>';
        }).join('') + '</div>' +
        '<div class="sticky"><button class="btn" id="next">' + (n ? 'Suivant : l\'argent (' + n + ' comptés) →' : 'Passer : je compte seulement l\'argent →') + '</button></div>');
      filterBind('#cs', '.countrow');
      on('#fStock', 'click', function () { form.tous = false; render(); });
      on('#fTous', 'click', function () { form.tous = true; render(); });
      on('[data-c]', 'input', function (el) {
        var v = num(el.value);
        if (v == null || v < 0) delete form.comptes[el.dataset.c]; else form.comptes[el.dataset.c] = v;
        el.classList.toggle('filled', v != null);
        var n2 = Object.keys(form.comptes).length;
        $('#next').textContent = n2 ? 'Suivant : l\'argent (' + n2 + ' comptés) →' : 'Passer : je compte seulement l\'argent →';
      });
      on('[data-same]', 'click', function (el) {
        var inp = $('[data-c="' + el.dataset.same + '"]'); inp.value = Math.round(A(el.dataset.same).stock);
        inp.dispatchEvent(new Event('input'));
      });
      on('#next', 'click', function () { form.step = 2; render(); window.scrollTo(0, 0); });
      return;
    }
    if (form.step === 2) {
      html(steps + '<div class="card"><b>2. L\'argent</b><div class="muted">Comptez les billets et les pièces, puis regardez les soldes Wave et Orange Money.</div></div>' +
        '<label class="lab">💵 Espèces (billets + pièces)</label><input class="inp" id="esp" inputmode="numeric" value="' + (form.esp != null ? form.esp : '') + '">' +
        '<label class="lab">🌊 Solde Wave</label><input class="inp" id="wave" inputmode="numeric" value="' + (form.wave != null ? form.wave : '') + '">' +
        '<label class="lab">🟠 Solde Orange Money</label><input class="inp" id="om" inputmode="numeric" value="' + (form.om != null ? form.om : '') + '">' +
        '<div class="sticky"><button class="btn" id="val">Valider le comptage</button>' +
        (Object.keys(form.comptes).length ? '<button class="btn sec" id="skip">Je ne compte pas l\'argent maintenant</button>' : '') + '</div>');
      on('#val', 'click', function () {
        var esp = num($('#esp').value), wave = num($('#wave').value), om = num($('#om').value);
        if (esp == null) return $('#esp').focus();
        if (wave == null) return $('#wave').focus();
        if (om == null) return $('#om').focus();
        finish({ esp: esp, wave: wave, om: om });
      });
      on('#skip', 'click', function () { finish(null); });
      return;
    }
    // Étape 3 : résultat
    var res = form.res;
    var v = res.ventes, totV = v.reduce(function (s, x) { return s + x.montant; }, 0), totM = v.reduce(function (s, x) { return s + x.marge; }, 0);
    var h = steps + '<div class="card"><h2>Ventes au comptant trouvées</h2>';
    if (res.depart) h += '<div class="ok">Comptage de départ enregistré. Le stock est à jour.</div>';
    else if (!res.nbComptes) h += '<div class="muted">Pas de stock compté cette fois.</div>';
    else if (!v.length) h += '<div class="muted">Aucune vente au comptant sur les articles comptés.</div>';
    else h += '<table class="t"><tr><th>Article</th><th class="n">Qté</th><th class="n">Montant</th></tr>' +
      v.map(function (x) { return '<tr><td>' + esc(A(x.art).nom) + '</td><td class="n">' + x.qte + '</td><td class="n">' + fmt(x.montant) + '</td></tr>'; }).join('') +
      '<tr><td><b>Total</b></td><td></td><td class="n"><b>' + fmt(totV) + '</b></td></tr></table>' +
      '<div class="kv"><span>Bénéfice</span><b class="vert">' + fmt(totM) + '</b></div><div class="kv"><span>Dîme sur ces ventes</span><b>' + fmt(Math.max(totM, 0) * S.taux) + '</b></div>';
    if (res.plus.length) h += '<div class="note">Plus de stock que prévu pour : ' + res.plus.map(function (x) { return esc(A(x.art).nom) + ' (+' + x.qte + ')'; }).join(', ') + '. Un achat ou un retour oublié ?</div>';
    h += '</div>';
    if (res.caisse) {
      var c = res.caisse, ec = Math.round(c.ecart);
      h += '<div class="card"><h2>L\'argent</h2><div class="kv"><span>Attendu</span><b>' + fmt(c.attendu) + '</b></div><div class="kv"><span>Compté</span><b>' + fmt(c.total) + '</b></div>';
      if (ec === 0) h += '<div class="ok" style="font-size:20px">✅ Tout correspond !</div>';
      else if (ec < 0) h += '<div class="bad" style="font-size:20px">⚠️ Il manque ' + fmt(-ec) + '</div><div class="muted">Un achat, une dépense, un crédit ou de l\'argent pris pour la maison n\'est peut-être pas noté.</div>';
      else h += '<div class="note" style="font-size:20px">Il y a ' + fmt(ec) + ' de plus que prévu</div><div class="muted">Souvent : des articles vendus mais pas encore comptés, ou un paiement reçu pas noté.</div>';
      if (ec !== 0) h += '<label class="lab">Explication (pas obligatoire)</label><input class="inp" id="expl" style="font-size:18px" placeholder="ex : monnaie mal rendue">';
      h += '</div>';
    }
    if (res.stockId && !res.depart) h += '<button class="btn sec" id="vdet">🔢 Voir le détail des ventes de ce comptage</button>';
    h += '<button class="btn" id="fin">Terminé</button>';
    html(h);
    on('#vdet', 'click', function () { go('ventes', { id: res.stockId }, true); });
    on('#fin', 'click', function () {
      var ex = $('#expl');
      if (ex && ex.value.trim() && res.caisseId) {
        var ev = events.filter(function (e) { return e.id === res.caisseId; })[0];
        if (ev) { ev.note = ex.value.trim(); save('bm_events', events); delete synced[ev.id]; save('bm_synced', synced); S = E.compute(events); syncSoon(); }
      }
      go('home', {}, true);
    });

    function finish(argent) {
      var nb = Object.keys(form.comptes).length, res = { ventes: [], plus: [], nbComptes: nb, depart: R.depart && nb > 0 };
      if (nb) {
        var ev = addEvent({ type: 'comptageStock', comptes: form.comptes, depart: !!R.depart });
        res.stockId = ev.id;
        res.ventes = S.ventes.filter(function (x) { return x.ts === ev.ts; });
        res.plus = S.ecartsStock.filter(function (x) { return x.ts === ev.ts; });
        if (R.depart) { R.depart = false; save('bm_reglages', R); }
      }
      if (argent) {
        var ec = addEvent({ type: 'comptageCaisse', esp: argent.esp, wave: argent.wave, om: argent.om });
        res.caisse = S.caisses[S.caisses.length - 1]; res.caisseId = ec.id;
      }
      form.res = res; form.step = 3; render(); window.scrollTo(0, 0);
    }
  };

  // Autre
  var MONEY = {
    depense: { titre: 'Dépense', ico: '🚚', desc: 'Transport, sachets, électricité, patente…', cats: true },
    fournisseur: { titre: 'Payer un fournisseur', ico: '🏭', desc: 'Rembourser un achat fait à crédit', fourn: true },
    pret: { titre: 'J\'ai prêté de l\'argent', ico: '🤝', desc: 'Quelqu\'un doit me le rendre', pers: true },
    garde: { titre: 'On m\'a remis de l\'argent', ico: '📥', desc: 'Emprunt, monnaie à rendre, argent de Delphine…', pers: true },
    rendu: { titre: 'J\'ai rendu de l\'argent', ico: '📤', desc: 'Je rembourse ou je remets l\'argent gardé', pers: true },
    prelevement: { titre: 'J\'ai pris de l\'argent pour moi', ico: '👛', desc: 'Argent de poche, maison, famille' },
    epargne: { titre: 'Mettre de côté (épargne)', ico: '🏦', desc: 'Argent mis de côté hors de la boutique' },
    epargneRet: { titre: 'Reprendre de l\'épargne', ico: '🏧', desc: 'Remettre de l\'épargne dans la boutique' },
    apport: { titre: 'J\'ai ajouté mon argent', ico: '➕', desc: 'Argent personnel mis dans la boutique' }
  };
  SCREENS.autre = function () {
    var items = [['depense'], ['perte', '💔', 'Casse, périmé, pris pour la maison', 'Des articles sortis sans être vendus'], ['fournisseur'], ['pret'], ['garde'], ['rendu'], ['prelevement'], ['epargne'], ['epargneRet'], ['apport']];
    html('<div class="list">' + items.map(function (it) {
      var m = MONEY[it[0]] || { titre: it[2], ico: it[1], desc: it[3] };
      var d = m.desc;
      return '<button class="li" data-k="' + it[0] + '"><span class="ico">' + m.ico + '</span><span class="grow"><b>' + m.titre + '</b><div class="muted">' + d + '</div></span><span>›</span></button>';
    }).join('') + '</div>');
    on('[data-k]', 'click', function (el) { if (el.dataset.k === 'perte') go('perte'); else go('money', { kind: el.dataset.k }); });
  };
  SCREENS.money = function () {
    var k = cur.p.kind, m = MONEY[k];
    if (!form.p && cur.p.personne) form.p = cur.p.personne;
    var h = dateChip();
    if (m.pers) h += '<label class="lab" style="margin-top:0">Qui ?</label>' + personPicker('p');
    if (m.fourn) {
      var fs = Object.keys(S.fournisseurs).map(F);
      h += '<label class="lab" style="margin-top:0">Quel fournisseur ?</label><div class="chips">' + fs.map(function (f) {
        return '<button class="chip ' + (form.f === f.id ? 'on' : '') + '" data-f="' + f.id + '">' + esc(f.nom) + (f.dette > 0 ? ' · ' + fmt(f.dette) : '') + '</button>';
      }).join('') + '</div>';
    }
    if (m.cats) h += '<label class="lab" style="margin-top:0">C\'est pour quoi ?</label><div class="chips">' + DEPENSES.map(function (c) {
      return '<button class="chip ' + (form.cat === c ? 'on' : '') + '" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('') + '</div>';
    var ready = (!m.pers || form.p) && (!m.fourn || form.f) && (!m.cats || form.cat);
    if (ready) {
      h += '<label class="lab">Montant</label><input class="inp" id="mt" inputmode="numeric" value="' + (form.mt || '') + '">' +
        '<label class="lab">' + (k === 'garde' || k === 'apport' || k === 'epargneRet' ? 'Reçu' : 'Payé') + ' comment ?</label>' + modeChips('mode') +
        '<label class="lab">Note (pas obligatoire)</label><input class="inp" id="note" style="font-size:18px" value="' + esc(form.note || '') + '">' +
        '<div class="sticky"><button class="btn" id="ok">Enregistrer</button></div>';
    }
    html(h);
    bindDate(); bindModes(); if (m.pers) bindPersonPicker('p');
    on('#mt', 'input', function (el) { form.mt = el.value; });
    on('#note', 'input', function (el) { form.note = el.value; });
    on('[data-f]', 'click', function (el) { form.f = el.dataset.f; render(); });
    on('[data-cat]', 'click', function (el) { form.cat = el.dataset.cat; render(); });
    on('#ok', 'click', function () {
      var mt = num($('#mt').value); if (!mt || mt <= 0) return $('#mt').focus();
      var note = $('#note').value.trim(), ev = { montant: mt, mode: form.mode, note: note || undefined };
      if (k === 'depense') { ev.type = 'depense'; ev.cat = form.cat; }
      else if (k === 'fournisseur') { ev.type = 'paiementFournisseur'; ev.fournisseur = form.f; }
      else if (k === 'epargne') { ev.type = 'epargne'; ev.sens = 1; }
      else if (k === 'epargneRet') { ev.type = 'epargne'; ev.sens = -1; }
      else { ev.type = k; if (m.pers) ev.personne = form.p; }
      addEvent(ev, form.jour);
      saved(k === 'epargne' || k === 'epargneRet' ? m.titre + ' : enregistré' : m.titre + ' : ' + fmt(mt), m.pers && cur.p.personne ? 'personne' : 'home', m.pers && cur.p.personne ? { id: form.p } : null);
    });
  };
  SCREENS.perte = function () {
    form.lignes = form.lignes || []; form.raison = form.raison || 'Cassé / périmé';
    html(dateChip() + '<label class="lab" style="margin-top:0">Pourquoi ?</label><div class="chips">' +
      ['Cassé / périmé', 'Pris pour la maison', 'Offert', 'Volé / perdu'].map(function (r) { return '<button class="chip ' + (form.raison === r ? 'on' : '') + '" data-r="' + r + '">' + r + '</button>'; }).join('') + '</div>' +
      '<label class="lab">Quels articles ?</label>' + articlePicker() + '<div style="margin-top:10px">' + cartHtml(form.lignes, 'perte') + '</div>' +
      '<div class="sticky"><button class="btn" id="ok" ' + (form.lignes.length ? '' : 'disabled') + '>Enregistrer</button></div>');
    bindDate();
    on('[data-r]', 'click', function (el) { form.raison = el.dataset.r; render(); });
    bindCart(form.lignes, 'perte', function (id) { qtySheet(id, {}, function (l) { form.lignes.push(l); render(); }); });
    on('#ok', 'click', function () { addEvent({ type: 'perte', raison: form.raison, lignes: form.lignes }, form.jour); saved(); });
  };

  // Carnet
  SCREENS.carnet = function () {
    var ps = Object.keys(S.personnes).map(P).filter(function (p) { return !p.archive; });
    var doivent = ps.filter(function (p) { return Math.round(p.solde) > 0; }).sort(function (a, b) { return b.solde - a.solde; });
    var dois = ps.filter(function (p) { return Math.round(p.solde) < 0; }).sort(function (a, b) { return a.solde - b.solde; });
    var ajour = ps.filter(function (p) { return Math.round(p.solde) === 0; }).sort(function (a, b) { return a.nom.localeCompare(b.nom); });
    var fs = Object.keys(S.fournisseurs).map(F).filter(function (f) { return Math.round(f.dette) > 0; });
    function rows(list) { return list.map(function (p) { return '<button class="li" data-p="' + p.id + '" data-q="' + esc(p.nom) + '"><span class="grow"><b>' + esc(p.nom) + '</b></span>' + '<span class="amt">' + soldeTxt(p.solde, true) + '</span><span>›</span></button>'; }).join(''); }
    html('<div class="grid2"><div class="card"><h2>Ils doivent à la boutique</h2><div class="mid rouge">' + fmt(S.aEncaisser) + '</div></div><div class="card"><h2>La boutique doit</h2><div class="mid orange">' + fmt(S.aRendre + S.detteFourn) + '</div></div></div>' +
      '<div class="grid2" style="margin-bottom:10px"><button class="btn light" style="margin:0;font-size:16px;padding:12px" id="cmPay">👥 Paiement pour plusieurs</button><button class="btn light" style="margin:0;font-size:16px;padding:12px" id="cmRap">📨 Rappel pour plusieurs</button></div>' +
      '<input class="inp search" id="cs" placeholder="🔎 Chercher un nom…" autocomplete="off">' +
      (doivent.length ? '<div class="daysep">Ils doivent à la boutique (' + doivent.length + ')</div><div class="list">' + rows(doivent) + '</div>' : '') +
      (dois.length ? '<div class="daysep">La boutique leur doit (' + dois.length + ')</div><div class="list">' + rows(dois) + '</div>' : '') +
      (fs.length ? '<div class="daysep">Fournisseurs à payer</div><div class="list">' + fs.map(function (f) { return '<button class="li" data-fp="' + f.id + '"><span class="grow"><b>' + esc(f.nom) + '</b></span><span class="amt orange">' + fmt(f.dette) + '</span><span>›</span></button>'; }).join('') + '</div>' : '') +
      '<div class="daysep">À jour (' + ajour.length + ')</div><div class="list">' + rows(ajour) + '</div>' +
      '<button class="btn sec" id="np">＋ Nouvelle personne</button>');
    filterBind('#cs', '[data-q]');
    on('[data-p]', 'click', function (el) { go('personne', { id: el.dataset.p }); });
    on('[data-fp]', 'click', function () { go('money', { kind: 'fournisseur' }); });
    on('#np', 'click', function () { newPersonSheet('', function (id) { go('personne', { id: id }); }); });
    on('#cmPay', 'click', function () { go('multi', { mode: 'paiement' }); });
    on('#cmRap', 'click', function () { go('multi', { mode: 'rappel' }); });
  };
  function rappelLignes(p) {
    return p.dettes.map(function (x) {
      var quoi = x.lignes ? lignesTxt(x.lignes) : x.txt;
      var deja = x.montant - x.reste;
      return '- ' + dshort(x.jour) + ' : ' + quoi + (deja > 0.5 ? ' (' + fmt(x.montant) + ', déjà payé ' + fmt(deja) + ') → reste ' + fmt(x.reste) : ' = ' + fmt(x.reste));
    }).join('\n');
  }
  function envoyerWA(p, txt) { window.open((p && p.tel ? 'https://wa.me/' + p.tel.replace(/\D/g, '') : 'https://wa.me/') + '?text=' + encodeURIComponent(txt), '_blank'); }
  function lignesTxt(ls) { return ls.map(function (l) { return l.qte + ' ' + A(l.art).nom; }).join(', '); }
  function dLe(j) { return j === today() ? 'aujourd\'hui' : 'le ' + dshort(j); }
  function dDu(j) { return j === today() ? 'd\'aujourd\'hui' : 'du ' + dshort(j); }
  function reglTxt(r) {
    if (r.kind === 'paiement') return '✔ Payé ' + fmt(r.montant) + ' ' + dLe(r.jour) + (r.mode ? ' (' + r.mode + ')' : '') + (r.payeur ? ' par ' + r.payeur : '');
    if (r.kind === 'rendu') return '✔ Rendu ' + fmt(r.montant) + ' ' + dLe(r.jour) + (r.mode ? ' (' + r.mode + ')' : '');
    if (r.kind === 'compense') return '⇄ ' + fmt(r.montant) + ' déduits de « ' + (r.avec.lignes ? 'crédit : ' + lignesTxt(r.avec.lignes) : r.avec.txt) + ' » ' + dDu(r.avec.jour);
    return '';
  }
  // Relevé de compte : chaque opération avec le solde après
  function releve(p) {
    var ops = p.histo.slice().sort(function (x, y) { return x.ts < y.ts ? -1 : x.ts > y.ts ? 1 : 0; });
    var solde = 0;
    ops = ops.map(function (h) {
      solde += h.m;
      return { h: h, apres: solde };
    });
    return ops;
  }
  function soldeCourt(v) { v = Math.round(v); return v > 0 ? '<span class="rouge">doit ' + fmt(v) + '</span>' : v < 0 ? '<span class="orange">avance ' + fmt(-v) + '</span>' : '<span class="vert">0</span>'; }
  SCREENS.personne = function () {
    var p = P(cur.p.id), s = Math.round(p.solde), nom = esc(p.nom);
    var ops = releve(p);
    var pris = 0, paye = 0;
    p.histo.forEach(function (h) { if (h.m > 0) pris += h.m; else paye -= h.m; });
    function openList(list) {
      return '<div class="list">' + list.map(function (x) {
        var det = x.lignes ? x.lignes.map(function (l) { return esc(l.qte + ' × ' + A(l.art).nom) + ' <span class="muted">à ' + fmt(l.prix) + '</span>'; }).join('<br>') : '';
        var regl = (x.regl || []).map(function (r) { return '<div class="small vert">' + esc(reglTxt(r)) + '</div>'; }).join('');
        return '<div class="li" style="align-items:flex-start"><span class="grow"><b style="font-size:15px">' + esc(x.txt) + '</b> <span class="muted small">· ' + dshort(x.jour) + '</span>' +
          (det ? '<div style="font-size:15px;margin-top:2px">' + det + '</div>' : '') +
          (regl ? '<div class="small" style="margin-top:4px">Montant : ' + fmt(x.montant) + '</div>' + regl : '') +
          '</span><span style="text-align:right"><span class="muted small">' + (regl ? 'Reste' : 'Montant') + '</span><br><span class="amt">' + fmt(x.reste) + '</span></span></div>';
      }).join('') + '</div>';
    }
    var tD = p.dettes.reduce(function (a2, x) { return a2 + x.reste; }, 0), tA = p.avoirs.reduce(function (a2, x) { return a2 + x.reste; }, 0);
    var h = '<div class="card" style="text-align:center">' +
      (s > 0 ? '<div class="muted">' + nom + ' doit à la boutique</div><div class="big rouge">' + fmt(s) + '</div>' :
        s < 0 ? '<div class="muted">La boutique doit à ' + nom + '</div><div class="big orange">' + fmt(-s) + '</div>' :
          '<div class="muted">' + nom + '</div><div class="big vert">À jour ✅</div><div class="muted small">Personne ne doit rien à personne.</div>') +
      (p.histo.length ? '<div class="small muted" style="margin-top:6px">Au total : a pris ' + fmt(pris) + ' · a payé ' + fmt(paye) + '</div>' : '') + '</div>';
    h += '<div class="grid2">' +
      (s >= 0 ? '<button class="action" data-a="paiement"><span class="ico">💵</span>' + nom + ' a payé</button>' : '<button class="action" data-a="rendu"><span class="ico">📤</span>La boutique lui a rendu</button>') +
      '<button class="action" data-a="credit"><span class="ico">📝</span>Vente à crédit</button></div>';
    if (p.dettes.length) h += '<div class="daysep">🔴 Ce que ' + nom + ' doit encore — ' + fmt(tD) + '</div>' + openList(p.dettes);
    if (p.avoirs.length) h += '<div class="daysep">🟠 Ce que la boutique doit à ' + nom + ' — ' + fmt(tA) + '</div>' + openList(p.avoirs);
    h += '<div class="list" style="margin-top:12px">' +
      (s > 0 ? '<button class="li" id="rappel"><span class="ico">📲</span><span class="grow">Envoyer un rappel WhatsApp</span></button>' : '') +
      '<button class="li" id="mPay"><span class="ico">👥</span><span class="grow">' + nom + ' paie pour plusieurs personnes</span></button>' +
      '<button class="li" id="mRap"><span class="ico">📨</span><span class="grow">Rappel pour plusieurs personnes (un seul message)</span></button>' +
      '<button class="li" data-a="pret"><span class="ico">🤝</span><span class="grow">La boutique lui a prêté de l\'argent</span></button>' +
      '<button class="li" data-a="garde"><span class="ico">📥</span><span class="grow">' + nom + ' a remis de l\'argent à garder / à rendre</span></button>' +
      (s >= 0 ? '<button class="li" data-a="rendu"><span class="ico">📤</span><span class="grow">La boutique lui a rendu de l\'argent</span></button>' : '<button class="li" data-a="paiement"><span class="ico">💵</span><span class="grow">' + nom + ' a payé</span></button>') +
      '<button class="li" id="edit"><span class="ico">✏️</span><span class="grow">Modifier le nom / corriger le solde</span></button></div>';
    h += '<div class="daysep">📒 Relevé de compte</div><div class="muted small" style="margin:-2px 4px 6px">Toutes les opérations, la plus récente en haut, avec le solde après chacune (« doit » = doit à la boutique, « avance » = la boutique lui doit).</div>';
    h += '<div class="list">' + (ops.length ? ops.slice().reverse().map(function (o) {
      var x = o.h, txt = x.lignes ? 'Crédit : ' + lignesTxt(x.lignes) : x.txt;
      return '<div class="li"' + (x.id ? ' data-voir="' + x.id + '" style="cursor:pointer"' : '') + '><span class="grow" style="font-size:15px">' + esc(txt) + '<div class="muted small">' + dshort(x.jour) + ' · solde après : ' + soldeCourt(o.apres) + '</div></span>' +
        '<span class="amt ' + (x.m > 0 ? 'rouge' : 'vert') + '">' + (x.m > 0 ? '+' : '−') + fmt(Math.abs(x.m)) + '</span></div>';
    }).join('') : '<div class="li muted">Aucune opération</div>') + '</div>';
    html(h);
    on('[data-voir]', 'click', function (el) { showDetail(el.dataset.voir); });
    on('[data-a]', 'click', function (el) {
      var k = el.dataset.a;
      if (k === 'credit' || k === 'paiement') go(k, { personne: p.id }); else go('money', { kind: k, personne: p.id });
    });
    on('#rappel', 'click', function () {
      var txt = 'Bonjour ' + p.nom + ', petit rappel de la boutique de Mathias :\n' + rappelLignes(p) + '\nTotal à payer : ' + fmt(p.solde) + '.\nMerci et que le DIEU de NAHOMIE vous bénisse !';
      envoyerWA(p, txt);
    });
    on('#mPay', 'click', function () { go('multi', { mode: 'paiement', payeur: p.id, sel: s > 0 ? [p.id] : [] }); });
    on('#mRap', 'click', function () { go('multi', { mode: 'rappel', payeur: p.id, sel: s > 0 ? [p.id] : [] }); });
    on('#edit', 'click', function () {
      openSheet('<h3>Modifier</h3><label class="lab">Nom</label><input class="inp" id="eNom" value="' + esc(p.nom) + '">' +
        '<label class="lab">Téléphone</label><input class="inp" id="eTel" inputmode="tel" value="' + esc(p.tel || '') + '">' +
        '<label class="lab">Solde exact (+ s\'il me doit, − si je lui dois)</label><input class="inp" id="eSol" inputmode="numeric" value="' + s + '">' +
        '<button class="btn" id="eOk">Enregistrer</button><button class="btn sec" id="eArch">Retirer du carnet</button>', function (sh) {
          sh.querySelector('#eOk').onclick = function () {
            var n = sh.querySelector('#eNom').value.trim(), t = sh.querySelector('#eTel').value.trim(), so = num(sh.querySelector('#eSol').value.replace('−', '-'));
            if (n && (n !== p.nom || t !== (p.tel || ''))) addEvent({ type: 'personne', p: { id: p.id, nom: n, tel: t } });
            if (so != null && so !== s) addEvent({ type: 'soldePersonne', personne: p.id, solde: so });
            closeSheet(); render(); toast('✅ Modifié');
          };
          sh.querySelector('#eArch').onclick = function () {
            if (s !== 0) { toast('Le solde doit être à zéro avant de retirer cette personne'); return; }
            addEvent({ type: 'personne', p: { id: p.id, archive: true } }); closeSheet(); go('carnet', {}, true);
          };
        });
    });
  };


  // ----- Paiement ou rappel pour plusieurs personnes -----
  function groupesActifs() { return Object.keys(S.groupes).map(function (k) { return S.groupes[k]; }).filter(function (g) { return !g.archive; }).sort(function (x, y) { return x.nom.localeCompare(y.nom); }); }
  // répartit un montant entre plusieurs personnes : crédits les plus anciens d'abord, toutes personnes confondues
  function repartir(ids, montant) {
    var items = [];
    ids.forEach(function (id) { P(id).dettes.forEach(function (x) { items.push({ p: id, ts: x.ts || x.jour, reste: x.reste }); }); });
    items.sort(function (x, y) { return x.ts < y.ts ? -1 : x.ts > y.ts ? 1 : 0; });
    var part = {}, rest = montant;
    items.forEach(function (it) { if (rest <= 0.0001) return; var t = Math.min(it.reste, rest); part[it.p] = (part[it.p] || 0) + t; rest -= t; });
    return { part: part, surplus: Math.max(rest, 0) };
  }
  SCREENS.multi = function () {
    var rappel = cur.p.mode === 'rappel';
    if (!form.init) { form.init = 1; form.sel = {}; (cur.p.sel || []).forEach(function (id) { form.sel[id] = true; }); form.payeur = cur.p.payeur || null; form.surplus = 'avance'; }
    form.q = form.q || '';
    var debiteurs = Object.keys(S.personnes).map(P).filter(function (p) { return !p.archive && Math.round(p.solde) > 0; }).sort(function (x, y) { return x.nom.localeCompare(y.nom); });
    var ids = Object.keys(form.sel).filter(function (k) { return form.sel[k] && Math.round(P(k).solde) > 0; });
    var total = ids.reduce(function (s2, id) { return s2 + Math.max(P(id).solde, 0); }, 0);
    var pay = form.payeur ? P(form.payeur) : null;
    var h = '';
    // payeur / destinataire
    h += '<label class="lab" style="margin-top:0">' + (rappel ? '1. À qui envoyer le message ?' : '1. Qui paie ?') + '</label>';
    if (pay) h += '<div class="sel"><span style="font-size:24px">👤</span><span class="grow">' + esc(pay.nom) + '</span><button class="chip" id="chgPay">Changer</button></div>';
    else h += '<input class="inp search" id="pq" placeholder="🔎 Chercher le nom…" autocomplete="off"><div class="tiles" style="max-height:30vh">' + Object.keys(S.personnes).map(P).filter(function (p) { return !p.archive; }).sort(function (x, y) { return x.nom.localeCompare(y.nom); }).map(function (p) {
      return '<button class="tile" data-pay="' + p.id + '" data-q="' + esc(p.nom) + '"><b>' + esc(p.nom) + '</b></button>'; }).join('') + '</div>' +
      (rappel ? '' : '<div class="muted small" style="margin-top:4px">Facultatif : sans payeur, chaque personne cochée est simplement notée « a payé ».</div>');
    // groupes
    var gs = groupesActifs();
    h += '<label class="lab">' + (rappel ? '2. Pour qui ?' : '2. Pour qui paie-t-il ?') + '</label>';
    if (gs.length) h += '<div class="chips chipsfin" style="margin-bottom:8px"><span class="muted small" style="align-self:center">Groupes :</span>' + gs.map(function (g) {
      var tous = g.membres.length && g.membres.every(function (id) { return form.sel[id]; });
      return '<button class="chip ' + (tous ? 'on' : '') + '" data-grp="' + g.id + '">👥 ' + esc(g.nom) + '</button>'; }).join('') + '</div>';
    h += '<input class="inp search" id="mq" placeholder="🔎 Chercher parmi ceux qui doivent…" autocomplete="off" value="' + esc(form.q) + '">';
    h += '<div class="list">' + (debiteurs.length ? debiteurs.map(function (p) {
      var on_ = !!form.sel[p.id];
      return '<button class="li" data-sel="' + p.id + '" data-q="' + esc(p.nom) + '" style="' + (on_ ? 'background:var(--vert2)' : '') + '"><span style="font-size:24px">' + (on_ ? '☑️' : '⬜️') + '</span><span class="grow"><b>' + esc(p.nom) + '</b></span><span class="amt rouge">' + fmt(p.solde) + '</span></button>';
    }).join('') : '<div class="li muted">Personne ne doit rien en ce moment.</div>') + '</div>';
    h += '<div class="card" style="margin-top:10px"><div class="kv" style="font-size:19px"><span><b>' + ids.length + ' personne(s) cochée(s)</b></span><b class="rouge">' + fmt(total) + '</b></div>' +
      (ids.length >= 2 ? '<button class="chip" id="saveGrp" style="margin-top:6px">💾 Enregistrer cette sélection comme groupe</button>' : '') +
      (gs.length ? ' <button class="chip" id="gererGrp" style="margin-top:6px">⚙︎ Gérer les groupes</button>' : '') + '</div>';
    if (rappel) {
      var txt = rappelGroupe(pay, ids);
      h += '<label class="lab">3. Le message</label><div class="card" style="white-space:pre-wrap;font-size:15px">' + esc(txt) + '</div>' +
        '<div class="sticky"><button class="btn" id="send" ' + (ids.length ? '' : 'disabled') + '>📲 Envoyer sur WhatsApp</button></div>';
    } else {
      h += '<label class="lab">3. Combien a-t-il payé ?</label><div class="row"><input class="inp grow" id="mt" inputmode="numeric" placeholder="Montant reçu" value="' + (form.mt || '') + '">' +
        (total > 0 ? '<button class="chip" id="toutM">Tout : ' + fmt(total) + '</button>' : '') + '</div>' +
        '<div id="repart"></div>' +
        '<label class="lab">Payé comment ?</label>' + modeChips('mode') +
        '<div class="sticky"><button class="btn" id="okM" ' + (ids.length ? '' : 'disabled') + '>Enregistrer le paiement</button></div>';
    }
    html(h);
    function majRepart() {
      var box = $('#repart'); if (!box) return;
      var m = num(($('#mt') || {}).value); form.mt = ($('#mt') || {}).value;
      if (!m || !ids.length) { box.innerHTML = ''; return; }
      var r = repartir(ids, m);
      var s2 = '<div class="card" style="margin-top:8px"><h2>Répartition</h2>' + ids.map(function (id) {
        var v = r.part[id] || 0, reste = P(id).solde - v;
        return '<div class="kv"><span>' + esc(P(id).nom) + '<div class="muted small">' + (reste > 0.5 ? 'restera ' + fmt(reste) : '✅ à jour') + '</div></span><b>' + fmt(v) + '</b></div>';
      }).join('');
      if (r.surplus > 0.5) {
        var qui = pay || P(ids[0]);
        s2 += '<div class="note">' + fmt(r.surplus) + ' de plus que le total dû. Ce surplus va sur le compte de <b>' + esc(qui.nom) + '</b> :<div class="chips" style="margin-top:6px"><button class="chip ' + (form.surplus === 'avance' ? 'on' : '') + '" data-sur="avance">Avance pour ses prochains achats</button><button class="chip ' + (form.surplus === 'rendre' ? 'on' : '') + '" data-sur="rendre">À lui rendre</button></div></div>';
      } else if (m < total - 0.5) s2 += '<div class="muted small">Les crédits les plus anciens sont réglés en premier, toutes personnes confondues. Il restera ' + fmt(total - m) + ' à payer.</div>';
      box.innerHTML = s2 + '</div>';
      Array.prototype.forEach.call(box.querySelectorAll('[data-sur]'), function (c) { c.onclick = function () { form.surplus = c.dataset.sur; majRepart(); }; });
    }
    majRepart();
    bindModes();
    filterBind('#pq', '[data-pay]');
    on('[data-pay]', 'click', function (el) { form.payeur = el.dataset.pay; render(); });
    on('#chgPay', 'click', function () { form.payeur = null; render(); });
    on('[data-sel]', 'click', function (el) { form.sel[el.dataset.sel] = !form.sel[el.dataset.sel]; var y = window.scrollY; render(); window.scrollTo(0, y); });
    on('#mq', 'input', function (el) { form.q = el.value; var q = norm(el.value); $$('[data-sel]').forEach(function (it) { it.style.display = !q || norm(it.dataset.q).indexOf(q) >= 0 ? '' : 'none'; }); });
    if (form.q) { var q0 = norm(form.q); $$('[data-sel]').forEach(function (it) { it.style.display = norm(it.dataset.q).indexOf(q0) >= 0 ? '' : 'none'; }); }
    on('[data-grp]', 'click', function (el) {
      var g = S.groupes[el.dataset.grp], tous = g.membres.every(function (id) { return form.sel[id]; });
      g.membres.forEach(function (id) { form.sel[id] = !tous; });
      var y = window.scrollY; render(); window.scrollTo(0, y);
    });
    on('#saveGrp', 'click', function () {
      var membres = Object.keys(form.sel).filter(function (k) { return form.sel[k]; });
      openSheet('<h3>Nouveau groupe</h3><div class="muted">' + membres.map(function (id) { return esc(P(id).nom); }).join(', ') + '</div><label class="lab">Nom du groupe</label><input class="inp" id="gNom" placeholder="ex : Foyer de Davy" value="' + (pay ? 'Foyer de ' + esc(pay.nom.split(' ')[0]) : '') + '"><button class="btn" id="gOk">Enregistrer</button><button class="btn sec" id="gNo">Annuler</button>', function (sh) {
        sh.querySelector('#gNo').onclick = closeSheet;
        sh.querySelector('#gOk').onclick = function () {
          var n = sh.querySelector('#gNom').value.trim(); if (!n) return sh.querySelector('#gNom').focus();
          addEvent({ type: 'groupe', g: { id: 'g' + uid(), nom: n, membres: membres } }); closeSheet(); toast('✅ Groupe « ' + n + ' » enregistré'); render();
        };
      });
    });
    on('#gererGrp', 'click', function () {
      openSheet('<h3>Groupes</h3><div class="muted small">Un groupe sert seulement à cocher plusieurs personnes d\'un coup. Chacun peut toujours payer seul.</div><div class="list" style="margin-top:8px">' + groupesActifs().map(function (g) {
        return '<div class="li"><span class="grow"><b>' + esc(g.nom) + '</b><div class="muted small">' + g.membres.map(function (id) { return esc(P(id).nom); }).join(', ') + '</div></span><button class="x" data-del="' + g.id + '">✕</button></div>';
      }).join('') + '</div><button class="btn" id="gFerme">Fermer</button>', function (sh) {
        sh.querySelector('#gFerme').onclick = closeSheet;
        Array.prototype.forEach.call(sh.querySelectorAll('[data-del]'), function (b) {
          b.onclick = function () { addEvent({ type: 'groupe', g: { id: b.dataset.del, archive: true } }); closeSheet(); toast('Groupe supprimé'); render(); };
        });
      });
    });
    on('#toutM', 'click', function () { $('#mt').value = Math.round(total); majRepart(); });
    on('#mt', 'input', majRepart);
    on('#send', 'click', function () { envoyerWA(pay, rappelGroupe(pay, ids)); });
    on('#okM', 'click', function () {
      var m = num($('#mt').value); if (!m || m <= 0) return $('#mt').focus();
      var r = repartir(ids, m), lot = 'L' + uid(), n = 0;
      ids.forEach(function (id) {
        var v = Math.round(r.part[id] || 0); if (!v) return;
        var ev = { type: 'paiement', personne: id, montant: v, mode: form.mode, lot: lot }; if (pay) ev.payeur = pay.id;
        addEvent(ev); n++;
      });
      if (r.surplus > 0.5) {
        var qui = pay ? pay.id : ids[0];
        var evs = { type: 'paiement', personne: qui, montant: Math.round(r.surplus), mode: form.mode, lot: lot, surplus: form.surplus }; if (pay) evs.payeur = pay.id;
        addEvent(evs);
      }
      saved((pay ? pay.nom + ' a payé ' : 'Paiement de ') + fmt(m) + ' pour ' + n + ' personne(s)', 'carnet');
    });
  };
  function rappelGroupe(dest, ids) {
    var total = 0;
    var blocs = ids.map(function (id) { var p = P(id); total += p.solde; return '*' + p.nom + '* — ' + fmt(p.solde) + '\n' + rappelLignes(p); }).join('\n\n');
    return 'Bonjour' + (dest ? ' ' + dest.nom : '') + ', petit rappel de la boutique de Mathias :\n\n' + (blocs || '(cochez les personnes)') + '\n\n*TOTAL À PAYER : ' + fmt(total) + '*\nMerci et que le DIEU de NAHOMIE vous bénisse !';
  }

  // Articles
  SCREENS.articles = function () {
    var lim30 = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    function recent(x) { return x.creeLe && x.creeLe >= lim30; }
    form.cree = form.cree || 'tous';
    function parQui(x) { return form.cree === 'tous' || (form.cree === 'excel' ? !x.creePar : x.creePar === form.cree); }
    var arts = S.ordreArticles.map(A).filter(function (a) { return !a.archive && (!form.nouveaux || recent(a)) && parQui(a); }).sort(function (a, b) { return a.nom.localeCompare(b.nom); });
    var nbNouv = S.ordreArticles.map(A).filter(function (x) { return !x.archive && recent(x); }).length;
    var aRacheter = arts.filter(function (a) { return a.stock <= (a.seuil || 0); });
    html('<div class="grid2"><div class="card"><h2>Valeur du stock</h2><div class="mid">' + fmt(S.valeurStock) + '</div></div><div class="card"><h2>À racheter</h2><div class="mid orange">' + aRacheter.length + '</div></div></div>' +
      '<input class="inp search" id="as" placeholder="🔎 Chercher un article…" autocomplete="off">' +
      '<div class="chips" style="margin-bottom:8px"><button class="chip ' + (!form.nouveaux ? 'on' : '') + '" id="fAll">Tous</button><button class="chip ' + (form.nouveaux ? 'on' : '') + '" id="fNew">Créés ces 30 jours (' + nbNouv + ')</button></div>' +
      '<div class="chips chipsfin" style="margin-bottom:8px"><span class="muted small" style="align-self:center">Créés par :</span>' + [['tous', 'Tous'], ['Mathias', 'Mathias'], ['Davy', 'Davy'], ['excel', 'Départ (Excel)']].map(function (o) {
        var n = S.ordreArticles.map(A).filter(function (x) { return !x.archive && (o[0] === 'tous' || (o[0] === 'excel' ? !x.creePar : x.creePar === o[0])); }).length;
        return '<button class="chip ' + (form.cree === o[0] ? 'on' : '') + '" data-cree="' + o[0] + '">' + o[1] + ' <span class="muted small">' + n + '</span></button>';
      }).join('') + '</div>' +
      '<div class="list">' + arts.map(function (a) {
        var marge = a.prix - a.cmup;
        return '<button class="li" data-a="' + a.id + '" data-q="' + esc(a.nom) + '"><span class="grow"><b>' + esc(a.nom) + '</b><div class="muted">Vendu ' + fmt(a.prix) + (a.cmup ? ' · gagne ' + fmt(marge) + ' / ' + esc((a.unite || 'unité').toLowerCase()) : ' · <span class="orange">coût d\'achat inconnu</span>') + '</div></span>' +
          '<span style="text-align:right"><b>' + Math.round(a.stock) + '</b><br>' + (a.stock <= (a.seuil || 0) ? '<span class="tag o">à racheter</span>' : '<span class="muted small">en stock</span>') + (recent(a) ? '<br><span class="tag">nouveau' + (a.creePar ? ' · ' + esc(a.creePar) : '') + '</span>' : '') + '</span></button>';
      }).join('') + '</div><button class="btn sec" id="na">＋ Nouvel article</button>');
    filterBind('#as', '[data-q]');
    on('[data-a]', 'click', function (el) { go('article', { id: el.dataset.a }); });
    on('#fAll', 'click', function () { form.nouveaux = false; render(); });
    on('#fNew', 'click', function () { form.nouveaux = true; render(); });
    on('[data-cree]', 'click', function (el) { form.cree = el.dataset.cree; render(); });
    on('#na', 'click', function () { newArticleSheet(function (id) { go('article', { id: id }); }); });
  };
  // Tous les mouvements d'un article, sur une période et par auteur
  function mouvementsArticle(id) {
    var al = S.alias || {};
    function R(x) { var n = 0; while (al[x] && n++ < 20) x = al[x]; return x; }
    var out = [];
    events.forEach(function (e) {
      var ann = S.annules[e.id], l, q;
      if (e.lignes) {
        var ls = e.lignes.filter(function (x) { return R(x.art) === id; }); if (!ls.length) return;
        q = ls.reduce(function (s, x) { return s + x.qte; }, 0);
        if (e.type === 'achat') { var m = ls.reduce(function (s, x) { return s + x.montant; }, 0); out.push({ e: e, ann: ann, ico: '🛒', txt: 'Achat : +' + q + (e.fournisseur ? ' chez ' + F(e.fournisseur).nom : '') + ' (' + fmt(q ? m / q : 0) + ' l\'unité)', qte: q, montant: m, k: 'achat' }); }
        else if (e.type === 'credit') { var m2 = ls.reduce(function (s, x) { return s + x.qte * x.prix; }, 0); out.push({ e: e, ann: ann, ico: '📝', txt: 'Crédit — ' + P(e.personne).nom + ' : ' + q + ' × ' + fmt(ls[0].prix), qte: q, montant: m2, k: 'credit' }); }
        else if (e.type === 'perte') out.push({ e: e, ann: ann, ico: '💔', txt: e.raison + ' : −' + q, qte: q, montant: 0, k: 'perte' });
        return;
      }
      if (e.type === 'comptageStock') {
        var det = (S.details[e.id] || []).filter(function (x) { return x.art === id; })[0];
        var brut = Object.keys(e.comptes).filter(function (k) { return R(k) === id; });
        if (!det && !brut.length) return;
        if (det) out.push({ e: e, ann: ann, ico: '🔢', txt: e.depart ? 'Comptage de départ : ' + det.compte : 'Comptage : prévu ' + Math.round(det.avant) + ', compté ' + det.compte + (det.vendu ? ' → vendu ' + det.vendu + ' au comptant' : det.surplus ? ' → ' + det.surplus + ' de plus que prévu' : ' → rien vendu'), qte: det.vendu, montant: det.montant, k: 'compte' });
        else out.push({ e: e, ann: ann, ico: '🔢', txt: 'Comptage : ' + brut.map(function (k) { return e.comptes[k]; }).join(' + '), qte: 0, montant: 0, k: 'compte' });
        return;
      }
      if (e.type === 'article' && R(e.art.id) === id) {
        var ch = []; if (e.art.nom) ch.push('nom « ' + e.art.nom + ' »'); if (e.art.prix != null) ch.push('prix ' + fmt(e.art.prix)); if (e.art.unite) ch.push(e.art.unite); if (e.art.cat) ch.push(e.art.cat); if (e.art.seuil != null) ch.push('seuil ' + e.art.seuil); if (e.art.cmup) ch.push('coût ' + fmt(e.art.cmup)); if (e.art.archive) ch.push('retiré');
        out.push({ e: e, ann: ann, ico: '✏️', txt: 'Fiche : ' + ch.join(', '), qte: 0, montant: 0, k: 'fiche' });
      }
      if (e.type === 'fusion' && (e.vers === id || e.de === id)) out.push({ e: e, ann: ann, ico: '🔗', txt: 'Doublon fusionné : « ' + (e.nomDe || '?') + ' »', qte: 0, montant: 0, k: 'fiche' });
    });
    return out.sort(function (x, y) { return x.e.ts < y.e.ts ? 1 : -1; });
  }
  function mouvementsHtml(a) {
    form.mp = form.mp || '30j'; form.mq = form.mq || 'tous';
    var t = today(), du, au = t;
    if (form.mp === '7j') du = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
    else if (form.mp === '30j') du = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
    else if (form.mp === 'tout') du = '2000-01-01';
    else if (form.mp === 'perso') { form.mdu = form.mdu || t.slice(0, 8) + '01'; form.mau = form.mau || t; du = form.mdu; au = form.mau; }
    else { var pr = periode(form.mp); du = pr[0]; au = pr[1]; }
    var tous = mouvementsArticle(a.id);
    var list = tous.filter(function (m) { return m.e.jour >= du && m.e.jour <= au && (form.mq === 'tous' || (m.e.par || '') === form.mq); });
    var ok = list.filter(function (m) { return !m.ann; });
    function som(k, f) { return ok.filter(function (m) { return m.k === k; }).reduce(function (s, m) { return s + m[f]; }, 0); }
    var marge = S.ventes.filter(function (v) { return v.art === a.id && v.jour >= du && v.jour <= au && (form.mq === 'tous' || form.mq === (byId(v) || {}).par); }).reduce(function (s, v) { return s + v.marge; }, 0);
    var h = '<div class="card"><h2>📜 Mouvements de l\'article</h2>' +
      '<div class="chips chipsfin">' + [['7j', '7 jours'], ['30j', '30 jours'], ['mois', 'Ce mois'], ['moisPrec', 'Mois dernier'], ['tout', 'Tout'], ['perso', 'Choisir…']].map(function (o) { return '<button class="chip ' + (form.mp === o[0] ? 'on' : '') + '" data-mp="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>' +
      (form.mp === 'perso' ? '<div class="grid2" style="margin-top:8px"><input type="date" class="inp" id="mdu" style="font-size:16px" value="' + du + '"><input type="date" class="inp" id="mau" style="font-size:16px" value="' + au + '"></div>' : '') +
      '<div class="chips chipsfin" style="margin-top:8px"><span class="muted small" style="align-self:center">Saisi par :</span>' + [['tous', 'Tous'], ['Mathias', 'Mathias'], ['Davy', 'Davy']].map(function (o) { return '<button class="chip ' + (form.mq === o[0] ? 'on' : '') + '" data-mq="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>' +
      '<div style="margin-top:10px">' +
      '<div class="kv"><span>🛒 Acheté</span><b>' + som('achat', 'qte') + ' · ' + fmt(som('achat', 'montant')) + '</b></div>' +
      '<div class="kv"><span>📝 Vendu à crédit</span><b>' + som('credit', 'qte') + ' · ' + fmt(som('credit', 'montant')) + '</b></div>' +
      '<div class="kv"><span>🔢 Vendu au comptant (comptages)</span><b>' + som('compte', 'qte') + ' · ' + fmt(som('compte', 'montant')) + '</b></div>' +
      '<div class="kv"><span>💔 Casse / maison</span><b>' + som('perte', 'qte') + '</b></div>' +
      '<div class="kv"><span>Bénéfice</span><b class="vert">' + fmt(marge) + '</b></div>' +
      '<div class="kv"><span>Dîme sur cet article</span><b>' + fmt(Math.max(marge, 0) * S.taux) + '</b></div></div></div>';
    h += '<div class="muted small" style="margin:0 4px 6px">' + list.length + ' mouvement(s) — touchez-en un pour voir la saisie complète.</div>';
    h += '<div class="list">' + (list.length ? list.map(function (m) {
      return '<div class="li ' + (m.ann ? 'struck' : '') + '" data-voir="' + m.e.id + '" style="cursor:pointer"><span class="ico">' + m.ico + '</span><span class="grow">' + esc(m.txt) +
        '<div class="muted small">📅 ' + dateHeure(m.e) + (m.e.par ? ' · par ' + esc(m.e.par) : '') + '</div>' + annTxt(m.ann) + '</span><span class="amt">' + (m.montant ? fmt(m.montant) : '') + '</span><span class="muted">›</span></div>';
    }).join('') : '<div class="li muted">Aucun mouvement sur cette période.</div>') + '</div>';
    return h;
  }
  var evIndex = null, evIndexLen = -1;
  function byId(v) {
    if (evIndexLen !== events.length) { evIndex = {}; events.forEach(function (e) { evIndex[e.ts] = e; }); evIndexLen = events.length; }
    return evIndex[v.ts];
  }
  function bindMouvements() {
    on('[data-mp]', 'click', function (el) { form.mp = el.dataset.mp; render(); });
    on('[data-mq]', 'click', function (el) { form.mq = el.dataset.mq; render(); });
    on('#mdu', 'change', function (el) { form.mdu = el.value; render(); });
    on('#mau', 'change', function (el) { form.mau = el.value; render(); });
    on('[data-voir]', 'click', function (el) { showDetail(el.dataset.voir); });
  }
  SCREENS.article = function () {
    var a = A(cur.p.id);
    if (S.alias && S.alias[cur.p.id]) { go('article', { id: a.id }, true); return; }
    form.unite = form.unite || a.unite || 'Pièce'; form.cat = form.cat || a.cat || 'Divers';
    var ventes = S.ventes.filter(function (v) { return v.art === a.id; });
    var q30 = 0, m30 = 0, qTot = 0, lim = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    ventes.forEach(function (v) { qTot += v.qte; if (v.jour >= lim) { q30 += v.qte; m30 += v.marge; } });
    function chips(list, key) {
      if (list.indexOf(form[key]) < 0) list = list.concat([form[key]]);
      return '<div class="chips" data-k="' + key + '">' + list.map(function (u) { return '<button class="chip ' + (form[key] === u ? 'on' : '') + '" data-v="' + esc(u) + '">' + esc(u) + '</button>'; }).join('') + '</div>';
    }
    var fusions = S.fusions.filter(function (f) { return f.vers === a.id; });
    html('<div class="card"><div class="mid">' + esc(a.nom) + '</div><div class="muted">' + esc(a.unite || '') + ' · ' + esc(a.cat || '') +
      (a.creeLe ? ' · créé le ' + dshort(a.creeLe) + (a.creePar ? ' par ' + esc(a.creePar) : '') : '') + '</div>' +
      '<div class="kv"><span>En stock (calculé)</span><b>' + Math.round(a.stock) + '</b></div>' +
      '<div class="kv"><span>Dernier comptage</span><b>' + (a.compteLe ? dshort(a.compteLe) : '—') + '</b></div>' +
      '<div class="kv"><span>Coût moyen d\'achat</span><b>' + fmt(a.cmup) + '</b></div>' +
      '<div class="kv"><span>Bénéfice par unité</span><b class="vert">' + fmt(a.prix - a.cmup) + '</b></div>' +
      '<div class="kv"><span>Vendus ces 30 jours</span><b>' + q30 + '</b></div>' +
      '<div class="kv"><span>Bénéfice ces 30 jours</span><b class="vert">' + fmt(m30) + '</b></div>' +
      (fusions.length ? '<div class="muted small" style="margin-top:6px">Regroupe aussi : ' + fusions.map(function (f) { return esc(f.nomDe || '?'); }).join(', ') + '</div>' : '') + '</div>' +
      '<button class="btn ' + (form.edit ? 'light' : 'sec') + '" id="tglEdit">' + (form.edit ? '▲ Fermer la modification' : '✏️ Modifier cet article') + '</button>' +
      (form.edit ? '' +
      '<div class="info">Modifier l\'article ne pose aucun problème : les ventes, achats et comptages déjà enregistrés suivent l\'article et prennent automatiquement le nouveau nom.</div>' +
      '<label class="lab">Nom</label><input class="inp" id="nom" style="font-size:18px" value="' + esc(a.nom) + '">' +
      '<label class="lab">Prix de vente (1 unité)</label><input class="inp" id="prix" inputmode="numeric" value="' + Math.round(a.prix) + '">' +
      '<div class="muted small">Le nouveau prix vaut pour les ventes à venir. Les ventes passées gardent leur prix.</div>' +
      (!a.cmup ? '<div class="note" style="margin-top:14px">⚠️ Le coût d\'achat de cet article est inconnu (aucun achat enregistré). Sans lui, tout le prix de vente compte comme bénéfice et la dîme est trop haute.</div><label class="lab">Coût d\'achat d\'une unité</label><input class="inp" id="cout" inputmode="numeric" placeholder="ex : 75">' : '') +
      '<label class="lab">Se vend à</label>' + chips(UNITES.slice(), 'unite') +
      '<label class="lab">Type</label>' + chips(CATS.slice(), 'cat') +
      '<label class="lab">Me prévenir quand il en reste</label><input class="inp" id="seuil" inputmode="numeric" value="' + (a.seuil || 0) + '">' +
      '<button class="btn" id="ok">Enregistrer</button>' +
      '<button class="btn sec" id="fus">🔗 C\'est un doublon : le fusionner avec un autre article</button>' +
      '<button class="btn sec" id="arch">Je ne vends plus cet article</button>' : '') + '<div style="height:12px"></div>' + mouvementsHtml(a));
    bindMouvements();
    on('#tglEdit', 'click', function () { form.edit = !form.edit; render(); });
    $$('[data-k]').forEach(function (box) {
      Array.prototype.forEach.call(box.querySelectorAll('.chip'), function (c) {
        c.onclick = function () { form[box.dataset.k] = c.dataset.v; Array.prototype.forEach.call(box.querySelectorAll('.chip'), function (x) { x.classList.toggle('on', x === c); }); };
      });
    });
    on('#ok', 'click', function () {
      var p = num($('#prix').value), n = $('#nom').value.trim(), se = num($('#seuil').value) || 0;
      if (!n) return $('#nom').focus();
      if (p == null) return $('#prix').focus();
      var autre = S.ordreArticles.map(A).filter(function (x) { return x.id !== a.id && !x.archive && norm(x.nom) === norm(n); })[0];
      if (autre) { toast('« ' + autre.nom + ' » existe déjà. Utilisez plutôt « C\'est un doublon ».'); return; }
      var ch = {}; if (p !== a.prix) ch.prix = p; if (n !== a.nom) ch.nom = n; if (se !== (a.seuil || 0)) ch.seuil = se;
      if (form.unite !== a.unite) ch.unite = form.unite; if (form.cat !== a.cat) ch.cat = form.cat;
      var co = $('#cout') ? num($('#cout').value) : null; if (co != null && co > 0) ch.cmup = co;
      if (Object.keys(ch).length) { ch.id = a.id; addEvent({ type: 'article', art: ch }); toast('✅ Article mis à jour'); } else toast('Rien n\'a changé');
      back();
    });
    on('#fus', 'click', function () {
      var list = S.ordreArticles.map(A).filter(function (x) { return x.id !== a.id && !x.archive; }).sort(function (x, y) { return x.nom.localeCompare(y.nom); });
      openSheet('<h3>Fusionner « ' + esc(a.nom) + ' »</h3><div class="muted">Choisissez le bon article. Tout ce qui a été saisi sur « ' + esc(a.nom) + ' » (achats, ventes, stock, comptages) passera sur lui, puis « ' + esc(a.nom) + ' » disparaîtra de la liste.</div>' +
        '<input class="inp search" id="fs" placeholder="🔎 Chercher le bon article…" autocomplete="off" style="margin-top:10px">' +
        '<div class="list" style="max-height:45vh;overflow:auto">' + list.map(function (x) { return '<button class="li" data-cible="' + x.id + '" data-q="' + esc(x.nom) + '"><span class="grow"><b>' + esc(x.nom) + '</b><div class="muted">' + esc(x.unite || '') + ' · ' + fmt(x.prix) + ' · stock ' + Math.round(x.stock) + '</div></span></button>'; }).join('') + '</div>' +
        '<button class="btn sec" id="fNo">Annuler</button>', function (s) {
          var q = s.querySelector('#fs');
          q.oninput = function () { var v = norm(q.value); Array.prototype.forEach.call(s.querySelectorAll('[data-cible]'), function (b) { b.style.display = !v || norm(b.dataset.q).indexOf(v) >= 0 ? '' : 'none'; }); };
          s.querySelector('#fNo').onclick = closeSheet;
          Array.prototype.forEach.call(s.querySelectorAll('[data-cible]'), function (b) {
            b.onclick = function () {
              var t = A(b.dataset.cible); closeSheet();
              confirmBox('Fusionner « ' + esc(a.nom) + ' » dans « ' + esc(t.nom) + ' » ?<div class="muted" style="font-weight:400;font-size:15px;margin-top:6px">Le stock et l\'historique seront regroupés. Si c\'est une erreur, on peut annuler la fusion dans « Toutes mes saisies ».</div>', 'Oui, fusionner', function () {
                addEvent({ type: 'fusion', de: a.id, vers: t.id, nomDe: a.nom, nomVers: t.nom });
                toast('✅ Fusionné dans « ' + t.nom + ' »'); go('article', { id: t.id }, true);
              });
            };
          });
        });
    });
    on('#arch', 'click', function () { confirmBox('Retirer « ' + esc(a.nom) + ' » de la liste ?', 'Oui, retirer', function () { addEvent({ type: 'article', art: { id: a.id, archive: true } }); go('articles', {}, true); }); });
  };


  // Détail de l'argent attendu
  var CAT_FLUX = {
    comptageStock: ['in', '🔢 Ventes au comptant (trouvées aux comptages du stock)'],
    paiement: ['in', '💵 Paiements de clients'],
    garde: ['in', '📥 Argent remis par des personnes (à garder / à rendre)'],
    apport: ['in', '➕ Argent personnel ajouté'],
    epargneRet: ['in', '🏧 Repris de l\'épargne'],
    achat: ['out', '🛒 Achats payés'],
    paiementFournisseur: ['out', '🏭 Paiements aux fournisseurs'],
    depense: ['out', '🚚 Dépenses'],
    pret: ['out', '🤝 Prêts'],
    rendu: ['out', '📤 Argent rendu'],
    prelevement: ['out', '👛 Argent pris pour Mathias'],
    epargne: ['out', '🏦 Mis de côté (épargne)'],
    dime: ['out', '🙏 Dîme versée']
  };
  var evMap = null, evMapLen = -1;
  function evById(id) { if (evMapLen !== events.length) { evMap = {}; events.forEach(function (x) { evMap[x.id] = x; }); evMapLen = events.length; } return evMap[id]; }
  function joursDepuis(j) { return Math.round((new Date(today() + 'T12:00:00') - new Date(j + 'T12:00:00')) / 864e5); }
  SCREENS.caisse = function () {
    var dc = S.caisse.dernier || { ts: '', jour: today(), esp: 0, wave: 0, om: 0, total: 0 };
    var fl = S.flux.filter(function (f) { return f.ts > dc.ts; });
    form.ouv = form.ouv || {};
    var groupes = {}, ordre = [];
    fl.forEach(function (f) {
      var k = f.type === 'epargne' && f.montant > 0 ? 'epargneRet' : f.type;
      if (!CAT_FLUX[k]) k = f.montant > 0 ? 'apport' : 'depense';
      if (!groupes[k]) { groupes[k] = { k: k, total: 0, list: [] }; ordre.push(k); }
      groupes[k].total += f.montant; groupes[k].list.push(f);
    });
    var entrees = 0, sorties = 0;
    fl.forEach(function (f) { if (f.montant > 0) entrees += f.montant; else sorties -= f.montant; });
    // répartition indicative par moyen
    var parMode = { 'Espèces': dc.esp || 0, 'Wave': dc.wave || 0, 'OM': dc.om || 0 }, comptant = 0;
    fl.forEach(function (f) { if (!f.mode) comptant += f.montant; else parMode[f.mode] = (parMode[f.mode] || 0) + f.montant; });
    var jc = joursDepuis(dc.jour), ds = S.dernierStock;
    var h = '<div class="card" style="text-align:center"><div class="muted">Argent qui devrait être là (espèces + Wave + Orange Money)</div><div class="big">' + fmt(S.caisse.attendu) + '</div>' +
      '<div class="muted small">= dernier comptage + entrées notées − sorties notées depuis</div></div>';
    // alertes
    if (jc >= 2) h += '<div class="bad">⏰ L\'argent n\'a pas été compté depuis <b>' + jc + ' jours</b> (' + dlong(dc.jour) + '). Plus on attend, plus un écart est difficile à expliquer.</div>';
    else if (jc === 1) h += '<div class="note">L\'argent a été compté hier. Pensez à le compter ce soir.</div>';
    if (!ds || ds.ts < dc.ts) h += '<div class="info">Les ventes au comptant depuis le dernier comptage de l\'argent <b>ne sont pas encore incluses</b> : elles ne seront connues qu\'au prochain comptage du stock. Il est donc normal que la caisse réelle soit plus haute que ce chiffre en cours de journée.</div>';
    else h += '<div class="info">Dernier comptage du stock : ' + dlong(ds.jour) + ' à ' + ds.ts.slice(11, 16) + ' (' + ds.n + ' articles). Les ventes au comptant <b>faites depuis</b> ne sont pas encore incluses.</div>';
    h += '<button class="btn" id="cpt">💰 Compter l\'argent maintenant</button>';
    h += '<button class="btn sec" id="cvt">🔢 Voir le détail des ventes au comptant</button>';
    // calcul
    h += '<div class="card" style="margin-top:12px"><h2>🧮 Le calcul</h2>' +
      '<div class="kv"><span>Point de départ : ' + (dc.init ? 'reprise du fichier Excel' : 'dernier comptage') + '<div class="muted small">' + dlong(dc.jour) + (dc.ts ? ' à ' + dc.ts.slice(11, 16) : '') + (dc.par ? ' · par ' + esc(dc.par) : '') + '</div></span><b>' + fmt(dc.total) + '</b></div>' +
      '<div class="muted small" style="padding:2px 0 6px">💵 ' + fmt(dc.esp) + ' · 🌊 ' + fmt(dc.wave) + ' · 🟠 ' + fmt(dc.om) + (dc.ecart != null && Math.round(dc.ecart) ? ' · écart constaté ce jour-là : <span class="' + (dc.ecart < 0 ? 'rouge' : 'orange') + '">' + (dc.ecart > 0 ? '+' : '') + fmt(dc.ecart) + '</span>' : '') + (dc.note ? ' (« ' + esc(dc.note) + ' »)' : '') + '</div>' +
      '<div class="kv"><span>➕ Entrées notées depuis</span><b class="vert">+ ' + fmt(entrees) + '</b></div>' +
      '<div class="kv"><span>➖ Sorties notées depuis</span><b class="rouge">− ' + fmt(sorties) + '</b></div>' +
      '<div class="kv" style="font-size:19px"><span><b>= Argent attendu</b></span><b>' + fmt(S.caisse.attendu) + '</b></div></div>';
    // groupes
    function bloc(sens, titre) {
      var ks = ordre.filter(function (k) { return CAT_FLUX[k][0] === sens; });
      var out = '<div class="daysep">' + titre + '</div>';
      if (!ks.length) return out + '<div class="list"><div class="li muted">Rien depuis le dernier comptage.</div></div>';
      return out + '<div class="list">' + ks.map(function (k) {
        var g = groupes[k], o = form.ouv[k];
        var s = '<button class="li" data-g="' + k + '"><span class="grow"><b style="font-size:16px">' + CAT_FLUX[k][1] + '</b><div class="muted small">' + g.list.length + ' opération(s) · ' + (o ? 'touchez pour replier' : 'touchez pour voir le détail') + '</div></span><span class="amt ' + (sens === 'in' ? 'vert' : 'rouge') + '">' + (sens === 'in' ? '+ ' : '− ') + fmt(Math.abs(g.total)) + '</span><span class="muted">' + (o ? '▾' : '›') + '</span></button>';
        if (o) s += g.list.slice().reverse().map(function (f) {
          var ev = f.type !== 'comptageStock' ? evById(f.id) : null, lib = ev ? describe(ev)[1] : f.quoi;
          return '<div class="li" data-voir="' + f.id + '" style="cursor:pointer;padding-left:30px;background:#fafbf8"><span class="grow" style="font-size:15px">' + esc(lib) + '<div class="muted small">📅 ' + dshort(f.jour) + ' ' + (f.ts || '').slice(11, 16) + (f.mode ? ' · ' + esc(f.mode) : '') + (f.par ? ' · par ' + esc(f.par) : '') + '</div></span><span class="amt">' + fmt(Math.abs(f.montant)) + '</span></div>';
        }).join('');
        return s;
      }).join('') + '</div>';
    }
    h += bloc('in', '➕ Ce qui est entré depuis le dernier comptage');
    h += bloc('out', '➖ Ce qui est sorti depuis le dernier comptage');
    // par moyen
    h += '<div class="card" style="margin-top:12px"><h2>📱 Par moyen de paiement (indicatif)</h2>' +
      '<div class="kv"><span>💵 Espèces (hors ventes au comptant)</span><b>' + fmt(parMode['Espèces']) + '</b></div>' +
      '<div class="kv"><span>🌊 Wave</span><b>' + fmt(parMode['Wave']) + '</b></div>' +
      '<div class="kv"><span>🟠 Orange Money</span><b>' + fmt(parMode['OM']) + '</b></div>' +
      (Math.round(comptant) ? '<div class="kv"><span>🔢 Ventes au comptant (moyen inconnu)</span><b>' + fmt(comptant) + '</b></div>' : '') +
      '<div class="muted small" style="margin-top:6px">Ce partage suit le moyen choisi à chaque saisie. Pour les ventes au comptant, on ne sait pas si le client a payé en espèces, Wave ou OM : seul le <b>total</b> peut être vérifié exactement.</div></div>';
    // historique des comptages
    var cs = S.caisses.slice(-8).reverse();
    h += '<div class="daysep">📋 Derniers comptages de l\'argent</div><div class="list">' + (cs.length ? cs.map(function (c) {
      var ec = Math.round(c.ecart);
      return '<div class="li" data-voir="' + c.id + '" style="cursor:pointer"><span class="grow" style="font-size:15px">' + dlong(c.jour) + ' · ' + (c.ts || '').slice(11, 16) + '<div class="muted small">compté ' + fmt(c.total) + ' · attendu ' + fmt(c.attendu) + (c.note ? ' · « ' + esc(c.note) + ' »' : '') + '</div></span><span class="amt ' + (ec < 0 ? 'rouge' : ec > 0 ? 'orange' : 'vert') + '">' + (ec === 0 ? '✅ 0' : (ec > 0 ? '+' : '') + fmt(ec)) + '</span></div>';
    }).join('') : '<div class="li muted">Aucun comptage pour l\'instant.</div>') + '</div>';
    if (cs.length) {
      var tot = S.caisses.reduce(function (s2, c) { return s2 + c.ecart; }, 0);
      h += '<div class="muted small" style="margin:6px 4px">Écart cumulé de tous les comptages : <b class="' + (tot < 0 ? 'rouge' : 'orange') + '">' + fmt(tot) + '</b>. Un manque qui revient souvent = un oubli de saisie (achat, crédit, argent pris) ou de la monnaie mal rendue.</div>';
    }
    h += '<div class="card" style="margin-top:12px"><h2>💡 Comment lire ce chiffre</h2><div style="font-size:15px">' +
      '• Juste après un comptage de l\'argent, l\'argent attendu est égal à ce qui a été compté.<br>' +
      '• Ensuite, chaque saisie qui touche à l\'argent le fait monter ou descendre.<br>' +
      '• Les ventes au comptant ne sont ajoutées qu\'au comptage du stock : en journée, la caisse réelle est donc plus haute.<br>' +
      '• Le soir : compter <b>d\'abord le stock, puis l\'argent</b>. La différence entre « compté » et « attendu » est l\'écart du jour.</div></div>';
    html(h);
    on('#cpt', 'click', function () { go('compter', { argent: 1 }); });
    on('#cvt', 'click', function () { go('ventes'); });
    on('[data-g]', 'click', function (el) { form.ouv[el.dataset.g] = !form.ouv[el.dataset.g]; render(); });
    on('[data-voir]', 'click', function (el) { showDetail(el.dataset.voir); });
  };


  // ----- Ventes au comptant (trouvées aux comptages du stock) -----
  function nbJours(d1, d2) { return Math.max(1, Math.round((new Date(d2 + 'T12:00:00') - new Date(d1 + 'T12:00:00')) / 864e5)); }
  function choixPeriode(pref, defaut) {
    var k = pref + 'p'; form[k] = form[k] || defaut;
    var t = today(), du, au = t, lab;
    var p = form[k];
    if (p === '7j') { du = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10); lab = '7 derniers jours'; }
    else if (p === '30j') { du = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10); lab = '30 derniers jours'; }
    else if (p === 'tout') { du = '2000-01-01'; lab = 'Depuis le début'; }
    else if (p === 'perso') { form[pref + 'du'] = form[pref + 'du'] || t.slice(0, 8) + '01'; form[pref + 'au'] = form[pref + 'au'] || t; du = form[pref + 'du']; au = form[pref + 'au']; lab = du === au ? dlong(du) : 'Du ' + dshort(du) + (au === t ? ' à aujourd\'hui' : ' au ' + dshort(au)); }
    else { var pr = periode(p); du = pr[0]; au = pr[1]; lab = pr[2]; }
    var h = '<div class="chips chipsfin">' + [['7j', '7 jours'], ['30j', '30 jours'], ['mois', 'Ce mois'], ['moisPrec', 'Mois dernier'], ['tout', 'Tout'], ['perso', 'Choisir…']].map(function (o) {
      return '<button class="chip ' + (p === o[0] ? 'on' : '') + '" data-per="' + pref + ':' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div>' +
      (p === 'perso' ? '<div class="grid2" style="margin-top:8px"><input type="date" class="inp" data-pdu="' + pref + '" style="font-size:16px" value="' + du + '"><input type="date" class="inp" data-pau="' + pref + '" style="font-size:16px" value="' + au + '"></div>' : '');
    return { du: du, au: au, lab: lab, html: h };
  }
  function bindPeriode() {
    on('[data-per]', 'click', function (el) { var x = el.dataset.per.split(':'); form[x[0] + 'p'] = x[1]; render(); });
    on('[data-pdu]', 'change', function (el) { form[el.dataset.pdu + 'du'] = el.value; render(); });
    on('[data-pau]', 'change', function (el) { form[el.dataset.pau + 'au'] = el.value; render(); });
  }
  SCREENS.ventes = function () {
    if (cur.p.id && !form.init) { form.init = 1; form.vvue = 'comptages'; form.ouvC = {}; form.ouvC[cur.p.id] = true; var c0 = S.comptages.filter(function (c) { return c.id === cur.p.id; })[0]; if (c0) { form.vp = 'perso'; form.vdu = c0.jour; form.vau = c0.jour; } }
    form.ouvC = form.ouvC || {}; form.vq = form.vq || ''; form.vvue = form.vvue || 'articles';
    var P_ = choixPeriode('v', '30j');
    var cs = S.comptages.filter(function (c) { return c.jour >= P_.du && c.jour <= P_.au; });
    var credits = S.ventes.filter(function (v) { return v.mode === 'credit' && v.jour >= P_.du && v.jour <= P_.au; });
    // agrégat par article
    var ag = {}, debut = null, fin = null;
    function A_(id) { return ag[id] || (ag[id] = { art: id, qC: 0, mC: 0, gC: 0, qK: 0, mK: 0, gK: 0, depuis: null, dernier: null }); }
    cs.forEach(function (c) {
      if (!fin || c.jour > fin) fin = c.jour;
      c.det.forEach(function (x) {
        if (c.depart) return;
        var g = A_(x.art);
        g.qC += x.vendu; g.mC += x.montant; g.gC += x.marge;
        var dep = x.depuis || c.jour;
        if (!g.depuis || dep < g.depuis) g.depuis = dep;
        if (!g.dernier || c.jour > g.dernier) g.dernier = c.jour;
        if (x.vendu && (!debut || dep < debut)) debut = dep;
      });
    });
    credits.forEach(function (v) { var g = A_(v.art); g.qK += v.qte; g.mK += v.montant; g.gK += v.marge; });
    var totC = 0, totK = 0, marge = 0;
    Object.keys(ag).forEach(function (k) { var g = ag[k]; totC += g.mC; totK += g.mK; marge += g.gC + g.gK; });
    var tot = totC + totK;
    var h = '<div class="card"><h2>🔢 Ventes au comptant</h2><div class="muted small">Mathias ne note pas ses ventes au comptant : l\'application les trouve à chaque comptage du stock (ce qui devait rester − ce qui a été compté), article par article, depuis le comptage précédent de cet article.</div><div style="margin-top:10px">' + P_.html + '</div></div>';
    h += '<div class="card"><h2>' + esc(P_.lab) + '</h2>' +
      '<div class="kv"><span>🔢 Ventes au comptant <span class="muted small">(' + cs.filter(function (c) { return !c.depart; }).length + ' comptage(s))</span></span><b>' + fmt(totC) + '</b></div>' +
      '<div class="kv"><span>📝 Ventes à crédit</span><b>' + fmt(totK) + '</b></div>' +
      '<div class="kv" style="font-size:19px"><span><b>Total vendu</b></span><b>' + fmt(tot) + '</b></div>' +
      '<div class="kv"><span>Part du comptant</span><b>' + (tot ? Math.round(totC * 100 / tot) : 0) + ' %</b></div>' +
      '<div class="kv"><span>Bénéfice</span><b class="vert">' + fmt(marge) + '</b></div>' +
      '<div class="kv"><span>Dîme correspondante</span><b>' + fmt(Math.max(marge, 0) * S.taux) + '</b></div>' +
      (debut && fin && (debut < P_.du || fin !== P_.au) && P_.du !== '2000-01-01' ? '<div class="info" style="margin-top:8px">ℹ️ Les ventes au comptant trouvées couvrent en réalité <b>du ' + dshort(debut) + (fin === today() ? ' à aujourd\'hui' : ' au ' + dshort(fin)) + '</b> : un comptage compte tout ce qui s\'est vendu depuis le comptage précédent de chaque article.</div>' : '') +
      '</div>';
    h += '<div class="chips" style="margin:4px 0 8px"><button class="chip ' + (form.vvue === 'articles' ? 'on' : '') + '" data-vue="articles">📦 Par article</button><button class="chip ' + (form.vvue === 'comptages' ? 'on' : '') + '" data-vue="comptages">🔢 Par comptage (' + cs.length + ')</button></div>';
    if (form.vvue === 'articles') {
      var q = norm(form.vq.trim());
      var list = Object.keys(ag).map(function (k) { return ag[k]; }).filter(function (g) { return (g.qC || g.qK) && (!q || norm(A(g.art).nom).indexOf(q) >= 0); })
        .sort(function (x, y) { return (y.mC + y.mK) - (x.mC + x.mK); });
      h += '<input class="inp search" id="vq" placeholder="🔎 Chercher un article…" autocomplete="off" value="' + esc(form.vq) + '">';
      h += '<div class="list">' + (list.length ? list.map(function (g) {
        var deb = g.depuis && g.qC ? g.depuis : P_.du === '2000-01-01' ? null : P_.du, finA = g.dernier || P_.au;
        var jours = deb ? nbJours(deb, finA) : null, qt = g.qC + g.qK;
        return '<button class="li" data-art="' + g.art + '" style="align-items:flex-start"><span class="grow"><b style="font-size:16px">' + esc(A(g.art).nom) + '</b>' +
          '<div class="small">' + (g.qC ? g.qC + ' au comptant' : '') + (g.qC && g.qK ? ' + ' : '') + (g.qK ? g.qK + ' à crédit' : '') + (g.qC && g.qK ? ' = <b>' + qt + '</b>' : '') + '</div>' +
          '<div class="muted small">' + (g.qC && g.depuis ? 'comptant depuis le ' + dshort(g.depuis) + ' · ' : '') + (jours ? '≈ ' + (Math.round(qt / jours * 10) / 10).toString().replace('.', ',') + ' / jour' : '') + '</div></span>' +
          '<span style="text-align:right"><span class="amt">' + fmt(g.mC + g.mK) + '</span><br><span class="small vert">+' + fmt(g.gC + g.gK) + '</span></span></button>';
      }).join('') : '<div class="li muted">Aucune vente sur cette période.</div>') + '</div>';
      h += '<div class="muted small" style="margin:4px">Montant vendu à droite, bénéfice en vert dessous. Touchez un article pour ouvrir sa fiche.</div>';
    } else {
      h += '<div class="list">' + (cs.length ? cs.slice().reverse().map(function (c) {
        var t = 0, m = 0; c.det.forEach(function (x) { t += x.montant; m += x.marge; });
        var vend = c.det.filter(function (x) { return x.vendu; }).sort(function (x, y) { return y.montant - x.montant; });
        var o = form.ouvC[c.id];
        var s = '<button class="li" data-c="' + c.id + '" style="align-items:flex-start"><span class="grow"><b style="font-size:16px">' + dlong(c.jour) + ' · ' + c.ts.slice(11, 16) + '</b>' +
          '<div class="muted small">' + (c.par ? 'par ' + esc(c.par) + ' · ' : '') + c.det.length + ' article(s) compté(s)' + (c.depart ? ' · comptage de départ' : '') + '</div>' +
          (c.depart ? '' : '<div class="small">Bénéfice ' + fmt(m) + ' · dîme ' + fmt(Math.max(m, 0) * S.taux) + '</div>' +
            (vend.length && !o ? '<div class="muted small">' + vend.slice(0, 3).map(function (x) { return esc(A(x.art).nom) + ' ' + fmt(x.montant); }).join(' · ') + (vend.length > 3 ? '…' : '') + '</div>' : '')) +
          '</span><span style="text-align:right"><span class="amt">' + (c.depart ? '—' : fmt(t)) + '</span><br><span class="muted">' + (o ? '▾' : '›') + '</span></span></button>';
        if (o) {
          s += '<div style="background:#fafbf8;padding:4px 0">' + c.det.slice().sort(function (x, y) { return y.montant - x.montant || A(x.art).nom.localeCompare(A(y.art).nom); }).map(function (x) {
            var j = x.depuis ? nbJours(x.depuis, c.jour) : null;
            return '<div class="li" style="background:transparent;padding-left:24px;align-items:flex-start"><span class="grow" style="font-size:15px"><b>' + esc(A(x.art).nom) + '</b>' +
              '<div class="muted small">' + (x.depuis ? 'depuis le ' + dshort(x.depuis) + ' (' + j + ' j)' : 'premier comptage') + ' · prévu ' + Math.round(x.avant) + ', compté ' + x.compte + '</div>' +
              '<div class="small">' + (c.depart ? 'stock remis à jour' : x.vendu ? '<b>' + x.vendu + ' vendu(s)</b> à ' + fmt(x.prix) + (j ? ' · ≈ ' + (Math.round(x.vendu / j * 10) / 10).toString().replace('.', ',') + ' / jour' : '') : x.surplus ? '<span class="orange">' + x.surplus + ' de plus que prévu (achat ou retour oublié ?)</span>' : 'rien vendu') + '</div></span>' +
              '<span class="amt">' + (x.montant ? fmt(x.montant) : '') + '</span></div>';
          }).join('') +
            (c.nonComptes && c.nonComptes.length ? '<div class="note" style="margin:8px 12px">' + c.nonComptes.length + ' article(s) avec du stock n\'ont pas été comptés ce jour-là (leurs ventes seront trouvées au prochain comptage) : ' + c.nonComptes.slice(0, 12).map(function (id) { return esc(A(id).nom); }).join(', ') + (c.nonComptes.length > 12 ? '…' : '') + '</div>' : '') +
            '<div style="padding:4px 12px 8px"><button class="chip" data-voir="' + c.id + '">Voir la saisie complète</button></div></div>';
        }
        return s;
      }).join('') : '<div class="li muted">Aucun comptage du stock sur cette période.</div>') + '</div>';
    }
    html(h);
    bindPeriode();
    on('[data-vue]', 'click', function (el) { form.vvue = el.dataset.vue; render(); });
    on('[data-c]', 'click', function (el) { form.ouvC[el.dataset.c] = !form.ouvC[el.dataset.c]; render(); });
    on('[data-art]', 'click', function (el) { go('article', { id: el.dataset.art }); });
    on('[data-voir]', 'click', function (el) { showDetail(el.dataset.voir); });
    var tq;
    on('#vq', 'input', function (el) {
      clearTimeout(tq); tq = setTimeout(function () { form.vq = el.value; var pos = el.selectionStart; render(); var n = $('#vq'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (x) { } } }, 250);
    });
  };

  // Bilan & dîme
  function periode(code) {
    var t = today(), d = new Date(t + 'T12:00:00');
    function iso(x) { return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()); }
    if (code === 'jour') return [t, t, 'Aujourd\'hui'];
    if (code === 'semaine') { var w = new Date(d); w.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return [iso(w), t, 'Cette semaine']; }
    if (code === 'mois') return [t.slice(0, 8) + '01', t, 'Ce mois'];
    if (code === 'moisPrec') { var m = new Date(d.getFullYear(), d.getMonth() - 1, 1), f = new Date(d.getFullYear(), d.getMonth(), 0); return [iso(m), iso(f), MOIS[m.getMonth()] + ' ' + m.getFullYear()]; }
    return null;
  }
  SCREENS.bilan = function () {
    form.per = form.per || 'depuis';
    var B, label, lastDime = S.dimes.length ? S.dimes[S.dimes.length - 1] : null;
    if (form.per === 'depuis') {
      var initTs = events[0].ts;
      B = E.bilan(S, null, null, lastDime ? lastDime.ts : initTs);
      label = lastDime ? 'Depuis le dernier versement (' + dshort(lastDime.jour) + ')' : 'Depuis le début de l\'application';
    } else if (form.per === 'perso') {
      form.du = form.du || today().slice(0, 8) + '01'; form.au = form.au || today();
      B = E.bilan(S, form.du, form.au); label = 'Du ' + dshort(form.du) + ' au ' + dshort(form.au);
    } else { var pr = periode(form.per); B = E.bilan(S, pr[0], pr[1]); label = pr[2]; }
    var chips = [['depuis', 'Depuis la dernière dîme'], ['jour', 'Aujourd\'hui'], ['semaine', 'Semaine'], ['mois', 'Ce mois'], ['moisPrec', 'Mois dernier'], ['perso', 'Choisir…']];
    html(dimeCard('🙏 Dîme à verser') +
      '<div class="chips" style="margin-bottom:10px">' + chips.map(function (c) { return '<button class="chip ' + (form.per === c[0] ? 'on' : '') + '" data-per="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div>' +
      (form.per === 'perso' ? '<div class="grid2"><input type="date" class="inp" id="du" style="font-size:16px" value="' + form.du + '"><input type="date" class="inp" id="au" style="font-size:16px" value="' + form.au + '"></div>' : '') +
      '<div class="card"><h2>' + esc(label) + '</h2>' +
      '<div class="kv"><span>Ventes au comptant</span><b>' + fmt(B.ventesComptant) + '</b></div>' +
      '<div class="kv"><span>Ventes à crédit</span><b>' + fmt(B.ventesCredit) + '</b></div>' +
      '<div class="kv"><span><b>Bénéfice sur les ventes</b></span><b class="vert">' + fmt(B.marge) + '</b></div>' +
      '<div class="kv"><span>− Dépenses</span><b>' + fmt(B.depenses) + '</b></div>' +
      '<div class="kv"><span>− Casse / maison</span><b>' + fmt(B.pertes) + '</b></div>' +
      '<div class="kv"><span><b>Bénéfice net</b></span><b class="' + (B.net >= 0 ? 'vert' : 'rouge') + '">' + fmt(B.net) + '</b></div>' +
      '<div class="kv" style="font-size:20px"><span><b>Dîme de la période</b><div class="muted">' + Math.round(S.taux * 100) + ' % du ' + (S.base === 'net' ? 'bénéfice net' : 'bénéfice sur les ventes') + '</div></span><b>' + fmt(B.dime) + '</b></div>' +
      (B.dimeVersee ? '<div class="kv"><span>Dîme déjà versée sur la période</span><b>' + fmt(B.dimeVersee) + '</b></div>' : '') +
      (B.ecartCaisse ? '<div class="kv"><span>Écarts de caisse</span><b class="' + (B.ecartCaisse < 0 ? 'rouge' : 'orange') + '">' + fmt(B.ecartCaisse) + '</b></div>' : '') + '</div>' +
      '<div class="card"><h2>Bénéfice et dîme par article</h2>' + (B.liste.length ? '<table class="t"><tr><th>Article</th><th class="n">Qté</th><th class="n">Bénéfice</th><th class="n">Dîme</th></tr>' +
        B.liste.map(function (x) { return '<tr><td>' + esc(A(x.art).nom) + '</td><td class="n">' + x.qte + '</td><td class="n">' + fmt(x.marge) + '</td><td class="n">' + fmt(Math.max(x.marge, 0) * S.taux) + '</td></tr>'; }).join('') + '</table>' : '<div class="muted">Aucune vente sur cette période.</div>') + '</div>' +
      '<div class="card"><h2>La boutique aujourd\'hui</h2>' +
      '<div class="kv" id="bCaisse" style="cursor:pointer"><span>Argent attendu (espèces + Wave + OM) <span class="vert small">détail ›</span></span><b>' + fmt(S.caisse.attendu) + '</b></div>' +
      '<div class="kv"><span>Valeur du stock</span><b>' + fmt(S.valeurStock) + '</b></div>' +
      '<div class="kv"><span>Les clients doivent à la boutique</span><b class="rouge">' + fmt(S.aEncaisser) + '</b></div>' +
      '<div class="kv"><span>La boutique doit à des personnes</span><b class="orange">' + fmt(S.aRendre) + '</b></div>' +
      '<div class="kv"><span>La boutique doit aux fournisseurs</span><b class="orange">' + fmt(S.detteFourn) + '</b></div>' +
      '<div class="kv"><span>Épargne mise de côté</span>' + (form.voirEp ? '<b>' + fmt(S.epargne) + '</b>' : '<button class="chip" id="voirEp">•••••  Afficher</button>') + '</div></div>' +
      '<button class="btn sec" id="bVentes">🔢 Ventes au comptant (détail des comptages)</button>' +
      '<button class="btn sec" id="histo">📜 Toutes mes saisies</button>');
    on('[data-per]', 'click', function (el) { form.per = el.dataset.per; render(); });
    on('#du', 'change', function (el) { form.du = el.value; render(); });
    on('#au', 'change', function (el) { form.au = el.value; render(); });
    bindDimeCard();
    on('#histo', 'click', function () { go('histo'); });
    on('#bCaisse', 'click', function () { go('caisse'); });
    on('#bVentes', 'click', function () { go('ventes'); });
    on('#voirEp', 'click', function () { confirmBox('Afficher le montant de l\'épargne ?', 'Oui, afficher', function () { form.voirEp = true; render(); }); });
  };
  SCREENS.dime = function () {
    html(dateChip() + '<div class="card dime"><h2>Dîme à verser</h2><div class="big">' + fmt(Math.max(S.dimeDue, 0)) + '</div></div>' +
      '<label class="lab">Montant versé</label><input class="inp" id="mt" inputmode="numeric" value="' + Math.max(Math.round(S.dimeDue), 0) + '">' +
      '<label class="lab">Payé comment ?</label>' + modeChips('mode') +
      '<div class="sticky"><button class="btn" id="ok">Enregistrer le versement</button></div>');
    bindDate(); bindModes();
    on('#ok', 'click', function () {
      var m = num($('#mt').value); if (!m || m <= 0) return $('#mt').focus();
      addEvent({ type: 'dime', montant: m, mode: form.mode }, form.jour);
      saved('Dîme de ' + fmt(m) + ' enregistrée. Que le DIEU de NAHOMIE bénisse !', 'bilan');
    });
  };

  // Historique
  var GROUPES = [
    ['tout', 'Tout', null],
    ['achat', '🛒 Achats', ['achat']],
    ['credit', '📝 Crédits', ['credit']],
    ['paiement', '💵 Paiements reçus', ['paiement']],
    ['compte', '🔢 Comptages', ['comptageStock', 'comptageCaisse']],
    ['depense', '🚚 Dépenses', ['depense', 'paiementFournisseur']],
    ['perte', '💔 Casse / maison', ['perte']],
    ['argent', '🤝 Prêts et argent', ['pret', 'garde', 'rendu', 'prelevement', 'apport', 'epargne', 'soldePersonne']],
    ['dime', '🙏 Dîme', ['dime', 'dimeAjust']],
    ['modif', '✏️ Articles et noms', ['article', 'personne', 'fournisseur', 'fusion', 'init']]
  ];
  function dateHeure(e) { var d = new Date(e.jour + 'T12:00:00'); return JOURS[d.getDay()].slice(0, 3) + '. ' + d.getDate() + ' ' + MOIS[d.getMonth()] + ' ' + d.getFullYear() + ' · ' + (e.ts || '').slice(11, 16); }
  SCREENS.histo = function () {
    form.g = form.g || 'tout'; form.q = form.q || ''; form.lim = form.lim || 60;
    var tous = events.filter(function (e) { return ['annule', 'reglages'].indexOf(e.type) < 0; }).slice().sort(function (a, b) { return a.ts < b.ts ? 1 : -1; });
    var compte = {}; GROUPES.forEach(function (g) { compte[g[0]] = g[2] ? tous.filter(function (e) { return g[2].indexOf(e.type) >= 0; }).length : tous.length; });
    var grp = GROUPES.filter(function (g) { return g[0] === form.g; })[0];
    var q = norm(form.q.trim());
    var list = tous.filter(function (e) {
      if (grp[2] && grp[2].indexOf(e.type) < 0) return false;
      if (q) { var d = describe(e); if (norm(d[1] + ' ' + d[2] + ' ' + (e.par || '') + ' ' + (e.note || '')).indexOf(q) < 0) return false; }
      return true;
    });
    var h = '', jour = null;
    list.slice(0, form.lim).forEach(function (e) {
      if (e.jour !== jour) { if (jour) h += '</div>'; jour = e.jour; h += '<div class="daysep">' + dlong(jour) + '</div><div class="list">'; }
      var d = describe(e), ann = S.annules[e.id];
      h += '<div class="li ' + (ann ? 'struck' : '') + '" data-voir="' + e.id + '" style="cursor:pointer"><span class="ico">' + d[0] + '</span><span class="grow">' + esc(d[1]) +
        (e.note && e.type === 'comptageCaisse' ? '<div class="muted">' + esc(e.note) + '</div>' : '') +
        '<div class="muted small">📅 ' + dateHeure(e) + (e.par ? ' · par ' + esc(e.par) : '') + '</div>' + annTxt(ann) + '</span><span class="amt">' + d[2] + '</span><span class="muted">›</span>' +
        (!ann && e.type !== 'init' ? '<button class="x" data-ann="' + e.id + '" title="Annuler">↩︎</button>' : '') + '</div>';
    });
    if (jour) h += '</div>';
    if (!list.length) h = '<div class="card muted" style="text-align:center">Aucune saisie ne correspond.</div>';
    if (list.length > form.lim) h += '<button class="btn sec" id="more">Voir plus (' + (list.length - form.lim) + ' de plus)</button>';
    html('<input class="inp search" id="hq" placeholder="🔎 Chercher : nom, article, montant…" autocomplete="off" value="' + esc(form.q) + '">' +
      '<div class="chips chipsfin" style="margin-bottom:6px">' + GROUPES.filter(function (g) { return g[0] === 'tout' || compte[g[0]]; }).map(function (g) {
        return '<button class="chip ' + (form.g === g[0] ? 'on' : '') + '" data-g="' + g[0] + '">' + g[1] + ' <span class="muted small">' + compte[g[0]] + '</span></button>';
      }).join('') + '</div>' +
      '<div class="muted small" style="margin:6px 4px 0">' + list.length + ' saisie(s)' + (grp[2] ? ' · ' + grp[1].replace(/^\S+ /, '') : '') + (q ? ' · « ' + esc(form.q.trim()) + ' »' : '') +
      ' — touchez une saisie pour voir son détail, ↩︎ pour l\'annuler.</div>' + h);
    on('[data-g]', 'click', function (el) { form.g = el.dataset.g; form.lim = 60; render(); });
    var tq;
    on('#hq', 'input', function (el) {
      clearTimeout(tq); tq = setTimeout(function () {
        form.q = el.value; form.lim = 60; var pos = el.selectionStart; render();
        var n = $('#hq'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (x) { } }
      }, 250);
    });
    on('#more', 'click', function () { form.lim += 100; render(); });
    on('[data-voir]', 'click', function (el) { showDetail(el.dataset.voir); });
    on('[data-ann]', 'click', function (el, ev) {
      ev.stopPropagation();
      askAnnule(events.filter(function (x) { return x.id === el.dataset.ann; })[0]);
    });
  };

  // Réglages
  SCREENS.reglages = function () {
    var nonEnv = events.filter(function (e) { return !synced[e.id]; }).length;
    html('<div class="card"><h2>📱 Cet appareil</h2><div class="muted">Qui utilise ce téléphone / cet ordinateur ?</div><div class="chips" style="margin-top:6px">' +
      ['Mathias', 'Davy'].map(function (n) { return '<button class="chip ' + (R.appareil === n ? 'on' : '') + '" data-who="' + n + '">' + n + '</button>'; }).join('') + '</div></div>' +
      '<div class="card"><h2>☁️ Sauvegarde Google Sheets</h2>' +
      '<div class="muted">Lien du script Google (fourni par Davy)</div><input class="inp" id="url" style="font-size:14px" value="' + esc(R.syncUrl) + '" placeholder="https://script.google.com/macros/s/…/exec">' +
      '<div class="muted" style="margin-top:8px">Code secret</div><input class="inp" id="tok" style="font-size:16px" value="' + esc(R.token) + '">' +
      '<button class="btn" id="saveSync">Enregistrer et envoyer</button>' +
      '<div class="muted" style="margin-top:8px">' + nonEnv + ' saisie(s) pas encore envoyée(s). ' + (R.lastSync ? 'Dernier envoi : ' + new Date(R.lastSync).toLocaleString('fr-FR') : '') + '</div>' +
      '<div class="muted small" style="margin-top:6px">Les saisies faites sur un autre appareil (Mathias ou Davy) arrivent toutes seules quand il y a du réseau.</div>' +
      '<button class="btn sec" id="restore">Tout récupérer depuis Google</button></div>' +
      '<div class="card"><h2>🙏 Dîme</h2><div class="muted">Taux (%)</div><input class="inp" id="taux" inputmode="numeric" value="' + Math.round(S.taux * 100) + '">' +
      '<div class="muted" style="margin-top:12px">Dîme à verser actuellement : <b>' + fmt(S.dimeDue) + '</b>. Pour la corriger, tapez le montant exact :</div>' +
      '<div class="row" style="margin-top:6px"><input class="inp grow" id="dimeFix" inputmode="numeric" placeholder="Montant exact"><button class="btn inline" id="dimeFixOk">Corriger</button></div>' +
      '<div class="muted" style="margin-top:12px">Calculée sur</div><div class="chips"><button class="chip ' + (S.base !== 'net' ? 'on' : '') + '" data-b="marge">Bénéfice sur les ventes</button><button class="chip ' + (S.base === 'net' ? 'on' : '') + '" data-b="net">Bénéfice net (après dépenses)</button></div></div>' +
      '<div class="card"><h2>🔢 Comptage de départ</h2><div class="muted">À utiliser le jour du lancement (ou après une longue pause) : le prochain comptage du stock remettra les quantités à jour sans calculer de ventes.</div>' +
      '<button class="btn ' + (R.depart ? 'danger' : 'light') + '" id="depart">' + (R.depart ? 'Annuler le comptage de départ' : 'Le prochain comptage est un comptage de départ') + '</button></div>' +
      '<div class="card"><h2>💾 Copie de secours</h2><button class="btn light" id="exp">Télécharger une copie (fichier)</button><button class="btn light" id="imp">Charger une copie</button><input type="file" id="file" class="hidden"></div>' +
      '<div class="card"><h2>🔄 Version</h2><div class="muted">Version installée : <b>v' + VERSION + '</b> · ' + events.length + ' saisies. Les mises à jour s\'installent toutes seules. Si une mise à jour n\'apparaît pas, touchez ce bouton (il faut internet ; vos données ne sont pas touchées).</div>' +
      '<button class="btn light" id="maj">Chercher la nouvelle version</button></div>' +
      '<div class="muted" style="text-align:center">Ma Boutique v' + VERSION + '</div>');
    on('[data-who]', 'click', function (el) { R.appareil = el.dataset.who; save('bm_reglages', R); render(); });
    on('#saveSync', 'click', function () { R.syncUrl = $('#url').value.trim(); R.token = $('#tok').value.trim(); save('bm_reglages', R); doSync(true); });
    on('#restore', 'click', function () { R.syncUrl = $('#url').value.trim(); R.token = $('#tok').value.trim(); save('bm_reglages', R); restore(); });
    on('#taux', 'change', function (el) { var t = num(el.value); if (t != null && t >= 0 && t <= 100) { addEvent({ type: 'reglages', taux: t / 100 }); toast('Taux enregistré'); render(); } });
    on('[data-b]', 'click', function (el) { addEvent({ type: 'reglages', base: el.dataset.b }); render(); });
    on('#dimeFixOk', 'click', function () {
      var v = num($('#dimeFix').value); if (v == null) return $('#dimeFix').focus();
      var delta = Math.round(v - S.dimeDue); if (!delta) return toast('C\'est déjà ce montant');
      confirmBox('Mettre la dîme à verser à ' + fmt(v) + ' ? (au lieu de ' + fmt(S.dimeDue) + ')', 'Oui, corriger', function () {
        addEvent({ type: 'dimeAjust', montant: delta }); toast('✅ Dîme à verser : ' + fmt(S.dimeDue)); render();
      });
    });
    on('#depart', 'click', function () { R.depart = !R.depart; save('bm_reglages', R); render(); });
    on('#maj', 'click', function () {
      if (!navigator.onLine) { toast('Il faut internet pour chercher la nouvelle version'); return; }
      var reste = events.filter(function (e) { return !synced[e.id]; }).length;
      confirmBox('Chercher et installer la nouvelle version ?<div class="muted" style="font-weight:400;font-size:15px;margin-top:6px">Vos saisies restent dans le téléphone' + (reste && R.syncUrl ? ' (et ' + reste + ' saisie(s) seront envoyées à Google ensuite)' : '') + '.</div>', 'Oui, chercher', forcerMiseAJour);
    });
    on('#exp', 'click', function () {
      var blob = new Blob([JSON.stringify({ app: 'MaBoutique', version: VERSION, date: new Date().toISOString(), events: events })], { type: 'application/json' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'MaBoutique_copie_' + today() + '.json'; document.body.appendChild(a); a.click(); a.remove();
    });
    on('#imp', 'click', function () { $('#file').click(); });
    on('#file', 'change', function (el) {
      var f = el.files[0]; if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        try { var d = JSON.parse(rd.result); if (!d.events || !d.events.length) throw 0; merge(d.events); toast('✅ Copie chargée'); render(); }
        catch (e) { alert('Ce fichier n\'est pas une copie de Ma Boutique.'); }
      };
      rd.readAsText(f);
    });
  };

  function merge(list) {
    if (list.some(function (e) { return e && e.type === 'init'; })) events = events.filter(function (e) { return e.id !== 'init-vierge'; });
    var have = {}; events.forEach(function (e) { have[e.id] = 1; });
    var n = 0; list.forEach(function (e) { if (e && e.id && e.id !== 'init-vierge' && !have[e.id]) { events.push(e); have[e.id] = 1; n++; } });
    save('bm_events', events); S = E.compute(events); return n;
  }

  // ---------- Synchronisation ----------
  var syncing = false, syncTimer, syncErr = '';
  function renderSync() {
    var b = document.getElementById('sync'), n = events.filter(function (e) { return !synced[e.id]; }).length;
    if (!R.syncUrl) { b.textContent = '📱 Hors ligne'; b.className = 'pill'; }
    else if (syncing) { b.textContent = '⏳ Envoi…'; b.className = 'pill'; }
    else if (n) { b.textContent = '📤 ' + n + ' à envoyer'; b.className = 'pill warn'; }
    else { b.textContent = '☁️ À jour'; b.className = 'pill'; }
  }
  document.getElementById('sync').onclick = function () {
    if (!R.syncUrl) { toast('Sauvegarde Google pas encore réglée (voir ⚙︎)'); return; }
    if (!navigator.onLine) { toast('Pas de réseau : vos saisies sont gardées dans le téléphone'); return; }
    doSync(true);
  };
  function syncSoon() { clearTimeout(syncTimer); syncTimer = setTimeout(function () { doSync(false); }, 1500); renderSync(); }
  function resume() {
    return {
      date: new Date().toISOString(), dimeDue: Math.round(S.dimeDue), argentAttendu: Math.round(S.caisse.attendu), onMeDoit: Math.round(S.aEncaisser),
      jeDois: Math.round(S.aRendre), dettesFournisseurs: Math.round(S.detteFourn), valeurStock: Math.round(S.valeurStock), epargne: Math.round(S.epargne),
      personnes: Object.keys(S.personnes).map(P).filter(function (p) { return Math.round(p.solde) !== 0; }).map(function (p) { return [p.nom, Math.round(p.solde)]; }),
      stock: S.ordreArticles.map(A).filter(function (a) { return !a.archive; }).map(function (a) { return [a.nom, Math.round(a.stock), Math.round(a.prix), Math.round(a.cmup)]; })
    };
  }
  function doSync(manual) {
    if (!R.syncUrl || syncing) { renderSync(); return; }
    if (!navigator.onLine) { renderSync(); return; }
    var todo = events.filter(function (e) { return !synced[e.id] && e.id !== 'init-vierge'; }).slice(0, 300);
    syncing = true; renderSync();
    fetch(R.syncUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token: R.token, events: todo.map(function (e) { return { id: e.id, ts: e.ts, jour: e.jour, type: e.type, resume: describe(e).slice(1).join(' ') + (e.par ? ' — par ' + e.par : ''), json: JSON.stringify(e) }; }), resume: S.ordreArticles.length ? resume() : null }) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d.ok) throw new Error(d.error || 'refusé');
        (d.ids || []).forEach(function (id) { synced[id] = 1; }); save('bm_synced', synced);
        if (events.some(function (e) { return !synced[e.id] && e.id !== 'init-vierge'; })) { syncing = false; return doSync(manual); }
        return pull().then(function (n) {
          syncing = false; R.lastSync = Date.now(); save('bm_reglages', R); syncErr = '';
          if (manual) toast(n ? '☁️ À jour — ' + n + ' saisie(s) reçue(s) d\'un autre appareil' : '☁️ Sauvegarde Google à jour');
          if (n || manual) render(); else renderSync();
        });
      })
      .catch(function (err) { syncing = false; syncErr = String(err.message || err); renderSync(); if (manual) toast('Envoi impossible pour l\'instant (' + syncErr + '). Vos saisies restent dans le téléphone.'); });
  }
  // Récupère les saisies faites sur les autres appareils (Mathias, Davy…)
  function pull() {
    var from = R.pullRow || 0;
    return fetch(R.syncUrl + (R.syncUrl.indexOf('?') < 0 ? '?' : '&') + 'action=since&from=' + from + '&token=' + encodeURIComponent(R.token))
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d.ok) throw new Error(d.error || 'refusé');
        var list = (d.events || []).map(function (x) { try { return JSON.parse(x); } catch (e) { return null; } })
          .filter(function (e) { return e && e.id && e.id !== 'init-vierge'; });
        list.forEach(function (e) { synced[e.id] = 1; }); save('bm_synced', synced);
        var n = list.length ? merge(list) : 0;
        R.pullRow = d.next != null ? d.next : from + (d.events || []).length; save('bm_reglages', R);
        return n;
      });
  }
  function restore() {
    if (!R.syncUrl) return toast('Mettez d\'abord le lien du script');
    toast('⏳ Récupération…');
    R.pullRow = 0; save('bm_reglages', R);
    pull().then(function (n) { toast('✅ ' + n + ' saisie(s) récupérée(s)'); render(); })
      .catch(function (err) { toast('Récupération impossible : ' + (err.message || err)); });
  }
  window.addEventListener('online', function () { doSync(false); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) doSync(false); });
  setInterval(function () { doSync(false); }, 90000);

  // ---------- Démarrage ----------
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // Mise à jour automatique : dès qu'une nouvelle version est publiée, l'application se recharge toute seule.
    var dejaRecharge = false, avaitControleur = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (dejaRecharge || !avaitControleur) return; dejaRecharge = true;
      try { sessionStorage.setItem('bm_maj', '1'); } catch (x) { }
      location.reload();
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
      function verifier() { try { reg.update(); } catch (x) { } }
      document.addEventListener('visibilitychange', function () { if (!document.hidden) verifier(); });
      setInterval(verifier, 30 * 60000);
    }).catch(function () { });
    try { if (sessionStorage.getItem('bm_maj')) { sessionStorage.removeItem('bm_maj'); setTimeout(function () { toast('✅ Nouvelle version installée : v' + VERSION); }, 500); } } catch (x) { }
  }
  function forcerMiseAJour() {
    toast('⏳ Recherche de la nouvelle version…');
    var p1 = ('serviceWorker' in navigator) ? navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); }) : Promise.resolve();
    var p2 = window.caches ? caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); }) : Promise.resolve();
    Promise.all([p1, p2]).then(function () { location.reload(); }, function () { location.reload(); });
  }
  history.replaceState({ name: 'home', p: {} }, '');
  render();
  doSync(false);
  window.BM_DEBUG = { get S() { return S; }, get events() { return events; } };
})();
