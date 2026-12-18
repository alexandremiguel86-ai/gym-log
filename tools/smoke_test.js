/* Teste de fumaca do app.js sem navegador.
 *
 * Monta um DOM minimo a partir dos id= do index.html, carrega o app.js e
 * simula treinos inteiros: iniciar, registrar, conferir o ultimo treino como referencia,
 * editar, excluir, finalizar (so entao sincroniza), descartar e consultar os
 * treinos anteriores.
 *
 * Nao substitui o teste no iPhone (layout, Safari, service worker), mas pega
 * erros de referencia e de logica de estado, que sao a maioria.
 *
 * Uso:  node tools/smoke_test.js
 */

'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');

var DOCS = path.join(__dirname, '..', 'docs');
var html = fs.readFileSync(path.join(DOCS, 'index.html'), 'utf8');
var appjs = fs.readFileSync(path.join(DOCS, 'app.js'), 'utf8');
var catalog = JSON.parse(fs.readFileSync(path.join(DOCS, 'exercises.json'), 'utf8'));

// ------------------------------------------------------------ DOM minimo

function El(tag, id) {
  this.tagName = (tag || 'div').toUpperCase();
  this.id = id || '';
  this.children = [];
  this.listeners = {};
  this.className = '';
  this._text = '';
  this.value = '';
  this.hidden = false;
  this.style = { _props: {}, setProperty: function (k, v) { this._props[k] = v; } };
  this.classList = {
    _self: this,
    add: function (c) { if (!this._self._classes().includes(c)) this._self.className = (this._self.className + ' ' + c).trim(); },
    remove: function (c) { this._self.className = this._self._classes().filter(function (x) { return x !== c; }).join(' '); },
    contains: function (c) { return this._self._classes().includes(c); }
  };
}
El.prototype._classes = function () { return this.className.split(/\s+/).filter(Boolean); };
El.prototype.appendChild = function (c) { this.children.push(c); return c; };
El.prototype.setAttribute = function (k, v) { this[k] = String(v); };
El.prototype.addEventListener = function (t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); };
El.prototype.click = function () {
  var self = this;
  var ev = { target: self, stopPropagation: function () {} };
  (this.listeners.click || []).forEach(function (fn) { fn.call(self, ev); });
};
El.prototype.dispatch = function (type) {
  var self = this;
  (this.listeners[type] || []).forEach(function (fn) { fn.call(self, {}); });
};
Object.defineProperty(El.prototype, 'textContent', {
  get: function () {
    if (this.children.length) return this.children.map(function (c) { return c.textContent; }).join('');
    return this._text;
  },
  set: function (v) { this._text = String(v); this.children = []; }
});
Object.defineProperty(El.prototype, 'innerHTML', {
  get: function () { return this.textContent; },
  set: function (v) { this._text = ''; this.children = []; }
});

var byId = {};
var re = /<(\w+)[^>]*\bid="([^"]+)"/g;
var m;
while ((m = re.exec(html))) byId[m[2]] = new El(m[1], m[2]);

// as <section class="screen"> precisam ser encontradas por querySelectorAll
var screens = Object.keys(byId)
  .filter(function (k) { return k.indexOf('screen-') === 0; })
  .map(function (k) { byId[k].className = 'screen'; return byId[k]; });

var document = {
  getElementById: function (id) {
    if (!byId[id]) throw new Error('getElementById nulo: ' + id);
    return byId[id];
  },
  querySelectorAll: function (sel) {
    if (sel === '.screen') return screens;
    return [];
  },
  querySelector: function () { return null; },
  documentElement: {
    attrs: {},
    setAttribute: function (k, v) { this.attrs[k] = String(v); },
    removeAttribute: function (k) { delete this.attrs[k]; }
  },
  createElement: function (tag) { return new El(tag); },
  addEventListener: function () {}
};

// ------------------------------------------------------------ ambiente

var store = {};
var localStorage = {
  getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem: function (k, v) { store[k] = String(v); },
  removeItem: function (k) { delete store[k]; }
};

var posted = [];
var serverIds = {};
var networkUp = true;

function fakeFetch(url, opts) {
  if (url === 'exercises.json') {
    return Promise.resolve({ json: function () { return Promise.resolve(catalog); } });
  }
  if (!networkUp) return Promise.reject(new Error('offline'));
  var body = JSON.parse(opts.body);
  posted.push(body);
  if (body.token !== 'TESTTOKEN') {
    return Promise.resolve({ json: function () { return Promise.resolve({ ok: false, error: 'bad_token' }); } });
  }
  var accepted = [];
  (body.entries || []).forEach(function (e) { serverIds[e.id] = e; accepted.push(e.id); });
  return Promise.resolve({ json: function () { return Promise.resolve({ ok: true, accepted: accepted }); } });
}

var confirmAnswer = true;
var sandbox = {
  document: document,
  localStorage: localStorage,
  fetch: fakeFetch,
  navigator: { onLine: true },
  setTimeout: setTimeout,
  clearTimeout: clearTimeout,
  confirm: function () { return confirmAnswer; },
  // duracao do Tennis Conditioning: aceita a estimativa sugerida
  prompt: function (msg, def) { return def; },
  Promise: Promise,
  Blob: function () {},
  URL: { createObjectURL: function () { return ''; }, revokeObjectURL: function () {} },
  console: console
};
sandbox.window = sandbox;
sandbox.crypto = { randomUUID: (function () { var n = 0; return function () { return 'id-' + (++n); }; })() };
sandbox.window.addEventListener = function () {};
sandbox.window.scrollTo = function () {};

