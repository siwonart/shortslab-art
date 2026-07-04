const adapters = {
  seedance: require("./seedance"),
  veo: require("./veo"),
  kling: require("./kling")
};

const normalizeProvider = provider => String(provider || "veo").trim().toLowerCase();

const getAdapter = provider => {
  const id = normalizeProvider(provider);
  const adapter = adapters[id];
  if (!adapter) {
    const error = new Error(`Unknown video provider: ${id}`);
    error.code = "UNKNOWN_VIDEO_PROVIDER";
    error.statusCode = 400;
    throw error;
  }
  return { id, adapter };
};

const listProviders = () => Object.entries(adapters).map(([id, adapter]) => ({
  ...adapter.providerConfig(),
  id
}));

const createVideoJob = async (provider, payload) => {
  const { adapter } = getAdapter(provider);
  return adapter.createVideoJob(payload || {});
};

const getVideoJobStatus = async (provider, jobId) => {
  const { adapter } = getAdapter(provider);
  return adapter.getVideoJobStatus(jobId);
};

const getVideoResult = async (provider, jobId) => {
  const { adapter } = getAdapter(provider);
  return adapter.getVideoResult(jobId);
};

const listProviderModels = async provider => {
  const { adapter } = getAdapter(provider);
  if (typeof adapter.listAvailableModels !== "function") {
    const error = new Error(`Provider does not support model listing: ${normalizeProvider(provider)}`);
    error.code = "PROVIDER_MODEL_LIST_NOT_SUPPORTED";
    error.statusCode = 501;
    throw error;
  }
  return adapter.listAvailableModels();
};

module.exports = {
  listProviders,
  createVideoJob,
  getVideoJobStatus,
  getVideoResult,
  listProviderModels,
  normalizeProvider
};
