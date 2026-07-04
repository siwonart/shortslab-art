const videoHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET, OPTIONS"
};

const json = (statusCode, payload) => ({
  statusCode,
  headers: {
    ...videoHeaders,
    "Content-Type": "application/json; charset=utf-8"
  },
  body: JSON.stringify(payload)
});

const apiKey = () => String(process.env.VEO_API_KEY || process.env.GEMINI_API_KEY || "").trim();

const safeVideoUrl = rawUri => {
  const decoded = decodeURIComponent(String(rawUri || "").trim());
  if (!decoded) {
    const error = new Error("Missing video uri.");
    error.statusCode = 400;
    error.code = "VIDEO_URI_REQUIRED";
    throw error;
  }

  let url;
  try {
    url = new URL(decoded);
  } catch {
    const error = new Error("Invalid video uri.");
    error.statusCode = 400;
    error.code = "VIDEO_URI_INVALID";
    throw error;
  }

  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || !(host === "generativelanguage.googleapis.com" || host.endsWith(".googleapis.com"))) {
    const error = new Error("Unsupported video uri host.");
    error.statusCode = 400;
    error.code = "VIDEO_URI_HOST_NOT_ALLOWED";
    throw error;
  }

  return url;
};

const urlWithApiKey = (url, key) => {
  const next = new URL(url.toString());
  next.searchParams.set("key", key);
  return next.toString();
};

exports.handler = async event => {
  if (event.httpMethod === "OPTIONS") {
    return {
      statusCode: 204,
      headers: videoHeaders,
      body: ""
    };
  }

  if (event.httpMethod !== "GET") {
    return json(405, {
      ok: false,
      error: "Method is not supported.",
      code: "METHOD_NOT_ALLOWED"
    });
  }

  try {
    const key = apiKey();
    if (!key) {
      return json(503, {
        ok: false,
        error: "Veo API key is not configured.",
        code: "VEO_API_KEY_NOT_CONFIGURED"
      });
    }

    const params = event.queryStringParameters || {};
    const videoUrl = safeVideoUrl(params.uri);
    const response = await fetch(urlWithApiKey(videoUrl, key), {
      redirect: "follow",
      headers: {
        "x-goog-api-key": key
      }
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("[download-veo-video]", JSON.stringify({
        stage: "fetch_video",
        status: response.status,
        statusText: response.statusText,
        host: videoUrl.hostname,
        providerError: errorText.slice(0, 800)
      }));
      return json(response.status, {
        ok: false,
        error: errorText || `Video download failed with ${response.status}.`,
        code: "VEO_VIDEO_DOWNLOAD_FAILED"
      });
    }

    const contentType = response.headers.get("content-type") || "video/mp4";
    const fileName = String(params.filename || "shortslab-video.mp4").replace(/[^\w.-]+/g, "-");
    const disposition = params.download === "1" ? "attachment" : "inline";
    const arrayBuffer = await response.arrayBuffer();

    return {
      statusCode: 200,
      headers: {
        ...videoHeaders,
        "Content-Type": contentType,
        "Content-Disposition": `${disposition}; filename="${fileName}"`,
        "Cache-Control": "private, no-store"
      },
      body: Buffer.from(arrayBuffer).toString("base64"),
      isBase64Encoded: true
    };
  } catch (error) {
    console.error("[download-veo-video]", JSON.stringify({
      stage: "handler",
      error: {
        message: String(error?.message || error || ""),
        code: error?.code || null,
        statusCode: error?.statusCode || null
      }
    }));
    return json(error.statusCode || 500, {
      ok: false,
      error: error.message || "Video download proxy failed.",
      code: error.code || "VEO_VIDEO_PROXY_FAILED"
    });
  }
};
