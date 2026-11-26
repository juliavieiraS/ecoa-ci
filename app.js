/* =========================================================
   Ecoa · protótipo de comunicação interna com IA
   Dados ficam no localStorage do navegador.
   ========================================================= */

/* ---------- Catálogos ---------- */
const CHANNELS = [
  { id: "gchat",    nome: "Google Chat",        desc: "Espaço geral",       cor: "#00897b", sigla: "GC", limite: 4096 },
  { id: "gmail",    nome: "E-mail (Gmail)",     desc: "Lista todos@",       cor: "#d93025", sigla: "M",  limite: null },
  { id: "sites",    nome: "Intranet (Sites)",   desc: "Matéria no Google Sites", cor: "#4b5bd6", sigla: "S", limite: null },
  { id: "slack",    nome: "Slack",              desc: "#geral",             cor: "#4a154b", sigla: "#",  limite: 4000 },
  { id: "tv",       nome: "TV corporativa",     desc: "Mural digital",      cor: "#2d3142", sigla: "TV", limite: 90 },
  { id: "linkedin", nome: "LinkedIn",           desc: "Post externo",       cor: "#0a66c2", sigla: "in", limite: 3000 },
];
const CH = Object.fromEntries(CHANNELS.map((c) => [c.id, c]));

const TIPOS = [
  { id: "evento",      label: "Evento",               emoji: "🎉" },
  { id: "conquista",   label: "Conquista",            emoji: "🏆" },
  { id: "projeto",     label: "Projeto entregue",     emoji: "🚀" },
  { id: "aviso",       label: "Aviso",                emoji: "📢" },
  { id: "pessoas",     label: "Boas-vindas / pessoas", emoji: "👋" },
  { id: "aprendizado", label: "Aprendizado",          emoji: "💡" },
];
const TIPO = Object.fromEntries(TIPOS.map((t) => [t.id, t]));

const AREAS = ["Comercial", "Dados & IA", "Engenharia", "Financeiro", "Marketing", "Operações", "Pessoas & Cultura", "Produto", "Suporte", "Outra"];

/* ---------- Armazenamento ---------- */
const KEY_SUBS = "ecoa.submissions.v1";
const KEY_SETTINGS = "ecoa.settings.v1";

function readJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { toast("Não foi possível salvar: armazenamento do navegador cheio. Remova algumas fotos.", true); return false; }
}

let subs = readJson(KEY_SUBS, null) || seedData();
let settings = readJson(KEY_SETTINGS, null);
// Configuração antiga (versão com Claude) não serve para o Gemini: recomeça do zero.
if (!settings || "useClaude" in settings) settings = { useAI: false, apiKey: "", model: AI.DEFAULT_MODEL };

/** Configuração da IA salva na tela ⚙️. */
function aiSettings() {
  return { ...settings, model: settings.model || AI.DEFAULT_MODEL };
}
const saveSubs = () => writeJson(KEY_SUBS, subs);

/* ---------- Perfil ativo (sem login: o botão lateral alterna) ---------- */
const KEY_SESSION = "ecoa.perfil.v2";
const PERFIS = {
  funcionario: { label: "Colaborador(a)", view: "compartilhar", proximo: "comunicacao" },
  comunicacao: { label: "Comunicação Interna", view: "painel", proximo: "funcionario" },
};
// session = { perfil, nome } · o nome é escolhido pela própria pessoa
let session = readJson(KEY_SESSION, null);
if (!session || !PERFIS[session.perfil]) session = { perfil: "funcionario", nome: "" };
const saveSession = () => writeJson(KEY_SESSION, session);

/* ---------- Utilitários ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
function uid() { return Math.random().toString(36).slice(2, 10); } // declaração de função: usada pelo seedData() antes desta linha
const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDateTime = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const fmtDate = (d) => d ? new Date(d + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" }) : "";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let toastTimer;
function toast(msg, isError = false) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.toggle("error", isError);
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), isError ? 5000 : 2800);
}

/** Redimensiona e comprime a imagem para caber no localStorage. */
function fileToCompressedDataUrl(file, max = 1280, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function rotateDataUrl(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.height; c.height = img.width;
      const ctx = c.getContext("2d");
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.src = src;
  });
}

function channelDot(id, size = "") {
  const c = CH[id];
  return `<span class="dot ${size}" style="background:${c.cor}">${esc(c.sigla)}</span>`;
}

/* =========================================================
   Roteamento simples por hash
   ========================================================= */
function route() {
  // Cada perfil tem uma única tela; o endereço segue o perfil ativo.
  const view = PERFIS[session.perfil].view;
  if (location.hash !== `#${view}`) history.replaceState(null, "", `#${view}`);
  ["compartilhar", "painel"].forEach((v) => { $(`#view-${v}`).hidden = v !== view; });
  document.body.dataset.perfil = session.perfil;
  renderRail();

  if (view === "painel") renderQueue();
  if (view === "compartilhar") { prefillAuthor(); renderMySubs(); }
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", () => {
  // Permite trocar de perfil pelo endereço (#painel / #compartilhar)
  const alvo = Object.keys(PERFIS).find((p) => `#${PERFIS[p].view}` === location.hash);
  if (alvo && alvo !== session.perfil) { session.perfil = alvo; saveSession(); }
  route();
});

