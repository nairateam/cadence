// Next 16's static export writes route segment data to `route/__next.route/__PAGE__.txt`,
// but the client router requests `route/__next.route.__PAGE__.txt`. Write both names so
// prefetching works on any static host.
import { copyFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const OUT = "out";

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (!statSync(full).isDirectory() || name === "_next") continue;
    if (name.startsWith("__next.")) {
      for (const file of readdirSync(full)) {
        const target = join(dir, `${name}.${file}`);
        if (!existsSync(target)) copyFileSync(join(full, file), target);
      }
    } else {
      walk(full);
    }
  }
}

if (existsSync(OUT)) {
  walk(OUT);
  console.log("Aliased exported segment files");
}
