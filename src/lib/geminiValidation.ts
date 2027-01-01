import { Persona } from "../types";

export const SUPPORTED_GEMINI_ACTIONS = [
  "chatWithPersona",
  "generateNewPersona",
  "summarizeConversation",
  "analyzeWorkflow",
  "generatePersonaAvatar",
  "generateOrEditImage",
  "generateSpeech",
  "architectTask",
  "translateText",
  "generateTechSpec",
  "breakdownTask",
  "generateStrategicObjective",
  "expandObjectiveAnalysis",
  "detectClipIssues",
] as const;

export type GeminiAction = (typeof SUPPORTED_GEMINI_ACTIONS)[number];

export const ALLOWED_CHAT_MODELS = ["gemini-3.5-flash"] as const;
export const ALLOWED_TTS_VOICES = [
  "Kore",
  "Zephyr",
  "Puck",
  "Charon",
  "Fenrir",
  "Aoede",
  "Leda",
  "Orus",
] as const;
export const ALLOWED_APP_LANGUAGES = ["en", "ka"] as const;
export const ALLOWED_PERSONA_LANGUAGES = ["English", "Georgian", "Mixed"] as const;
export const ALLOWED_SOURCE_ROLES = ["Visitor", "Creative"] as const;

export const GEMINI_LIMITS = {
  MAX_TEXT_BODY_BYTES: 512 * 1024, // 512 KB for all standard Gemini requests
  MAX_IMAGE_BODY_BYTES: 2 * 1024 * 1024, // 2 MB max when generateOrEditImage carries imageBase64
  MAX_IMAGE_BASE64_CHARS: 1_500_000,
  MAX_CUSTOM_API_KEY_CHARS: 256,
  MAX_MESSAGE_CHARS: 32_000,
  MAX_PROMPT_CHARS: 8_000,
  MAX_IMAGE_PROMPT_CHARS: 4_000,
  MAX_SYSTEM_INSTRUCTION_CHARS: 16_000,
  MAX_GLOBAL_INSTRUCTION_CHARS: 32_000,
  MAX_TRANSLATE_SYSTEM_CHARS: 8_000,
  MAX_TRANSLATE_TEXT_CHARS: 8_000,
  MAX_TASK_CHARS: 4_000,
  MAX_TECH_SPEC_TITLE_CHARS: 300,
  MAX_OBJECTIVE_TITLE_CHARS: 500,
  MAX_CATEGORY_CHARS: 100,
  MAX_CAPTION_CHARS: 1_000,
  MAX_TARGET_LANGUAGE_CHARS: 100,
  MAX_TTS_TEXT_CHARS: 5_000,
  MAX_WORKFLOW_NAME_CHARS: 1_000,
  MAX_WORKFLOW_TRIGGER_CHARS: 1_000,
  MAX_WORKFLOW_ACTION_CHARS: 2_000,
  MAX_HISTORY_TURNS: 60,
  MAX_HISTORY_PARTS_PER_TURN: 10,
  MAX_HISTORY_PART_CHARS: 16_000,
  MAX_HISTORY_TOTAL_CHARS: 200_000,
  MAX_CHAT_COMBINED_CONTEXT_CHARS: 240_000,
  MAX_BRIGHTNESS_SAMPLES: 500,
  MAX_CLIP_DURATION_SEC: 3_600,
  MIN_TEMPERATURE: 0,
  MAX_TEMPERATURE: 1,
  MAX_OUTPUT_TOKENS_TEXT: 4_096,
  MAX_OUTPUT_TOKENS_CHAT: 4_096,
  MAX_OUTPUT_TOKENS_STRUCTURED: 2_048,
  REQUEST_TIMEOUT_MS: 45_000,
} as const;

export interface HistoryTurn {
  role: "user" | "model";
  parts: { text: string }[];
}

export interface ValidatedGeminiRequest {
  ok: true;
  action: GeminiAction;
  args: any[];
  customApiKey?: string;
}

export interface RejectedGeminiRequest {
  ok: false;
  status: 400 | 413 | 415;
  code: string;
  error: string;
}

export type GeminiValidationResult = ValidatedGeminiRequest | RejectedGeminiRequest;

export const ALLOWED_EXPIRY_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type ExpiryImageMimeType = (typeof ALLOWED_EXPIRY_IMAGE_MIME_TYPES)[number];

export const MAX_EXPIRY_IMAGE_BYTES = Math.floor((GEMINI_LIMITS.MAX_IMAGE_BASE64_CHARS * 3) / 4);

export interface ValidatedAnalyzeExpiryRequest {
  ok: true;
  imageBase64: string;
  mimeType: ExpiryImageMimeType;
  byteLength: number;
  language: "en" | "ka";
  customApiKey?: string;
}

export type AnalyzeExpiryValidationResult = ValidatedAnalyzeExpiryRequest | RejectedGeminiRequest;