/* =========================================================
   Barra lateral: perfil e nome
   ========================================================= */
function initials(nome) {
  return (nome || "?").trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
}

function renderRail() {
  const p = PERFIS[session.perfil];
  const outro = PERFIS[p.proximo];
  $("#railAvatar").textContent = initials(session.nome);
  $("#railName").textContent = session.nome || "Escolher nome";
  $("#railRole").textContent = p.label;
  $("#switchProfile").setAttribute("aria-label", `Trocar para o perfil ${outro.label}`);
  $("#switchProfileLabel").textContent = `Ver como ${outro.label}`;
  $("#openSettings").hidden = session.perfil !== "comunicacao";
}

function switchProfile() {
  session.perfil = PERFIS[session.perfil].proximo;
  saveSession();
  $("#submitForm").hidden = false;
  $("#submitSuccess").hidden = true;
  route();
  toast(`Agora você está no perfil ${PERFIS[session.perfil].label}.`);
}

function askName(force = false) {
  const dlg = $("#nameDialog");
  $("#nameInput").value = session.nome;
  $("#nameCancel").hidden = force;
  dlg.showModal();
}

function initRail() {
  $("#switchProfile").addEventListener("click", switchProfile);
  $("#editName").addEventListener("click", () => askName());
  const dlg = $("#nameDialog");
  // Sem nome, o diálogo não fecha com Esc
  dlg.addEventListener("cancel", (e) => { if (!session.nome) e.preventDefault(); });
  $("#nameCancel").addEventListener("click", () => dlg.close());
  $("#nameForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const nome = $("#nameInput").value.trim();
    if (!nome) { $("#nameInput").focus(); return; }
    const antigo = session.nome;
    session.nome = nome;
    saveSession();
    // Envios feitos com o nome anterior continuam aparecendo em "Meus envios"
    if (antigo) subs.forEach((s) => { if (s.dono === antigo) s.dono = nome; });
    saveSubs();
    const campo = $('input[name="autor"]');
    if (!campo.value || campo.value === antigo) campo.value = nome;
    dlg.close();
    route();
    toast(`Olá, ${nome.split(" ")[0]}!`);
  });
  if (!session.nome) askName(true);
}

/* =========================================================
   Meus envios (visão do colaborador)
   ========================================================= */
function prefillAuthor() {
  const nome = $('input[name="autor"]');
  if (!nome.value) nome.value = session.nome;
}

function renderMySubs() {
  const mine = subs.filter((s) => s.dono && s.dono === session.nome);
  $("#mySubs").hidden = !mine.length;
  $("#mySubsList").innerHTML = mine.map((s) => {
    const pub = s.publicacoes[s.publicacoes.length - 1];
    return `
    <li>
      <div>
        <strong>${s.tipoEmoji} ${esc(s.titulo)}</strong><br />
        <small>Enviado em ${fmtDateTime(s.criadoEm)}${pub ? ` · publicado em ${pub.canais.map((c) => CH[c].nome).join(", ")}` : ""}</small>
      </div>
      <span class="status ${s.status}">${STATUS_LABEL[s.status]}</span>
    </li>`;
  }).join("");
}

function updateBadge() {
  const n = subs.filter((s) => s.status !== "publicado").length;
  const b = $("#pendingBadge");
  b.hidden = n === 0;
  b.textContent = n;
}

/* =========================================================
   VIEW 1 · Formulário do colaborador
   ========================================================= */
let formTipo = "evento";
let formFotos = [];
let formCanais = new Set(["gchat", "gmail"]);

function bindOtherField(selectSel, triggerValue, inputSel) {
  const sel = $(selectSel);
  const field = $(inputSel);
  sel.addEventListener("change", () => {
    const show = sel.value === triggerValue;
    field.hidden = !show;
    field.required = show;
    if (show) field.focus();
  });
}

// Valor final do campo: o texto digitado quando a opção é "Outra/Outro"
function choiceValue(fd, name, triggerValue, otherName) {
  const v = fd.get(name);
  const outro = String(fd.get(otherName) || "").trim();
  return v === triggerValue && outro ? outro : v;
}

