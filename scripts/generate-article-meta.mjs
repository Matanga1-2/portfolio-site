// Post-build step: writes a static index.html per article under dist/content/<slug>/
// so link-preview crawlers (X, LinkedIn, Slack) that do not run JavaScript
// see the article's own title, description and image instead of the homepage's.
// Netlify serves real files before its SPA fallback, so the same React app still loads.
import { readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join, basename } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const DIST = join(ROOT, "dist");
const ARTICLES = join(ROOT, "src/content/articles");
const SITE = "https://matangr.com";
const DEFAULT_IMAGE = "/images/og-image.png";

const escapeAttr = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Minimal frontmatter reader: top-level `key: value` lines between the first two `---`.
function readFrontmatter(path) {
  const text = readFileSync(path, "utf8");
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const data = {};
  if (!match) return data;
  for (const line of match[1].split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_]+):\s*(.*)$/);
    if (m) data[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return data;
}

// Replace the content of an existing <meta> tag, or add it before </head> if missing.
function setMeta(html, attr, key, value) {
  const tag = `<meta ${attr}="${key}" content="${escapeAttr(value)}" />`;
  const re = new RegExp(`<meta\\s+${attr}="${key.replace(/[:]/g, "\\:")}"[^>]*>`);
  return re.test(html) ? html.replace(re, tag) : html.replace("</head>", `    ${tag}\n  </head>`);
}

// PNG width/height live in the IHDR chunk (bytes 16-23). Returns null for other formats.
function pngSize(path) {
  if (!existsSync(path)) return null;
  const buf = readFileSync(path);
  if (buf.length < 24 || buf.toString("ascii", 1, 4) !== "PNG") return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

const template = readFileSync(join(DIST, "index.html"), "utf8");
const files = readdirSync(ARTICLES).filter((f) => f.endsWith(".mdx"));

for (const file of files) {
  const slug = basename(file, ".mdx");
  const fm = readFrontmatter(join(ARTICLES, file));
  if (!fm.title) {
    console.warn(`skip ${slug}: no title in frontmatter`);
    continue;
  }

  const description = fm.subtitle || "Product leader in the best time to live in. And I like to write about it.";
  const imagePath = fm.image || DEFAULT_IMAGE;
  const imageUrl = imagePath.startsWith("http") ? imagePath : `${SITE}${imagePath}`;
  const url = `${SITE}/content/${slug}`;
  const pageTitle = `${fm.title} | Matan Grady`;

  let html = template;
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeAttr(pageTitle)}</title>`);
  html = html.replace(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${url}" />`);
  html = setMeta(html, "name", "description", description);
  html = setMeta(html, "property", "og:title", fm.title);
  html = setMeta(html, "property", "og:description", description);
  html = setMeta(html, "property", "og:type", "article");
  html = setMeta(html, "property", "og:url", url);
  html = setMeta(html, "property", "og:image", imageUrl);
  html = setMeta(html, "property", "og:image:alt", fm.title);
  const size = pngSize(join(DIST, imagePath));
  if (size) {
    html = setMeta(html, "property", "og:image:width", String(size.width));
    html = setMeta(html, "property", "og:image:height", String(size.height));
  } else {
    // Unknown size: drop the homepage values rather than advertise wrong ones.
    html = html.replace(/\s*<meta\s+property="og:image:(width|height)"[^>]*>/g, "");
  }
  html = setMeta(html, "name", "twitter:title", fm.title);
  html = setMeta(html, "name", "twitter:description", description);
  html = setMeta(html, "name", "twitter:image", imageUrl);
  html = setMeta(html, "name", "twitter:image:alt", fm.title);
  if (fm.date) html = html.replace("</head>", `    <meta property="article:published_time" content="${escapeAttr(fm.date)}" />\n  </head>`);

  const outDir = join(DIST, "content", slug);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "index.html"), html);
  console.log(`meta: /content/${slug} -> "${fm.title}" (image: ${existsSync(join(DIST, imagePath)) ? imagePath : "MISSING " + imagePath})`);
}
