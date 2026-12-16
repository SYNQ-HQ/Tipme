import { createMDX } from 'fumadocs-mdx/next';

const withMDX = createMDX();

/**
 * Static files only (spec: "No running process"): `next build` writes the whole site to out/, which
 * the edge Caddy serves (deploy/edge/Caddyfile, DOCS_HOST). trailingSlash writes each page as
 * <path>/index.html, which a file server answers for /<path> and /<path>/ alike.
 * @type {import('next').NextConfig}
 */
const config = {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
  poweredByHeader: false,
};

export default withMDX(config);
