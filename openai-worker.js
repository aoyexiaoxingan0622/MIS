const ALLOWED_ORIGIN = 'https://aoyexiaoxingan0622.github.io';
const MODEL = 'gpt-6.3-astra';

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin === ALLOWED_ORIGIN ? origin : 'null',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Vary': 'Origin'
  };
}

function json(data, status, origin) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders(origin), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
    if (origin !== ALLOWED_ORIGIN) return json({ error: 'Origin is not allowed.' }, 403, origin);
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405, origin);
    const authorization = request.headers.get('Authorization') || '';
    const apiKey = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
    if (!apiKey.startsWith('sk-')) return json({ error: 'Enter your OpenAI API key in the chatbot settings.' }, 401, origin);

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (env.CHAT_LIMITER) {
      const allowed = await env.CHAT_LIMITER.limit({ key: ip });
      if (!allowed.success) return json({ error: 'Too many questions. Please wait a minute and try again.' }, 429, origin);
    }

    if (Number(request.headers.get('Content-Length') || 0) > 40000) return json({ error: 'The request is too large.' }, 413, origin);
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Invalid JSON request.' }, 400, origin); }
    if (JSON.stringify(body).length > 40000) return json({ error: 'The request is too large.' }, 413, origin);
    if (typeof body.question !== 'string' || !body.question.trim() || body.question.length > 500) return json({ error: 'Enter a question of 500 characters or fewer.' }, 400, origin);

    const conversation = Array.isArray(body.conversation) ? body.conversation.slice(-12).filter(item => item && ['user', 'assistant'].includes(item.role) && typeof item.text === 'string').map(item => ({ role: item.role, content: item.text.slice(0, 3000) })) : [];
    const dataset = JSON.stringify(body.data || {}).slice(0, 24000);
    const instructions = `You are the AI assistant inside the MIS Sales System. Answer the user's question directly and clearly. Use only the supplied sales data for numerical claims; never invent numbers. The data is an aggregate computed from the current dashboard filters. Currency is Malaysian ringgit (MYR). Distinguish units, order lines, and distinct orders. Use prior chat turns to resolve follow-up questions. If the data cannot establish a cause, state that plainly. For personal facts, only use what the user explicitly shared in the supplied conversation.\n\nCURRENT SALES DATA (JSON):\n${dataset}`;
    conversation.push({ role: 'user', content: body.question.trim() });
    try {
      const upstream = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model: MODEL, instructions, input: conversation, max_output_tokens: 900, store: false })
      });
      const result = await upstream.json().catch(() => ({}));
      if (!upstream.ok) return json({ error: 'The AI service could not answer right now. Check your API key, model access, and API quota.' }, 502, origin);
      const answer = result.output?.flatMap(item => item.content || []).filter(item => item.type === 'output_text').map(item => item.text).join('').trim();
      if (!answer) return json({ error: 'The AI returned no answer. Please rephrase your question.' }, 502, origin);
      return json({ answer }, 200, origin);
    } catch {
      return json({ error: 'Could not connect to the OpenAI service.' }, 502, origin);
    }
  }
};
