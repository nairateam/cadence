// Copies browser-side engines from node_modules into public/ so the app hosts them itself
// (no CDN at runtime, and they keep working offline once cached).
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const pkgDir = (name) => {
  // some packages don't export package.json; walk up from their main entry instead
  let dir = dirname(require.resolve(name));
  while (!dir.endsWith(join("node_modules", ...name.split("/")))) dir = dirname(dir);
  return dir;
};

function copy(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
}

copy(join(pkgDir("pdfjs-dist"), "build", "pdf.worker.min.mjs"), join("public", "pdf.worker.min.mjs"));

// Kokoro (on-device voice): its self-contained web bundle, the matching ONNX runtime, and an MP3 encoder.
const kokoro = join("public", "kokoro");
// Also expose the ONNX runtime settings (threads, backend) next to the bundle's own `env.wasmPaths`.
const bundle = readFileSync(join(pkgDir("kokoro-js"), "dist", "kokoro.web.js"), "utf8");
const hook = /set wasmPaths\(e\)\{([A-Za-z_$][\w$]*)\.backends\.onnx\.wasm\.wasmPaths=e\}/;
if (!hook.test(bundle)) throw new Error("kokoro.web.js changed shape; update scripts/copy-vendor.mjs");
mkdirSync(kokoro, { recursive: true });
writeFileSync(join(kokoro, "kokoro.web.js"), bundle.replace(hook, (m, env) => `get onnx(){return ${env}.backends.onnx},${m}`));
for (const f of ["ort-wasm-simd-threaded.jsep.mjs", "ort-wasm-simd-threaded.jsep.wasm"]) {
  copy(join(pkgDir("onnxruntime-web"), "dist", f), join(kokoro, f));
}
copy(join(pkgDir("@breezystack/lamejs"), "dist", "lamejs.js"), join(kokoro, "lamejs.js"));

console.log("Copied pdf.js worker and Kokoro voice engine to public/");
