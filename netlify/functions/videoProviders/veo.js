const PROVIDER_ID = "veo";
const DEFAULT_MODEL = "veo-3.1-lite-generate-preview";
const DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
const DEFAULT_DURATION_SECONDS = 8;
const DEFAULT_RESOLUTION = "720p";
const DEFAULT_ASPECT_RATIO = "9:16";
const MODEL_COST_PER_SECOND_USD = {
  "veo-3.1-generate-preview": 0.4,
  "veo-3.1-fast-generate-preview": 0.1,
  "veo-3.1-lite-generate-preview": 0.05
};

let googleGenAiPromise = null;

const trimSlash = value => String(value || "").replace(/\/+$/, "");
const getApiKey = () => String(process.env.VEO_API_KEY || "").trim();
const normalizeModelName = value => String(value || DEFAULT_MODEL).trim().replace(/^models\//, "");
const configuredModel = () => normalizeModelName(process.env.VEO_MODEL || DEFAULT_MODEL);

const estimateCostForModel = model => {
  const override = String(process.env.VEO_FORCE_ESTIMATED_COST_PER_JOB_USD || "").trim();
  if (override) return Number(override) || 0;
  const normalized = normalizeModelName(model);
  const perSecond = MODEL_COST_PER_SECOND_USD[normalized];
  if (typeof perSecond === "number") return Number((perSecond * DEFAULT_DURATION_SECONDS).toFixed(2));
  return Number(process.env.VEO_ESTIMATED_COST_PER_JOB_USD || 0);
};

const providerConfig = () => ({
  id: PROVIDER_ID,
  name: "Google Veo",
  model: configuredModel(),
  configured: Boolean(getApiKey()),
  tier: "premium",
  creditTier: "고급 영상",
  defaultDurationSeconds: DEFAULT_DURATION_SECONDS,
  defaultResolution: DEFAULT_RESOLUTION,
  defaultAspectRatio: DEFAULT_ASPECT_RATIO,
  videoOnly: true,
  envKey: "VEO_API_KEY",
  estimatedCost: {
    amount: estimateCostForModel(configuredModel()),
    currency: "USD",
    label: process.env.VEO_ESTIMATED_COST_LABEL || "estimated"
  }
});

const parseJson = text => {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return { rawText: text || "" };
  }
};

