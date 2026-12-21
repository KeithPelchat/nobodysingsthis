// Checks that visit counting never sees a private token. Usage: npm run test:analytics-url
import { redactAnalyticsUrl } from "../src/lib/analyticsUrl.ts";

const O = "https://nobodysingsthis.com";
const cases = [
  ["home keeps utm tags", `${O}/?utm_source=ig&utm_medium=social&utm_campaign=dec_batch1&fbclid=abc`, `${O}/?utm_source=ig&utm_medium=social&utm_campaign=dec_batch1`],
  ["song token", `${O}/song/s3cr3tTok`, `${O}/song/[token]`],
  ["song share page", `${O}/song/s3cr3tTok/share?x=1`, `${O}/song/[token]/share`],
  ["gift token + share", `${O}/gift/g1ftTok/share`, `${O}/gift/[token]/share`],
  ["video token", `${O}/video/v1dTok`, `${O}/video/[token]`],
  ["pack token", `${O}/pack/p4ckTok?utm_source=email`, `${O}/pack/[token]?utm_source=email`],
  ["consent token", `${O}/consent/c0nsTok`, `${O}/consent/[token]`],
  ["create drops draft token", `${O}/create?draft=dr4ftTok&utm_campaign=x`, `${O}/create?utm_campaign=x`],
  ["create drops pack query", `${O}/create?pack=p4ckTok`, `${O}/create`],
  ["hash dropped", `${O}/terms#refunds`, `${O}/terms`],
  ["plain page unchanged", `${O}/privacy`, `${O}/privacy`],
  ["bare /song left alone", `${O}/song`, `${O}/song`],
  ["bad url keeps no query", `not a url?draft=x`, `not a url`],
];
let fail = 0;
for (const [name, input, want] of cases) {
  const got = redactAnalyticsUrl(input);
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  got ${got}  want ${want}`}`);
}
const tokens = ["s3cr3tTok", "g1ftTok", "v1dTok", "p4ckTok", "c0nsTok", "dr4ftTok"];
const leaked = cases.some(([, input]) => tokens.some((t) => redactAnalyticsUrl(input).includes(t)));
console.log(`${leaked ? "FAIL" : "PASS"}  no token survives any case`);
if (leaked) fail++;
process.exit(fail ? 1 : 0);
