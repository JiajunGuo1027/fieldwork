export default {
  devIndicators: false,
  ...(process.env.FIELDWORK_STATIC_EXPORT === "1" ? { output: "export" } : {}),
};