const appendApiKey = (url, apiKey) => {
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}key=${encodeURIComponent(apiKey)}`;
};

const bodyBytes = body => Buffer.byteLength(String(body || ""), "utf8");

const requireApiKey = () => {
  const apiKey = getApiKey();
  if (!apiKey) {
    const error = new Error("Veo API key is not configured.");
    error.code = "VEO_API_KEY_NOT_CONFIGURED";
    error.statusCode = 503;
    throw error;
  }
  return apiKey;
};

const loadGoogleGenAi = async () => {
  const apiKey = requireApiKey();
  googleGenAiPromise = googleGenAiPromise || import("@google/genai");
  const mod = await googleGenAiPromise;
  const GoogleGenAI = mod.GoogleGenAI || mod.default?.GoogleGenAI;
  if (!GoogleGenAI) {
    const error = new Error("@google/genai did not expose GoogleGenAI.");
    error.code = "GOOGLE_GENAI_SDK_NOT_AVAILABLE";
    error.statusCode = 500;
    throw error;
  }
  return new GoogleGenAI({ apiKey });
};

const googleFetch = async (url, options = {}) => {
  const apiKey = requireApiKey();
  const headers = {
    "Content-Type": "application/json",
    "x-goog-api-key": apiKey,
    ...(options.headers || {})
  };
  const response = await fetch(appendApiKey(url, apiKey), {
    ...options,
    headers
  });
  const text = await response.text();
  const json = parseJson(text);

  if (!response.ok) {
    console.error("[veo-api-error]", JSON.stringify({
      status: response.status,
      statusText: response.statusText,
      url: String(url || "").replace(/key=[^&]+/g, "key=[redacted]"),
      requestBodyBytes: bodyBytes(options.body),
      providerError: json.error || json
    }));
    const error = new Error(json.error?.message || json.message || `Google API request failed with ${response.status}.`);
    error.code = json.error?.status || json.code || "GOOGLE_API_REQUEST_FAILED";
    error.statusCode = response.status;
    error.details = json;
    throw error;
  }

  return json;
};

const normalizeImageInput = value => {
  if (!value) return {};
  if (typeof value === "string") return { dataUrl: value };
  if (typeof value === "object") return value;
  return {};
};

const imageFromValue = value => {
  const input = normalizeImageInput(value);
  const dataUrl = String(input.dataUrl || input.imageDataUrl || input.image || "").trim();
  if (dataUrl.startsWith("data:")) {
    const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (match) return { imageBytes: match[2], mimeType: match[1] };
  }
  const base64 = input.base64 || input.imageBase64 || input.bytesBase64Encoded;
  if (base64) {
    return {
      imageBytes: String(base64),
      mimeType: input.mimeType || input.imageMimeType || "image/jpeg"
    };
  }
  return null;
};

const imageFromPayload = payload => (
  imageFromValue(payload.sourceImage)
  || imageFromValue(payload.sourceImageDataUrl)
  || imageFromValue(payload.imageDataUrl)
  || imageFromValue(payload.image)
  || imageFromValue(payload.imageBase64 ? {
    imageBase64: payload.imageBase64,
    imageMimeType: payload.imageMimeType
  } : null)
);

const imageStats = image => ({
  present: Boolean(image),
  mimeType: image?.mimeType || null,
  estimatedBytes: image?.imageBytes ? Math.ceil(String(image.imageBytes).length * 0.75) : 0
});

const buildPrompt = payload => {
  const hasGuideImage = Boolean(payload.guideImage);
  const hasReferenceImage = Boolean(payload.referenceImage);
  const promptLines = [
    "Use the source image as the primary and final visual reference for the video.",
    "Preserve the original artwork image and do not transform it into a different artwork.",
    hasGuideImage
      ? "A guide or marked image was provided only to understand hidden shapes, composition, or intended direction. Do not show any red, green, blue lines, arrows, V marks, labels, outlines, or annotation marks from the guide image in the final video."
      : "",
    hasReferenceImage
      ? "A reference image was provided only as supplementary context. Keep the source image as the main visual basis."
      : "",
    payload.guideNotes ? `Guide notes: ${payload.guideNotes}` : "",
    payload.prompt,
    payload.promoText ? `Promotion copy: ${payload.promoText}` : "",
    payload.purpose ? `Purpose: ${payload.purpose}` : "",
    payload.audience ? `Audience: ${payload.audience}` : "",
    payload.mood ? `Mood: ${payload.mood}` : "",
    payload.brand ? `Brand: ${payload.brand}` : ""
  ].filter(Boolean);

  if (promptLines.length) return promptLines.join("\n");
  return "Create a refined vertical promotional video draft for ShortsLab.";
};

const sanitizeProviderError = error => ({
  name: error?.name || null,
  message: String(error?.message || error || ""),
  code: error?.code || error?.status || null,
  status: error?.status || error?.statusCode || null,
  details: error?.details || error?.response?.data || null
});

const operationNameFrom = operation => (
  operation?.name
  || operation?.operation?.name
  || operation?.metadata?.name
  || operation?.id
  || ""
);

const operationNameFromJobId = jobId => {
  if (jobId && typeof jobId === "object") return String(operationNameFrom(jobId)).trim();
  const raw = String(jobId || "").trim();
  if (!raw) return "";
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") return String(operationNameFrom(parsed)).trim();
  } catch {
    // Operation names are usually plain strings.
  }
  return raw;
};

const operationUrlFromJobId = jobId => {
  const operationName = operationNameFromJobId(jobId);
  if (!operationName) {
    const error = new Error("Veo operation name is required.");
    error.code = "VEO_OPERATION_NAME_REQUIRED";
    error.statusCode = 400;
    throw error;
  }
  if (/^https?:\/\//i.test(operationName)) return operationName;
  const baseUrl = trimSlash(process.env.VEO_OPERATION_BASE_URL || process.env.VEO_API_BASE_URL || DEFAULT_BASE_URL);
  return `${baseUrl}/${operationName.replace(/^\/+/, "")}`;
};

const statusFromOperation = raw => {
  if (raw.error) return "failed";
  if (raw.done && raw.response) return "succeeded";
  if (raw.done) return "completed";
  return "running";
};

const videoFromGenerated = first => first?.video || first || {};

const extractVideoResult = raw => {
  const response = raw.response || raw;
  const videos = response.generatedVideos
    || response.generateVideoResponse?.generatedVideos
    || response.generateVideoResponse?.generatedSamples
    || response.generatedSamples
    || response.videos
    || response.videoResults
    || [];
  const first = Array.isArray(videos) ? videos[0] : videos;
  const video = videoFromGenerated(first);
  return {
    videoUri: video.uri || video.url || video.gcsUri || video.fileUri || null,
    mimeType: video.mimeType || "video/mp4",
    raw
  };
};

const createGenerateVideosRequest = payload => {
  const config = providerConfig();
  const image = imageFromPayload(payload);
  const prompt = buildPrompt(payload);
  const request = {
    model: config.model,
    prompt,
    config: {
      aspectRatio: DEFAULT_ASPECT_RATIO,
      resolution: DEFAULT_RESOLUTION,
      durationSeconds: DEFAULT_DURATION_SECONDS,
      numberOfVideos: 1
    }
  };
  if (image) request.image = image;
  return { request, image, prompt };
};

const createVideoJob = async payload => {
  const ai = await loadGoogleGenAi();
  const config = providerConfig();
  const { request, image, prompt } = createGenerateVideosRequest(payload);

  console.info("[veo-generate-videos-request]", JSON.stringify({
    model: config.model,
    requestBodyBytes: bodyBytes(JSON.stringify({
      model: request.model,
      prompt: request.prompt,
      image: request.image ? { mimeType: request.image.mimeType, imageBytes: `[base64:${String(request.image.imageBytes || "").length}]` } : null,
      config: request.config
    })),
    sourceImage: imageStats(image),
    promptLength: prompt.length,
    includesGuideImageDirectly: false,
    includesReferenceImageDirectly: false
  }));

  let operation;
  try {
    operation = await ai.models.generateVideos(request);
  } catch (error) {
    console.error("[veo-sdk-error]", JSON.stringify({
      stage: "generateVideos",
      model: config.model,
      sourceImage: imageStats(image),
      error: sanitizeProviderError(error)
    }));
    const wrapped = new Error(error?.message || "Veo generateVideos request failed.");
    wrapped.code = error?.code || "VEO_GENERATE_VIDEOS_FAILED";
    wrapped.statusCode = error?.status || error?.statusCode || 502;
    wrapped.details = sanitizeProviderError(error);
    throw wrapped;
  }

  const providerJobId = operationNameFrom(operation);
  if (!providerJobId) {
    const error = new Error("Veo API did not return an operation id.");
    error.code = "VEO_OPERATION_ID_MISSING";
    error.statusCode = 502;
    error.details = operation;
    throw error;
  }

  return {
    provider: PROVIDER_ID,
    providerJobId,
    status: "queued",
    model: config.model,
    durationSeconds: DEFAULT_DURATION_SECONDS,
    resolution: DEFAULT_RESOLUTION,
    videoOnly: true,
    estimatedCost: config.estimatedCost,
    raw: operation
  };
};

const listAvailableModels = async () => {
  const baseUrl = trimSlash(process.env.VEO_API_BASE_URL || DEFAULT_BASE_URL);
  const raw = await googleFetch(`${baseUrl}/models`, { method: "GET" });
  const models = Array.isArray(raw.models) ? raw.models : [];
  return {
    provider: PROVIDER_ID,
    configuredModel: providerConfig().model,
    models: models
      .filter(model => {
        const name = String(model.name || model.baseModelId || model.displayName || "").toLowerCase();
        const methods = Array.isArray(model.supportedGenerationMethods) ? model.supportedGenerationMethods : [];
        return name.includes("veo") || methods.some(method => String(method).toLowerCase().includes("video"));
      })
      .map(model => ({
        name: model.name || null,
        baseModelId: model.baseModelId || null,
        displayName: model.displayName || null,
        version: model.version || null,
        supportedGenerationMethods: model.supportedGenerationMethods || [],
        inputTokenLimit: model.inputTokenLimit || null,
        outputTokenLimit: model.outputTokenLimit || null
      })),
    rawCount: models.length
  };
};

const getVideoJobStatus = async jobId => {
  const operationName = operationNameFromJobId(jobId);
  const url = operationUrlFromJobId(operationName);
  let raw;
  try {
    raw = await googleFetch(url, { method: "GET" });
  } catch (error) {
    console.error("[veo-rest-error]", JSON.stringify({
      stage: "getOperation",
      operationName: operationName || null,
      error: sanitizeProviderError(error)
    }));
    const wrapped = new Error(error?.message || "Veo operation status request failed.");
    wrapped.code = error?.code || "VEO_OPERATION_STATUS_FAILED";
    wrapped.statusCode = error?.status || error?.statusCode || 502;
    wrapped.details = sanitizeProviderError(error);
    throw wrapped;
  }
  return {
    provider: PROVIDER_ID,
    providerJobId: operationNameFrom(raw) || operationName,
    status: statusFromOperation(raw),
    done: Boolean(raw.done),
    raw
  };
};

const getVideoResult = async jobId => {
  const status = await getVideoJobStatus(jobId);
  return {
    ...status,
    result: extractVideoResult(status.raw)
  };
};

module.exports = {
  providerConfig,
  createVideoJob,
  getVideoJobStatus,
  getVideoResult,
  listAvailableModels
};
