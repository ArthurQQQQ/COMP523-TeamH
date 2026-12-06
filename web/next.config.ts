import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep the local demo's bottom navigation usable on narrow screens.
  devIndicators: false,
  // The isolated Google pilot can run alongside the regular demo server.
  ...(process.env.NODE_ENV === "development" && process.env.BOOKING_REQUEST_PILOT_ENABLED === "true"
    ? { distDir: ".next/booking-request-pilot" }
    : {}),
};

export default nextConfig;
