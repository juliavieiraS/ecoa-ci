/* =========================================================
   Ecoa · camada de IA
   - Modo "gemini": chama a API do Google Gemini (REST, plano
     gratuito do Google AI Studio) direto do navegador.
   - Modo "demo": gera textos a partir de modelos prontos,
     para o protótipo funcionar sem chave e sem internet.
   ========================================================= */
const AI = (() => {
  const DEFAULT_MODEL = "gemini-3.8-flash";
  const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

  /* ---------- Prompt ---------- */
  const SYSTEM = `Você é redator(a) do time de Comunicação Interna de uma empresa brasileira que usa Google Workspace.
Colaboradores enviam relatos informais (eventos, conquistas, projetos, avisos, boas-vindas, aprendizados) e você os transforma em rascunhos de comunicados para cada canal pedido.

Diretrizes gerais:
- Português do Brasil, tom humano, positivo e inclusivo, sem exageros nem clichês corporativos.
- Use somente fatos presentes no relato e nas fotos. Não invente números, nomes, datas ou citações. Se faltar informação importante, deixe um marcador como [confirmar: ...] para a Comunicação completar.
- Dê crédito a quem participou e explique por que aquilo importa para a empresa.
- Se houver fotos, você pode mencionar o que elas mostram de forma breve.

Formato por canal:
- gchat (Google Chat, espaço geral): 60–120 palavras, *negrito* com asteriscos simples, 1–3 emojis, bullets com "•", termina com convite à interação.
- gmail (e-mail para toda a empresa): "assunto" curto e atrativo (até 70 caracteres) e "corpo" com saudação, 2–4 parágrafos curtos, destaques em lista com "-", link se houver e assinatura "Time de Comunicação Interna".
- sites (matéria na intranet Google Sites): texto mais completo em Markdown simples: "# título", linha de créditos em itálico, seções "##", 250–400 palavras.
- slack (canal #geral): 50–100 palavras, *negrito* com asteriscos, emojis com moderação, bullets com "•".
- tv (TV corporativa / mural digital): uma única frase de chamada com até 90 caracteres.
- linkedin (post externo da empresa): 80–150 palavras, sem informações internas ou sensíveis, 3–5 hashtags no final.

Responda sempre só com o JSON pedido, sem texto antes ou depois.`;

  function describeSubmission(s) {
    return [
      `Tipo: ${s.tipoLabel}`,
      `Título sugerido: ${s.titulo}`,
      `Enviado por: ${s.autor} (${s.area})`,
      s.data ? `Data: ${s.data}` : null,
      s.local ? `Local: ${s.local}` : null,
      `Público: ${s.publico}`,
      s.link ? `Link: ${s.link}` : null,
      `Relato do colaborador:\n${s.descricao}`,
      s.destaques ? `Destaques informados:\n${s.destaques}` : null,
      s.fotos?.length ? `Fotos anexadas: ${s.fotos.length} (as primeiras seguem nesta mensagem).` : null,
    ].filter(Boolean).join("\n");
  }

  function imageParts(fotos, max = 4) {
    return (fotos || []).slice(0, max).map((f) => {
      const [, mimeType, data] = f.src.match(/^data:(image\/[a-z+]+);base64,(.+)$/) || [];
      if (!data || mimeType === "image/svg+xml") return null;
      return { inlineData: { mimeType, data } };
    }).filter(Boolean);
  }

  // Esquema no formato OpenAPI aceito pelo Gemini (responseSchema)
  const draftSchema = (ch) => ch === "gmail"
    ? { type: "OBJECT", properties: { assunto: { type: "STRING" }, corpo: { type: "STRING" } }, required: ["assunto", "corpo"] }
    : { type: "OBJECT", properties: { texto: { type: "STRING" } }, required: ["texto"] };

  function buildSchema(channels) {
    return {
      type: "OBJECT",
      properties: Object.fromEntries(channels.map((c) => [c, draftSchema(c)])),
      required: channels,
    };
  }

  function parseJson(text) {
    const clean = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
    try { return JSON.parse(clean); }
    catch { throw new Error("A IA respondeu em um formato inesperado. Tente gerar novamente."); }
  }

  async function callGemini(settings, { parts, schema }) {
    const model = (settings.model || DEFAULT_MODEL).trim();
    let res;
    try {
      res = await fetch(`${API_BASE}/${encodeURIComponent(model)}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": settings.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM }] },
          contents: [{ role: "user", parts }],
          generationConfig: {
            temperature: 0.7,
            responseMimeType: "application/json",
            responseSchema: schema,
          },
        }),
      });
    } catch {
      throw new Error("Não foi possível conectar à API do Gemini. Verifique a internet.");
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || res.statusText;
      if (res.status === 400 && /API key/i.test(msg)) throw new Error("Chave do Gemini inválida. Confira nas configurações.");
      if (res.status === 403) throw new Error("Essa chave não tem permissão para usar a API do Gemini.");
      if (res.status === 404) throw new Error(`Modelo "${model}" não encontrado. Ajuste o nome do modelo nas configurações.`);
      if (res.status === 429) throw new Error("Limite do plano gratuito atingido. Aguarde um minuto e tente de novo.");
      throw new Error(`Erro do Gemini (${res.status}): ${msg}`);
    }

    if (data.promptFeedback?.blockReason) {
      throw new Error("O Gemini bloqueou este conteúdo. Revise o relato e tente novamente.");
    }
    const cand = data.candidates?.[0];
    if (!cand || cand.finishReason === "SAFETY") {
      throw new Error("O Gemini não gerou resposta para este conteúdo. Tente novamente.");
    }
    const text = (cand.content?.parts || []).map((p) => p.text || "").join("");
    if (cand.finishReason === "MAX_TOKENS") throw new Error("A resposta da IA ficou incompleta. Tente gerar menos canais por vez.");
    return parseJson(text);
  }

  /* ---------- Modo Gemini ---------- */
  function generateWithGemini(settings, submission, channels) {
    return callGemini(settings, {
      schema: buildSchema(channels),
      parts: [
        ...imageParts(submission.fotos),
        { text: `${describeSubmission(submission)}\n\nGere um rascunho para cada um destes canais: ${channels.join(", ")}.` },
      ],
    });
  }

  function refineWithGemini(settings, submission, channel, current, instruction) {
    const atual = channel === "gmail" ? `Assunto: ${current.assunto}\n\n${current.corpo}` : current.texto;
    return callGemini(settings, {
      schema: draftSchema(channel),
      parts: [{
        text: `Contexto do relato original:\n${describeSubmission(submission)}\n\nRascunho atual para o canal "${channel}":\n${atual}\n\nReescreva o rascunho seguindo esta instrução: ${instruction}. Mantenha o formato do canal.`,
      }],
    });
  }

  /* ---------- Modo demonstração ---------- */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const firstSentences = (txt, n) => (txt.match(/[^.!?]+[.!?]+/g) || [txt]).slice(0, n).map((x) => x.trim()).join(" ");
  const bullets = (s, mark) => (s.destaques || "").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => `${mark} ${l}`).join("\n");
  const fmtDate = (d) => d ? new Date(d + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "long" }) : "";

  function demoDraft(s, ch) {
    const e = s.tipoEmoji;
    const resumo = firstSentences(s.descricao, 2);
    const quando = [fmtDate(s.data), s.local].filter(Boolean).join(" · ");
    const bl = (m) => bullets(s, m);
    const credito = `Compartilhado por ${s.autor} (${s.area}).`;
    switch (ch) {
      case "gchat":
        return { texto: `${e} *${s.titulo}*\n\n${resumo}${bl("•") ? `\n\n${bl("•")}` : ""}\n\n${s.fotos?.length ? "📸 Confira as fotos!\n" : ""}👏 Deixe sua reação ou comente abaixo. ${credito}` };
      case "slack":
        return { texto: `${e} *${s.titulo}*\n${resumo}${bl("•") ? `\n${bl("•")}` : ""}${s.link ? `\n🔗 ${s.link}` : ""}\n_${credito}_` };
      case "gmail":
        return {
          assunto: `${e} ${s.titulo}`.slice(0, 70),
          corpo: `Olá, pessoal!\n\n${s.descricao.trim()}${bl("-") ? `\n\nDestaques:\n${bl("-")}` : ""}${quando ? `\n\nQuando/onde: ${quando}` : ""}${s.link ? `\n\nSaiba mais: ${s.link}` : ""}\n\nAgradecemos a ${s.autor} e ao time de ${s.area} por compartilhar essa história.\n\nUm abraço,\nTime de Comunicação Interna`,
        };
      case "sites":
        return { texto: `# ${s.titulo}\n\n_${[quando, `por ${s.autor}, ${s.area}`].filter(Boolean).join(" · ")}_\n\n${s.descricao.trim()}${bl("-") ? `\n\n## Destaques\n${bl("-")}` : ""}\n\n## Por que isso importa\n[confirmar: explique o impacto para a empresa ou para outras áreas]${s.link ? `\n\n## Saiba mais\n${s.link}` : ""}` };
      case "tv":
        return { texto: `${e} ${s.titulo}`.slice(0, 90) };
      case "linkedin":
        return { texto: `${e} ${s.titulo}\n\n${resumo}\n\nOrgulho do time de ${s.area}! 💜\n\n#VidaNaEmpresa #Cultura #Time${s.area.replace(/\W/g, "")} #Pessoas` };
      default:
        return { texto: resumo };
    }
  }

  function demoRefine(channel, current, instruction) {
    const tweak = (t) => {
      if (/curt/i.test(instruction)) return firstSentences(t, 2);
      if (/formal/i.test(instruction)) return t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]️?/gu, "").replace(/ {2,}/g, " ").replace(/^ +/gm, "").replace(/pessoal/gi, "colaboradores");
      if (/descontra/i.test(instruction)) return `🙌 ${t}\n\nBora celebrar junto! 🎉`;
      return t;
    };
    return channel === "gmail" ? { assunto: current.assunto, corpo: tweak(current.corpo) } : { texto: tweak(current.texto) };
  }

  /* ---------- API pública ---------- */
  const isLive = (settings) => !!(settings.useAI && settings.apiKey);

  return {
    DEFAULT_MODEL,
    isLive,
    modelName: (settings) => (settings.model || DEFAULT_MODEL).trim(),
    // Se o Gemini falhar (chave inválida, limite, sem internet…), cai no modo demonstração
    // e devolve o motivo em `error` para a interface avisar.
    async generate(settings, submission, channels) {
      let error = null;
      if (isLive(settings)) {
        try {
          return { source: "gemini", drafts: await generateWithGemini(settings, submission, channels) };
        } catch (err) {
          error = err.message;
        }
      }
      await sleep(error ? 300 : 1200);
      return { source: "demo", error, drafts: Object.fromEntries(channels.map((c) => [c, demoDraft(submission, c)])) };
    },
    async refine(settings, submission, channel, current, instruction) {
      let error = null;
      if (isLive(settings)) {
        try {
          return { source: "gemini", draft: await refineWithGemini(settings, submission, channel, current, instruction) };
        } catch (err) {
          error = err.message;
        }
      }
      await sleep(error ? 200 : 600);
      return { source: "demo", error, draft: demoRefine(channel, current, instruction) };
    },
  };
})();
