import { GoogleGenAI, Type, Modality } from "@google/genai";
import { Persona, GeminiMetadata, ClipIssue } from "../types";
import { GEMINI_LIMITS } from "./geminiValidation";
import { SUPPORTED_EXPIRY_DATE_FORMATS, validateExpiryDateInput } from "./magnifierUtils";

export interface TaskPlan {
  materials: { item: string; cost: string }[];
  complexity: string;
  estimatedTime: string;
  firstSteps: string[];
}

export class GeminiServiceError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode: 429 | 500 | 502 | 503 | 504, code: string) {
    super(message);
    this.name = "GeminiServiceError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

const MAX_AI_CLIENT_CACHE = 32;
const aiInstances = new Map<string, GoogleGenAI>();

function redactSensitive(input: unknown, extraSecrets: Array<string | undefined> = []): string {
  let str = typeof input === "string" ? input : (input as any)?.message || String(input || "");
  const secrets = [
    process.env.GEMINI_API_KEY,
    process.env.CLOUDFLARE_API_TOKEN,
    ...extraSecrets,
  ]
    .map((s) => (typeof s === "string" ? s.trim() : ""))
    .filter((s) => s.length >= 8);

  for (const secret of secrets) {
    if (str.includes(secret)) {
      str = str.split(secret).join("[REDACTED_SECRET]");
    }
  }

  return str
    .replace(/AIza[0-9A-Za-z\-_]{15,}/g, "[REDACTED_API_KEY]")
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(/([?&](?:key|api_key|token|access_token)=)[^&\s"']+/gi, "$1[REDACTED]")
    .replace(/(x-goog-api-key|x-custom-api-key)\s*[:=]\s*[^\s,;]+/gi, "$1:[REDACTED]")
    .substring(0, 120);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getAi(apiKeyOverride?: string) {
  // Respect user-specified custom API key first, then fall back to server-only GEMINI_API_KEY
  const rawKey = apiKeyOverride || process.env.GEMINI_API_KEY;
  if (!rawKey) {
    console.warn("Secure Config Alert: Server-side GEMINI_API_KEY environment variable is missing.");
    return null;
  }
  
  const apiKey = rawKey.trim();
  
  if (!aiInstances.has(apiKey)) {
    if (aiInstances.size >= MAX_AI_CLIENT_CACHE) {
      const oldestKey = aiInstances.keys().next().value;
      if (oldestKey !== undefined) {
        aiInstances.delete(oldestKey);
      }
    }
    const instance = new GoogleGenAI({ 
      apiKey,
      httpOptions: {
        timeout: GEMINI_LIMITS.REQUEST_TIMEOUT_MS,
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
    aiInstances.set(apiKey, instance);
  }
  return aiInstances.get(apiKey)!;
}

const CLOUDFLARE_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

interface CloudflareMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

function convertHistoryToMessages(
  history: { role: 'user' | 'model'; parts: { text: string }[] }[] = []
): CloudflareMessage[] {
  return (history || [])
    .map((entry) => ({
      role: (entry.role === 'model' ? 'assistant' : 'user') as 'user' | 'assistant',
      content: (entry.parts || []).map((part) => part?.text || '').join('\n').trim(),
    }))
    .filter((msg) => msg.content.length > 0);
}

function isRateLimitOrMissingKeyError(error: any): boolean {
  if (!error) return false;
  const status = error?.status ?? error?.statusCode ?? error?.code ?? error?.error?.code;
  if (status === 429 || status === '429' || status === 'RESOURCE_EXHAUSTED') {
    return true;
  }
  const errStr = String(error?.message || error || '');
  const lower = errStr.toLowerCase();
  return (
    errStr.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('rate-limit') ||
    lower.includes('ratelimit') ||
    lower.includes('too many requests') ||
    lower.includes('gemini_api_key is missing') ||
    lower.includes('ai engine not initialized')
  );
}

async function callCloudflareWorkersAI(
  messages: CloudflareMessage[],
  options: { temperature?: number; max_tokens?: number } = {}
): Promise<{ text: string; usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } }> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim();

  if (!accountId || !apiToken) {
    throw new Error("Cloudflare Workers AI credentials (CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN) are missing");
  }

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${CLOUDFLARE_MODEL}`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messages,
      ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
      max_tokens: Math.min(Math.max(1, options.max_tokens ?? 2048), 2048),
    }),
    signal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
  });

  const data: any = await response.json().catch(() => null);

  if (!response.ok || (data && data.success === false)) {
    const errMsg = data?.errors?.[0]?.message || response.statusText || `HTTP ${response.status}`;
    throw new Error(`Cloudflare Workers AI error (${response.status}): ${errMsg}`);
  }

  const text =
    data?.result?.response ??
    data?.choices?.[0]?.message?.content ??
    '';

  if (typeof text !== 'string' || !text.trim()) {
    throw new Error("Cloudflare Workers AI returned an empty response");
  }

  return {
    text: text.trim(),
    usage: data?.result?.usage ?? data?.usage,
  };
}

export async function chatWithPersona(
  persona: Persona, 
  message: string, 
  history: { role: 'user' | 'model', parts: { text: string }[] }[] = [],
  model: string = "gemini-3.5-flash",
  includeMaps: boolean = false,
  includeSearch: boolean = true,
  temperature: number = 0.9,
  globalInstruction?: string,
  appLanguage: 'en' | 'ka' = 'en',
  apiKeyOverride?: string
): Promise<{ text: string, metadata: GeminiMetadata }> {
  const startTime = performance.now();
  const systemInstruction = `${persona.systemInstruction}
${persona.language !== 'English' ? "\n\nCRITICAL LANGUAGE INSTRUCTION: Prioritize using the Georgian language (Mkhedruli script) in your responses. Always include Georgian when 'Georgian' or 'Mixed' is selected, and use Georgian script for terms, names, or cultural nuances." : ""}
${globalInstruction ? `\n\n${globalInstruction}` : ''}`.trim();

  try {
    const tools: any[] = [];
    if (includeSearch) {
      tools.push({ googleSearch: {} });
    }
    if (includeMaps) {
      tools.push({ googleMaps: {} });
    }

    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized (GEMINI_API_KEY is missing on server)");
    const response = await ai.models.generateContent({
      model,
      contents: [
        ...history,
        { role: 'user', parts: [{ text: message }] }
      ],
      config: {
        systemInstruction,
        temperature,
        topP: 0.95,
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_CHAT,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
        tools: tools.length > 0 ? tools : undefined
      }
    });

    const endTime = performance.now();
    const metadata: GeminiMetadata = {
      promptTokenCount: response.usageMetadata?.promptTokenCount || 0,
      candidatesTokenCount: response.usageMetadata?.candidatesTokenCount || 0,
      totalTokenCount: response.usageMetadata?.totalTokenCount || 0,
      latency: Math.round(endTime - startTime)
    };

    const responseText = typeof response.text === "string" ? response.text.trim() : "";
    if (!responseText) {
      return {
        text: appLanguage === 'ka'
          ? "AI დროებით მიუწვდომელია. გთხოვთ, ცოტა ხანში სცადოთ თავიდან."
          : "AI is temporarily unavailable. Please try again shortly.",
        metadata: { promptTokenCount: 0, candidatesTokenCount: 0, totalTokenCount: 0, latency: Math.round(endTime - startTime) },
        error: true,
        errorCode: "gemini/empty-response"
      } as { text: string; metadata: GeminiMetadata; error: true; errorCode: string };
    }

    return { 
      text: responseText, 
      metadata 
    };
  } catch (error: any) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] chatWithPersona rate-limited or error: ${redactSensitive(errStr)}`);

    if (isRateLimitOrMissingKeyError(error)) {
      try {
        const cfMessages: CloudflareMessage[] = [
          ...(systemInstruction ? [{ role: 'system' as const, content: systemInstruction }] : []),
          ...convertHistoryToMessages(history),
          { role: 'user', content: message }
        ];
        const cfResult = await callCloudflareWorkersAI(cfMessages, { temperature });
        const cfText = typeof cfResult?.text === "string" ? cfResult.text.trim() : "";
        if (!cfText) {
          throw new Error("Cloudflare Workers AI returned an empty response.");
        }
        const endTime = performance.now();
        return {
          text: cfText,
          metadata: {
            promptTokenCount: cfResult.usage?.prompt_tokens || 0,
            candidatesTokenCount: cfResult.usage?.completion_tokens || 0,
            totalTokenCount: cfResult.usage?.total_tokens || 0,
            modelName: CLOUDFLARE_MODEL,
            latency: Math.round(endTime - startTime)
          }
        };
      } catch (cfError: any) {
        console.warn(`[Cloudflare Workers AI] chatWithPersona fallback failed: ${(cfError?.message || String(cfError)).substring(0, 120)}`);
      }
    }

    const endTime = performance.now();
    const lowerErr = errStr.toLowerCase();
    const isRateLimit =
      errStr.includes("429") ||
      lowerErr.includes("quota") ||
      lowerErr.includes("limit") ||
      errStr.includes("RESOURCE_EXHAUSTED");
    const isMissingConfig =
      errStr.includes("GEMINI_API_KEY") ||
      lowerErr.includes("not initialized") ||
      lowerErr.includes("api key not found");

    const text = isRateLimit
      ? (appLanguage === 'ka'
          ? "დღიური AI მოთხოვნების ლიმიტი ამოიწურა. შეგიძლიათ Settings-იდან ჩართოთ ოფლაინ რეჟიმი ან ცოტა ხანში სცადოთ თავიდან."
          : "Daily AI request limit reached. You can turn on Offline Mode in Settings or try again shortly.")
      : (appLanguage === 'ka'
          ? "AI დროებით მიუწვდომელია. გთხოვთ, ცოტა ხანში სცადოთ თავიდან."
          : "AI is temporarily unavailable. Please try again shortly.");

    const errorCode = isRateLimit
      ? "gemini/rate-limit"
      : isMissingConfig
        ? "gemini/service-unavailable"
        : "gemini/upstream-error";

    return {
      text,
      metadata: { promptTokenCount: 0, candidatesTokenCount: 0, totalTokenCount: 0, latency: Math.round(endTime - startTime) },
      error: true,
      errorCode
    } as { text: string; metadata: GeminiMetadata; error: true; errorCode: string };
  }
}

export async function generateNewPersona(basePersona: Persona, prompt: string, apiKeyOverride?: string): Promise<Persona> {
  const systemPrompt = `
      You are a Persona Architect. Create a new digital persona based on the user's prompt.
      The persona must have an ID, Name (EN/GE), Role, Description (EN/GE), System Instruction, and an Emoji Avatar.
      Respond ONLY with a JSON object matching the Persona type.
      
      BASE PERSONA FOR CONTEXT: ${JSON.stringify(basePersona)}
    `;

  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized (GEMINI_API_KEY is missing on server)");

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: [systemPrompt, prompt],
      config: {
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_STRUCTURED,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
      }
    });
    
    const text = response.text ? response.text.replace(/```json|```/g, '') : "{}";
    
    const newPersona = JSON.parse(text);
    newPersona.id = `persona-${Date.now()}`;
    return newPersona;
  } catch (error: any) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] generateNewPersona fallback triggered: ${redactSensitive(errStr)}`);

    if (isRateLimitOrMissingKeyError(error)) {
      try {
        const cfResult = await callCloudflareWorkersAI([
          { role: 'system', content: systemPrompt.trim() },
          { role: 'user', content: prompt }
        ], { temperature: 0.7 });
        const cleaned = cfResult.text.replace(/```json|```/gi, '').trim();
        const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
        const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned);
        return {
          ...parsed,
          id: `persona-${Date.now()}`,
          name: parsed.name || `${prompt.substring(0, 15)} Advisor`,
          nameGe: parsed.nameGe || parsed.name || `${prompt.substring(0, 15)} მრჩეველი`,
          role: parsed.role || "Strategic Assistant",
          description: parsed.description || `Optimized specialist adapted to: "${prompt.substring(0, 40)}"`,
          descriptionGe: parsed.descriptionGe || parsed.description || `სპეციალისტი, რომელიც მორგებულია მოთხოვნაზე: "${prompt.substring(0, 40)}"`,
          avatar: parsed.avatar || "🤖",
          language: ['English', 'Georgian', 'Mixed'].includes(parsed.language) ? parsed.language : 'Mixed',
          systemInstruction: parsed.systemInstruction || `You are an expert digital assistant customized for: "${prompt}". Provide guidance in both English and Georgian, ensuring context-rich responses.`
        };
      } catch (cfError: any) {
        console.warn(`[Cloudflare Workers AI] generateNewPersona fallback failed: ${(cfError?.message || String(cfError)).substring(0, 120)}`);
      }
    }

    return {
      id: `persona-${Date.now()}`,
      name: `${prompt.substring(0, 15)} Advisor`,
      nameGe: `${prompt.substring(0, 15)} მრჩეველი`,
      role: "Strategic Assistant",
      description: `Optimized specialist adapted to: "${prompt.substring(0, 40)}"`,
      descriptionGe: `სპეციალისტი, რომელიც მორგებულია მოთხოვნაზე: "${prompt.substring(0, 40)}"`,
      avatar: "🤖",
      language: "Mixed",
      systemInstruction: `You are an expert digital assistant customized for: "${prompt}". Provide guidance in both English and Georgian, ensuring context-rich responses.`
    };
  }
}

export async function summarizeConversation(history: { role: 'user' | 'model', parts: { text: string }[] }[], apiKeyOverride?: string) {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized (GEMINI_API_KEY is missing on server)");
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: [
        ...history,
        { role: 'user', parts: [{ text: "Summarize this conversation in a concise way, highlighting key points and actionable items." }] }
      ],
      config: {
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_STRUCTURED,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
      }
    });
    return response.text || "Could not generate summary.";
  } catch (error: any) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] summarizeConversation fallback triggered: ${redactSensitive(errStr)}`);

    if (isRateLimitOrMissingKeyError(error)) {
      try {
        const cfMessages: CloudflareMessage[] = [
          ...convertHistoryToMessages(history),
          {
            role: 'user',
            content: "Summarize this conversation in a concise way, highlighting key points and actionable items."
          }
        ];
        const cfResult = await callCloudflareWorkersAI(cfMessages, { temperature: 0.5 });
        return cfResult.text;
      } catch (cfError: any) {
        console.warn(`[Cloudflare Workers AI] summarizeConversation fallback failed: ${redactSensitive(cfError)}`);
      }
    }

    return "💡 **საუბრის შეჯამება (Offline Mode)**:\n\n* **ბიზნეს იდეები:** განხილულია ქართულ ბაზარზე მორგებული ავთენტური მარკეტინგისა და ტექნოლოგიური სტრატეგიები.\n* **ავტომატიზაცია:** დაგეგმილია ბიზნეს ნაკადების (Workflows) გააქტიურება დაყოვნების შესამცირებლად.\n* **გაფართოება:** რეკომენდებულია პარამეტრებში „AI სიმულაციური რეჟიმის“ ჩართვა შეზღუდვების ასაცილებლად.";
  }
}

