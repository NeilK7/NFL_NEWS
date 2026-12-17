function getFireworksApiKey(): string {
  return (process.env.FIREWORKS_API_KEY || '').trim();
}

const FIREWORKS_MODELS = [
  'accounts/fireworks/models/deepseek-v3',
  'accounts/fireworks/models/llama-v3p3-70b-instruct',
  'accounts/fireworks/models/llama-v3p1-70b-instruct',
];

export async function callFireworksAI(
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
  options?: { temperature?: number; maxTokens?: number }
): Promise<string | null> {
  const apiKey = getFireworksApiKey();
  if (!apiKey) return null;

  // Enforce strict per-message length and token limits to prevent cost/prompt abuse
  const safeMessages = messages.slice(0, 6).map((m) => ({
    role: m.role,
    content: String(m.content || '').slice(0, 4000),
  }));
  const maxTokens = Math.min(Math.max(100, options?.maxTokens ?? 600), 1200);
  const temperature = Math.min(Math.max(0, options?.temperature ?? 0.3), 1);

  for (const model of FIREWORKS_MODELS) {
    try {
      const response = await fetch('https://api.fireworks.ai/inference/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: safeMessages,
          temperature,
          max_tokens: maxTokens,
        }),
        signal: AbortSignal.timeout(7000),
      });

      if (response.ok) {
        const data = await response.json();
        const text = data.choices?.[0]?.message?.content;
        if (typeof text === 'string' && text.trim()) return text;
      }
    } catch {
      // Fall back silently without leaking upstream keys or errors
    }
  }

  return null;
}
