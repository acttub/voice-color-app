"use strict";

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).json({ error: "method" });
  return res.status(200).json({ enabled: process.env.SUBPRO_STORE_ENABLED === "1" });
};
