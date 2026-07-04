const crypto = require("crypto");

const TABLE_NAME = process.env.SHORTSLAB_ASSETS_TABLE || "shortslab_generated_assets";
const DEFAULT_BUCKET = "shortslab-generated-assets";
const memoryRecords = globalThis.__shortsLabGeneratedAssets || (globalThis.__shortsLabGeneratedAssets = []);

const nowIso = () => new Date().toISOString();
const randomId = () => (crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString("hex"));

const normalizeEmail = value => String(value || "").trim().toLowerCase();
const normalizeDeviceId = value => String(value || "").trim().slice(0, 160);

const jsonResponse = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify(body)
});

const supabaseConfig = () => {
  const url = String(process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || "").trim();
  const bucket = String(process.env.SUPABASE_ASSET_BUCKET || DEFAULT_BUCKET).trim() || DEFAULT_BUCKET;
  return {
    url,
    key,
    bucket,
    configured: Boolean(url && key)
  };
};

const supabaseHeaders = key => ({
  apikey: key,
  Authorization: `Bearer ${key}`,
  "Content-Type": "application/json",
  Prefer: "return=representation"
});

const parseDataUrl = dataUrl => {
  const match = String(dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  return {
    mimeType: match[1],
    buffer: Buffer.from(match[2], "base64")
  };
};

const publicUrlForPath = (config, path) => (
  `${config.url}/storage/v1/object/public/${encodeURIComponent(config.bucket)}/${path.split("/").map(encodeURIComponent).join("/")}`
);

const uploadDataUrl = async ({ dataUrl, type = "image", id = randomId(), extension = "svg" }) => {
  const config = supabaseConfig();
  const parsed = parseDataUrl(dataUrl);
  if (!config.configured || !parsed) {
    return {
      url: dataUrl,
      storage: config.configured ? "inline" : "inline-memory",
      path: null
    };
  }

  const safeType = String(type || "asset").replace(/[^a-z0-9_-]+/gi, "-").toLowerCase();
  const path = `${safeType}/${new Date().toISOString().slice(0, 10)}/${id}.${extension}`;
  const response = await fetch(`${config.url}/storage/v1/object/${encodeURIComponent(config.bucket)}/${path}`, {
    method: "PUT",
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      "Content-Type": parsed.mimeType,
      "x-upsert": "true"
    },
    body: parsed.buffer
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error("[generated-assets-storage]", JSON.stringify({
      stage: "upload",
      status: response.status,
      error: errorText.slice(0, 500)
    }));
    return {
      url: dataUrl,
      storage: "inline-upload-failed",
      path: null
    };
  }

  return {
    url: publicUrlForPath(config, path),
    storage: "supabase",
    path
  };
};

const insertRecord = async record => {
  const normalized = {
    id: record.id || randomId(),
    user_id: record.user_id || null,
    email: normalizeEmail(record.email),
    device_id: normalizeDeviceId(record.device_id),
    type: record.type || "image",
    model: record.model || null,
    prompt: record.prompt || "",
    input_image_url: record.input_image_url || null,
    result_url: record.result_url || null,
    thumbnail_url: record.thumbnail_url || null,
    status: record.status || "pending",
    task_id: record.task_id || null,
    credits_used: Number(record.credits_used || 0),
    error_message: record.error_message || null,
    created_at: record.created_at || nowIso(),
    updated_at: record.updated_at || nowIso()
  };

  const config = supabaseConfig();
  if (!config.configured) {
    memoryRecords.unshift(normalized);
    return normalized;
  }

  const response = await fetch(`${config.url}/rest/v1/${TABLE_NAME}`, {
    method: "POST",
    headers: supabaseHeaders(config.key),
    body: JSON.stringify(normalized)
  });
  const text = await response.text();
  if (!response.ok) {
    console.error("[generated-assets-store]", JSON.stringify({
      stage: "insert",
      status: response.status,
      error: text.slice(0, 500)
    }));
    throw new Error("Failed to insert generated asset.");
  }
  const rows = JSON.parse(text || "[]");
  return rows[0] || normalized;
};

const updateRecord = async (id, patch) => {
  const updates = {
    ...patch,
    updated_at: nowIso()
  };
  const config = supabaseConfig();
  if (!config.configured) {
    const index = memoryRecords.findIndex(item => item.id === id);
    if (index >= 0) {
      memoryRecords[index] = { ...memoryRecords[index], ...updates };
      return memoryRecords[index];
    }
    return null;
  }

  const response = await fetch(`${config.url}/rest/v1/${TABLE_NAME}?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: supabaseHeaders(config.key),
    body: JSON.stringify(updates)
  });
  const text = await response.text();
  if (!response.ok) {
    console.error("[generated-assets-store]", JSON.stringify({
      stage: "update",
      status: response.status,
      id,
      error: text.slice(0, 500)
    }));
    throw new Error("Failed to update generated asset.");
  }
  const rows = JSON.parse(text || "[]");
  return rows[0] || null;
};

const listRecords = async ({ email, deviceId, limit = 50 } = {}) => {
  const normalizedEmail = normalizeEmail(email);
  const normalizedDeviceId = normalizeDeviceId(deviceId);
  const safeLimit = Math.max(1, Math.min(100, Number(limit || 50)));
  const config = supabaseConfig();

  if (!config.configured) {
    return memoryRecords
      .filter(item => (
        (normalizedEmail && item.email === normalizedEmail)
        || (normalizedDeviceId && item.device_id === normalizedDeviceId)
      ))
      .slice(0, safeLimit);
  }

  const filters = [];
  if (normalizedEmail) filters.push(`email.eq.${normalizedEmail}`);
  if (normalizedDeviceId) filters.push(`device_id.eq.${normalizedDeviceId}`);
  if (!filters.length) return [];

  const query = new URLSearchParams({
    select: "*",
    order: "created_at.desc",
    limit: String(safeLimit)
  });
  query.set("or", `(${filters.join(",")})`);

  const response = await fetch(`${config.url}/rest/v1/${TABLE_NAME}?${query.toString()}`, {
    headers: supabaseHeaders(config.key)
  });
  const text = await response.text();
  if (!response.ok) {
    console.error("[generated-assets-store]", JSON.stringify({
      stage: "list",
      status: response.status,
      error: text.slice(0, 500)
    }));
    throw new Error("Failed to list generated assets.");
  }
  return JSON.parse(text || "[]");
};

const countFreeImagesForDevice = async deviceId => {
  const normalizedDeviceId = normalizeDeviceId(deviceId);
  if (!normalizedDeviceId) return 0;
  const records = await listRecords({ deviceId: normalizedDeviceId, limit: 100 });
  return records.filter(item => item.type === "image").length;
};

module.exports = {
  DEFAULT_BUCKET,
  jsonResponse,
  normalizeDeviceId,
  normalizeEmail,
  randomId,
  nowIso,
  uploadDataUrl,
  insertRecord,
  updateRecord,
  listRecords,
  countFreeImagesForDevice,
  supabaseConfig
};
