const PROVIDER_ID = "kling";

const providerConfig = () => ({
  id: PROVIDER_ID,
  name: "Kling",
  model: process.env.KLING_MODEL || "kling-3.0-turbo",
  configured: Boolean(process.env.KLING_API_KEY),
  status: "planned",
  tier: "instagram-basic",
  creditTier: "인스타 기본",
  estimatedCost: {
    amount: Number(process.env.KLING_ESTIMATED_COST_PER_JOB_USD || 0),
    currency: "USD",
    label: process.env.KLING_ESTIMATED_COST_LABEL || "estimated"
  }
});

const notImplemented = () => {
  const error = new Error("Kling provider adapter is reserved for a later advanced generation option.");
  error.code = "KLING_PROVIDER_NOT_IMPLEMENTED";
  error.statusCode = 501;
  throw error;
};

module.exports = {
  providerConfig,
  createVideoJob: notImplemented,
  getVideoJobStatus: notImplemented,
  getVideoResult: notImplemented
};