vm.createContext(sandbox);
vm.runInContext(appjs, sandbox, { filename: 'app.js' });

// ------------------------------------------------------------ helpers

var failures = 0;
function check(label, cond, extra) {
  if (cond) {
    console.log('  ok   ' + label);
  } else {
    failures++;
    console.log('  FAIL ' + label + (extra !== undefined ? '  -> ' + extra : ''));
  }
}
function active() {
  var a = screens.filter(function (s) { return s.classList.contains('active'); });
  return a.length === 1 ? a[0].id : '(' + a.length + ' telas ativas)';
}
function entries() { return JSON.parse(localStorage.getItem('gymlog.entries') || '[]'); }
function el(id) { return byId[id]; }
function fill(sets, reps, weight, rpe, notes) {
  el('f-sets').value = sets;
  el('f-reps').value = reps;
  el('f-weight').value = weight || '';
  el('f-rpe').value = rpe || '';
  el('f-notes').value = notes || '';
}
/** Botoes de grupo, na ordem da tela: secoes (titulo + grade) em sequencia. */
function groupButtons() {
  var out = [];
  el('group-grid').children.forEach(function (c) {
    if (c.className === 'grid') out = out.concat(c.children);
  });
  return out;
}
/** Encontra o botao de um grupo na tela de grupos. */
function group(name) {
  var found = groupButtons().filter(function (b) { return b.textContent.indexOf(name) === 0; })[0];
  if (!found) throw new Error('grupo nao encontrado: ' + name);
  return found;
}
/** Encontra o botao de um exercicio na tela de lista. */
function pick(name) {
  var found = null;
  el('exercise-list').children.forEach(function (c) {
    if (!found && c.className === 'row-btn' && c.children.length && c.children[0].textContent === name) found = c;
  });
  if (!found) throw new Error('exercicio nao encontrado na lista: ' + name);
  return found;
}

// ------------------------------------------------------------ cenario

function wait(ms) { return new Promise(function (r) { setTimeout(r, ms || 20); }); }

