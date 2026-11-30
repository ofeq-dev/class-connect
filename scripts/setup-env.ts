/**
 * npm run setup (also before `npm run dev`; not before the seed, which needs no secrets and also runs
 * on the server, where the settings live in /etc/class-connect.env, not a .env)
 *
 * Makes a fresh clone runnable: creates `.env` from `.env.example` when there is none, and fills in
 * the two secrets the server refuses to start without when they're blank, printing the generated
 * Lecturer password once. A `.env` whose secrets are already set is left exactly as it is.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { hashPassword } from "../src/server/lecturer-auth";
import { fillEnv } from "./setup-env-fill";

const ENV = ".env";
const EXAMPLE = ".env.example";

const created = !existsSync(ENV);
const before = created ? readFileSync(EXAMPLE, "utf8") : readFileSync(ENV, "utf8");
const password = randomBytes(6).toString("base64url");
const { text, filled } = fillEnv(before, {
  LECTURER_PASSWORD_HASH: () => hashPassword(password),
  COOKIE_SECRET: () => randomBytes(32).toString("hex"),
});

if (created || filled.length > 0) writeFileSync(ENV, text);
if (created) console.log(`Created ${ENV} from ${EXAMPLE}.`);
if (filled.includes("COOKIE_SECRET")) console.log("Generated COOKIE_SECRET.");
if (filled.includes("LECTURER_PASSWORD_HASH")) {
  console.log(`Lecturer password: ${password}   (saved only as a hash; run \`npm run hash-password\` to choose your own)`);
}