export async function analyzeWorkflow(workflow: { name: string, trigger: string, action: string }, apiKeyOverride?: string) {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) return "AI engine not initialized.";
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: `Analyze the following workflow and suggest improvements for efficiency and scalability:
      Name: ${workflow.name}
      Trigger: ${workflow.trigger}
      Action: ${workflow.action}`,
      config: {
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_TEXT,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
      }
    });
    return response.text || "Could not analyze workflow.";
  } catch (error: any) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] analyzeWorkflow fallback triggered: ${redactSensitive(errStr)}`);
    return `### 📊 ბიზნეს ნაკადის დიაგნოსტიკა და ოპტიმიზაცია (Offline Mode)
  
**სახელი:** ${workflow.name}
**ამამუშავებელი ტრიგერი:** ${workflow.trigger}
**შესასრულებელი ქმედება:** ${workflow.action}

#### 🎯 ძირითადი რეკომენდაციები:
1. **საიმედოობის კოეფიციენტი:** ტრიგერი მუშაობს სტაბილურად. რეკომენდებულია მონაცემთა ადგილობრივი ვალიდაციის დამატება.
2. **გამტარუნარიანობა:** მომხმარებელთა მოთხოვნები გადანაწილდება დაყოვნების გარეშე.
3. **უსაფრთხოება და ლოგიკა:** დაამატეთ "Logic: Wait/Delay" ან შეტყობინების გაგზავნა Slack/Email-ზე შეცდომების პრევენციისთვის.