function initForm() {
  const areaSel = $('select[name="area"]');
  AREAS.forEach((a) => areaSel.insertAdjacentHTML("beforeend", `<option>${esc(a)}</option>`));
  $('input[name="data"]').value = new Date().toISOString().slice(0, 10);

  renderTypePicker();
  renderFormChannels();
  // "Outra" área / "Outro público": abre um campo para escrever
  bindOtherField('select[name="area"]', "Outra", 'input[name="areaOutra"]');
  bindOtherField('select[name="publico"]', "Outro", 'input[name="publicoOutro"]');

  const input = $("#photoInput");
  const dz = $("#dropzone");
  input.addEventListener("change", () => { addFormPhotos(input.files); input.value = ""; });
  ["dragenter", "dragover"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("drag"); }));
  ["dragleave", "drop"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove("drag"); }));
  dz.addEventListener("drop", (e) => addFormPhotos(e.dataTransfer.files));

  $("#submitForm").addEventListener("submit", onSubmit);
  $("#submitForm").addEventListener("reset", () => {
    setTimeout(() => {
      formFotos = []; formTipo = "evento"; formCanais = new Set(["gchat", "gmail"]);
      $('input[name="data"]').value = new Date().toISOString().slice(0, 10);
      renderTypePicker(); renderFormChannels(); renderFormThumbs(); prefillAuthor();
      $$("#submitForm .other-input").forEach((i) => { i.hidden = true; i.required = false; });
    });
  });
  $("#newSubmission").addEventListener("click", () => {
    $("#submitSuccess").hidden = true;
    $("#submitForm").hidden = false;
    $("#submitForm").reset();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

function renderTypePicker() {
  $("#typePicker").innerHTML = TIPOS.map((t) => `
    <button type="button" class="type-option ${t.id === formTipo ? "selected" : ""}" data-tipo="${t.id}">
      <span class="emoji">${t.emoji}</span>${esc(t.label)}
    </button>`).join("");
  $$("#typePicker .type-option").forEach((b) => b.addEventListener("click", () => { formTipo = b.dataset.tipo; renderTypePicker(); }));
}

function renderFormChannels() {
  $("#formChannels").innerHTML = CHANNELS.map((c) => `
    <button type="button" class="chip ${formCanais.has(c.id) ? "selected" : ""}" data-ch="${c.id}">
      ${channelDot(c.id)} ${esc(c.nome)}
    </button>`).join("");
  $$("#formChannels .chip").forEach((b) => b.addEventListener("click", () => {
    formCanais.has(b.dataset.ch) ? formCanais.delete(b.dataset.ch) : formCanais.add(b.dataset.ch);
    renderFormChannels();
  }));
}

async function addFormPhotos(files) {
  const imgs = [...files].filter((f) => f.type.startsWith("image/"));
  for (const f of imgs) {
    if (formFotos.length >= 6) { toast("Máximo de 6 fotos."); break; }
    try { formFotos.push({ id: uid(), src: await fileToCompressedDataUrl(f), legenda: "" }); }
    catch { toast(`Não foi possível ler ${f.name}`, true); }
  }
  renderFormThumbs();
}

function renderFormThumbs() {
  $("#formThumbs").innerHTML = formFotos.map((f) => `
    <div class="thumb"><img src="${f.src}" alt="" /><button type="button" class="x" data-id="${f.id}" aria-label="Remover foto">×</button></div>`).join("");
  $$("#formThumbs .x").forEach((b) => b.addEventListener("click", () => {
    formFotos = formFotos.filter((f) => f.id !== b.dataset.id);
    renderFormThumbs();
  }));
}

function onSubmit(e) {
  e.preventDefault();
  const form = e.target;
  if (!form.checkValidity()) { form.reportValidity(); return; }
  const fd = new FormData(form);
  const t = TIPO[formTipo];
  const sub = {
    id: uid(),
    criadoEm: new Date().toISOString(),
    status: "pendente",
    autor: fd.get("autor").trim(),
    dono: session.nome,
    area: choiceValue(fd, "area", "Outra", "areaOutra"),
    tipo: t.id, tipoLabel: t.label, tipoEmoji: t.emoji,
    titulo: fd.get("titulo").trim(),
    data: fd.get("data"),
    local: fd.get("local").trim(),
    descricao: fd.get("descricao").trim(),
    destaques: fd.get("destaques").trim(),
    publico: choiceValue(fd, "publico", "Outro", "publicoOutro"),
    link: fd.get("link").trim(),
    canaisSugeridos: [...formCanais],
    canaisSelecionados: formCanais.size ? [...formCanais] : ["gchat"],
    fotos: formFotos,
    capaId: formFotos[0]?.id || null,
    rascunhos: {},
    geradoPor: null,
    publicacoes: [],
  };
  subs.unshift(sub);
  if (!saveSubs()) { subs.shift(); return; }
  updateBadge();
  renderMySubs();
  form.hidden = true;
  $("#submitSuccess").hidden = false;
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* =========================================================
   VIEW 2 · Painel da Comunicação Interna
   ========================================================= */
let queueFilter = "pendente";
let currentId = null;
let activeChannel = null;
let busy = false;

$$("#queueFilter button").forEach((b) => b.addEventListener("click", () => {
  queueFilter = b.dataset.filter;
  $$("#queueFilter button").forEach((x) => x.classList.toggle("active", x === b));
  renderQueue();
}));

const STATUS_LABEL = { pendente: "Pendente", em_edicao: "Em edição", publicado: "Publicado" };

function renderQueue() {
  updateBadge();
  const list = subs.filter((s) =>
    queueFilter === "todos" ? true : queueFilter === "publicado" ? s.status === "publicado" : s.status !== "publicado");
  const ul = $("#queueList");
  if (!list.length) {
    ul.innerHTML = `<li class="queue-empty">Nada por aqui ainda.</li>`;
  } else {
    ul.innerHTML = list.map((s) => {
      const capa = s.fotos.find((f) => f.id === s.capaId) || s.fotos[0];
      return `
      <li class="queue-item ${s.id === currentId ? "active" : ""}" data-id="${s.id}">
        <div class="qi-thumb" style="${capa ? `background-image:url('${capa.src}')` : ""}">${capa ? "" : s.tipoEmoji}</div>
        <div>
          <strong>${esc(s.titulo)}</strong>
          <small>${esc(s.autor)} · ${esc(s.area)}</small><br />
          <span class="status ${s.status}">${STATUS_LABEL[s.status]}</span>
          <small> ${fmtDateTime(s.criadoEm)}</small>
        </div>
      </li>`;
    }).join("");
  }
  $$("#queueList .queue-item").forEach((li) => li.addEventListener("click", () => selectSub(li.dataset.id)));
  renderStats();
  if (currentId && !subs.find((s) => s.id === currentId)) currentId = null;
}

/* --- Painel de números (rodapé da fila) --- */
function barList(rows, total) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return `<ul class="bars">${rows.map((r) => `
    <li title="${esc(r.label)}: ${r.n}${total ? ` de ${total}` : ""}">
      <span class="bar-label">${esc(r.label)}</span>
      <span class="bar-track"><span class="bar-fill" style="width:${(r.n / max) * 100}%"></span></span>
      <span class="bar-value">${r.n}</span>
    </li>`).join("")}</ul>`;
}

function renderStats() {
  const count = (st) => subs.filter((s) => s.status === st).length;
  const publicados = subs.filter((s) => s.status === "publicado");
  // Canais: conta cada comunicado uma vez por canal em que saiu
  const porCanal = CHANNELS.map((c) => ({
    label: c.nome,
    n: publicados.filter((s) => s.publicacoes.some((p) => p.canais.includes(c.id))).length,
  })).filter((r) => r.n > 0).sort((a, b) => b.n - a.n);
  const porTipo = TIPOS.map((t) => ({ label: t.label, n: subs.filter((s) => s.tipo === t.id).length }))
    .filter((r) => r.n > 0).sort((a, b) => b.n - a.n);

  $("#stats").innerHTML = `
    <h3>Em números</h3>
    <dl class="stat-row">
      <div><dt>Publicados</dt><dd>${count("publicado")}</dd></div>
      <div><dt>Em edição</dt><dd>${count("em_edicao")}</dd></div>
      <div><dt>Pendentes</dt><dd>${count("pendente")}</dd></div>
    </dl>
    <h4>Publicados por canal</h4>
    ${porCanal.length ? barList(porCanal, publicados.length) : `<p class="stats-empty">Nada publicado ainda. Publique um relato para ver os canais aqui.</p>`}
    <h4>Relatos por tipo</h4>
    ${barList(porTipo, subs.length)}`;
}

function current() { return subs.find((s) => s.id === currentId); }

function selectSub(id) {
  currentId = id;
  const s = current();
  activeChannel = s.canaisSelecionados.find((c) => s.rascunhos[c]) || s.canaisSelecionados[0] || null;
  renderQueue();
  renderEditor();
  if (window.innerWidth < 960) $("#editor").scrollIntoView({ behavior: "smooth" });
}

function aiModeLabel() {
  const cfg = aiSettings();
  const live = AI.isLive(cfg);
  return `<span class="ai-mode ${live ? "live" : ""}"><span class="led"></span>${live ? `IA: Gemini (${esc(AI.modelName(cfg))})` : "IA: modo demonstração"}</span>`;
}

function renderEditor() {
  const s = current();
  const ed = $("#editor");
  if (!s) { ed.innerHTML = $("#editor").dataset.empty || ed.innerHTML; return; }

  const hasDrafts = s.canaisSelecionados.some((c) => s.rascunhos[c]);
  const missing = s.canaisSelecionados.filter((c) => !s.rascunhos[c]);
  const lastPub = s.publicacoes[s.publicacoes.length - 1];

  ed.innerHTML = `
    <article class="card ed-section">
      <div class="ed-head">
        <div>
          <h2>${s.tipoEmoji} ${esc(s.titulo)}</h2>
          <div class="meta">
            <span>👤 ${esc(s.autor)} · ${esc(s.area)}</span>
            <span>🏷️ ${esc(s.tipoLabel)}</span>
            ${s.data ? `<span>📅 ${fmtDate(s.data)}</span>` : ""}
            ${s.local ? `<span>📍 ${esc(s.local)}</span>` : ""}
            <span>👥 ${esc(s.publico)}</span>
          </div>
        </div>
        <span class="status ${s.status}">${STATUS_LABEL[s.status]}</span>
      </div>
      ${lastPub ? `<div class="published-banner">✓ Publicado em ${fmtDateTime(lastPub.em)} nos canais: ${lastPub.canais.map((c) => CH[c].nome).join(", ")}.</div>` : ""}
      <details class="original">
        <summary>Ver relato original do colaborador</summary>
        <p>${esc(s.descricao)}</p>
        ${s.destaques ? `<p><b>Destaques:</b>\n${esc(s.destaques)}</p>` : ""}
        ${s.link ? `<p><b>Link:</b> <a href="${esc(s.link)}" target="_blank" rel="noopener">${esc(s.link)}</a></p>` : ""}
        <p class="muted">Canais sugeridos pelo colaborador: ${s.canaisSugeridos.map((c) => CH[c].nome).join(", ") || "nenhum"}</p>
      </details>
    </article>

    <article class="card ed-section">
      <div class="section-title">
        <h3><span class="step">1</span>Canais de publicação</h3>
        ${aiModeLabel()}
      </div>
      <div class="chips" id="edChannels">
        ${CHANNELS.map((c) => `
          <button type="button" class="chip ${s.canaisSelecionados.includes(c.id) ? "selected" : ""}" data-ch="${c.id}">
            ${channelDot(c.id)} ${esc(c.nome)} <small>${esc(c.desc)}</small>
          </button>`).join("")}
      </div>
      <div class="generate-bar">
        <button class="btn primary" id="btnGenerate" ${s.canaisSelecionados.length ? "" : "disabled"}>
          ✨ ${hasDrafts ? "Gerar tudo novamente com IA" : "Gerar textos com IA"}
        </button>
        ${hasDrafts && missing.length ? `<button class="btn ghost" id="btnGenerateMissing">Gerar só os canais novos (${missing.length})</button>` : ""}
        ${s.geradoPor ? `<span class="muted" style="font-size:13px">Último rascunho: ${s.geradoPor === "demo" ? "modo demonstração" : "Gemini"}</span>` : ""}
      </div>
    </article>

    <article class="card ed-section" id="draftsSection">
      <div class="section-title"><h3><span class="step">2</span>Revisar e editar textos</h3></div>
      <div id="draftsArea">${renderDraftsArea(s)}</div>
    </article>

    <article class="card ed-section">
      <div class="section-title">
        <h3><span class="step">3</span>Fotos</h3>
        <span class="muted" style="font-size:13px">Defina a capa, gire, remova ou adicione legendas.</span>
      </div>
      <div class="photo-grid" id="photoGrid">${renderPhotoGrid(s)}</div>
    </article>

    <div class="card publish-bar">
      <div class="summary">
        ${s.canaisSelecionados.length
          ? `Publicar em <b>${s.canaisSelecionados.length}</b> canal(is): ${s.canaisSelecionados.map((c) => CH[c].nome).join(", ")}`
          : "Selecione ao menos um canal."}
      </div>
      <button class="btn accent" id="btnPublish" ${s.canaisSelecionados.length && missing.length === 0 ? "" : "disabled"}
        title="${missing.length ? "Gere os textos de todos os canais selecionados antes" : ""}">
        🚀 ${s.status === "publicado" ? "Publicar novamente" : "Enviar para os canais"}
      </button>
    </div>
  `;
  bindEditor(s);
}

function renderDraftsArea(s) {
  if (busy) return `<div class="skeleton"></div><p class="muted" style="text-align:center">A IA está escrevendo os rascunhos…</p>`;
  const chans = s.canaisSelecionados.filter((c) => s.rascunhos[c]);
  if (!chans.length) {
    return `<p class="muted">Selecione os canais e clique em <b>Gerar textos com IA</b>. Cada canal recebe uma versão no formato adequado (tamanho, tom, emojis e estrutura).</p>`;
  }
  if (!chans.includes(activeChannel)) activeChannel = chans[0];
  const d = s.rascunhos[activeChannel];
  const ch = CH[activeChannel];
  const isMail = activeChannel === "gmail";
  return `
    <div class="channel-tabs">
      ${chans.map((c) => `<button class="channel-tab ${c === activeChannel ? "active" : ""}" data-ch="${c}">${channelDot(c)} ${esc(CH[c].nome)}</button>`).join("")}
    </div>
    <div class="draft-grid">
      <div>
        ${isMail ? `<label>Assunto <input id="draftSubject" value="${esc(d.assunto)}" /></label>` : ""}
        <label>${isMail ? "Corpo do e-mail" : "Texto"}
          <textarea id="draftText">${esc(isMail ? d.corpo : d.texto)}</textarea>
        </label>
        <div class="counter" id="draftCounter"></div>
        <div class="refine">
          <span>Ajustar com IA:</span>
          <button class="btn ghost small" data-refine="Deixe mais curto e direto">Mais curto</button>
          <button class="btn ghost small" data-refine="Deixe o tom mais formal e institucional, com menos emojis">Mais formal</button>
          <button class="btn ghost small" data-refine="Deixe o tom mais leve, descontraído e celebrativo">Mais descontraído</button>
          <button class="btn ghost small" data-refine="Revise gramática e ortografia sem mudar o conteúdo">Revisar português</button>
        </div>
      </div>
      <div>
        <div class="preview-label">Pré-visualização · ${esc(ch.nome)}</div>
        <div id="draftPreview">${renderPreview(s, activeChannel)}</div>
      </div>
    </div>`;
}

/* --- formatação leve para pré-visualização --- */
function inlineFmt(text, ch) {
  let h = esc(text);
  if (ch === "sites") {
    h = h.replace(/^# (.+)$/gm, "<h3>$1</h3>").replace(/^## (.+)$/gm, "<h4>$1</h4>")
         .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/^_(.+)_$/gm, "<i class='muted'>$1</i>");
  } else {
    h = h.replace(/\*(\S[^*\n]*?)\*/g, "<b>$1</b>").replace(/(^|\s)_(\S[^_\n]*?)_/g, "$1<i>$2</i>");
  }
  h = h.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  return h.replace(/\n/g, "<br>");
}

function renderPreview(s, chId) {
  const d = s.rascunhos[chId];
  const ch = CH[chId];
  const capa = s.fotos.find((f) => f.id === s.capaId) || s.fotos[0];
  const imgs = s.fotos.length ? `<div class="pv-imgs">${s.fotos.map((f) => `<img src="${f.src}" alt="${esc(f.legenda)}" title="${esc(f.legenda)}">`).join("")}</div>` : "";
  const head = (txt) => `<div class="pv-head" style="background:${ch.cor}">${txt}</div>`;
  const author = (nome) => `<div class="pv-author"><span class="pv-avatar">CI</span>${nome} <small class="muted" style="font-weight:400">agora</small></div>`;

  switch (chId) {
    case "gmail":
      return `<div class="preview">${head("✉️ Gmail · para: todos@empresa.com")}
        <div class="pv-body"><div class="pv-subject">${esc(d.assunto)}</div>
        ${capa ? `<img class="pv-cover" src="${capa.src}" alt="">` : ""}${inlineFmt(d.corpo, chId)}</div></div>`;
    case "sites":
      return `<div class="preview">${head("🌐 Intranet · Notícias")}
        <div class="pv-body">${capa ? `<img class="pv-cover" src="${capa.src}" alt="">` : ""}${inlineFmt(d.texto, chId)}${imgs}</div></div>`;
    case "tv":
      return `<div class="preview tv">${head("📺 TV corporativa · slide")}
        <div class="pv-body ${capa ? "has-img" : ""}" style="${capa ? `background-image:url('${capa.src}')` : ""}"><span>${esc(d.texto)}</span></div></div>`;
    case "linkedin":
      return `<div class="preview">${head("in LinkedIn · página da empresa")}
        <div class="pv-body">${author("Empresa")}${inlineFmt(d.texto, chId)}${capa ? `<img class="pv-cover" style="margin-top:10px" src="${capa.src}" alt="">` : ""}</div></div>`;
    case "slack":
      return `<div class="preview">${head("# geral · Slack")}
        <div class="pv-body">${author("Comunicação Interna")}${inlineFmt(d.texto, chId)}${imgs}</div></div>`;
    default:
      return `<div class="preview">${head("💬 Google Chat · Espaço: Todos")}
        <div class="pv-body">${author("Comunicação Interna")}${inlineFmt(d.texto, chId)}${imgs}</div></div>`;
  }
}

function renderPhotoGrid(s) {
  return s.fotos.map((f) => `
    <div class="photo-card ${f.id === s.capaId ? "cover" : ""}" data-id="${f.id}">
      <div class="img-wrap">
        <img src="${f.src}" alt="${esc(f.legenda)}" />
        ${f.id === s.capaId ? `<span class="cover-tag">Capa</span>` : ""}
      </div>
      <div class="tools">
        <button data-act="cover" title="Usar como capa">⭐</button>
        <button data-act="left" title="Mover para a esquerda">◀</button>
        <button data-act="rotate" title="Girar 90°">⟳</button>
        <button data-act="right" title="Mover para a direita">▶</button>
        <button data-act="remove" title="Remover">🗑️</button>
      </div>
      <input data-act="caption" placeholder="Legenda / texto alternativo" value="${esc(f.legenda)}" />
    </div>`).join("") + `
    <label class="photo-add">
      <input type="file" accept="image/*" multiple hidden id="edPhotoInput" />
      ＋ Adicionar fotos
    </label>`;
}

/* --- eventos do editor --- */
let saveTimer;
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveSubs, 400); }