Promise.resolve()
  .then(function () { return wait(30); })
  .then(function () {
    console.log('\n1. Boot');
    check('abre no Inicio', active() === 'screen-home', active());
    // Contagens derivadas do catalogo, nunca fixas: a lista cresce toda vez que
    // ele adiciona um exercicio na planilha, e um numero magico aqui quebraria
    // o teste sem que nada estivesse errado.
    check('catalogo nao vazio',
      catalog.groups.length > 0 &&
      catalog.groups.every(function (g) { return g.exercises.length > 0; }));
    check('campo de observacao presente', !!byId['f-notes']);

    console.log('\n2. Configuracoes');
    el('s-url').value = 'https://script.google.com/fake/exec';
    el('s-token').value = 'TESTTOKEN';
    el('save-settings').click();
    check('settings persistidas', JSON.parse(localStorage.getItem('gymlog.settings')).token === 'TESTTOKEN');

    console.log('\n3. Iniciar treino');
    el('start').click();
    check('vai para a sessao', active() === 'screen-session', active());
    check('sessao salva', !!localStorage.getItem('gymlog.session'));

    console.log('\n4. Registrar primeiro exercicio');
    el('add-exercise').click();
    check('tela de grupos', active() === 'screen-group', active());
    check('um botao por grupo do catalogo',
      groupButtons().length === catalog.groups.length,
      groupButtons().length + ' vs ' + catalog.groups.length);
    var heads = el('group-grid').children
      .filter(function (c) { return c.className === 'cat-head'; })
      .map(function (c) { return c.textContent; });
    check('secoes na ordem Gym, Gym - Lower Body/Core, Mobility, Conditioning',
      heads.join('|') === 'Gym|Gym - Lower Body/Core|Mobility & Recovery|Conditioning', heads.join('|'));
    check('Back na secao Gym', el('group-grid').children[1].children[0].textContent.indexOf('Back') === 0);
    check('secao colorida', el('group-grid').children[0].style._props['--cat'] === '#00ff00');
    group('Back').click();
    check('tela de exercicios', active() === 'screen-exercise', active());
    pick('Single-Arm Dumbbell Row').click();
    check('tela de formulario', active() === 'screen-form', active());
    check('sem historico ainda -> chip oculto', el('chips').hidden === true && el('chips').children.length === 0);
    fill('2', '10', '25kg', '7', 'ultima serie facil');
    el('save-entry').click();
    check('volta para a sessao', active() === 'screen-session', active());
    check('rodape do treino visivel, o do formulario nao',
      el('foot-session').hidden === false && el('foot-form').hidden === true && el('foot-summary').hidden === true);
    check('1 registro gravado', entries().length === 1, entries().length);
    check('valores gravados como texto',
      entries()[0].sets === '2' && entries()[0].weight === '25kg');
    check('group1/group2 preenchidos', entries()[0].group1 === 'Back');
    check('group0 = categoria do grupo', entries()[0].group0 === 'Gym', entries()[0].group0);
    check('notes gravado (vai para Off_Court!G)', entries()[0].notes === 'ultima serie facil', entries()[0].notes);
  })
  .then(function () { return wait(); })
  .then(function () {
    console.log('\n5. Nada e enviado com o treino aberto');
    check('servidor vazio', Object.keys(serverIds).length === 0, Object.keys(serverIds).length);
    check('nenhum POST', posted.length === 0, posted.length);
    check('badge escondido (treino aberto nao e pendencia)', el('sync-badge').hidden === true);
    el('sync-badge').click();
    vm.runInContext('sync(true);', sandbox);
    return wait();
  })
  .then(function () {
    check('sync manual tambem ignora o treino aberto', posted.length === 0, posted.length);

    console.log('\n6. Exercicio com tempo (nao numerico)');
    el('add-exercise').click();
    // grupo Tennis Conditioning
    group('Tennis Conditioning').click();
    pick('Figure-8 Drill').click();
    fill('4', '40s', '', '');
    el('save-entry').click();
    var e2 = entries()[1];
    check('reps "40s" preservado', e2.reps === '40s', e2.reps);
    check('group2 = Footwork', e2.group2 === 'Footwork', e2.group2);
    check('2 registros na sessao', entries().length === 2);
    var cur = el('entry-list').children;
    check('Gym: borda verde', cur[0].children[0].classList.contains('cat') &&
      cur[0].children[0].style._props['--cat'] === '#00ff00', cur[0].children[0].style._props['--cat']);
    check('Conditioning: borda laranja',
      cur[1].children[0].style._props['--cat'] === '#ff9f43', cur[1].children[0].style._props['--cat']);
    check('Mobility & Recovery: azul', vm.runInContext('groupColor("Hip Mobility")', sandbox) === '#4d9bff');
    check('grupo fora do catalogo: sem cor', vm.runInContext('groupColor("Nope")', sandbox) === null);
  })
  .then(function () { return wait(); })
  .then(function () {
    console.log('\n7. Finalizar mostra o resumo e so envia no CONFIRMAR');
    el('finish').click();
    check('finalizar mostra o resumo', active() === 'screen-summary', active());
    check('resumo ainda nao envia', posted.length === 0, posted.length);
    var sumText = el('summary-body').textContent;
    check('resumo lista exercicio com series x reps', sumText.indexOf('Single-Arm Dumbbell Row') !== -1 && sumText.indexOf('2x10') !== -1, sumText);
    check('resumo sem carga nem observacao', sumText.indexOf('25kg') === -1 && sumText.indexOf('ultima serie facil') === -1, sumText);
    var sumBefore = el('summary-body').children[0].textContent;
    vm.runInContext('setLanguage("pt")', sandbox);
    check('resumo troca de idioma', el('summary-body').children[0].textContent !== sumBefore && active() === 'screen-summary', el('summary-body').children[0].textContent);
    vm.runInContext('setLanguage("en")', sandbox);
    el('summary-back').click();
    check('voltar mantem o treino aberto', active() === 'screen-session', active());
    check('voltar nao envia', posted.length === 0, posted.length);
    check('sessao continua aberta', localStorage.getItem('gymlog.session') !== null);
    el('finish').click();
    check('resumo conta 2 exercicios', el('summary-body').children[0].textContent === '2 exercises', el('summary-body').children[0].textContent);
    var sum = vm.runInContext('buildSummary(' + JSON.stringify(entries()) + ')', sandbox);
    check('resumo agrupa por categoria e grupo', sum.reduce(function (n, c) { return n + c.total; }, 0) === 2 && sum.every(function (c) { return c.groups.reduce(function (n, g) { return n + g.n; }, 0) === c.total; }), JSON.stringify(sum));
    el('summary-ok').click();
    check('volta para o Inicio', active() === 'screen-home', active());
    check('sessao encerrada', localStorage.getItem('gymlog.session') === null);
    return wait();
  })
  .then(function () {
    check('2 linhas no servidor', Object.keys(serverIds).length === 2, Object.keys(serverIds).length);
    check('marcados como synced', entries().every(function (e) { return e.synced === true; }));

    el('start').click();
    el('add-exercise').click();
    group('Back').click();
    var btn = pick('Single-Arm Dumbbell Row');
    check('lista mostra o ultimo valor', btn.textContent.indexOf('2x10 @ 25kg') !== -1, btn.textContent);
    btn.click();
    console.log('\n8. Ultimo treino como referencia');
    check('chip visivel', el('chips').hidden === false);
    check('chip mostra o ultimo', el('chips').children[0].textContent.indexOf('2x10 @ 25kg') !== -1,
      el('chips').textContent);
    check('chip mostra a contagem', el('chips').children[0].textContent.indexOf('1x like this') !== -1,
      el('chips').textContent);
    check('so um registro -> uma caixa', el('chips').children.length === 1, el('chips').children.length);
    var rd = vm.runInContext('(function () { var bak = entries; entries = [' +
      '{id:"a",exercise:"X",sets:"3",reps:"8",weight:"20kg"},' +
      '{id:"b",exercise:"X",sets:"3",reps:"10",weight:"20kg"},' +
      '{id:"c",exercise:"Y",sets:"1",reps:"1"},' +
      '{id:"d",exercise:"X",sets:"3",reps:"10",weight:"20KG "},' +
      '{id:"e",exercise:"X",sets:"3",reps:"10",weight:"20kg"}];' +
      'var r = variantsFor("X").map(function (v) { return v.entry.id + ":" + v.count; }).join(); entries = bak; return r; })()', sandbox);
    check('uma caixa por variante, com contagem', rd === 'e:3,a:1', rd);
    check('sets de hoje vazio', el('f-sets').value === '', el('f-sets').value);
    check('reps de hoje vazio', el('f-reps').value === '', el('f-reps').value);
    check('weight de hoje vazio', el('f-weight').value === '', el('f-weight').value);
    check('rpe de hoje vazio', el('f-rpe').value === '', el('f-rpe').value);

    // tocar no chip copia o ultimo treino; so mudou a carga
    el('f-weight').dispatch('focus');
    check('foco em peso vazio pre-preenche kg', el('f-weight').value === 'kg', el('f-weight').value);
    el('f-weight').dispatch('blur');
    check('sair sem digitar apaga o kg', el('f-weight').value === '', el('f-weight').value);
    el('chips').children[0].click();
    check('chip copia sets', el('f-sets').value === '2', el('f-sets').value);
    check('chip copia reps', el('f-reps').value === '10', el('f-reps').value);
    check('chip copia a observacao', el('f-notes').value === 'ultima serie facil', el('f-notes').value);
    el('f-weight').dispatch('focus');
    check('tocar no campo reusado apaga (e pre-preenche kg)', el('f-weight').value === 'kg', el('f-weight').value);
    el('f-weight').value = '27.5kg';
    el('f-weight').dispatch('focus');
    check('o que foi digitado nao some ao tocar de novo', el('f-weight').value === '27.5kg', el('f-weight').value);
    check('campo nao tocado fica com o valor reusado', el('f-reps').value === '10', el('f-reps').value);
    el('save-entry').click();
    check('3 registros no total', entries().length === 3, entries().length);
    check('nova sessao separada', entries()[2].session_id !== entries()[0].session_id);

    console.log('\n9. Editar e excluir com o treino aberto');
    el('add-exercise').click();
    group('Core').click();
    pick('Swiss Ball Crunch').click();
    fill('5', '20', '', '');
    el('save-entry').click();
    var n = entries().length;
    var rows = el('entry-list').children;
    rows[rows.length - 1].children[0].click();
    check('abre o formulario em modo edicao', active() === 'screen-form', active());
    check('botao excluir visivel', el('delete-entry').hidden === false);
    check('valores carregados', el('f-sets').value === '5', el('f-sets').value);
    el('f-sets').dispatch('focus');
    check('editando: tocar nao apaga', el('f-sets').value === '5', el('f-sets').value);
    el('f-sets').value = '4';
    el('save-entry').click();
    check('nao criou registro novo', entries().length === n, entries().length);
    check('edicao aplicada', entries()[n - 1].sets === '4', entries()[n - 1].sets);

    el('entry-list').children[0].children[0].click();
    el('delete-entry').click();
    check('registro excluido', entries().length === n - 1, entries().length);
    check('sobrou o Swiss Ball Crunch', entries()[n - 2].exercise === 'Swiss Ball Crunch');
    check('nada enviado ainda', Object.keys(serverIds).length === 2, Object.keys(serverIds).length);
  })
  .then(function () {
    console.log('\n10. Offline ao finalizar: fila e reenvio');
    networkUp = false;
    el('finish').click();
    el('summary-ok').click();
    return wait();
  })
  .then(function () {
    check('gravado localmente mesmo offline', entries()[entries().length - 1].synced !== true);
    check('badge mostra pendencia', el('sync-badge').textContent.indexOf('1 pending') === 0,
      el('sync-badge').textContent);
    networkUp = true;
    el('sync-badge').click();
    return wait();
  })
  .then(function () {
    check('sincronizado ao voltar a rede', entries()[entries().length - 1].synced === true);
    check('edicao chegou ao servidor',
      serverIds[entries()[entries().length - 1].id].sets === '4');
    check('3 linhas no servidor', Object.keys(serverIds).length === 3, Object.keys(serverIds).length);

    console.log('\n11. Dedupe: reenviar nao duplica');
    // forca tudo para pendente e reenvia
    var all = entries();
    all.forEach(function (e) { e.synced = false; });
    localStorage.setItem('gymlog.entries', JSON.stringify(all));
    vm.runInContext('entries = JSON.parse(localStorage.getItem("gymlog.entries"));', sandbox);
    vm.runInContext('sync(true);', sandbox);
    return wait();
  })
  .then(function () {
    check('servidor continua com 3 ids', Object.keys(serverIds).length === 3, Object.keys(serverIds).length);

    console.log('\n12. Exercicio fora da lista');
    el('start').click();
    el('add-exercise').click();
    group('Back').click();
    el('custom-exercise').click();
    check('campos custom visiveis', el('custom-fields').hidden === false);
    check('select com todos os grupos',
      el('f-group').children.length === catalog.groups.length,
      el('f-group').children.length + ' vs ' + catalog.groups.length);
    check('abre no grupo de onde veio', el('f-group').value === 'Back', el('f-group').value);
    check('group0 ja vem com a categoria do grupo', el('f-group0').value === 'Gym', el('f-group0').value);
    el('f-name').value = 'Landmine Press';
    el('f-group').value = 'Shoulder';
    el('f-group').dispatch('change');
    fill('3', '8', '15kg', '7');
    el('save-entry').click();
    var last = entries()[entries().length - 1];
    check('exercicio custom gravado', last.exercise === 'Landmine Press', last.exercise);
    check('marcado como custom', last.custom === true);
    check('grupo escolhido da lista', last.group1 === 'Shoulder', last.group1);
    check('group2 acompanha o group1', last.group2 === 'Shoulder', last.group2);

    console.log('\n12b. Os tres grupos do exercicio digitado');
    el('add-exercise').click();
    group('Back').click();
    el('custom-exercise').click();
    el('f-group').value = 'Shoulder Physio';
    el('f-group').dispatch('change');
    var subs = el('f-group2').children.map(function (o) { return o.value; });
    check('group2 so com subgrupos do group1',
      subs.join('|') === 'Shoulder Activation|Shoulder Mobility|Shoulder Strengthening|Shoulder Therapy', subs.join('|'));
    check('group0 troca junto', el('f-group0').value === 'Mobility & Recovery', el('f-group0').value);
    check('group0 oferece todas as categorias',
      el('f-group0').children.length === 4, el('f-group0').children.length);
    el('f-name').value = 'Band Pull-Apart';
    el('f-group2').value = 'Shoulder Activation';
    el('f-group0').value = 'Gym';
    fill('2', '15', '', '');
    el('save-entry').click();
    last = entries()[entries().length - 1];
    check('grava os tres grupos',
      last.group1 === 'Shoulder Physio' && last.group2 === 'Shoulder Activation' && last.group0 === 'Gym',
      [last.group1, last.group2, last.group0].join(' / '));
    var rowsNow = el('entry-list').children;
    rowsNow[rowsNow.length - 1].children[0].click();
    check('editar reabre com os tres grupos',
      el('f-group').value === 'Shoulder Physio' && el('f-group2').value === 'Shoulder Activation' &&
      el('f-group0').value === 'Gym',
      [el('f-group').value, el('f-group2').value, el('f-group0').value].join(' / '));
    vm.runInContext('backToSession();', sandbox);
    vm.runInContext('openForm({ id: "velho", custom: true, exercise: "X", group1: "Shoulder", group2: "Fora" });', sandbox);
    check('group2 fora do catalogo nao some', el('f-group2').value === 'Fora', el('f-group2').value);
    vm.runInContext('backToSession();', sandbox);

    console.log('\n13. Validacao');
    el('add-exercise').click();
    group('Back').click();
    pick('Single-Arm Dumbbell Row').click();
    fill('', '', '', '');
    var before = entries().length;
    el('save-entry').click();
    check('recusa registro sem series nem reps', entries().length === before, entries().length);
    check('continua no formulario', active() === 'screen-form', active());

    console.log('\n14. Navegacao (botao voltar)');
    vm.runInContext('goBack();', sandbox);
    check('form -> lista de exercicios', active() === 'screen-exercise', active());
    vm.runInContext('goBack();', sandbox);
    check('lista -> grupos', active() === 'screen-group', active());
    vm.runInContext('goBack();', sandbox);
    check('grupos -> sessao', active() === 'screen-session', active());
    vm.runInContext('goBack();', sandbox);
    check('sessao -> inicio', active() === 'screen-home', active());
    check('voltar oculto na raiz', el('back').hidden === true);
    check('inicio oferece continuar', el('resume').hidden === false && el('start').hidden === true);

    console.log('\n15. Descartar o treino aberto');
    el('resume').click();
    var n = entries().length;
    var inSession = vm.runInContext('sessionEntries().length', sandbox);
    confirmAnswer = false;
    el('discard').click();
    check('cancelar mantem o treino', active() === 'screen-session' && entries().length === n);
    confirmAnswer = true;
    el('discard').click();
    check('volta para o Inicio', active() === 'screen-home', active());
    check('sessao encerrada', localStorage.getItem('gymlog.session') === null);
    check('exercicios do treino apagados', entries().length === n - inSession, entries().length);
    check('nenhum registro de Landmine Press',
      entries().every(function (e) { return e.exercise !== 'Landmine Press'; }));
    return wait();
  })
  .then(function () {
    check('nada enviado do treino descartado', Object.keys(serverIds).length === 3,
      Object.keys(serverIds).length);

    console.log('\n16. Previous Workouts');
    el('start').click();                     // treino aberto nao aparece no historico
    vm.runInContext('goBack();', sandbox);
    el('open-history').click();
    check('tela de historico', active() === 'screen-history', active());
    var rows = el('history-list').children;
    check('2 treinos finalizados', rows.length === 2, rows.length);
    check('mesma data: o mais recente primeiro',
      rows[0].children[0].textContent.indexOf('1 exercise') !== -1, rows[0].children[0].textContent);
    rows[0].children[0].click();
    check('abre o treino', active() === 'screen-workout', active());
    check('mostra os exercicios', el('workout-list').children.length === 1 &&
      el('workout-list').children[0].textContent.indexOf('Swiss Ball Crunch') !== -1,
      el('workout-list').textContent);
    check('treino anterior: borda roxa (Core)',
      el('workout-list').children[0].style._props['--cat'] === '#be29ec',
      el('workout-list').children[0].style._props['--cat']);
    vm.runInContext('goBack();', sandbox);
    check('voltar -> historico', active() === 'screen-history', active());

    // Datas diferentes: ordem pela data, nao pela ordem de gravacao.
    vm.runInContext(
      'entries.push({ id: "o1", session_id: "old", date: "2020-01-05", exercise: "X", synced: true });' +
      'entries.push({ id: "n1", session_id: "new", date: "2099-01-05", exercise: "Y", synced: true });' +
      'entries.unshift({ id: "m1", session_id: "mid", date: "2050-01-05", exercise: "Z", synced: true });',
      sandbox);
    var order = vm.runInContext('finishedWorkouts().map(function (w) { return w.id; }).join(",")', sandbox);
    check('mais recente -> mais antigo',
      order.indexOf('new,mid,') === 0 && /,old$/.test(order), order);

    console.log('\n17. Portugues');
    vm.runInContext('openSettings();', sandbox);
    check('ingles por padrao', el('s-lang').value === 'en', el('s-lang').value);
    el('s-lang').value = 'pt';
    el('s-lang').dispatch('change');
    check('idioma salvo', JSON.parse(localStorage.getItem('gymlog.settings')).lang === 'pt');
    check('titulo traduzido', el('title').textContent === 'Configurações', el('title').textContent);
    check('botao traduzido', el('start-label').textContent === 'Iniciar Treino', el('start-label').textContent);
    check('rotulo traduzido', el('l-sets').textContent === 'Séries', el('l-sets').textContent);
    check('placeholder traduzido', el('search').placeholder === 'Buscar exercício...', el('search').placeholder);

    vm.runInContext('reset("screen-home"); renderHome();', sandbox);
    el('resume').click();
    el('add-exercise').click();
    var heads = el('group-grid').children
      .filter(function (c) { return c.className === 'cat-head'; })
      .map(function (c) { return c.textContent; });
    check('secoes em portugues', heads[0] === catalog.terms['Gym'], heads.join('|'));
    var back = catalog.groups.filter(function (g) { return g.name === 'Back'; })[0];
    var ex = back.exercises.filter(function (e) { return e.pt; })[0];
    group(catalog.terms['Back']).click();
    check('titulo do grupo em portugues', el('title').textContent === catalog.terms['Back'], el('title').textContent);
    pick(ex.pt).click();
    check('formulario em portugues', el('form-exercise').textContent === ex.pt, el('form-exercise').textContent);
    fill('3', '12', '30kg', '');
    el('save-entry').click();
    var saved = entries()[entries().length - 1];
    check('grava o nome em INGLES', saved.exercise === ex.n, saved.exercise);
    check('grava o grupo em INGLES', saved.group1 === 'Back' && saved.group2 === ex.g2,
      saved.group1 + '/' + saved.group2);
    var rows = el('entry-list').children;
    check('lista do treino em portugues',
      rows[rows.length - 1].children[0].children[0].textContent === ex.pt,
      rows[rows.length - 1].children[0].children[0].textContent);

    vm.runInContext('currentGroup = "Back"; renderExercises("puxada");', sandbox);
    var found = el('exercise-list').children.filter(function (c) { return c.className === 'row-btn'; });
    check('busca em portugues',
      found.length > 0 && found[0].children[0].textContent.indexOf('Puxada') === 0, found.length);
    vm.runInContext('renderExercises("pulldown");', sandbox);
    found = el('exercise-list').children.filter(function (c) { return c.className === 'row-btn'; });
    check('busca em ingles continua valendo', found.length > 0, found.length);
    check('sem traducao fica o ingles',
      vm.runInContext('exLabel("Landmine Press")', sandbox) === 'Landmine Press');
    check('data em portugues', vm.runInContext('prettyDate("2026-09-26")', sandbox) === '26 set 2026',
      vm.runInContext('prettyDate("2026-09-26")', sandbox));

    console.log('\n18. Botao de idioma na tela inicial');
    vm.runInContext('reset("screen-home"); renderHome();', sandbox);
    check('visivel no inicio', el('lang-toggle').hidden === false);
    check('PT marcado', el('lang-pt').className === 'active' && el('lang-en').className === '');
    el('lang-en').click();
    check('troca para ingles', el('start-label').textContent === 'Start Workout', el('start-label').textContent);
    check('EN marcado', el('lang-en').className === 'active');
    check('salvo', JSON.parse(localStorage.getItem('gymlog.settings')).lang === 'en');
    check('select das configuracoes acompanha', el('s-lang').value === 'en');
    el('lang-pt').click();
    check('volta para portugues', el('start-label').textContent === 'Iniciar Treino', el('start-label').textContent);
    el('open-history').click();
    check('visivel no historico', el('lang-toggle').hidden === false);
    el('lang-en').click();
    check('titulo do historico troca na hora', el('title').textContent === 'Previous Workouts', el('title').textContent);
    check('continua no historico', vm.runInContext('stack[stack.length - 1]', sandbox) === 'screen-history');
    el('lang-pt').click();
    check('historico volta para portugues', el('title').textContent === 'Treinos Anteriores', el('title').textContent);

    console.log('\n19. Idioma trocado no meio do formulario');
    vm.runInContext('reset("screen-home"); startSession(); ' +
      'openForm({ exercise: "Lat Pulldown — Pronated Grip", group1: "Gym", group2: "Gym" });', sandbox);
    el('f-sets').value = '3';
    el('f-weight').value = '20kg + Bar';
    el('lang-en').click();
    check('nome do exercicio em ingles', el('form-exercise').textContent === 'Lat Pulldown — Pronated Grip', el('form-exercise').textContent);
    check('series digitadas ficam', el('f-sets').value === '3', el('f-sets').value);
    check('peso digitado fica', el('f-weight').value === '20kg + Bar', el('f-weight').value);
    el('lang-pt').click();
    check('nome volta para portugues', el('form-exercise').textContent !== 'Lat Pulldown — Pronated Grip', el('form-exercise').textContent);
    check('ainda no formulario', vm.runInContext('stack[stack.length - 1]', sandbox) === 'screen-form');

    console.log('\n20. Mudar a ordem com o treino aberto');
    el('lang-en').click();
    vm.runInContext('reset("screen-home"); startSession();', sandbox);
    [['Dumbbell Curl', 'Biceps'], ['Swiss Ball Crunch', 'Core'], ['Figure-8 Drill', 'Tennis Conditioning']]
      .forEach(function (x) {
        vm.runInContext('openForm(' + JSON.stringify({ exercise: x[0], group1: x[1], group2: x[1] }) + ');', sandbox);
        fill('3', '10', '', '');
        el('save-entry').click();
      });
    var names = function () {
      return JSON.parse(vm.runInContext('JSON.stringify(sessionEntries().map(function (e) { return e.exercise; }))', sandbox));
    };
    var ids = JSON.parse(vm.runInContext('JSON.stringify(sessionEntries().map(function (e) { return e.id; }))', sandbox));
    check('cada linha tem a alca de arrastar', el('entry-list').children.every(function (li) {
      return li.children[1] && li.children[1].className === 'drag';
    }));
    var total = entries().length;
    vm.runInContext('moveSessionEntry(' + JSON.stringify(ids[2]) + ', 0); renderSession();', sandbox);
    check('terceiro vai para o topo', names().join('|') === 'Figure-8 Drill|Dumbbell Curl|Swiss Ball Crunch', names().join('|'));
    check('lista redesenhada na nova ordem',
      el('entry-list').children[0].textContent.indexOf('Figure-8 Drill') === 0, el('entry-list').children[0].textContent);
    vm.runInContext('moveSessionEntry(' + JSON.stringify(ids[0]) + ', 99);', sandbox);
    check('posicao alem do fim vai para o ultimo', names().join('|') === 'Figure-8 Drill|Swiss Ball Crunch|Dumbbell Curl', names().join('|'));
    check('ordem salva', entries().slice(-3).map(function (e) { return e.exercise; }).join('|') === names().join('|'));
    check('nenhum registro perdido', entries().length === total, entries().length);
    var before = posted.length;
    el('finish').click();
    el('summary-ok').click();
    return wait().then(function () {
      var sent = posted.length > before ? posted[posted.length - 1].entries.map(function (e) { return e.exercise; }).slice(-3) : [];
      check('FINISH envia na nova ordem', sent.join('|') === 'Figure-8 Drill|Swiss Ball Crunch|Dumbbell Curl', sent.join('|'));
      vm.runInContext('moveSessionEntry(' + JSON.stringify(ids[0]) + ', 0);', sandbox);
      check('treino finalizado nao reordena', entries().slice(-3)[2].exercise === 'Dumbbell Curl');
    });
  })
  .then(function () {
    console.log('\n21. Lista de exercicios so para consulta');
    vm.runInContext('reset("screen-home"); renderHome();', sandbox);
    var nEx = catalog.groups.reduce(function (n, g) { return n + g.exercises.length; }, 0);
    check('contagem no cartao', el('library-sub').textContent === nEx + ' exercises', el('library-sub').textContent);
    var before = entries().length;
    el('open-library').click();
    check('abre os grupos', active() === 'screen-group', active());
    check('titulo Exercises', el('title').textContent === 'Exercises', el('title').textContent);
    group('Back').click();
    check('sem "outro exercicio"', el('custom-exercise').hidden === true);
    var rowsB = el('exercise-list').children.filter(function (c) { return c.className === 'row-btn browse'; });
    check('linhas de consulta', rowsB.length > 0, rowsB.length);
    var rowName = 'Single-Arm Dumbbell Row';
    var rowB = rowsB.filter(function (c) { return c.children[0].textContent === rowName; })[0];
    rowB.click();
    check('tocar abre o historico, nao o formulario', active() === 'screen-ex-history', active());
    check('titulo do historico', el('title').textContent === 'Exercise History', el('title').textContent);
    check('nome do exercicio', el('xh-name').textContent === rowName, el('xh-name').textContent);
    var logged = entries().filter(function (e) { return e.exercise === rowName; });
    var xh = el('xh-list').children;
    check('uma linha por registro', logged.length > 0 && xh.length === logged.length, xh.length + '/' + logged.length);
    var dates = logged.map(function (e) { return e.date; }).sort().reverse();
    check('mais recente primeiro',
      xh[0].children[0].textContent.indexOf(vm.runInContext('prettyDate(' + JSON.stringify(dates[0]) + ')', sandbox)) === 0,
      xh[0].children[0].textContent);
    check('detalhes series/reps/peso', /\dx\d/.test(xh[0].children[1].textContent), xh[0].children[1].textContent);
    check('vazio escondido', el('xh-empty').hidden === true);
    check('nada gravado', entries().length === before, entries().length);
    vm.runInContext('goBack();', sandbox);
    check('voltar -> lista do grupo', active() === 'screen-exercise' && el('title').textContent === 'Back', el('title').textContent);
    var never = catalog.groups.filter(function (g) { return g.name === 'Back'; })[0].exercises
      .filter(function (x) { return !entries().some(function (e) { return e.exercise === x.n; }); })[0];
    if (never) {
      vm.runInContext('openExerciseHistory(' + JSON.stringify({ n: never.n, g1: 'Back', g2: never.g2 }) + ');', sandbox);
      check('nunca registrado: aviso de vazio', el('xh-empty').hidden === false && el('xh-list').children.length === 0);
      vm.runInContext('goBack();', sandbox);
    }
    vm.runInContext('goBack(); goBack();', sandbox);
    check('volta ao inicio', active() === 'screen-home', active());
    vm.runInContext('startSession();', sandbox);
    el('add-exercise').click();
    check('pelo treino o titulo volta a Group', el('title').textContent === 'Group', el('title').textContent);
    group('Back').click();
    check('outro exercicio de volta', el('custom-exercise').hidden === false);
    pick('Single-Arm Dumbbell Row').click();
    check('pelo treino abre o formulario', active() === 'screen-form', active());

    console.log('\n21b. Secoes de subgrupo');
    var kinds = function () { return el('exercise-list').children.map(function (c) { return c.className; }); };
    vm.runInContext('openExerciseList("Shoulder Physio");', sandbox);
    var subs = el('exercise-list').children.filter(function (c) { return c.className === 'sub'; });
    check('4 secoes', subs.length === 4, subs.length);
    check('chips no alto', kinds()[0] === 'sub-nav' && el('exercise-list').children[0].children.length === 4);
    check('titulo com contagem', subs[0].children[1].className === 'sub-count' && Number(subs[0].children[1].textContent) > 0,
      subs[0].textContent);
    var total = subs.reduce(function (n, h) { return n + Number(h.children[1].textContent); }, 0);
    check('contagens somam o grupo', total === kinds().filter(function (k) { return k === 'row-btn'; }).length, total);
    vm.runInContext('openExerciseList("Back");', sandbox);
    check('grupo de um subgrupo so: sem secao nem chips',
      kinds().every(function (k) { return k === 'row-btn'; }), kinds().join(','));
    vm.runInContext('renderExercises("press");', sandbox);
    check('busca: secoes por grupo, sem chips', kinds()[0] === 'sub', kinds()[0]);

    console.log('\n21c. Grupo em destaque na lista do treino');
    vm.runInContext('openForm({ exercise: "Single-Arm Dumbbell Row", group1: "Back", group2: "Back" });', sandbox);
    fill('3', '10', '20kg', '');
    el('save-entry').click();
    var row = el('entry-list').children[0].children[0];
    var meta = row.children[1];
    check('etiqueta do grupo', meta.children[0].className === 'group-tag' && meta.children[0].textContent === 'Back',
      meta.children[0].className + ' ' + meta.children[0].textContent);
    check('series/peso continuam ao lado', meta.children[1].textContent.indexOf('3x') === 0, meta.children[1].textContent);
    check('etiqueta na cor da categoria', row.style._props['--cat'] === '#00ff00', row.style._props['--cat']);
  })
  .then(function () {
    console.log('\n22. Tema');
    var root = document.documentElement;
    check('escuro por padrao', !root.attrs['data-theme'] && el('theme-dark').className === 'active');
    el('theme-menu').hidden = true;          // o DOM minimo nao le o atributo hidden do html
    el('theme-btn').click();
    check('botao abre o menu', el('theme-menu').hidden === false);
    el('theme-sand').click();
    check('aplica areia', root.attrs['data-theme'] === 'sand', root.attrs['data-theme']);
    check('menu fecha ao escolher', el('theme-menu').hidden === true);
    check('tema salvo', JSON.parse(localStorage.getItem('gymlog.settings')).theme === 'sand');
    check('areia marcada', el('theme-sand').className === 'active' && el('theme-dark').className === '');
    el('theme-light').click();
    check('aplica claro', root.attrs['data-theme'] === 'light', root.attrs['data-theme']);
    el('lang-pt').click();
    check('rotulo em portugues', el('theme-light-label').textContent === 'Claro', el('theme-light-label').textContent);
    el('lang-en').click();
    el('theme-dark').click();
    check('volta ao escuro', !root.attrs['data-theme']);
    check('url e token continuam salvos', JSON.parse(localStorage.getItem('gymlog.settings')).token === 'TESTTOKEN');
  })
  .then(function () {
    console.log('\n23. Backup: exportar e restaurar num aparelho zerado');
    // Ponto de partida: nenhum treino aberto e tudo ja enviado.
    vm.runInContext('session = null; entries.forEach(function (e) { e.synced = true; }); save(K_ENTRIES, entries);', sandbox);
    var backup = JSON.parse(localStorage.getItem('gymlog.entries'));
    backup[0].synced = false;                  // um que nunca chegou ao Sheets
    var text = JSON.stringify(backup);
    var workoutsBefore = vm.runInContext('finishedWorkouts().length', sandbox);
    vm.runInContext('entries = []; session = null; save(K_ENTRIES, entries);', sandbox);
    check('aparelho zerado', vm.runInContext('entries.length', sandbox) === 0);
    sandbox.__text = text;
    posted.length = 0;
    var n = vm.runInContext('importBackup(__text)', sandbox);
    check('restaura tudo', n === backup.length, n + ' de ' + backup.length);
    check('gravado no aparelho', JSON.parse(localStorage.getItem('gymlog.entries')).length === backup.length);
    check('treinos anteriores voltam', vm.runInContext('finishedWorkouts().length', sandbox) === workoutsBefore);
    check('reimportar nao duplica', vm.runInContext('importBackup(__text)', sandbox) === 0);
    sandbox.__text = '{"nao": "backup"}';
    check('arquivo errado recusado', vm.runInContext('importBackup(__text)', sandbox) === -1);
    check('nada mudou', vm.runInContext('entries.length', sandbox) === backup.length);
    return new Promise(function (r) { setTimeout(r, 20); }).then(function () {
      var sent = posted.length ? posted[0].entries.map(function (e) { return e.id; }) : [];
      check('so o pendente vai para a fila', sent.length === 1 && sent[0] === backup[0].id, JSON.stringify(sent));
    });
  })
  .then(function () {
    console.log('\n' + (failures ? failures + ' FALHA(S)' : 'Todos os testes passaram.'));
    process.exit(failures ? 1 : 0);
  })
  .catch(function (err) {
    console.error('\nERRO: ' + err.stack);
    process.exit(1);
  });
