const {
  countFreeImagesForDevice,
  insertRecord,
  jsonResponse,
  listRecords,
  normalizeDeviceId,
  normalizeEmail,
  randomId,
  updateRecord,
  uploadDataUrl
} = require("./_generated-assets-store");

const FREE_IMAGE_LIMIT_PER_DEVICE = 5;

const readBody = event => {
  try {
    return event.body ? JSON.parse(event.body) : {};
  } catch {
    const error = new Error("Invalid JSON body.");
    error.statusCode = 400;
    error.code = "INVALID_JSON";
    throw error;
  }
};

const actionFrom = event => String(event.queryStringParameters?.action || "history").trim().toLowerCase();

const escapeXml = value => String(value || "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

const makeImageDraftSvg = ({ prompt, model }) => {
  const safePrompt = escapeXml(prompt || "AI image draft");
  const safeModel = escapeXml(model || "Image Beta");
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600" viewBox="0 0 1200 1600">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#102236"/>
      <stop offset="0.52" stop-color="#203c60"/>
      <stop offset="1" stop-color="#6d183f"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="36%" r="60%">
      <stop offset="0" stop-color="#d7e6f4" stop-opacity="0.48"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="1600" fill="url(#bg)"/>
  <rect width="1200" height="1600" fill="url(#glow)"/>
  <rect x="94" y="120" width="1012" height="1360" rx="28" fill="#fff" fill-opacity="0.08" stroke="#d7e6f4" stroke-opacity="0.28"/>
  <text x="120" y="190" fill="#d7e6f4" font-size="28" font-family="Arial, sans-serif" font-weight="700" letter-spacing="5">SHORTSLAB CREATOR BETA</text>
  <text x="120" y="310" fill="#ffffff" font-size="78" font-family="Georgia, serif" font-weight="700">Image Draft</text>
  <text x="120" y="390" fill="#b9cde2" font-size="34" font-family="Arial, sans-serif">${safeModel}</text>
  <foreignObject x="120" y="520" width="960" height="520">
    <div xmlns="http://www.w3.org/1999/xhtml" style="font-family:Arial,sans-serif;color:white;font-size:48px;line-height:1.35;font-weight:700;word-break:keep-all;">
      ${safePrompt}
    </div>
  </foreignObject>
  <circle cx="920" cy="1160" r="150" fill="#d7e6f4" fill-opacity="0.16"/>
  <circle cx="1010" cy="1260" r="82" fill="#9d1848" fill-opacity="0.34"/>
  <text x="120" y="1400" fill="#ffffff" fill-opacity="0.72" font-size="30" font-family="Arial, sans-serif">Free image test · device limited</text>
</svg>`.trim();
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
};

const providerCatalog = () => ({
  image: [
    {
      id: "image-beta",
      label: "빠른 이미지 생성 Beta",
      freeLimitPerDevice: FREE_IMAGE_LIMIT_PER_DEVICE,
      status: "enabled"
    }
  ],
  video: [
    {
      id: "seedance",
      label: "빠른 테스트",
      engine: "Seedance 2.0 Mini",
      credits: 1,
      status: "planned"
    },
    {
      id: "kling",
      label: "인스타 기본",
      engine: "Kling 3.0 Turbo",
      credits: 2,
      status: "planned"
    },
    {
      id: "veo",
      label: "고급 영상",
      engine: "Veo 3.1 Fast via PoYo/KIE",
      credits: 4,
      status: "planned"
    }
  ]
});

const createImage = async event => {
  const body = readBody(event);
  const deviceId = normalizeDeviceId(body.deviceId);
  const email = normalizeEmail(body.email);
  const prompt = String(body.prompt || "").trim();
  const model = String(body.model || "image-beta").trim();

  if (!deviceId) {
    return jsonResponse(400, {
      ok: false,
      code: "DEVICE_ID_REQUIRED",
      error: "deviceId is required."
    });
  }
  if (!prompt) {
    return jsonResponse(400, {
      ok: false,
      code: "PROMPT_REQUIRED",
      error: "Prompt is required."
    });
  }

  const used = await countFreeImagesForDevice(deviceId);
  if (used >= FREE_IMAGE_LIMIT_PER_DEVICE) {
    return jsonResponse(429, {
      ok: false,
      code: "FREE_IMAGE_LIMIT_REACHED",
      error: "Free image generation limit reached.",
      limit: FREE_IMAGE_LIMIT_PER_DEVICE,
      used
    });
  }

  const id = randomId();
  const pending = await insertRecord({
    id,
    email,
    device_id: deviceId,
    type: "image",
    model,
    prompt,
    input_image_url: body.inputImageUrl || null,
    status: "running",
    task_id: `image-local-${id}`,
    credits_used: 0
  });

  const dataUrl = makeImageDraftSvg({ prompt, model });
  const upload = await uploadDataUrl({
    dataUrl,
    type: "image",
    id,
    extension: "svg"
  });

  const record = await updateRecord(pending.id, {
    status: "succeeded",
    result_url: upload.url,
    thumbnail_url: upload.url
  });

  return jsonResponse(200, {
    ok: true,
    asset: record || {
      ...pending,
      status: "succeeded",
      result_url: upload.url,
      thumbnail_url: upload.url
    },
    remaining: Math.max(0, FREE_IMAGE_LIMIT_PER_DEVICE - used - 1)
  });
};

const createVideo = async event => {
  const body = readBody(event);
  const hasCredits = Number(body.availableCredits || 0) > 0 && body.paymentConfirmed === true;
  if (!hasCredits) {
    return jsonResponse(402, {
      ok: false,
      code: "VIDEO_CREDITS_REQUIRED",
      error: "Video generation requires paid credits.",
      policy: "영상 생성은 무료 0회이며 크레딧 결제자만 사용할 수 있습니다."
    });
  }

  return jsonResponse(501, {
    ok: false,
    code: "VIDEO_PROVIDER_ROUTING_PENDING",
    error: "Video provider routing is prepared but payment/provider wiring is not enabled yet.",
    providers: providerCatalog().video
  });
};

const history = async event => {
  const query = event.queryStringParameters || {};
  const records = await listRecords({
    email: query.email,
    deviceId: query.deviceId,
    limit: query.limit || 50
  });

  return jsonResponse(200, {
    ok: true,
    assets: records
  });
};

exports.handler = async event => {
  try {
    const action = actionFrom(event);
    if (action === "providers") return jsonResponse(200, { ok: true, providers: providerCatalog() });
    if (action === "history") return history(event);
    if (action === "create-image" && event.httpMethod === "POST") return createImage(event);
    if (action === "create-video" && event.httpMethod === "POST") return createVideo(event);

    return jsonResponse(404, {
      ok: false,
      code: "UNKNOWN_AI_ASSETS_ACTION",
      error: `Unknown action: ${action}`
    });
  } catch (error) {
    console.error("[ai-assets]", JSON.stringify({
      message: String(error?.message || error || ""),
      code: error?.code || null,
      stack: error?.stack || null
    }));
    return jsonResponse(error?.statusCode || 500, {
      ok: false,
      code: error?.code || "AI_ASSETS_ERROR",
      error: error?.message || "AI assets request failed."
    });
  }
};