function markEditing(s) {
  if (s.status === "pendente") { s.status = "em_edicao"; renderQueue(); }
}

function bindEditor(s) {
  $$("#edChannels .chip").forEach((b) => b.addEventListener("click", () => {
    const id = b.dataset.ch;
    s.canaisSelecionados = s.canaisSelecionados.includes(id)
      ? s.canaisSelecionados.filter((c) => c !== id)
      : CHANNELS.map((c) => c.id).filter((c) => c === id || s.canaisSelecionados.includes(c));
    saveSubs();
    renderEditor();
  }));

  $("#btnGenerate")?.addEventListener("click", () => generate(s, s.canaisSelecionados));
  $("#btnGenerateMissing")?.addEventListener("click", () => generate(s, s.canaisSelecionados.filter((c) => !s.rascunhos[c])));
  $("#btnPublish")?.addEventListener("click", () => openPublish(s));
  bindDrafts(s);
  bindPhotos(s);
}

function bindDrafts(s) {
  const area = $("#draftsArea");
  $$(".channel-tab", area).forEach((t) => t.addEventListener("click", () => {
    activeChannel = t.dataset.ch;
    area.innerHTML = renderDraftsArea(s);
    bindDrafts(s);
  }));

  const txt = $("#draftText", area);
  if (!txt) return;
  const subj = $("#draftSubject", area);
  const updateCounter = () => {
    const lim = CH[activeChannel].limite;
    const n = txt.value.length;
    const c = $("#draftCounter", area);
    c.textContent = lim ? `${n} / ${lim} caracteres` : `${n} caracteres`;
    c.classList.toggle("over", !!lim && n > lim);
  };
  const onEdit = () => {
    const d = s.rascunhos[activeChannel];
    if (activeChannel === "gmail") { d.corpo = txt.value; d.assunto = subj.value; } else { d.texto = txt.value; }
    markEditing(s);
    $("#draftPreview", area).innerHTML = renderPreview(s, activeChannel);
    updateCounter();
    saveSoon();
  };
  txt.addEventListener("input", onEdit);
  subj?.addEventListener("input", onEdit);
  updateCounter();

  $$("[data-refine]", area).forEach((b) => b.addEventListener("click", async () => {
    const ch = activeChannel;
    $$("[data-refine]", area).forEach((x) => (x.disabled = true));
    const original = b.textContent;
    b.innerHTML = `<span class="spinner dark"></span> Ajustando…`;
    try {
      const { draft, error } = await AI.refine(aiSettings(), s, ch, s.rascunhos[ch], b.dataset.refine);
      s.rascunhos[ch] = draft;
      markEditing(s);
      saveSubs();
      toast(error ? `Gemini falhou (${error}). Ajuste feito no modo demonstração.` : `Texto de ${CH[ch].nome} ajustado.`, !!error);
    } catch (err) {
      toast(err.message, true);
    } finally {
      b.textContent = original;
      area.innerHTML = renderDraftsArea(s);
      bindDrafts(s);
    }
  }));
}