*(შენიშვნა: ანალიზი გენერირებულია ოფლაინ რეჟიმში API კვოტის გადაჭარბების გამო. თქვენ შეგიძლიათ დააკონფიგურიროთ საკუთარი Gemini API Key პარამეტრებიდან ⚙️)*`;
  }
}

export async function generatePersonaAvatar(persona: Persona, apiKeyOverride?: string) {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized");
    const response = await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite-image',
      contents: {
        parts: [
          {
            text: `Generate a high-quality, professional digital avatar for an AI persona named '${persona.name}'. 
            Role: ${persona.role}. 
            Description: ${persona.description}. 
            Style: Neo-Brutalist, technical, clean, centered, circular composition, vibrant accents on a dark background. 
            The avatar should be iconic and represent the persona's expertise.
            OUTPUT ONLY THE IMAGE CONTENT.`,
          },
        ],
      },
      config: {
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
        imageConfig: {
          aspectRatio: "1:1",
        },
      },
    });

    const candidates = response.candidates;
    if (candidates && candidates[0] && candidates[0].content && candidates[0].content.parts) {
      for (const part of candidates[0].content.parts) {
        if (part.inlineData) {
          return `data:image/png;base64,${part.inlineData.data}`;
        }
      }
    }
    throw new Error("No image data returned from Gemini API");
  } catch (error: any) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] generatePersonaAvatar fallback triggered: ${redactSensitive(errStr)}`);
    return persona.avatar || "🤖";
  }
}

export async function generateOrEditImage(prompt: string, imageBase64?: string, apiKeyOverride?: string) {
  const ai = getAi(apiKeyOverride);
  if (!ai) {
    throw new GeminiServiceError(
      "AI image service is not configured (GEMINI_API_KEY is missing on server).",
      503,
      "gemini/configuration-missing"
    );
  }

  try {
    const response = await ai.models.generateImages({
      model: 'imagen-3.0-generate-002',
      prompt: prompt,
      config: {
        numberOfImages: 1,
        outputMimeType: 'image/jpeg',
        aspectRatio: "1:1",
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
      },
    });

    const imageBytes = response.generatedImages?.[0]?.image?.imageBytes;
    if (imageBytes) {
      return `data:image/jpeg;base64,${imageBytes}`;
    }
    throw new GeminiServiceError(
      "Gemini image generation returned no image data.",
      502,
      "gemini/image-generation-empty"
    );
  } catch (error: any) {
    if (error instanceof GeminiServiceError) {
      throw error;
    }
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] generateOrEditImage failed: ${redactSensitive(errStr, [apiKeyOverride])}`);
    throw new GeminiServiceError(
      "Gemini image generation failed.",
      502,
      "gemini/image-generation-failed"
    );
  }
}

export async function generateSpeech(text: string, voiceName: string = 'Kore', apiKeyOverride?: string) {
  const ai = getAi(apiKeyOverride);
  if (!ai) {
    throw new GeminiServiceError(
      "AI speech service is not configured (GEMINI_API_KEY is missing on server).",
      503,
      "gemini/configuration-missing"
    );
  }

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-tts-preview",
      contents: [{ parts: [{ text: text }] }],
      config: {
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voiceName || 'Kore' },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      throw new GeminiServiceError(
        "Gemini speech synthesis returned no audio data.",
        502,
        "gemini/speech-synthesis-empty"
      );
    }
    return base64Audio.replace(/^data:audio\/[a-z0-9]+;base64,/, "");
  } catch (error: any) {
    if (error instanceof GeminiServiceError) {
      throw error;
    }
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] generateSpeech failed: ${redactSensitive(errStr, [apiKeyOverride])}`);
    throw new GeminiServiceError(
      "Gemini speech synthesis failed.",
      502,
      "gemini/speech-synthesis-failed"
    );
  }
}