function fail(status: 400 | 413 | 415, code: string, error: string): RejectedGeminiRequest {
  return { ok: false, status, code, error };
}

function isPlainObject(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOmitted(value: unknown): boolean {
  return value === undefined || value === null;
}

function validateString(
  value: unknown,
  fieldName: string,
  options: { required?: boolean; allowEmpty?: boolean; maxLength: number }
): { ok: true; value: string } | RejectedGeminiRequest {
  if (typeof value !== "string") {
    return fail(400, "gemini/invalid-parameter", `Invalid parameter '${fieldName}': expected string.`);
  }
  if (value.length > options.maxLength) {
    return fail(
      400,
      "gemini/input-too-large",
      `Parameter '${fieldName}' exceeds maximum length (${options.maxLength} characters).`
    );
  }
  const trimmed = value.trim();
  if (!options.allowEmpty && trimmed.length === 0) {
    return fail(400, "gemini/missing-parameter", `Parameter '${fieldName}' must be a non-empty string.`);
  }
  return { ok: true, value };
}

function validateOptionalAppLanguage(
  value: unknown,
  fieldName = "appLanguage"
): { ok: true; value: "en" | "ka" } | RejectedGeminiRequest {
  if (isOmitted(value)) {
    return { ok: true, value: "en" };
  }
  if (typeof value !== "string" || !ALLOWED_APP_LANGUAGES.includes(value as "en" | "ka")) {
    return fail(400, "gemini/invalid-parameter", `Invalid '${fieldName}': must be 'en' or 'ka'.`);
  }
  return { ok: true, value: value as "en" | "ka" };
}

function validateOptionalBoolean(
  value: unknown,
  defaultValue: boolean,
  fieldName: string
): { ok: true; value: boolean } | RejectedGeminiRequest {
  if (isOmitted(value)) {
    return { ok: true, value: defaultValue };
  }
  if (typeof value !== "boolean") {
    return fail(400, "gemini/invalid-parameter", `Invalid '${fieldName}': expected boolean.`);
  }
  return { ok: true, value };
}

function validateOptionalTemperature(
  value: unknown,
  defaultValue: number,
  fieldName = "temperature"
): { ok: true; value: number } | RejectedGeminiRequest {
  if (isOmitted(value)) {
    return { ok: true, value: defaultValue };
  }
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < GEMINI_LIMITS.MIN_TEMPERATURE ||
    value > GEMINI_LIMITS.MAX_TEMPERATURE
  ) {
    return fail(
      400,
      "gemini/invalid-parameter",
      `Invalid '${fieldName}': must be a finite number between ${GEMINI_LIMITS.MIN_TEMPERATURE} and ${GEMINI_LIMITS.MAX_TEMPERATURE}.`
    );
  }
  return { ok: true, value };
}

function validateHistory(
  value: unknown,
  options: { required: boolean; allowEmpty: boolean }
): { ok: true; value: HistoryTurn[] } | RejectedGeminiRequest {
  if (isOmitted(value)) {
    if (options.required) {
      return fail(400, "gemini/missing-parameter", "Parameter 'history' is required.");
    }
    return { ok: true, value: [] };
  }
  if (!Array.isArray(value)) {
    return fail(400, "gemini/invalid-parameter", "Invalid 'history': expected an array.");
  }
  if (!options.allowEmpty && value.length === 0) {
    return fail(400, "gemini/missing-parameter", "Parameter 'history' must contain at least one message.");
  }
  if (value.length > GEMINI_LIMITS.MAX_HISTORY_TURNS) {
    return fail(
      400,
      "gemini/input-too-large",
      `Parameter 'history' exceeds maximum turn limit (${GEMINI_LIMITS.MAX_HISTORY_TURNS}).`
    );
  }

  let totalChars = 0;
  const sanitizedHistory: HistoryTurn[] = [];

  for (let i = 0; i < value.length; i++) {
    const turn = value[i];
    if (!isPlainObject(turn)) {
      return fail(400, "gemini/invalid-parameter", `Invalid 'history[${i}]': expected an object.`);
    }
    if (turn.role !== "user" && turn.role !== "model") {
      return fail(
        400,
        "gemini/invalid-parameter",
        `Invalid 'history[${i}].role': must be 'user' or 'model'.`
      );
    }
    if (!Array.isArray(turn.parts) || turn.parts.length === 0) {
      return fail(
        400,
        "gemini/invalid-parameter",
        `Invalid 'history[${i}].parts': expected a non-empty array.`
      );
    }
    if (turn.parts.length > GEMINI_LIMITS.MAX_HISTORY_PARTS_PER_TURN) {
      return fail(
        400,
        "gemini/input-too-large",
        `Parameter 'history[${i}].parts' exceeds maximum parts (${GEMINI_LIMITS.MAX_HISTORY_PARTS_PER_TURN}).`
      );
    }

    const sanitizedParts: { text: string }[] = [];
    for (let j = 0; j < turn.parts.length; j++) {
      const part = turn.parts[j];
      if (!isPlainObject(part) || typeof part.text !== "string") {
        return fail(
          400,
          "gemini/invalid-parameter",
          `Invalid 'history[${i}].parts[${j}]': expected object with string 'text'.`
        );
      }
      if (part.text.length > GEMINI_LIMITS.MAX_HISTORY_PART_CHARS) {
        return fail(
          400,
          "gemini/input-too-large",
          `Parameter 'history[${i}].parts[${j}].text' exceeds maximum length (${GEMINI_LIMITS.MAX_HISTORY_PART_CHARS} characters).`
        );
      }
      totalChars += part.text.length;
      if (totalChars > GEMINI_LIMITS.MAX_HISTORY_TOTAL_CHARS) {
        return fail(
          400,
          "gemini/input-too-large",
          `Total 'history' character count exceeds limit (${GEMINI_LIMITS.MAX_HISTORY_TOTAL_CHARS} characters).`
        );
      }
      sanitizedParts.push({ text: part.text });
    }

    sanitizedHistory.push({
      role: turn.role,
      parts: sanitizedParts,
    });
  }

  return { ok: true, value: sanitizedHistory };
}

