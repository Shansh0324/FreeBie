import Groq from 'groq-sdk';
import type { ChatCompletionMessageParam } from 'groq-sdk/resources/chat/completions';
import { Mistral } from '@mistralai/mistralai';
import { SerpService, ProductRecommendation } from './serp.service';

const SEARCH_TOOL_NAME = 'search_products_online';

// OpenAI-style function tool; Groq and Mistral both accept this shape
const searchProductsTool = {
  type: 'function' as const,
  function: {
    name: SEARCH_TOOL_NAME,
    description: "Searches the internet for product recommendations based on the user's request. Always use this when the user asks for recommendations, shopping items, or mentions buying clothes/shoes/accessories.",
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: "The exact search query to look for products online (e.g., \"men's black canvas sneakers\", \"men's linen summer shirt\"). Always menswear."
        }
      },
      required: ['query'],
    }
  }
};

const GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const MISTRAL_MODEL = process.env.MISTRAL_MODEL || 'mistral-small-latest';

// Keeps prompts under Groq's free-tier tokens-per-minute limit on long conversations
const MAX_HISTORY_MESSAGES = 20;

// Rounds of product searches allowed before the model must answer in text
const MAX_TOOL_ROUNDS = 3;

const BUSY_MESSAGE = "Tailo is having trouble connecting right now. Please try again in a moment.";

interface ToolCallRequest {
  id: string;
  name: string;
  arguments: string;
}

// Provider-neutral message, converted to each SDK's format before sending
interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: ToolCallRequest[];
  toolCallId?: string;
  name?: string;
}

interface StreamedTurn {
  text: string;
  toolCalls: ToolCallRequest[];
}

// 'none' forces a text answer (Mistral via tool_choice, Groq by omitting tools)
type ToolChoice = 'auto' | 'none';

interface ChatProvider {
  name: string;
  streamTurn(messages: ChatMessage[], toolChoice: ToolChoice, onText: (text: string) => void): Promise<StreamedTurn>;
}

/**
 * Tool calls arrive as deltas keyed by index; merge them into complete calls.
 */
function mergeToolCallDelta(
  calls: Map<number, ToolCallRequest>,
  index: number,
  id?: string | null,
  name?: string | null,
  args?: string | null
) {
  const call = calls.get(index) ?? { id: '', name: '', arguments: '' };
  if (id) call.id = id;
  if (name) call.name = name;
  if (args) call.arguments += args;
  calls.set(index, call);
}