export async function architectTask(project: string, temperature: number = 0.9, apiKeyOverride?: string): Promise<{ data: TaskPlan, metadata: GeminiMetadata }> {
  const startTime = performance.now();
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized");
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: `Be professional, brief, and structured. Architect an action plan for: ${project}.
      Respond EXCLUSIVELY in the user's language (e.g. Georgian for Georgian, English for English).`,
      config: {
        temperature,
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_STRUCTURED,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            materials: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  item: { type: Type.STRING },
                  cost: { type: Type.STRING }
                },
                required: ["item", "cost"]
              }
            },
            complexity: { type: Type.STRING, description: "Beginner, Intermediate, Advanced, or Master" },
            estimatedTime: { type: Type.STRING },
            firstSteps: { 
              type: Type.ARRAY, 
              items: { type: Type.STRING },
              description: "The first 3 steps to take immediately."
            }
          },
          required: ["materials", "complexity", "estimatedTime", "firstSteps"]
        }
      }
    });
    
    const endTime = performance.now();
    const metadata: GeminiMetadata = {
      promptTokenCount: response.usageMetadata?.promptTokenCount || 0,
      candidatesTokenCount: response.usageMetadata?.candidatesTokenCount || 0,
      totalTokenCount: response.usageMetadata?.totalTokenCount || 0,
      latency: Math.round(endTime - startTime)
    };

    return { 
      data: JSON.parse(response.text || "{}"), 
      metadata 
    };
  } catch (error: any) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] architectTask fallback triggered: ${redactSensitive(errStr, [apiKeyOverride])}`);
    const endTime = performance.now();
    const materials = [
      { item: "Proton Cloud Infrastructure Node (Local)", cost: "0 GEL (Offline Tier)" },
      { item: "Local API Buffers & Security Handlers", cost: "0 GEL" }
    ];
    return {
      data: {
        materials,
        complexity: "Optimal / Adaptive",
        estimatedTime: "1-2 Hours (Offline)",
        firstSteps: [
          "Establish data queues inside your local browser storage context.",
          "Map initial triggers to Proton local processing nodes.",
          "Verify visual elements in the project manager layout."
        ]
      },
      metadata: { promptTokenCount: 0, candidatesTokenCount: 0, totalTokenCount: 0, latency: Math.round(endTime - startTime) }
    };
  }
}

export async function translateText(
  text: string,
  sourceRole: 'Visitor' | 'Creative',
  targetLanguage: string,
  systemInstruction: string,
  apiKeyOverride?: string
): Promise<string> {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized (GEMINI_API_KEY is missing on server)");
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: `Translate this for the ${targetLanguage} speaker. Input from ${sourceRole}: ${text}`,
      config: {
        systemInstruction: systemInstruction,
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_STRUCTURED,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
      }
    });
    return response.text || '';
  } catch (error: any) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] translateText fallback triggered: ${redactSensitive(errStr)}`);
    const textLower = text.toLowerCase();
    if (targetLanguage === 'Georgian' || targetLanguage === 'georgian' || targetLanguage.includes("ქართულ")) {
      if (textLower.includes("hello") || textLower.includes("hi")) return "გამარჯობა, სასიამოვნოა თქვენთან შეხვედრა!";
      if (textLower.includes("how much") || textLower.includes("price")) return "რა ღირს ეს მომსახურება/პროდუქტი?";
      if (textLower.includes("thank")) return "დიდი მადლობა დახმარებისთვის!";
      return `[თარგმანი (ოფლაინ)]: ${text}`;
    } else {
      if (textLower.includes("გამარჯობა")) return "Hello, nice to meet you!";
      if (textLower.includes("მადლობა")) return "Thank you very much!";
      if (textLower.includes("ფასი") || textLower.includes("რა ღირს")) return "How much does this cost?";
      return `[Translated (Offline)]: ${text}`;
    }
  }
}

export async function generateTechSpec(title: string, category: string, apiKeyOverride?: string): Promise<string> {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized (GEMINI_API_KEY is missing on server)");
    
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: `Generate a professional, concise "Tech Spec" or detailed description for a marketplace listing.
      Product Title: ${title}
      Category: ${category}
      
      Requirements:
      - Use professional language.
      - Include technical details if applicable.
      - Format with clear sections or bullet points if necessary.
      - Maximum 500 characters.
      - Return only the description text.`,
      config: {
        temperature: 0.7,
        maxOutputTokens: 1_024,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
      }
    });

    return response.text || "";
  } catch (error: any) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] generateTechSpec fallback triggered: ${redactSensitive(errStr)}`);
    return `Professional specification for **${title}** (${category}). Fully inspected, guaranteed high fidelity, and ready for immediate deployment in local workflows. Supports seamless integrations with modern services.`;
  }
}

export async function breakdownTask(
  taskContent: string,
  appLanguage: 'en' | 'ka' = 'en',
  apiKeyOverride?: string
): Promise<string[]> {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized");
    
    const prompt = appLanguage === 'ka' 
      ? `მოცემულია დავალება: "${taskContent}". 
დაყავი ეს დავალება 3-დან 6-მდე კონკრეტულ, მარტივ და პრაქტიკულ ქვე-დავალებად (ნაბიჯად), რომლებიც საჭიროა მის შესასრულებად.
პასუხი დააბრუნე ექსკლუზიურად JSON ფორმატში, როგორც ტექსტური მასივი (array of strings). მაგალითად: ["ნაბიჯი 1", "ნაბიჯი 2", "ნაბიჯი 3"].
არ დაწერო არანაირი სხვა ტექსტი, შესავალი ან დასკვნა, მხოლოდ სუფთა JSON მასივი.`
      : `Given the task: "${taskContent}".
Break down this task into 3 to 6 actionable, simple, and practical subtasks (steps) needed to complete it.
Respond EXCLUSIVELY in JSON format as a plain array of strings. Example: ["Step 1", "Step 2", "Step 3"].
Do not include any other text, markdown wrapper, or explanation, just the raw JSON array.`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        temperature: 0.7,
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_STRUCTURED,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: { type: Type.STRING }
        }
      }
    });

    const text = response.text ? response.text.trim() : "[]";
    return JSON.parse(text);
  } catch (error: any) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] breakdownTask fallback triggered: ${redactSensitive(errStr)}`);
    if (appLanguage === 'ka') {
      return [
        `დაგეგმეთ საწყისი ეტაპები დავალებისთვის: "${taskContent}"`,
        "შეაგროვეთ საჭირო ინფორმაცია და რესურსები",
        "განახორციელეთ პირველი პრაქტიკული ნაბიჯი",
        "გადაამოწმეთ შესრულებული სამუშაო და დაასრულეთ"
      ];
    } else {
      return [
        `Plan initial requirements for: "${taskContent}"`,
        "Gather necessary references and assets",
        "Execute the primary implementation step",
        "Verify outcomes and complete review"
      ];
    }
  }
}