function validatePersona(
  value: unknown,
  options: { requireSystemInstruction: boolean; requireName: boolean }
): { ok: true; value: Persona } | RejectedGeminiRequest {
  if (!isPlainObject(value)) {
    return fail(400, "gemini/invalid-parameter", "Invalid 'persona': expected a persona object.");
  }

  let systemInstruction = "";
  if (options.requireSystemInstruction) {
    const sysRes = validateString(value.systemInstruction, "persona.systemInstruction", {
      required: true,
      allowEmpty: false,
      maxLength: GEMINI_LIMITS.MAX_SYSTEM_INSTRUCTION_CHARS,
    });
    if (!sysRes.ok) return sysRes;
    systemInstruction = sysRes.value;
  } else if (!isOmitted(value.systemInstruction)) {
    const sysRes = validateString(value.systemInstruction, "persona.systemInstruction", {
      allowEmpty: true,
      maxLength: GEMINI_LIMITS.MAX_SYSTEM_INSTRUCTION_CHARS,
    });
    if (!sysRes.ok) return sysRes;
    systemInstruction = sysRes.value;
  }

  let name = "";
  if (options.requireName) {
    const nameRes = validateString(value.name, "persona.name", {
      required: true,
      allowEmpty: false,
      maxLength: 300,
    });
    if (!nameRes.ok) return nameRes;
    name = nameRes.value;
  } else if (!isOmitted(value.name)) {
    const nameRes = validateString(value.name, "persona.name", {
      allowEmpty: true,
      maxLength: 300,
    });
    if (!nameRes.ok) return nameRes;
    name = nameRes.value;
  }

  const optionalField = (key: keyof Persona, maxLength: number, fallback = ""): { ok: true; value: string } | RejectedGeminiRequest => {
    const raw = value[key];
    if (isOmitted(raw)) return { ok: true, value: fallback };
    return validateString(raw, `persona.${String(key)}`, { allowEmpty: true, maxLength });
  };

  const idRes = optionalField("id", 200, "");
  if (!idRes.ok) return idRes;
  const nameGeRes = optionalField("nameGe", 300, "");
  if (!nameGeRes.ok) return nameGeRes;
  const roleRes = optionalField("role", 300, "");
  if (!roleRes.ok) return roleRes;
  const descRes = optionalField("description", 2_000, "");
  if (!descRes.ok) return descRes;
  const descGeRes = optionalField("descriptionGe", 2_000, "");
  if (!descGeRes.ok) return descGeRes;

  let avatar = "🤖";
  if (!isOmitted(value.avatar)) {
    if (typeof value.avatar !== "string") {
      return fail(400, "gemini/invalid-parameter", "Invalid parameter 'persona.avatar': expected string.");
    }
    if (value.avatar.startsWith("data:image/")) {
      if (value.avatar.length > 400_000) {
        return fail(400, "gemini/input-too-large", "Parameter 'persona.avatar' exceeds maximum length.");
      }
      avatar = "🤖";
    } else {
      const avatarRes = validateString(value.avatar, "persona.avatar", { allowEmpty: true, maxLength: 2_000 });
      if (!avatarRes.ok) return avatarRes;
      avatar = avatarRes.value;
    }
  }

  let language: "English" | "Georgian" | "Mixed" = "Mixed";
  if (!isOmitted(value.language)) {
    if (
      typeof value.language !== "string" ||
      !ALLOWED_PERSONA_LANGUAGES.includes(value.language as "English" | "Georgian" | "Mixed")
    ) {
      return fail(
        400,
        "gemini/invalid-parameter",
        "Invalid 'persona.language': must be 'English', 'Georgian', or 'Mixed'."
      );
    }
    language = value.language as "English" | "Georgian" | "Mixed";
  }

  return {
    ok: true,
    value: {
      id: idRes.value,
      name,
      nameGe: nameGeRes.value,
      role: roleRes.value,
      description: descRes.value,
      descriptionGe: descGeRes.value,
      avatar,
      language,
      systemInstruction,
    },
  };
}

