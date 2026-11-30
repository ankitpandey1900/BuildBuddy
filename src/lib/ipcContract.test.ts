import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// Component tests mock the backend, so a call to a command the Rust side no longer
// registers passes them silently. This checks the two sides against each other.

const root = join(__dirname, "..", "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

function registeredCommands(): Set<string> {
  const lib = readFileSync(join(root, "src-tauri", "src", "lib.rs"), "utf8");
  const handler = lib.slice(lib.indexOf("generate_handler!["));
  return new Set([...handler.matchAll(/commands::\w+::(\w+)/g)].map((m) => m[1]));
}

function invokedCommands(): Map<string, string> {
  const found = new Map<string, string>();
  for (const file of sourceFiles(join(root, "src"))) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/\b(?:invoke|tauriInvoke)\b[^("]*\(\s*["']([a-z_]+)["']/g)) {
      found.set(m[1], file.slice(root.length + 1));
    }
  }
  return found;
}

describe("frontend and backend commands", () => {
  it("only calls commands the desktop backend registers", () => {
    const registered = registeredCommands();
    const invoked = invokedCommands();
    expect(registered.size).toBeGreaterThan(10);
    expect(invoked.size).toBeGreaterThan(10);

    const missing = [...invoked].filter(([name]) => !registered.has(name)).map(([name, file]) => `${name} (${file})`);
    expect(missing).toEqual([]);
  });
});