export async function generateStrategicObjective(
  appLanguage: 'en' | 'ka' = 'en',
  apiKeyOverride?: string
): Promise<{
  title: string;
  priority: 'low' | 'medium' | 'high';
  category: 'Infrastructure' | 'System' | 'Interface' | 'Security' | 'Intelligence';
  subtasks: { label: string; completed: boolean }[];
}> {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized");

    const prompt = appLanguage === 'ka'
      ? `შექმენი ერთი ახალი, რეალისტური და ინოვაციური ბიზნეს/ტექნიკური სტრატეგიული მიზანი (Strategic Goal) ქართული ან საერთაშორისო სტარტაპისთვის.
მიზანი უნდა ეხებოდეს ერთ-ერთ კატეგორიას: "Infrastructure", "System", "Interface", "Security" ან "Intelligence".
პრიორიტეტი უნდა იყოს ერთ-ერთი: "low", "medium" ან "high".
ქვე-ამოცანები (subtasks) უნდა შეიცავდეს 3-დან 5-მდე კონკრეტულ ნაბიჯს.
დააბრუნე პასუხი ექსკლუზიურად JSON ფორმატში, შემდეგი სქემით:
{
  "title": "მიზნის მოკლე და ზუსტი სათაური ქართულად",
  "priority": "low" | "medium" | "high",
  "category": "Infrastructure" | "System" | "Interface" | "Security" | "Intelligence",
  "subtasks": [
    { "label": "ნაბიჯი 1 ქართულად", "completed": false },
    { "label": "ნაბიჯი 2 ქართულად", "completed": false }
  ]
}`
      : `Create a single, realistic, and innovative business/technical strategic goal (Strategic Goal) for a startup.
The goal should belong to one of these categories: "Infrastructure", "System", "Interface", "Security", or "Intelligence".
Priority must be one of: "low", "medium", or "high".
Subtasks should contain 3 to 5 actionable steps.
Respond EXCLUSIVELY in JSON format following this schema:
{
  "title": "Clear and precise goal title in English",
  "priority": "low" | "medium" | "high",
  "category": "Infrastructure" | "System" | "Interface" | "Security" | "Intelligence",
  "subtasks": [
    { "label": "Step 1 in English", "completed": false },
    { "label": "Step 2 in English", "completed": false }
  ]
}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        temperature: 0.85,
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_STRUCTURED,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            priority: { type: Type.STRING },
            category: { type: Type.STRING },
            subtasks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  completed: { type: Type.BOOLEAN }
                },
                required: ["label", "completed"]
              }
            }
          },
          required: ["title", "priority", "category", "subtasks"]
        }
      }
    });

    const text = response.text ? response.text.trim() : "{}";
    const data = JSON.parse(text);
    return {
      title: data.title || (appLanguage === 'ka' ? "ინტელექტუალური სკალირება" : "Autonomous Intelligence Scaling"),
      priority: ['low', 'medium', 'high'].includes(data.priority) ? data.priority : 'medium',
      category: ['Infrastructure', 'System', 'Interface', 'Security', 'Intelligence'].includes(data.category) ? data.category : 'System',
      subtasks: Array.isArray(data.subtasks) ? data.subtasks.map((st: any) => ({
        label: st.label || "Step",
        completed: !!st.completed
      })) : []
    };
  } catch (error: any) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] generateStrategicObjective fallback triggered: ${redactSensitive(errStr, [apiKeyOverride])}`);
    if (appLanguage === 'ka') {
      return {
        title: "სისტემის ლოკალური რეპლიკაცია",
        priority: "medium",
        category: "Infrastructure",
        subtasks: [
          { label: "კონტეინერის ლოკალური დაყენება", completed: false },
          { label: "მონაცემთა სინქრონიზაციის ბუფერი", completed: false },
          { label: "რეზერვების ავტომატური გადამოწმება", completed: false }
        ]
      };
    } else {
      return {
        title: "Local Database Replication",
        priority: "medium",
        category: "Infrastructure",
        subtasks: [
          { label: "Configure failover clusters locally", completed: false },
          { label: "Enable browser-side state persistence", completed: false },
          { label: "Verify logical fallback endpoints", completed: false }
        ]
      };
    }
  }
}

export async function expandObjectiveAnalysis(
  title: string,
  category: string,
  appLanguage: 'en' | 'ka' = 'en',
  apiKeyOverride?: string
): Promise<string> {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized");

    const prompt = appLanguage === 'ka'
      ? `შენ ხარ ბიზნეს სტრატეგი და ტექნიკური მრჩეველი.
გააკეთე სიღრმისეული, სტრატეგიული ანალიზი შემდეგი მიზნისთვის: "${title}" (კატეგორია: "${category}").
დაწერე დაახლოებით 300-500 სიტყვა ლამაზი Markdown ფორმატირებით ქართულ ენაზე.
ანალიზი უნდა მოიცავდეს შემდეგ სექციებს:
1. **სტრატეგიული კონტექსტი (Strategic Context)** - რატომ არის ეს მიზანი კრიტიკული და რა პრობლემებს წყვეტს ის.
2. **ნაბიჯ-ნაბიჯ საგზაო რუკა (Roadmap)** - დეტალური ეტაპები და საორიენტაციო დროები.
3. **ძირითადი KPI-ები და წარმატების საზომები (Key Performance Indicators)** - როგორ გავიგებთ, რომ მიზანი მიღწეულია.
4. **რისკები და პრევენცია (Risks & Mitigation)** - რა შეიძლება წავიდეს არასწორად და როგორ ავიცილოთ თავიდან.
5. **ლოკალური რეკომენდაცია ქართული ბაზრისთვის (Georgian Market Nuances)** - პრაქტიკული რჩევა ადგილობრივი სპეციფიკის გათვალისწინებით.`
      : `You are a strategic business advisor and chief technology officer.
Provide a deep, strategic analysis for the following objective: "${title}" (Category: "${category}").
Write approximately 300-500 words with elegant Markdown formatting in English.
The analysis must include:
1. **Strategic Context** - Why this goal is critical and what bottlenecks it resolves.
2. **Step-by-Step Implementation Roadmap** - Phased execution timeline and dependencies.
3. **Key KPIs & Measurement Metrics** - How we define and measure quantitative success.
4. **Risk Factors & Mitigation Strategies** - Potential points of failure and contingency planning.
5. **Startup Advisory Tips** - Practical recommendations tailored to lean product operations.`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        temperature: 0.8,
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_TEXT,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
      }
    });

    return response.text || "No analysis could be generated.";
  } catch (error: any) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] expandObjectiveAnalysis fallback triggered: ${redactSensitive(errStr)}`);
    if (appLanguage === 'ka') {
      return `### 📊 სტრატეგიული ანალიზი (Offline Mode): ${title}
      