export function sanitizeCustomApiKeyHeader(
  rawHeader: string | string[] | undefined
): { ok: true; value?: string } | RejectedGeminiRequest {
  if (rawHeader === undefined) {
    return { ok: true, value: undefined };
  }
  if (Array.isArray(rawHeader)) {
    return fail(400, "gemini/invalid-header", "Invalid 'x-custom-api-key' header.");
  }
  if (typeof rawHeader !== "string") {
    return fail(400, "gemini/invalid-header", "Invalid 'x-custom-api-key' header.");
  }
  const trimmed = rawHeader.trim();
  if (!trimmed) {
    return { ok: true, value: undefined };
  }
  if (trimmed.length > GEMINI_LIMITS.MAX_CUSTOM_API_KEY_CHARS || /[\r\n\0\s]/.test(trimmed)) {
    return fail(400, "gemini/invalid-header", "Invalid 'x-custom-api-key' format.");
  }
  return { ok: true, value: trimmed };
}

export function validateGeminiRequest(
  body: unknown,
  options?: {
    contentLengthHeader?: string | string[] | undefined;
    customApiKeyHeader?: string | string[] | undefined;
  }
): GeminiValidationResult {
  const keyResult = sanitizeCustomApiKeyHeader(options?.customApiKeyHeader);
  if (!keyResult.ok) {
    return keyResult;
  }

  const rawContentLength = Array.isArray(options?.contentLengthHeader)
    ? options?.contentLengthHeader[0]
    : options?.contentLengthHeader;
  if (typeof rawContentLength === "string" && rawContentLength.trim().length > 0) {
    const declaredBytes = Number(rawContentLength);
    if (Number.isFinite(declaredBytes) && declaredBytes > GEMINI_LIMITS.MAX_IMAGE_BODY_BYTES) {
      return fail(
        413,
        "gemini/payload-too-large",
        `Request payload exceeds maximum allowed size (${GEMINI_LIMITS.MAX_IMAGE_BODY_BYTES} bytes).`
      );
    }
  }

  if (!isPlainObject(body)) {
    return fail(400, "gemini/invalid-body", "Request body must be a JSON object with 'action' and 'args'.");
  }

  const unexpectedKeys = Object.keys(body).filter((k) => k !== "action" && k !== "args");
  if (unexpectedKeys.length > 0) {
    return fail(
      400,
      "gemini/unexpected-fields",
      `Unexpected field(s) in request body: ${unexpectedKeys.slice(0, 5).join(", ")}.`
    );
  }

  const { action, args } = body;
  if (typeof action !== "string" || !action.trim()) {
    return fail(400, "gemini/missing-action", "Request body must include a valid 'action' string.");
  }

  if (!SUPPORTED_GEMINI_ACTIONS.includes(action as GeminiAction)) {
    return fail(400, "gemini/unknown-action", `Unknown action: ${action}`);
  }

  const typedAction = action as GeminiAction;

  if (!Array.isArray(args)) {
    return fail(400, "gemini/invalid-args", "Request body 'args' must be an array.");
  }

  const serializedBytes = Buffer.byteLength(JSON.stringify(body), "utf8");
  const maxBodyBytes =
    typedAction === "generateOrEditImage"
      ? GEMINI_LIMITS.MAX_IMAGE_BODY_BYTES
      : GEMINI_LIMITS.MAX_TEXT_BODY_BYTES;
  if (serializedBytes > maxBodyBytes) {
    return fail(
      413,
      "gemini/payload-too-large",
      `Request payload size exceeds maximum allowed limit (${maxBodyBytes} bytes).`
    );
  }

  switch (typedAction) {
    case "chatWithPersona": {
      if (args.length < 2 || args.length > 9) {
        return fail(400, "gemini/invalid-args", "Action 'chatWithPersona' expects between 2 and 9 arguments.");
      }
      const personaRes = validatePersona(args[0], { requireSystemInstruction: true, requireName: false });
      if (!personaRes.ok) return personaRes;

      const msgRes = validateString(args[1], "message", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_MESSAGE_CHARS,
      });
      if (!msgRes.ok) return msgRes;

      const historyRes = validateHistory(args[2], { required: false, allowEmpty: true });
      if (!historyRes.ok) return historyRes;

      const modelRaw = args[3];
      const model = isOmitted(modelRaw) ? "gemini-3.5-flash" : modelRaw;
      if (typeof model !== "string" || !ALLOWED_CHAT_MODELS.includes(model as (typeof ALLOWED_CHAT_MODELS)[number])) {
        return fail(
          400,
          "gemini/invalid-model",
          `Disallowed or unsupported model. Allowed models: ${ALLOWED_CHAT_MODELS.join(", ")}.`
        );
      }

      const mapsRes = validateOptionalBoolean(args[4], false, "includeMaps");
      if (!mapsRes.ok) return mapsRes;

      const searchRes = validateOptionalBoolean(args[5], true, "includeSearch");
      if (!searchRes.ok) return searchRes;

      const tempRes = validateOptionalTemperature(args[6], 0.9, "temperature");
      if (!tempRes.ok) return tempRes;

      let globalInstruction: string | undefined = undefined;
      if (!isOmitted(args[7])) {
        const globalRes = validateString(args[7], "globalInstruction", {
          allowEmpty: true,
          maxLength: GEMINI_LIMITS.MAX_GLOBAL_INSTRUCTION_CHARS,
        });
        if (!globalRes.ok) return globalRes;
        globalInstruction = globalRes.value;
      }

      const langRes = validateOptionalAppLanguage(args[8], "appLanguage");
      if (!langRes.ok) return langRes;

      const historyChars = historyRes.value.reduce(
        (sum, turn) => sum + turn.parts.reduce((partSum, p) => partSum + p.text.length, 0),
        0
      );
      const combinedContextChars =
        personaRes.value.systemInstruction.length +
        (globalInstruction?.length || 0) +
        msgRes.value.length +
        historyChars;
      if (combinedContextChars > GEMINI_LIMITS.MAX_CHAT_COMBINED_CONTEXT_CHARS) {
        return fail(
          400,
          "gemini/input-too-large",
          `Combined chat context exceeds maximum length (${GEMINI_LIMITS.MAX_CHAT_COMBINED_CONTEXT_CHARS} characters).`
        );
      }

      return {
        ok: true,
        action: typedAction,
        args: [
          personaRes.value,
          msgRes.value,
          historyRes.value,
          model,
          mapsRes.value,
          searchRes.value,
          tempRes.value,
          globalInstruction,
          langRes.value,
        ],
        customApiKey: keyResult.value,
      };
    }

    case "generateNewPersona": {
      if (args.length !== 2) {
        return fail(400, "gemini/invalid-args", "Action 'generateNewPersona' expects 2 arguments.");
      }
      const personaRes = validatePersona(args[0], { requireSystemInstruction: false, requireName: false });
      if (!personaRes.ok) return personaRes;

      const promptRes = validateString(args[1], "prompt", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_PROMPT_CHARS,
      });
      if (!promptRes.ok) return promptRes;

      return {
        ok: true,
        action: typedAction,
        args: [personaRes.value, promptRes.value],
        customApiKey: keyResult.value,
      };
    }

    case "summarizeConversation": {
      if (args.length !== 1) {
        return fail(400, "gemini/invalid-args", "Action 'summarizeConversation' expects 1 argument.");
      }
      const historyRes = validateHistory(args[0], { required: true, allowEmpty: false });
      if (!historyRes.ok) return historyRes;

      return {
        ok: true,
        action: typedAction,
        args: [historyRes.value],
        customApiKey: keyResult.value,
      };
    }

    case "analyzeWorkflow": {
      if (args.length !== 1) {
        return fail(400, "gemini/invalid-args", "Action 'analyzeWorkflow' expects 1 argument.");
      }
      const wf = args[0];
      if (!isPlainObject(wf)) {
        return fail(400, "gemini/invalid-parameter", "Invalid 'workflow': expected an object.");
      }
      const nameRes = validateString(wf.name, "workflow.name", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_WORKFLOW_NAME_CHARS,
      });
      if (!nameRes.ok) return nameRes;

      const triggerRes = validateString(wf.trigger, "workflow.trigger", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_WORKFLOW_TRIGGER_CHARS,
      });
      if (!triggerRes.ok) return triggerRes;

      const actionRes = validateString(wf.action, "workflow.action", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_WORKFLOW_ACTION_CHARS,
      });
      if (!actionRes.ok) return actionRes;

      return {
        ok: true,
        action: typedAction,
        args: [{ name: nameRes.value, trigger: triggerRes.value, action: actionRes.value }],
        customApiKey: keyResult.value,
      };
    }

    case "generatePersonaAvatar": {
      if (args.length !== 1) {
        return fail(400, "gemini/invalid-args", "Action 'generatePersonaAvatar' expects 1 argument.");
      }
      const personaRes = validatePersona(args[0], { requireSystemInstruction: false, requireName: true });
      if (!personaRes.ok) return personaRes;

      return {
        ok: true,
        action: typedAction,
        args: [personaRes.value],
        customApiKey: keyResult.value,
      };
    }

    case "generateOrEditImage": {
      if (args.length < 1 || args.length > 2) {
        return fail(400, "gemini/invalid-args", "Action 'generateOrEditImage' expects 1 or 2 arguments.");
      }
      const promptRes = validateString(args[0], "prompt", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_IMAGE_PROMPT_CHARS,
      });
      if (!promptRes.ok) return promptRes;

      let imageBase64: string | undefined = undefined;
      if (!isOmitted(args[1])) {
        const imgRes = validateString(args[1], "imageBase64", {
          allowEmpty: false,
          maxLength: GEMINI_LIMITS.MAX_IMAGE_BASE64_CHARS,
        });
        if (!imgRes.ok) return imgRes;
        const trimmedImg = imgRes.value.trim();
        const isDataUri = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmedImg);
        const isRawBase64 = /^[A-Za-z0-9+/=]{16,}$/.test(trimmedImg);
        if (!isDataUri && !isRawBase64) {
          return fail(400, "gemini/invalid-parameter", "Invalid 'imageBase64': expected base64 image payload.");
        }
        imageBase64 = trimmedImg;
      }

      return {
        ok: true,
        action: typedAction,
        args: [promptRes.value, imageBase64],
        customApiKey: keyResult.value,
      };
    }

    case "generateSpeech": {
      if (args.length < 1 || args.length > 2) {
        return fail(400, "gemini/invalid-args", "Action 'generateSpeech' expects 1 or 2 arguments.");
      }
      const textRes = validateString(args[0], "text", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_TTS_TEXT_CHARS,
      });
      if (!textRes.ok) return textRes;

      const voiceRaw = args[1];
      const voiceName = isOmitted(voiceRaw) ? "Kore" : voiceRaw;
      if (
        typeof voiceName !== "string" ||
        !ALLOWED_TTS_VOICES.includes(voiceName as (typeof ALLOWED_TTS_VOICES)[number])
      ) {
        return fail(
          400,
          "gemini/invalid-parameter",
          `Invalid 'voiceName': allowed voices are ${ALLOWED_TTS_VOICES.join(", ")}.`
        );
      }

      return {
        ok: true,
        action: typedAction,
        args: [textRes.value, voiceName],
        customApiKey: keyResult.value,
      };
    }

    case "architectTask": {
      if (args.length < 1 || args.length > 2) {
        return fail(400, "gemini/invalid-args", "Action 'architectTask' expects 1 or 2 arguments.");
      }
      const projectRes = validateString(args[0], "project", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_PROMPT_CHARS,
      });
      if (!projectRes.ok) return projectRes;

      const tempRes = validateOptionalTemperature(args[1], 0.9, "temperature");
      if (!tempRes.ok) return tempRes;

      return {
        ok: true,
        action: typedAction,
        args: [projectRes.value, tempRes.value],
        customApiKey: keyResult.value,
      };
    }

    case "translateText": {
      if (args.length !== 4) {
        return fail(400, "gemini/invalid-args", "Action 'translateText' expects 4 arguments.");
      }
      const textRes = validateString(args[0], "text", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_TRANSLATE_TEXT_CHARS,
      });
      if (!textRes.ok) return textRes;

      if (
        typeof args[1] !== "string" ||
        !ALLOWED_SOURCE_ROLES.includes(args[1] as "Visitor" | "Creative")
      ) {
        return fail(400, "gemini/invalid-parameter", "Invalid 'sourceRole': must be 'Visitor' or 'Creative'.");
      }

      const targetLangRes = validateString(args[2], "targetLanguage", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_TARGET_LANGUAGE_CHARS,
      });
      if (!targetLangRes.ok) return targetLangRes;

      let systemInstruction = "";
      if (!isOmitted(args[3])) {
        const sysRes = validateString(args[3], "systemInstruction", {
          allowEmpty: true,
          maxLength: GEMINI_LIMITS.MAX_TRANSLATE_SYSTEM_CHARS,
        });
        if (!sysRes.ok) return sysRes;
        systemInstruction = sysRes.value;
      }

      return {
        ok: true,
        action: typedAction,
        args: [textRes.value, args[1], targetLangRes.value, systemInstruction],
        customApiKey: keyResult.value,
      };
    }

    case "generateTechSpec": {
      if (args.length !== 2) {
        return fail(400, "gemini/invalid-args", "Action 'generateTechSpec' expects 2 arguments.");
      }
      const titleRes = validateString(args[0], "title", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_TECH_SPEC_TITLE_CHARS,
      });
      if (!titleRes.ok) return titleRes;

      const categoryRes = validateString(args[1], "category", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_CATEGORY_CHARS,
      });
      if (!categoryRes.ok) return categoryRes;

      return {
        ok: true,
        action: typedAction,
        args: [titleRes.value, categoryRes.value],
        customApiKey: keyResult.value,
      };
    }

    case "breakdownTask": {
      if (args.length < 1 || args.length > 2) {
        return fail(400, "gemini/invalid-args", "Action 'breakdownTask' expects 1 or 2 arguments.");
      }
      const taskRes = validateString(args[0], "taskContent", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_TASK_CHARS,
      });
      if (!taskRes.ok) return taskRes;

      const langRes = validateOptionalAppLanguage(args[1], "appLanguage");
      if (!langRes.ok) return langRes;

      return {
        ok: true,
        action: typedAction,
        args: [taskRes.value, langRes.value],
        customApiKey: keyResult.value,
      };
    }

    case "generateStrategicObjective": {
      if (args.length > 1) {
        return fail(400, "gemini/invalid-args", "Action 'generateStrategicObjective' expects at most 1 argument.");
      }
      const langRes = validateOptionalAppLanguage(args[0], "appLanguage");
      if (!langRes.ok) return langRes;

      return {
        ok: true,
        action: typedAction,
        args: [langRes.value],
        customApiKey: keyResult.value,
      };
    }

    case "expandObjectiveAnalysis": {
      if (args.length < 2 || args.length > 3) {
        return fail(400, "gemini/invalid-args", "Action 'expandObjectiveAnalysis' expects 2 or 3 arguments.");
      }
      const titleRes = validateString(args[0], "title", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_OBJECTIVE_TITLE_CHARS,
      });
      if (!titleRes.ok) return titleRes;

      const categoryRes = validateString(args[1], "category", {
        required: true,
        allowEmpty: false,
        maxLength: GEMINI_LIMITS.MAX_CATEGORY_CHARS,
      });
      if (!categoryRes.ok) return categoryRes;

      const langRes = validateOptionalAppLanguage(args[2], "appLanguage");
      if (!langRes.ok) return langRes;

      return {
        ok: true,
        action: typedAction,
        args: [titleRes.value, categoryRes.value, langRes.value],
        customApiKey: keyResult.value,
      };
    }

    case "detectClipIssues": {
      if (args.length < 3 || args.length > 4) {
        return fail(400, "gemini/invalid-args", "Action 'detectClipIssues' expects 3 or 4 arguments.");
      }
      const captionRes = validateString(args[0], "caption", {
        allowEmpty: true,
        maxLength: GEMINI_LIMITS.MAX_CAPTION_CHARS,
      });
      if (!captionRes.ok) return captionRes;

      if (
        typeof args[1] !== "number" ||
        !Number.isFinite(args[1]) ||
        args[1] <= 0 ||
        args[1] > GEMINI_LIMITS.MAX_CLIP_DURATION_SEC
      ) {
        return fail(
          400,
          "gemini/invalid-parameter",
          `Invalid 'duration': must be a finite number between 0 and ${GEMINI_LIMITS.MAX_CLIP_DURATION_SEC} seconds.`
        );
      }

      if (!Array.isArray(args[2])) {
        return fail(400, "gemini/invalid-parameter", "Invalid 'sampledBrightness': expected an array of numbers.");
      }
      if (args[2].length > GEMINI_LIMITS.MAX_BRIGHTNESS_SAMPLES) {
        return fail(
          400,
          "gemini/input-too-large",
          `Parameter 'sampledBrightness' exceeds maximum sample count (${GEMINI_LIMITS.MAX_BRIGHTNESS_SAMPLES}).`
        );
      }
      for (let i = 0; i < args[2].length; i++) {
        const sample = args[2][i];
        if (typeof sample !== "number" || !Number.isFinite(sample) || sample < 0 || sample > 255) {
          return fail(
            400,
            "gemini/invalid-parameter",
            `Invalid 'sampledBrightness[${i}]': must be a finite number between 0 and 255.`
          );
        }
      }

      const langRes = validateOptionalAppLanguage(args[3], "appLanguage");
      if (!langRes.ok) return langRes;

      return {
        ok: true,
        action: typedAction,
        args: [captionRes.value, args[1], args[2], langRes.value],
        customApiKey: keyResult.value,
      };
    }
  }
}

