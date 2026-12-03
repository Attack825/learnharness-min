import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * The pi engine must stay OUTSIDE the bundle: its providers are
   * runtime-loaded Node modules (catalog JSON, undici streams) whose imports
   * are too dynamic for the bundler. Bundled, page-data collection fails with
   * "Cannot find module as expression is too dynamic" and the server dies at
   * module load. (The original app pins the same list for the same reason.)
   */
  serverExternalPackages: ["@earendil-works/pi-ai", "@earendil-works/pi-agent-core"],

  /**
   * Next 16 blocks dev resources (HMR socket AND client chunks) whose Origin is
   * not the dev server's own host. `next dev -p 4317` announces localhost, so a
   * page opened at 127.0.0.1:4317 gets its JavaScript refused and the app never
   * hydrates — the server-rendered shell renders, then nothing loads, which
   * reads as "my conversations are gone".
   */
  allowedDevOrigins: ["127.0.0.1", "localhost", "[::1]"],

  /** The floating dev badge sits on top of the composer; this is a reading app. */
  devIndicators: false,
};

export default nextConfig;
