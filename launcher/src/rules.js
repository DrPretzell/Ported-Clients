/**
 * Port of `packages/oneclient_mc/src/rules.rs`.
 *
 * The Rust launcher decides whether a library or an argument applies by walking
 * a `rules` array. This port follows Minecraft's own reference algorithm: with
 * no rules everything applies; otherwise evaluation starts denied and the last
 * *matching* rule wins. (The Rust variant additionally allows all-disallow
 * rule sets; vanilla manifests behave identically under both.)
 */

const ARM64 = new Set(["arm64", "aarch64"]);
const X64 = new Set(["x86_64", "amd64", "x64"]);

function osNameMatches(name, env) {
  // Newer manifests use composite names such as "linux-arm64".
  const dash = name.indexOf("-");
  const base = dash === -1 ? name : name.slice(0, dash);
  const suffix = dash === -1 ? null : name.slice(dash + 1);

  if (base !== env.os) return false;
  if (!suffix) return true;
  if (ARM64.has(suffix)) return env.arch === "arm64";
  if (suffix === "x86") return env.arch === "x86";
  if (suffix === "arm32" || suffix === "arm") return env.arch === "arm32";
  return false;
}

function osArchMatches(arch, env) {
  if (arch === "x86") return env.bits === 32;
  if (X64.has(arch)) return env.arch === "x64";
  if (ARM64.has(arch)) return env.arch === "arm64";
  if (arch === "arm" || arch === "arm32") return env.arch === "arm32";
  return false;
}

/** Does one rule's condition match the environment? */
export function ruleMatches(rule, env) {
  if (!rule) return false;

  if (rule.os) {
    const os = rule.os;
    if (os.name && !osNameMatches(os.name, env)) return false;
    if (os.arch && !osArchMatches(os.arch, env)) return false;
    if (os.version && env.osVersion) {
      try {
        if (!new RegExp(os.version).test(env.osVersion)) return false;
      } catch {
        // An unparsable pattern is treated as "no opinion" rather than a crash.
      }
    }
  }

  if (rule.features) {
    for (const [key, wanted] of Object.entries(rule.features)) {
      if ((env.features?.[key] === true) !== (wanted === true)) return false;
    }
  }

  return true;
}

/** Port of `validate_rules`: may this element be used on this platform? */
export function rulesAllow(rules, env) {
  if (!rules || rules.length === 0) return true;

  // The Rust launcher reads an all-disallow list as "everything except the
  // matching platforms" rather than the reference launcher's default-deny. No
  // vanilla manifest contains such a list, but keeping the source behaviour
  // means a hand-written or loader-provided rule set behaves identically here.
  const allDisallow = rules.every((rule) => (rule.action ?? "allow") === "disallow");
  if (allDisallow) return !rules.some((rule) => ruleMatches(rule, env));

  let allowed = false;
  for (const rule of rules) {
    if (ruleMatches(rule, env)) allowed = rule.action === "allow";
  }
  return allowed;
}

/**
 * Rule-by-rule explanation for the "why is this excluded?" panel. This is the
 * part that a desktop launcher shows as a debug log and a browser port can show
 * as a table for free.
 */
export function explainRules(rules, env) {
  if (!rules || rules.length === 0) return [];
  let allowed = false;
  return rules.map((rule) => {
    const matched = ruleMatches(rule, env);
    if (matched) allowed = rule.action === "allow";
    return { matched, action: rule.action ?? "allow", rule, allowedAfter: allowed };
  });
}