function bindPhotos(s) {
  const grid = $("#photoGrid");
  const rerender = () => { grid.innerHTML = renderPhotoGrid(s); bindPhotos(s); refreshPreview(s); saveSubs(); renderQueue(); };

  $$(".photo-card", grid).forEach((card) => {
    const id = card.dataset.id;
    const idx = s.fotos.findIndex((f) => f.id === id);
    $$("button[data-act]", card).forEach((b) => b.addEventListener("click", async () => {
      const act = b.dataset.act;
      if (act === "cover") s.capaId = id;
      if (act === "remove") {
        s.fotos.splice(idx, 1);
        if (s.capaId === id) s.capaId = s.fotos[0]?.id || null;
      }
      if (act === "left" && idx > 0) [s.fotos[idx - 1], s.fotos[idx]] = [s.fotos[idx], s.fotos[idx - 1]];
      if (act === "right" && idx < s.fotos.length - 1) [s.fotos[idx + 1], s.fotos[idx]] = [s.fotos[idx], s.fotos[idx + 1]];
      if (act === "rotate") s.fotos[idx].src = await rotateDataUrl(s.fotos[idx].src);
      markEditing(s);
      rerender();
    }));
    $('input[data-act="caption"]', card).addEventListener("input", (e) => {
      s.fotos[idx].legenda = e.target.value;
      saveSoon();
    });
  });

  $("#edPhotoInput", grid).addEventListener("change", async (e) => {
    for (const f of [...e.target.files].filter((x) => x.type.startsWith("image/"))) {
      try { s.fotos.push({ id: uid(), src: await fileToCompressedDataUrl(f), legenda: "" }); }
      catch { toast(`Não foi possível ler ${f.name}`, true); }
    }
    if (!s.capaId && s.fotos[0]) s.capaId = s.fotos[0].id;
    markEditing(s);
    rerender();
  });
}