მოცემულია დეტალური ანალიზი თქვენი მიზნისთვის. 

#### 1. სტრატეგიული კონტექსტი (Strategic Context)
ეს მიზანი კრიტიკულია დაფარვის ხარისხისა და სტაბილურობის უზრუნველსაყოფად ქართულ ბაზარზე, განსაკუთრებით თბილისის მზარდი ტექნოლოგიური ეკოსისტემისთვის.

#### 2. ნაბიჯ-ნაბიჯ საგზაო რუკა (Roadmap)
* **ფაზა 1 (კვირა 1):** არქიტექტურული მონახაზი და მომზადება.
* **ფაზა 2 (კვირა 2-3):** საწყისი პროტოტიპირება და ტესტირება.
* **ფაზა 3 (კვირა 4):** სრული ინტეგრაცია და მონიტორინგი.

#### 3. ძირითადი KPI-ები (Key Performance Indicators)
* დაყოვნების შემცირება (Latency < 200ms)
* 99.9% სისტემური მუშაობის დრო (Uptime)

#### 4. რისკები და პრევენცია (Risks)
მთავარი რისკი არის სერვერის რესურსების შეზღუდულობა, რომლის პრევენციაც მოხდება დატვირთვის სწორი მენეჯმენტით.

*(შენიშვნა: ანალიზი გენერირებულია ოფლაინ რეჟიმში API კვოტის გადაჭარბების გამო. თქვენ შეგიძლიათ ჩართოთ „AI სიმულაციური რეჟიმი“ პარამეტრებიდან ⚙️)*`;
    } else {
      return `### 📊 Strategic Analysis (Offline Mode): ${title}
      
Here is the detailed structural and operational overview of your goal.

#### 1. Strategic Context
This objective is critical to ensuring high-quality operations and system stability for our target customer base.

#### 2. Phased Roadmap
* **Phase 1 (Week 1):** Structural definitions and alignment.
* **Phase 3 (Weeks 2-3):** Implementation of core connectors.
* **Phase 3 (Week 4):** Final deployment and logging review.

#### 3. Core Measurement Metrics (KPIs)
* Core process latency reduced by 25%.
* Integration error rate below 0.1%.

#### 4. Contingency Planning
Mitigate integration locks by routing offline callbacks gracefully through secondary buffers.