/**
 * Verifies real image bytes (JPEG, PNG, WebP) so validation never relies on
 * Content-Type headers or data URI labels alone.
 */
export function detectExpiryImageMimeType(buffer: Buffer): ExpiryImageMimeType | null {
  if (!buffer || buffer.length < 3) return null;
  // JPEG magic bytes: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }
  // WebP magic bytes: RIFF (0..3) and WEBP (8..11)
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

const STRICT_BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * Strict server-side request validator for POST /api/gemini/analyze-expiry.
 * Validates body object shape, allowed keys, header API key format, language,
 * MIME allowlist, canonical Base64 encoding, decoded binary magic bytes,
 * declared-vs-actual MIME consistency, and real payload size limits.
 */
export function validateAnalyzeExpiryRequest(
  body: unknown,
  options?: {
    contentLengthHeader?: string | string[] | undefined;
    customApiKeyHeader?: string | string[] | undefined;
  }
): AnalyzeExpiryValidationResult {
  const keyResult = sanitizeCustomApiKeyHeader(options?.customApiKeyHeader);
  if (!keyResult.ok) {
    return keyResult;
  }

  const rawContentLength = Array.isArray(options?.contentLengthHeader)
    ? options?.contentLengthHeader[0]
    : options?.contentLengthHeader;
  if (typeof rawContentLength === "string" && rawContentLength.trim().length > 0) {
    const declaredBytes = Number(rawContentLength);
    if (Number.isFinite(declaredBytes) && declaredBytes > GEMINI_LIMITS.MAX_IMAGE_BODY_BYTES) {
      return fail(
        413,
        "gemini/payload-too-large",
        `Request payload exceeds maximum allowed size (${GEMINI_LIMITS.MAX_IMAGE_BODY_BYTES} bytes).`
      );
    }
  }

  if (!isPlainObject(body)) {
    return fail(400, "gemini/invalid-body", "Request body must be a JSON object.");
  }

  const unexpectedKeys = Object.keys(body).filter((k) => k !== "imageBase64" && k !== "language");
  if (unexpectedKeys.length > 0) {
    return fail(
      400,
      "gemini/unexpected-fields",
      `Unexpected field(s) in request body: ${unexpectedKeys.slice(0, 5).join(", ")}.`
    );
  }

  const langRes = validateOptionalAppLanguage(body.language, "language");
  if (!langRes.ok) {
    return langRes;
  }

  const rawImage = body.imageBase64;
  if (rawImage === undefined || rawImage === null) {
    return fail(400, "gemini/missing-parameter", "Parameter 'imageBase64' is required.");
  }
  if (typeof rawImage !== "string") {
    return fail(400, "gemini/invalid-parameter", "Invalid parameter 'imageBase64': expected string.");
  }

  const trimmedImage = rawImage.trim();
  if (trimmedImage.length === 0) {
    return fail(400, "gemini/missing-parameter", "Parameter 'imageBase64' must be a non-empty string.");
  }
  if (trimmedImage.length > GEMINI_LIMITS.MAX_IMAGE_BASE64_CHARS) {
    return fail(
      413,
      "gemini/payload-too-large",
      `Parameter 'imageBase64' exceeds maximum allowed length (${GEMINI_LIMITS.MAX_IMAGE_BASE64_CHARS} characters).`
    );
  }

  const serializedBytes = Buffer.byteLength(JSON.stringify(body), "utf8");
  if (serializedBytes > GEMINI_LIMITS.MAX_IMAGE_BODY_BYTES) {
    return fail(
      413,
      "gemini/payload-too-large",
      `Request payload size exceeds maximum allowed limit (${GEMINI_LIMITS.MAX_IMAGE_BODY_BYTES} bytes).`
    );
  }

  const dataUriMatch = /^data:([a-zA-Z0-9.+\/-]+);base64,(.*)$/s.exec(trimmedImage);
  if (!dataUriMatch) {
    return fail(
      400,
      "gemini/invalid-image-format",
      "Invalid 'imageBase64': expected a valid Base64 image data URI (JPEG, PNG, or WebP)."
    );
  }

  const rawMime = dataUriMatch[1].toLowerCase();
  const normalizedDeclaredMime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  if (!ALLOWED_EXPIRY_IMAGE_MIME_TYPES.includes(normalizedDeclaredMime as ExpiryImageMimeType)) {
    return fail(
      415,
      "gemini/unsupported-media-type",
      "Unsupported image MIME type. Allowed types: image/jpeg, image/png, image/webp."
    );
  }
  const declaredMime = normalizedDeclaredMime as ExpiryImageMimeType;

  const base64Data = dataUriMatch[2];
  if (
    base64Data.length < 4 ||
    base64Data.length % 4 !== 0 ||
    !STRICT_BASE64_REGEX.test(base64Data)
  ) {
    return fail(400, "gemini/invalid-base64", "Invalid Base64 image payload.");
  }

  const decodedBuffer = Buffer.from(base64Data, "base64");
  if (decodedBuffer.length === 0 || decodedBuffer.toString("base64") !== base64Data) {
    return fail(400, "gemini/invalid-base64", "Corrupted or non-canonical Base64 image payload.");
  }

  if (decodedBuffer.length > MAX_EXPIRY_IMAGE_BYTES) {
    return fail(
      413,
      "gemini/payload-too-large",
      `Decoded image exceeds maximum allowed size (${MAX_EXPIRY_IMAGE_BYTES} bytes).`
    );
  }

  const detectedMime = detectExpiryImageMimeType(decodedBuffer);
  if (!detectedMime) {
    return fail(
      400,
      "gemini/invalid-image-content",
      "Image content does not match a valid JPEG, PNG, or WebP binary signature."
    );
  }

  if (detectedMime !== declaredMime) {
    return fail(
      400,
      "gemini/mime-mismatch",
      "Declared image MIME type does not match the actual image content."
    );
  }

  return {
    ok: true,
    imageBase64: `data:${detectedMime};base64,${base64Data}`,
    mimeType: detectedMime,
    byteLength: decodedBuffer.length,
    language: langRes.value,
    customApiKey: keyResult.value,
  };
}