function refreshPreview(s) {
  const pv = $("#draftPreview");
  if (pv && activeChannel && s.rascunhos[activeChannel]) pv.innerHTML = renderPreview(s, activeChannel);
}

/* --- geração com IA --- */
async function generate(s, channels) {
  if (!channels.length || busy) return;
  busy = true;
  const btn = $("#btnGenerate");
  btn.disabled = true;
  btn.innerHTML = `<span class="spinner"></span> Gerando…`;
  $("#draftsArea").innerHTML = renderDraftsArea(s);
  try {
    const { source, drafts, error } = await AI.generate(aiSettings(), s, channels);
    for (const c of channels) if (drafts[c]) s.rascunhos[c] = drafts[c];
    s.geradoPor = source;
    activeChannel = channels[0];
    markEditing(s);
    saveSubs();
    if (error) toast(`Gemini falhou (${error}). Rascunhos gerados no modo demonstração.`, true);
    else toast(source === "gemini" ? "Rascunhos gerados pelo Gemini ✨" : "Rascunhos gerados (modo demonstração)");
  } catch (err) {
    toast(err.message, true);
  } finally {
    busy = false;
    if (currentId === s.id) renderEditor();
  }
}

/* --- publicação (simulada) --- */
function openPublish(s) {
  const dlg = $("#publishDialog");
  const body = $("#publishBody");
  const over = s.canaisSelecionados.filter((c) => {
    const lim = CH[c].limite; const d = s.rascunhos[c];
    return lim && (d.texto ?? d.corpo).length > lim;
  });
  body.innerHTML = `
    <h2>Enviar comunicado</h2>
    <p class="muted">“${esc(s.titulo)}” será publicado nos canais abaixo${s.fotos.length ? ` com ${s.fotos.length} foto(s)` : ""}.</p>
    ${over.length ? `<p class="warn">⚠️ O texto passa do limite de caracteres em: ${over.map((c) => CH[c].nome).join(", ")}.</p>` : ""}
    <ul class="publish-list">
      ${s.canaisSelecionados.map((c) => `<li data-ch="${c}">${channelDot(c)} <div><b>${esc(CH[c].nome)}</b><br><small class="muted">${esc(CH[c].desc)}</small></div><span class="state">Aguardando</span></li>`).join("")}
    </ul>
    <p class="muted" style="font-size:12px">Protótipo: o envio é simulado. Numa versão real, cada canal usaria sua API (Google Chat webhooks, Gmail API, Google Sites, Slack API…).</p>
    <div class="form-actions">
      <button class="btn ghost" id="pubCancel">Cancelar</button>
      <button class="btn accent" id="pubConfirm">Confirmar envio</button>
    </div>`;
  dlg.showModal();
  $("#pubCancel").onclick = () => dlg.close();
  $("#pubConfirm").onclick = async () => {
    $("#pubConfirm").disabled = true; $("#pubCancel").disabled = true;
    for (const li of $$(".publish-list li", body)) {
      const st = $(".state", li);
      st.innerHTML = `<span class="spinner dark"></span> Enviando…`;
      await sleep(600 + Math.random() * 700);
      st.classList.add("ok");
      st.textContent = "✓ Publicado";
    }
    s.status = "publicado";
    s.publicacoes.push({ em: new Date().toISOString(), canais: [...s.canaisSelecionados] });
    saveSubs();
    await sleep(500);
    dlg.close();
    toast("Comunicado publicado! 🎉");
    renderQueue();
    renderEditor();
  };
}

