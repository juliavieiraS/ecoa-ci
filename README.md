# Ecoa · Comunicação interna com IA (protótipo)

Protótipo acadêmico em HTML, CSS e JavaScript.

## Como rodar
Abra o `index.html` no navegador (Chrome ou Edge). Não precisa instalar nada.

Se o Gemini falhar (chave inválida, limite do plano gratuito, sem internet), o Ecoa gera os textos no modo demonstração e avisa o motivo.

## Fluxo
1. **Compartilhar** (colaborador): preenche o formulário com o que quer comunicar (tipo, título, relato, destaques, fotos) e sugere canais.
2. **Painel da Comunicação** (time de Comunicação Interna):
   - escolhe os canais (Google Chat, Gmail, Google Sites, Slack, TV corporativa, LinkedIn);
   - clica em **Gerar textos com IA**: uma versão por canal, cada uma no formato do canal;
   - edita os textos, com pré-visualização ao vivo e botões "Ajustar com IA" (mais curto, mais formal…);
   - edita as fotos: capa, ordem, rotação, legenda, remover ou adicionar;
   - clica em **Enviar para os canais** (o envio é simulado).

## IA
- **Modo demonstração** (padrão): textos gerados a partir de modelos prontos, funciona offline.
- **Gemini (gratuito)**: crie uma chave em https://aistudio.google.com/apikey, depois na engrenagem ⚙️ ative "Usar Gemini" e cole a chave. O modelo padrão é `gemini-3.8-flash` (plano gratuito) e pode ser trocado no mesmo lugar. As fotos também são enviadas para a IA considerar no texto.

> A chave fica salva no navegador e a chamada sai direto do front-end. Isso serve para o protótipo; em produção, a chamada deve passar por um backend.

Os dados ficam no `localStorage` do navegador. Para zerar, limpe os dados do site.
