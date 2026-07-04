const PROVIDER_ID = "seedance";

const providerConfig = () => ({
  id: PROVIDER_ID,
  name: "Seedance",
  model: process.env.SEEDANCE_MODEL || "seedance-2.0-mini",
  configured: Boolean(process.env.SEEDANCE_API_KEY),
  status: "planned",
  tier: "fast-test",
  creditTier: "빠른 테스트",
  estimatedCost: {
    amount: Number(process.env.SEEDANCE_ESTIMATED_COST_PER_JOB_USD || 0),
    currency: "USD",
    label: process.env.SEEDANCE_ESTIMATED_COST_LABEL || "estimated"
  }
});

const notImplemented = () => {
  const error = new Error("Seedance provider adapter is prepared for the fast-test video route but is not wired yet.");
  error.code = "SEEDANCE_PROVIDER_NOT_IMPLEMENTED";
  error.statusCode = 501;
  throw error;
};

module.exports = {
  providerConfig,
  createVideoJob: notImplemented,
  getVideoJobStatus: notImplemented,
  getVideoResult: notImplemented
};