/* =========================================================
   Configurações
   ========================================================= */
function initSettings() {
  const dlg = $("#settingsDialog");
  $("#openSettings").addEventListener("click", () => {
    $("#useAI").checked = settings.useAI;
    $("#apiKey").value = settings.apiKey;
    $("#aiModel").value = settings.model || AI.DEFAULT_MODEL;
    dlg.showModal();
  });
  dlg.addEventListener("close", () => {
    if (dlg.returnValue !== "save") return;
    settings = {
      useAI: $("#useAI").checked,
      apiKey: $("#apiKey").value.trim(),
      model: $("#aiModel").value.trim() || AI.DEFAULT_MODEL,
    };
    if (settings.useAI && !settings.apiKey) toast("Informe a chave do Gemini para usar a IA. Mantendo modo demonstração.", true);
    else toast(settings.useAI ? `Gemini ativado (${settings.model}).` : "Modo demonstração ativado.");
    writeJson(KEY_SETTINGS, settings);
    if (current()) renderEditor();
  });
}

/* =========================================================
   Dados de exemplo
   ========================================================= */
function svgPhoto(emoji, c1, c2) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/><text x="400" y="360" font-size="200" text-anchor="middle">${emoji}</text></svg>`;
  return "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg)));
}

function seedData() {
  const f1 = { id: uid(), src: svgPhoto("🎤", "#6a5af9", "#22c1c3"), legenda: "Palestra de abertura" };
  const f2 = { id: uid(), src: svgPhoto("🤝", "#f7797d", "#fbd786"), legenda: "Time no estande" };
  const f3 = { id: uid(), src: svgPhoto("🏆", "#11998e", "#38ef7d"), legenda: "Entrega do prêmio" };
  const base = { status: "pendente", rascunhos: {}, geradoPor: null, publicacoes: [], link: "" };
  return [
    {
      ...base, id: uid(), criadoEm: new Date(Date.now() - 3600e3).toISOString(),
      autor: "Mariana Lopes", area: "Dados & IA", tipo: "evento", tipoLabel: "Evento", tipoEmoji: "🎉",
      titulo: "Time de Dados no Google Cloud Summit São Paulo",
      data: new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10), local: "São Paulo",
      descricao: "Fomos em 4 pessoas do time de dados no Google Cloud Summit. Assistimos palestras sobre IA generativa e BigQuery, e trocamos ideia com outras empresas que estão usando Gemini e Vertex AI no atendimento. Voltamos com várias ideias pra automatizar relatórios e queremos fazer um bate-papo aberto pra contar o que vimos.",
      destaques: "Palestras sobre IA generativa e BigQuery\nIdeias para automatizar relatórios\nBate-papo aberto para toda a empresa em breve",
      publico: "Toda a empresa", canaisSugeridos: ["gchat", "gmail"], canaisSelecionados: ["gchat", "gmail", "sites"],
      fotos: [f1, f2], capaId: f1.id,
    },
    {
      ...base, id: uid(), criadoEm: new Date(Date.now() - 26 * 3600e3).toISOString(),
      autor: "Carlos Mendes", area: "Comercial", tipo: "conquista", tipoLabel: "Conquista", tipoEmoji: "🏆",
      titulo: "Comercial bate a meta do trimestre",
      data: new Date(Date.now() - 5 * 864e5).toISOString().slice(0, 10), local: "",
      descricao: "O time comercial bateu a meta do terceiro trimestre uma semana antes do prazo. Foi um esforço conjunto com Pré-vendas e Marketing, principalmente nas campanhas de reativação de clientes. Queremos agradecer todo mundo que ajudou.",
      destaques: "Meta batida uma semana antes\nParceria com Pré-vendas e Marketing",
      publico: "Toda a empresa", canaisSugeridos: ["gchat"], canaisSelecionados: ["gchat", "tv"],
      fotos: [f3], capaId: f3.id,
    },
  ];
}

/* =========================================================
   Início
   ========================================================= */
$("#editor").dataset.empty = $("#editor").innerHTML;
initRail();
initForm();
initSettings();
saveSubs();
updateBadge();
route();
