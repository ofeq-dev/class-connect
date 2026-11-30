/**
 * Sets each blank `NAME=` line in a .env text to `NAME='<generated>'` (quoted, so a hash's `$`
 * survives). A variable already set, commented out or missing is left alone; generators run only
 * for the blanks.
 */
export function fillEnv(text: string, generators: Record<string, () => string>): { text: string; filled: string[] } {
  const filled: string[] = [];
  const out = text.replace(/^([A-Z_][A-Z0-9_]*)=[ \t]*(?:''|"")?[ \t]*$/gm, (line, name: string) => {
    const generate = generators[name];
    if (!generate) return line;
    filled.push(name);
    return `${name}='${generate()}'`;
  });
  return { text: out, filled };
}
