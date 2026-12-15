/** @type {import('next').NextConfig} */
// SD_DEMO_OTP is read at build time (Netlify sets it in netlify.toml for the public demo only).
const nextConfig = { reactStrictMode: true, env: { SD_DEMO_OTP: process.env.SD_DEMO_OTP ?? "" }, experimental: { serverActions: { bodySizeLimit: "12mb" } } };
export default nextConfig;