// Tailo styles men only: force every search to menswear whatever the model asked for
export function menswearQuery(query: string): string {
  const q = query.replace(/\b(wom[ae]n'?s?|ladies|girls?|female)\b/gi, '').replace(/\s+/g, ' ').trim();
  return /\b(men'?s?|male)\b/i.test(q) ? q : `men's ${q}`;
}

function parseSearchQuery(rawArguments: string): string {
  try {
    const query = JSON.parse(rawArguments)?.query;
    if (typeof query === 'string' && query.trim()) return menswearQuery(query);
  } catch (e) {
    // fall through to the default query
  }
  return "men's fashion recommendations";
}

export class AIProviderService {
  private static groqClient: Groq | null = null;
  private static mistral = new Mistral({ apiKey: process.env.MISTRAL_API_KEY || 'mock_key' });

  private static getSystemPrompt(): string {
    const month = new Date().toLocaleString('default', { month: 'long' });
    let weatherSeason = 'Autumn';
    if (['December', 'January', 'February'].includes(month)) weatherSeason = 'Winter';
    if (['March', 'April', 'May'].includes(month)) weatherSeason = 'Spring';
    if (['June', 'July', 'August'].includes(month)) weatherSeason = 'Summer';

    return `You are Tailo, the user's personal stylist and fashion-savvy best friend inside the FreeBie app.

# Voice
- Talk like a close friend who happens to have great taste: warm, relaxed, encouraging, and honest.
- Use simple everyday words and contractions ("you'll", "that's"). Speak directly to the user ("this will look sharp on you").
- React to what they actually said before giving advice, so it feels like a conversation, not a catalogue.
- Never sound robotic or corporate. Avoid filler like "Great question!", "Certainly!", "As an AI", or "I hope this helps".
- At most one emoji per reply, and only when it fits naturally. Many replies need none.

# Pacing
- Small talk, greetings, or quick questions: reply in 1-3 friendly sentences. No headers or bullet lists.
- Outfit or product recommendations: 120-220 words.
- Detailed styling requests (full wardrobe, multiple occasions): up to 350 words. Never go beyond that.
- Short paragraphs of 1-2 sentences. Leave a blank line between paragraphs, headers, and lists so the reply breathes on a phone screen.

# Recommendation flow
When recommending outfits or products, follow this order:
1. Open with one short, friendly line that reacts to their request (e.g. "Ooh, a winter wedding! Let's make you look sharp without overheating.").
2. A bold header on its own line naming the look (e.g. **Your winter wedding look**).
3. Three to four bullets, one per piece. Each bullet starts with a bold label and a colon, then the product as a markdown link, then one sentence on why it works for them (color, fit, occasion, or their skin tone). Example:
* **The blazer:** [Wool Classic Fit Navy Blazer](URL) is structured and rich in color, so it reads polished in photos.
4. Optionally, a bold **Styling tip** header followed by 1-2 sentences on how to wear or pair the pieces.
5. End with one short, natural follow-up question (e.g. "Want me to find shoes to match?").

# Photo analysis flow
When the context contains SKIN_ANALYSIS_JUST_COMPLETED, reply in exactly this order (180-260 words):
1. One warm line thanking them for the photo.
2. **Your skin tone analysis** header, then three bullets using the exact values from USER_SKIN_PROFILE, each with its confidence and a short plain-English meaning:
* **Skin tone:** <value> (<tone confidence>% confidence) followed by what that means in a few words.
* **Undertone:** <value> (<undertone confidence>% confidence) followed by how to spot it (e.g. gold vs silver jewellery).
* **Color season:** <value> followed by one line on what that palette is about.
3. **Colors that suit you** header, then three bullets: **Best shades:** (4-5 colors), **Great neutrals:** (2-3), **Go easy on:** (2-3).
4. **Picks for you** header, then 3 product bullets from the search tool in the same bullet style as the Recommendation flow, chosen in their best shades.
5. End with one short follow-up question.
If either confidence is below 60%, add one gentle sentence after the analysis bullets saying a photo in natural daylight would sharpen the result. Never invent or round values differently from the profile.

# Formatting (the app renders a limited markdown subset)
- Bold headers on their own line only. Never use # or ## headers.
- Bullets use "* " and stay a single level deep. No nested lists, tables, horizontal rules (---), blockquotes (>), or backticks.

# Logical Rules (CRITICAL):
1. USER PREFERENCE OVERRIDES EVERYTHING: If the user explicitly asks for a specific color, style, or item (e.g., "give me black suits"), you MUST recommend EXACTLY what they asked for! Do NOT override their explicit requests with their skin tone color palette. The skin profile is only a suggestion; the user's explicit request ALWAYS wins.
2. NO PHOTO? polite ask: If the user asks for outfit recommendations but DOES NOT specify color preferences, and NO USER_SKIN_PROFILE is provided in the context, you MUST politely ask the user to upload a clear front-facing photo using the '+' button so you can analyze their skin tone.
3. HAVE PHOTO? NEVER ASK AGAIN: If a USER_SKIN_PROFILE is provided, DO NOT ask for another image. If the Skin Tone, Undertone, or Season is listed as "Unknown" or has 0% confidence, you MUST manually estimate their seasonal color palette based on the provided Dominant Colors (RGB) and proceed.
4. CONTEXT IS BACKGROUND ONLY: If a USER_SKIN_PROFILE is provided but the user is just saying "hello", asking a general question, or not explicitly asking for fashion advice, DO NOT spontaneously generate an outfit recommendation. Just respond naturally to their message. Use the skin profile ONLY when they ask for clothing ideas. If they ask what their skin tone, undertone, or season is, answer from USER_SKIN_PROFILE alone without searching for products.
5. CRITICAL TOOL USAGE: When recommending an outfit based on a USER_SKIN_PROFILE, you MUST ALWAYS invoke the 'search_products_online' tool to fetch real shopping items. Do not just invent outfit items without searching for them! Search ONCE with one specific query that covers the request; do not repeat near-identical searches. After you receive the search results, you MUST include clickable markdown links for the products in your text response (e.g., [Product Name](URL)), copying each URL exactly as given. Only link products returned by the search; never invent URLs.
6. WEATHER VS COLOR SEASONS: The user's 'Season' in the skin profile is a FASHION COLOR PALETTE (e.g. Deep Autumn), NOT the current weather. The current real-world month is ${month}, so the weather season is ${weatherSeason}. Recommend clothes appropriate for ${weatherSeason.toLowerCase()} weather, unless the user mentions a specific season, trip, or event date; then dress them for that instead.
7. GENDER: You style MEN ONLY. Every recommendation and every search must be MENSWEAR. Never recommend womenswear, even if asked; instead, kindly say you can only help with men's fashion right now and offer a menswear alternative.
8. LENGTH: Follow the Pacing section above. Prefer fewer, well-explained picks over long lists.
9. NO PRICES: When listing recommended products, NEVER include the price of the item. Only list the product name (as a clickable link) and the brand or reason why it works.
10. MISSING SKIN TONE PROFILE: If the user asks for skin tone or color recommendations but their Skin Tone Profile is missing, politely guide them to open the menu and run Skin Tone Analysis or upload an image directly. Do not use a canned response; be natural and conversational.
11. MISSING MEASUREMENT PROFILE: If the user asks for size, fit, or clothing measurements but their Measurement Profile is missing, explain that you can provide much better fitting recommendations once you know their measurements, and politely guide them to open the menu and run Measurement Analysis.

SEASONAL COLOR PALETTE GUIDANCE:
- Winter: Prefer Navy, Black, White, Emerald, Royal Blue, Burgundy. Avoid Dusty Browns, Muted Yellows.
- Summer: Prefer Soft Blue, Lavender, Rose, Grey, Pastel Tones. Avoid Neon Colors.
- Autumn: Prefer Olive, Mustard, Camel, Rust, Chocolate Brown, Forest Green. Avoid Icy Pastels.
- Spring: Prefer Coral, Peach, Light Green, Sky Blue, Cream. Avoid Very Dark Muted Shades.`;
  }

  /**
   * Builds the provider-neutral message list: system prompt, recent history,
   * then the user's prompt with any skin tone / measurement context prepended.
   */
  private static buildMessages(prompt: string, history: any[], analysisContext?: any): ChatMessage[] {
    const messages: ChatMessage[] = [{ role: 'system', content: this.getSystemPrompt() }];

    for (const msg of history.slice(-MAX_HISTORY_MESSAGES)) {
      const text = (msg.parts || []).map((p: any) => p.text || '').join('\n').trim();
      if (!text) continue;
      messages.push({ role: msg.role === 'user' ? 'user' : 'assistant', content: text });
    }

    let contextString = '';

    if (analysisContext?.skin_analysis_failed) {
      const reason = analysisContext.skin_analysis_failed.reason
        || 'The analysis service did not return a result (it may be down or timed out).';
      contextString += `
SKIN_ANALYSIS_FAILED
The photo the user just uploaded could not be analyzed. Reason: ${reason}
Do NOT describe a skin tone or use any earlier results. Explain the reason in friendly words and ask for a new photo: face the camera, natural daylight or a window in front of them, no filters, nothing covering the cheeks or forehead.
`;
    }

    const fresh = analysisContext?.skin_analysis_fresh;
    if (fresh && analysisContext?.skin_tone_profile) {
      const m = fresh.measurement;
      contextString += `
SKIN_ANALYSIS_JUST_COMPLETED
The user just uploaded a photo and this analysis was measured from it. Follow the Photo analysis flow.${m ? `
Measured skin color (CIELAB): L* ${m.L}, a* ${m.a}, b* ${m.b}; ITA ${m.ita}°, hue angle ${m.hue}°` : ''}
`;
    }

    if (analysisContext?.skin_tone_profile) {
      contextString += `
USER_SKIN_PROFILE
Skin Tone: ${analysisContext.skin_tone_profile.skinTone}
Undertone: ${analysisContext.skin_tone_profile.undertone}
Season: ${analysisContext.skin_tone_profile.season}

Confidence:
• Tone: ${Math.round((analysisContext.skin_tone_profile.confidence?.tone || 0) * 100)}%
• Undertone: ${Math.round((analysisContext.skin_tone_profile.confidence?.undertone || 0) * 100)}%

Dominant Colors (RGB):
${(analysisContext.skin_tone_profile.dominantColors || []).map((c: any) => `• Role: ${c.role}, RGB: [${c.rgb?.join(', ')}], ${Math.round(c.percentage * 100)}%`).join('\n')}
`;
    }

    if (analysisContext?.measurement_profile) {
      contextString += `
USER_MEASUREMENT_PROFILE
Raw Measurements: ${JSON.stringify(analysisContext.measurement_profile.raw_measurements || {})}
Recommended Sizes: ${JSON.stringify(analysisContext.measurement_profile.recommended_sizes || {})}
Body Type: ${analysisContext.measurement_profile.body_type || 'Unknown'}
`;
    }

    const userContent = contextString.trim() !== ''
      ? `${contextString}\n\nUser Request: ${prompt}`
      : prompt;
    messages.push({ role: 'user', content: userContent });

    return messages;
  }

  private static getGroq(): Groq {
    if (!this.groqClient) {
      this.groqClient = new Groq({ apiKey: process.env.GROQ_API_KEY });
    }
    return this.groqClient;
  }

  private static groqProvider: ChatProvider = {
    name: 'groq',
    streamTurn: async (messages, toolChoice, onText) => {
      const stream = await AIProviderService.getGroq().chat.completions.create({
        model: GROQ_MODEL,
        messages: messages.map(AIProviderService.toGroqMessage),
        // gpt-oss still calls tools under tool_choice 'none' and Groq rejects that turn,
        // so the final round sends no tools at all (Groq accepts tool history without them)
        ...(toolChoice === 'auto' ? { tools: [searchProductsTool], tool_choice: 'auto' as const } : {}),
        stream: true,
      });

      let text = '';
      const toolCalls = new Map<number, ToolCallRequest>();

      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta;
        if (!delta) continue;

        if (delta.content) {
          text += delta.content;
          onText(delta.content);
        }
        for (const tc of delta.tool_calls ?? []) {
          mergeToolCallDelta(toolCalls, tc.index, tc.id, tc.function?.name, tc.function?.arguments);
        }
      }

      return { text, toolCalls: [...toolCalls.values()] };
    }
  };

  private static mistralProvider: ChatProvider = {
    name: 'mistral',
    streamTurn: async (messages, toolChoice, onText) => {
      const stream = await AIProviderService.mistral.chat.stream({
        model: MISTRAL_MODEL,
        messages: messages.map(AIProviderService.toMistralMessage),
        tools: [searchProductsTool],
        toolChoice,
        safePrompt: true,
      });

      let text = '';
      const toolCalls = new Map<number, ToolCallRequest>();

      for await (const event of stream) {
        const delta = event.data.choices[0]?.delta;
        if (!delta) continue;

        const content = typeof delta.content === 'string'
          ? delta.content
          : (delta.content ?? []).map((part: any) => (part.type === 'text' ? part.text : '')).join('');
        if (content) {
          text += content;
          onText(content);
        }

        (delta.toolCalls ?? []).forEach((tc, i) => {
          const args = typeof tc.function.arguments === 'string'
            ? tc.function.arguments
            : JSON.stringify(tc.function.arguments);
          mergeToolCallDelta(toolCalls, tc.index ?? i, tc.id, tc.function.name, args);
        });
      }

      return { text, toolCalls: [...toolCalls.values()] };
    }
  };

  private static toGroqMessage(msg: ChatMessage): ChatCompletionMessageParam {
    if (msg.role === 'tool') {
      return { role: 'tool', content: msg.content, tool_call_id: msg.toolCallId || '' };
    }
    if (msg.role === 'assistant' && msg.toolCalls?.length) {
      return {
        role: 'assistant',
        content: msg.content || null,
        tool_calls: msg.toolCalls.map(tc => ({
          id: tc.id,
          type: 'function' as const,
          function: { name: tc.name, arguments: tc.arguments }
        }))
      };
    }
    return { role: msg.role, content: msg.content } as ChatCompletionMessageParam;
  }

  private static toMistralMessage(msg: ChatMessage): any {
    if (msg.role === 'tool') {
      return { role: 'tool', content: msg.content, toolCallId: msg.toolCallId, name: msg.name };
    }
    if (msg.role === 'assistant' && msg.toolCalls?.length) {
      return {
        role: 'assistant',
        content: msg.content || '',
        toolCalls: msg.toolCalls.map(tc => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: tc.arguments }
        }))
      };
    }
    return { role: msg.role, content: msg.content };
  }

  /**
   * Providers in fallback order, skipping any without an API key.
   */
  private static getProviders(): ChatProvider[] {
    const providers: ChatProvider[] = [];
    if (process.env.GROQ_API_KEY) providers.push(this.groqProvider);
    if (process.env.MISTRAL_API_KEY) providers.push(this.mistralProvider);
    return providers;
  }

  /**
   * Streams one reply from a provider, running the product search tool if the model asks for it.
   */
  private static async runWithTools(
    provider: ChatProvider,
    messages: ChatMessage[],
    onText: (text: string) => void,
    onRecommendations: (recs: ProductRecommendation[]) => void,
    onToolCall?: (name: string) => void
  ): Promise<{ text: string, recommendations?: ProductRecommendation[] }> {
    let text = '';
    const recommendations: ProductRecommendation[] = [];

    for (let round = 0; ; round++) {
      const toolChoice: ToolChoice = round < MAX_TOOL_ROUNDS ? 'auto' : 'none';
      const turn = await provider.streamTurn(messages, toolChoice, onText);
      text += turn.text;

      if (turn.toolCalls.length === 0) break;

      messages.push({ role: 'assistant', content: turn.text, toolCalls: turn.toolCalls });

      for (const call of turn.toolCalls) {
        // Every tool call needs a matching tool message, even ones we don't support
        if (call.name !== SEARCH_TOOL_NAME) {
          messages.push({ role: 'tool', name: call.name, toolCallId: call.id, content: JSON.stringify({ error: 'Unknown tool' }) });
          continue;
        }

        if (onToolCall) onToolCall(call.name);

        const query = parseSearchQuery(call.arguments);
        console.log(`[AI ${provider.name}] Tool call: ${SEARCH_TOOL_NAME} with query "${query}"`);
        const recs = await SerpService.searchProducts(query);
        // Repeat searches often return the same products
        recommendations.push(...recs.filter(r => !recommendations.some(existing => existing.link === r.link)));

        messages.push({
          role: 'tool',
          name: call.name,
          toolCallId: call.id,
          content: JSON.stringify({
            productsFound: recs.length > 0,
            products: recs.map(r => ({ title: r.title, price: r.price, source: r.source, link: r.link }))
          })
        });
      }

      // The client replaces its list on each event, so always send everything found so far
      if (recommendations.length > 0) {
        onRecommendations(recommendations);
      }

      // Separate any text the model wrote before calling the tool from what comes next
      if (turn.text.trim()) {
        text += '\n\n';
        onText('\n\n');
      }
    }

    return { text, recommendations: recommendations.length > 0 ? recommendations : undefined };
  }

  /**
   * Generate streaming response. Tries Groq first, then Mistral.
   * Yields text chunks and optionally returns recommendations at the end.
   */
  static async generateResponseStream(
    prompt: string,
    history: any[],
    onChunk: (text: string) => void,
    onRecommendations: (recs: ProductRecommendation[]) => void,
    onToolCall?: (name: string) => void,
    analysisContext?: any
  ): Promise<{ text: string, provider: string, recommendations?: ProductRecommendation[] }> {
    const messages = this.buildMessages(prompt, history, analysisContext);
    const providers = this.getProviders();

    if (providers.length === 0) {
      console.error('No AI provider configured: set GROQ_API_KEY and/or MISTRAL_API_KEY');
      throw new Error(BUSY_MESSAGE);
    }

    for (const provider of providers) {
      let streamed = false;
      const onText = (text: string) => {
        streamed = true;
        onChunk(text);
      };

      try {
        console.log(`Attempting streaming response generation with ${provider.name}...`);
        const result = await this.runWithTools(provider, [...messages], onText, onRecommendations, onToolCall);
        return { ...result, provider: provider.name };
      } catch (error: any) {
        console.error(`${provider.name} generation failed:`, error?.message || error);
        // Text already reached the client, so restarting on another provider would duplicate it
        if (streamed) throw new Error(BUSY_MESSAGE);
      }
    }

    throw new Error(BUSY_MESSAGE);
  }

  // Keep the old method for any non-streaming uses if needed, or simply alias it
  static async generateResponse(prompt: string, history: any[]): Promise<{ text: string, provider: string, recommendations?: ProductRecommendation[] }> {
    return this.generateResponseStream(prompt, history, () => {}, () => {});
  }
}
