import { build } from "esbuild";
import fs from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const distDir = path.join(root, "dist");
const entryPoint = path.join(root, "src", "main.tsx");

await fs.rm(distDir, { recursive: true, force: true });
await fs.mkdir(distDir, { recursive: true });

const result = await build({
  entryPoints: [entryPoint],
  bundle: true,
  splitting: true,
  format: "esm",
  outdir: path.join(distDir, "assets"),
  entryNames: "[name]-[hash]",
  chunkNames: "chunks/[name]-[hash]",
  assetNames: "[name]-[hash]",
  loader: {
    ".gif": "file",
    ".jpg": "file",
    ".jpeg": "file",
    ".png": "file",
    ".svg": "file",
    ".webp": "file",
    ".woff": "file",
    ".woff2": "file"
  },
  define: {
    "process.env.NODE_ENV": '"production"'
  },
  target: ["chrome107", "edge107", "firefox104", "safari16"],
  minify: false,
  sourcemap: false,
  metafile: true,
  logLevel: "info"
});

const entryOutput = Object.entries(result.metafile.outputs).find(([, metadata]) =>
  metadata.entryPoint?.replace(/\\/g, "/").endsWith("src/main.tsx")
);

if (!entryOutput) {
  throw new Error("Could not find the bundled frontend entry.");
}

const [entryFile, metadata] = entryOutput;
const scriptPath = toBrowserPath(path.relative(distDir, path.resolve(root, entryFile)));
const cssPath = metadata.cssBundle
  ? toBrowserPath(path.relative(distDir, path.resolve(root, metadata.cssBundle)))
  : null;

const html = `<!doctype html>
<html lang="zh-Hant">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Knowledge Base Reader</title>
    ${cssPath ? `<link rel="stylesheet" href="/${cssPath}" />` : ""}
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/${scriptPath}"></script>
  </body>
</html>
`;

await fs.writeFile(path.join(distDir, "index.html"), html, "utf8");

function toBrowserPath(value) {
  return value.split(path.sep).join("/");
}