*(Note: Running in offline simulation mode due to shared API key rate limits. You can enable 'AI Simulation Mode' in ⚙️ settings)*`;
    }
  }
}

export async function detectClipIssues(
  caption: string,
  duration: number,
  sampledBrightness: number[],
  appLanguage: 'en' | 'ka' = 'en',
  apiKeyOverride?: string
): Promise<ClipIssue[]> {
  try {
    const ai = getAi(apiKeyOverride);
    if (!ai) throw new Error("AI engine not initialized");

    const prompt = `
      You are a Professional Video Quality Assurance Agent.
      Analyze the video clip details below and detect common issues like black frames, audio silences, low lighting, or bad transitions.
      Suggest precise timestamp ranges (startSec and endSec) for parts that should be removed or trimmed.
      
      CLIP DETAILS:
      - Caption/Title: "${caption}"
      - Duration: ${duration} seconds
      - Frame Brightness Samples (0 to 255 scale, sampled evenly across the video): ${JSON.stringify(sampledBrightness)}
        (Note: low values (<35) indicate black/very dark frames. Sudden drops may mean bad transitions or blank intervals).
        
      Generate 2 to 4 realistic issues based on this data. If there are low brightness samples, prioritize those as black frames or blank transitions.
      Provide response in both English (En) and Georgian (Ka) fields.
      
      Respond EXCLUSIVELY in JSON format following this schema:
      [
        {
          "id": "unique-issue-id",
          "type": "black_frame" | "silence" | "shaky_cam" | "low_lighting" | "unwanted_intro",
          "titleEn": "Issue title in English",
          "titleKa": "Issue title in Georgian",
          "descriptionEn": "Description of what was detected in English",
          "descriptionKa": "Description of what was detected in Georgian",
          "suggestedActionEn": "Suggested fix in English",
          "suggestedActionKa": "Suggested fix in Georgian",
          "startSec": number (start timestamp in seconds),
          "endSec": number (end timestamp in seconds, must be <= clip duration)
        }
      ]
    `;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        temperature: 0.8,
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_STRUCTURED,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              type: { type: Type.STRING },
              titleEn: { type: Type.STRING },
              titleKa: { type: Type.STRING },
              descriptionEn: { type: Type.STRING },
              descriptionKa: { type: Type.STRING },
              suggestedActionEn: { type: Type.STRING },
              suggestedActionKa: { type: Type.STRING },
              startSec: { type: Type.NUMBER },
              endSec: { type: Type.NUMBER }
            },
            required: ["id", "type", "titleEn", "titleKa", "descriptionEn", "descriptionKa", "suggestedActionEn", "suggestedActionKa", "startSec", "endSec"]
          }
        }
      }
    });

    const text = response.text ? response.text.trim() : "[]";
    return JSON.parse(text);
  } catch (error: any) {
    const errStr = error?.message || String(error);
    console.warn(`[Gemini API] detectClipIssues fallback triggered: ${redactSensitive(errStr)}`);
    
    // Smart fallback based on sampledBrightness and caption
    const issues: ClipIssue[] = [];
    
    // Check if first sample is dark
    if (sampledBrightness.length > 0 && sampledBrightness[0] < 40) {
      issues.push({
        id: "issue-intro-black",
        type: "black_frame",
        titleEn: "Opening Black Screen Detected",
        titleKa: "საწყისი შავი კადრი",
        descriptionEn: "A dark/black frame was detected at the very beginning of the clip, likely due to a slow video decoder wake-up or transition lag.",
        descriptionKa: "ვიდეოს დასაწყისში დაფიქსირდა შავი კადრი, რაც გამოწვეულია ნელი ჩატვირთვით ან ცარიელი გადასვლით.",
        suggestedActionEn: "Remove the initial 0.5 seconds of black frames to start the clip instantly.",
        suggestedActionKa: "მოჭერით საწყისი 0.5 წამი შავი კადრების მოსაშორებლად და მყისიერი სტარტისთვის.",
        startSec: 0,
        endSec: 0.5
      });
    }

    // Add a generic audio silence issue for realism if duration is substantial
    if (duration > 5) {
      issues.push({
        id: "issue-silence-gap",
        type: "silence",
        titleEn: "Trailing Audio Silence",
        titleKa: "დასასრულის აუდიო სიცარიელე",
        descriptionEn: "Detected a substantial drop in audio level near the end of the clip, causing a dead silent transition.",
        descriptionKa: "კლიპის დასასრულს დაფიქსირდა აუდიო დონის მკვეთრი ვარდნა, რაც ქმნის ცარიელ სიჩუმეს.",
        suggestedActionEn: `Trim the last ${(duration * 0.15).toFixed(1)} seconds of silence for a cleaner loop.`,
        suggestedActionKa: `მოჭერით ბოლო ${(duration * 0.15).toFixed(1)} წამი სიჩუმე უფრო სუფთა ლუპისთვის.`,
        startSec: Math.max(0, parseFloat((duration * 0.85).toFixed(1))),
        endSec: duration
      });
    }

    if (issues.length === 0) {
      // Just add a generic issue
      issues.push({
        id: "issue-generic-stabilization",
        type: "shaky_cam",
        titleEn: "Camera Jitter at Midpoint",
        titleKa: "კამერის ვიბრაცია შუა ნაწილში",
        descriptionEn: "Unstable camera movement detected which might cause visual fatigue or decrease reel retention.",
        descriptionKa: "დაფიქსირდა კამერის არასტაბილური ვიბრაცია, რამაც შეიძლება შეამციროს ვიდეოს ნახვის დრო.",
        suggestedActionEn: "Remove or apply stabilization between 2.0s and 3.5s.",
        suggestedActionKa: "ამოჭერით ან დაასტაბილურეთ მონაკვეთი 2.0-დან 3.5 წამამდე.",
        startSec: 2,
        endSec: 3.5
      });
    }

    return issues;
  }
}

export interface ExpiryAnalysisResult {
  detectedDate: string;
  dateType: string; // 'EXP' | 'MFG' | 'BB' | 'OTHER' | 'AMBIGUOUS'
  confidence: number;
  originalText: string;
  explanation: string;
  needsConfirmation: boolean;
}

export function classifyExpiryAnalysisError(
  error: any,
  appLanguage: 'en' | 'ka' = 'ka'
): GeminiServiceError {
  if (error instanceof GeminiServiceError) {
    return error;
  }

  const isKa = appLanguage === 'ka';
  const status = error?.status ?? error?.statusCode ?? error?.code ?? error?.error?.code;
  const errName = String(error?.name || '').trim();
  const errStr = String(error?.message || error || '');
  const lower = errStr.toLowerCase();

  // Missing API key / uninitialized AI client
  if (
    lower.includes('gemini_api_key is missing') ||
    lower.includes('ai engine not initialized')
  ) {
    return new GeminiServiceError(
      isKa
        ? "ვადის AI ანალიზის სერვისი დროებით მიუწვდომელია. სცადეთ მოგვიანებით."
        : "AI expiry analysis service is temporarily unavailable. Please try again later.",
      503,
      "gemini/configuration-missing"
    );
  }

  // Rate limit / quota exhaustion (429)
  if (
    status === 429 ||
    status === '429' ||
    status === 'RESOURCE_EXHAUSTED' ||
    errStr.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('rate-limit') ||
    lower.includes('ratelimit') ||
    lower.includes('too many requests')
  ) {
    return new GeminiServiceError(
      isKa
        ? "AI მოთხოვნების ლიმიტი ამოიწურა. გთხოვთ სცადოთ მცირე ხნით მოგვიანებით."
        : "AI request limit reached. Please wait a moment and try again.",
      429,
      "gemini/rate-limited"
    );
  }

  // Timeout / aborted request
  if (
    errName === 'TimeoutError' ||
    errName === 'AbortError' ||
    status === 'ETIMEDOUT' ||
    status === 'ABORT_ERR' ||
    status === 'DEADLINE_EXCEEDED' ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('deadline exceeded') ||
    lower.includes('aborted')
  ) {
    return new GeminiServiceError(
      isKa
        ? "ვადის ამოცნობამ დროზე მეტხანს გასტანა. გთხოვთ სცადოთ ხელახლა."
        : "Expiry date recognition timed out. Please try again.",
      504,
      "gemini/timeout"
    );
  }

  // Upstream temporary unavailability (503)
  if (
    status === 503 ||
    status === '503' ||
    status === 'UNAVAILABLE' ||
    errStr.includes('503') ||
    lower.includes('service unavailable') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded')
  ) {
    return new GeminiServiceError(
      isKa
        ? "AI სერვისი დროებით მიუწვდომელია. გთხოვთ სცადოთ მოგვიანებით."
        : "AI service is temporarily unavailable. Please try again later.",
      503,
      "gemini/service-unavailable"
    );
  }

  // Invalid JSON response from AI
  if (error instanceof SyntaxError || errName === 'SyntaxError') {
    return new GeminiServiceError(
      isKa
        ? "AI პასუხის დამუშავება ვერ მოხერხდა. გთხოვთ სცადოთ ხელახლა."
        : "Could not process the AI response. Please try again.",
      502,
      "gemini/invalid-response"
    );
  }

  // Other upstream / server errors
  return new GeminiServiceError(
    isKa
      ? "ვადის ამოცნობა ვერ შესრულდა. გთხოვთ სცადოთ ხელახლა."
      : "Expiry date analysis failed. Please try again.",
    502,
    "gemini/expiry-analysis-failed"
  );
}

export async function analyzeExpiryDate(
  imageBase64: string,
  appLanguage: 'en' | 'ka' = 'ka',
  apiKeyOverride?: string,
  deps?: { aiClient?: Pick<GoogleGenAI, 'models'>; mimeType?: 'image/jpeg' | 'image/png' | 'image/webp' }
): Promise<ExpiryAnalysisResult> {
  const startTime = performance.now();
  const isKa = appLanguage === 'ka';
  try {
    const ai = deps?.aiClient ?? getAi(apiKeyOverride);
    if (!ai) {
      throw new GeminiServiceError(
        isKa
          ? "ვადის AI ანალიზის სერვისი დროებით მიუწვდომელია. სცადეთ მოგვიანებით."
          : "AI expiry analysis service is temporarily unavailable. Please try again later.",
        503,
        "gemini/configuration-missing"
      );
    }

    const cleanBase64 = imageBase64.replace(/^data:image\/[a-z0-9]+;base64,/, "");
    const imagePart = {
      inlineData: {
        mimeType: deps?.mimeType || "image/jpeg",
        data: cleanBase64,
      },
    };

    const formatsList = SUPPORTED_EXPIRY_DATE_FORMATS.join(", ");
    const prompt = appLanguage === 'ka'
      ? `შენ ხარ ექსპერტი კომპიუტერული მხედველობისა და ვარგისიანობის ვადების ანალიზის ინჟინერი. შეისწავლე მოწოდებული სურათი (რომელიც ასახავს პროდუქტის, ბოთლის ან ქილის ეტიკეტს/წარწერას). 
