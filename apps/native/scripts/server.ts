// The server's half of `pnpm dev`: build it and run it, and again each time one of its files is saved.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { watch } from "node:fs";
import { join } from "node:path";

const cwd = join(import.meta.dirname, "../server");
const start = () => spawn("cargo", ["run"], { cwd, stdio: "inherit" });

let server = start();
let restarted = Promise.resolve();
let saved: NodeJS.Timeout | undefined;
watch(join(cwd, "src"), { recursive: true }, () => {
  // An editor can report one save several times.
  clearTimeout(saved);
  saved = setTimeout(() => {
    // One restart at a time: two would both want the port.
    restarted = restarted.then(async () => {
      // It has ended by itself when the last build failed.
      if (server.exitCode === null && server.kill()) await once(server, "exit");
      server = start();
    });
  }, 100);
});