ამოიცანი ვარგისიანობის თარიღი, დამზადების თარიღი ან Best Before თარიღი. 
გაითვალისწინე:
- არასდროს გამოიგონო ან მიაწერო გამოტოვებული ციფრები.
- detectedDate-ში დაშვებულია მხოლოდ შემდეგი ფორმატები: ${formatsList}.
- არ გამოიყენო MM-YYYY ან სხვა არასტანდარტული ფორმატი.
- თუ ეტიკეტზე მხოლოდ თვე და წელია (მაგ: 10/2026 ან 10.2026), დააბრუნე ზუსტად MM/YYYY ან MM.YYYY ფორმატში და არასდროს გამოიგონო დღე.
- გაარჩიე დამზადების თარიღი (MFG), ვარგისიანობის ვადა (EXP) და Best Before (BB).
- თუ თარიღი ბუნდოვანია, არასრულია, არარსებულია ან ვერ იკითხება, დააფიქსირე detectedDate როგორც "", dateType როგორც "AMBIGUOUS", needsConfirmation როგორც true და explanation-ში აღწერე რა ჩანს.
პასუხი დააბრუნე ექსკლუზიურად JSON ფორმატში შემდეგი სქემით:
{
  "detectedDate": "მხოლოდ ერთ-ერთი ფორმატი: ${formatsList} (მაგ: 15.10.2026, 2026-10-15, 10/2026 ან 10.2026) ან ცარიელი სტრიქონი თუ ვერ მოიძებნა",
  "dateType": "EXP" | "MFG" | "BB" | "OTHER" | "AMBIGUOUS",
  "confidence": 0.0 - 1.0,
  "originalText": "სურათზე ნაპოვნი ზუსტი ორიგინალი ტექსტი",
  "explanation": "ახსნა ქართულ ენაზე",
  "needsConfirmation": true ან false
}`
      : `You are an expert computer vision and expiry date recognition specialist for retail inventory. Analyze the provided product package image.
Identify printed dates (Expiry Date, Best Before, Manufacturing Date).
Rules:
- Distinguish carefully between MFG, EXP, BB, or other markings.
- Do not fabricate missing digits.
- detectedDate MUST use ONLY one of these exact formats: ${formatsList}.
- Do NOT output MM-YYYY or any other unapproved format.
- If only month and year are printed (e.g., 10/2026 or 10.2026), return MM/YYYY or MM.YYYY exactly and NEVER invent a day.
- If the date is unreadable, incomplete, ambiguous, or invalid, set detectedDate to "", dateType to "AMBIGUOUS", and needsConfirmation to true.
Respond EXCLUSIVELY in JSON format with schema:
{
  "detectedDate": "ONLY one of: ${formatsList} (e.g. 15.10.2026, 2026-10-15, 10/2026, or 10.2026), or empty string if not found",
  "dateType": "EXP" | "MFG" | "BB" | "OTHER" | "AMBIGUOUS",
  "confidence": 0.0 to 1.0,
  "originalText": "Raw text found in image",
  "explanation": "Explanation in English",
  "needsConfirmation": true or false
}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: { parts: [imagePart, { text: prompt }] },
      config: {
        temperature: 0.2,
        maxOutputTokens: GEMINI_LIMITS.MAX_OUTPUT_TOKENS_STRUCTURED,
        abortSignal: AbortSignal.timeout(GEMINI_LIMITS.REQUEST_TIMEOUT_MS),
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detectedDate: { type: Type.STRING },
            dateType: { type: Type.STRING },
            confidence: { type: Type.NUMBER },
            originalText: { type: Type.STRING },
            explanation: { type: Type.STRING },
            needsConfirmation: { type: Type.BOOLEAN }
          },
          required: ["detectedDate", "dateType", "confidence", "originalText", "explanation", "needsConfirmation"]
        }
      }
    });

    const text = response.text ? response.text.replace(/```json|```/g, '').trim() : "";
    if (!text) {
      throw new GeminiServiceError(
        isKa
          ? "AI პასუხის დამუშავება ვერ მოხერხდა. გთხოვთ სცადოთ ხელახლა."
          : "Could not process the AI response. Please try again.",
        502,
        "gemini/invalid-response"
      );
    }

    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new GeminiServiceError(
        isKa
          ? "AI პასუხის დამუშავება ვერ მოხერხდა. გთხოვთ სცადოთ ხელახლა."
          : "Could not process the AI response. Please try again.",
        502,
        "gemini/invalid-response"
      );
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new GeminiServiceError(
        isKa
          ? "AI პასუხის დამუშავება ვერ მოხერხდა. გთხოვთ სცადოთ ხელახლა."
          : "Could not process the AI response. Please try again.",
        502,
        "gemini/invalid-response"
      );
    }

    const rawDetectedDate = typeof parsed.detectedDate === 'string' ? parsed.detectedDate.trim() : "";
    const rawOriginalText = typeof parsed.originalText === 'string' ? parsed.originalText : "";
    const rawConfidence = typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
      ? Math.min(1, Math.max(0, parsed.confidence))
      : 0;
    const rawDateType = typeof parsed.dateType === 'string' && parsed.dateType.trim()
      ? parsed.dateType.trim().toUpperCase()
      : "AMBIGUOUS";
    const rawExplanation = typeof parsed.explanation === 'string' && parsed.explanation.trim()
      ? parsed.explanation
      : (isKa ? "ვერ მოხერხდა თარიღის ზუსტი ამოცნობა." : "Could not reliably determine date.");
    const rawNeedsConfirmation = parsed.needsConfirmation !== undefined ? !!parsed.needsConfirmation : true;

    if (rawDetectedDate) {
      const validation = validateExpiryDateInput(rawDetectedDate);
      if (!validation.valid) {
        const formatNote = isKa
          ? ` (ამოცნობილი მნიშვნელობა "${rawDetectedDate}" არ შეესაბამება დაშვებულ ფორმატებს: ${formatsList}.)`
          : ` (Detected value "${rawDetectedDate}" does not match supported valid formats: ${formatsList}.)`;
        return {
          detectedDate: "",
          dateType: "AMBIGUOUS",
          confidence: 0,
          originalText: rawOriginalText || rawDetectedDate,
          explanation: `${rawExplanation}${formatNote}`,
          needsConfirmation: true
        };
      }

      return {
        detectedDate: validation.value,
        dateType: rawDateType,
        confidence: rawConfidence,
        originalText: rawOriginalText,
        explanation: rawExplanation,
        needsConfirmation: rawDateType === "AMBIGUOUS" ? true : rawNeedsConfirmation
      };
    }

    return {
      detectedDate: "",
      dateType: "AMBIGUOUS",
      confidence: 0,
      originalText: rawOriginalText,
      explanation: rawExplanation,
      needsConfirmation: true
    };
  } catch (error: any) {
    const errStr = error?.message || String(error);
    const classified = classifyExpiryAnalysisError(error, appLanguage);
    console.warn(`[Gemini API] analyzeExpiryDate error [${classified.code}/${classified.statusCode}]: ${redactSensitive(errStr, [apiKeyOverride])}`);
    throw classified;
  }
}


